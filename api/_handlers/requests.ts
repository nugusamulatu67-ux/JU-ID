import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../_lib/auth.js";
import { getDb } from "../_lib/db.js";
import { isValidEmail } from "../_lib/auth.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../_lib/http.js";
import {
  generateTrackingNumber,
  getActiveRequestForStudent,
  getValidIdentityVerification,
  REASONS,
  REPLACEMENT_FEE_ETB,
} from "../_lib/requests.js";
import { isoSeconds } from "../_lib/session.js";

/**
 * GET  /api/requests — the signed-in student's requests (newest first).
 * POST /api/requests — create a replacement request.
 *   Requires a currently-valid identity verification (Phase 5) that has
 *   not already been consumed by an earlier request — every replacement
 *   request needs its own fresh verification.
 *   Enforces one active request per student (also DB-enforced).
 *   New requests start 'submitted' and immediately advance to
 *   'awaiting_payment' (identity already verified), with full history.
 */

function badRequest(res: VercelResponse, message: string): void {
  sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message } });
}

const PHONE_RE = /^\+?[0-9\s\-()]{7,20}$/;

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();

    if (req.method === "GET") {
      const rows = await db.execute({
        sql: `SELECT r.id, r.tracking_number, r.reason, r.status, r.fee_amount_etb, r.created_at, r.updated_at,
                     (SELECT p.status FROM payment_records p WHERE p.request_ref = r.id ORDER BY p.id DESC LIMIT 1) AS payment_status
              FROM replacement_requests r
              WHERE r.student_ref = ?
              ORDER BY r.id DESC`,
        args: [actor.id],
      });
      const requests = rows.rows.map((r) => ({
        id: Number(r.id),
        trackingNumber: String(r.tracking_number),
        reason: String(r.reason),
        status: String(r.status),
        feeAmountEtb: Number(r.fee_amount_etb),
        paymentStatus: r.payment_status ? String(r.payment_status) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
      sendJson(res, 200, { ok: true, requests, feeAmountEtb: REPLACEMENT_FEE_ETB });
      return;
    }

    if (req.method === "POST") {
      let body: { reason?: unknown; description?: unknown; contactPhone?: unknown; contactEmail?: unknown };
      try {
        body = readJsonBody(req);
      } catch {
        sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
        return;
      }
      const reason = typeof body?.reason === "string" ? body.reason : "";
      const description = typeof body?.description === "string" ? body.description.trim() : "";
      const contactPhone = typeof body?.contactPhone === "string" ? body.contactPhone.trim() : "";
      const contactEmail = typeof body?.contactEmail === "string" ? body.contactEmail.trim() : "";

      if (!(REASONS as readonly string[]).includes(reason)) {
        badRequest(res, "reason must be one of: lost, stolen, damaged.");
        return;
      }
      if (description.length < 10 || description.length > 1000) {
        badRequest(res, "description must be between 10 and 1000 characters.");
        return;
      }
      if (!PHONE_RE.test(contactPhone)) {
        badRequest(res, "Enter a valid contact phone number.");
        return;
      }
      if (!isValidEmail(contactEmail)) {
        badRequest(res, "Enter a valid contact email address.");
        return;
      }

      const existing = await getActiveRequestForStudent(db, actor.id);
      if (existing) {
        sendJson(res, 409, {
          ok: false,
          error: {
            code: "DUPLICATE_ACTIVE_REQUEST",
            message: "You already have an active replacement request.",
            trackingNumber: String(existing.tracking_number),
          },
        });
        return;
      }

      const identity = await getValidIdentityVerification(db, actor.id);
      if (!identity) {
        sendJson(res, 403, {
          ok: false,
          error: { code: "IDENTITY_NOT_VERIFIED", message: "Verify your identity before submitting a replacement request. A fresh verification is required for every request." },
        });
        return;
      }

      // Unique tracking number (retry on the vanishingly unlikely collision).
      let trackingNumber = generateTrackingNumber();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const clash = await db.execute({ sql: "SELECT id FROM replacement_requests WHERE tracking_number = ?", args: [trackingNumber] });
        if (clash.rows.length === 0) break;
        trackingNumber = generateTrackingNumber();
      }

      const now = isoSeconds(new Date());
      const tx = await db.transaction("write");
      let requestId: number;
      try {
        const inserted = await tx.execute({
          sql: `INSERT INTO replacement_requests
                  (tracking_number, student_ref, reason, description, contact_phone, contact_email,
                   identity_verification_ref, status, fee_amount_etb)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', ?) RETURNING id`,
          args: [trackingNumber, actor.id, reason, description, contactPhone, contactEmail, identity.id, REPLACEMENT_FEE_ETB],
        });
        requestId = Number(inserted.rows[0].id);

        await tx.execute({
          sql: `INSERT INTO request_status_history (request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
                VALUES (?, NULL, 'submitted', 'student', ?, 'Request submitted by student', ?)`,
          args: [requestId, actor.id, now],
        });
        await tx.execute({
          sql: "UPDATE replacement_requests SET status = 'awaiting_payment', updated_at = ? WHERE id = ?",
          args: [now, requestId],
        });
        await tx.execute({
          sql: `INSERT INTO request_status_history (request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
                VALUES (?, 'submitted', 'awaiting_payment', 'system', NULL, 'Identity verified — awaiting payment receipt', ?)`,
          args: [requestId, now],
        });
        await tx.execute({
          sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
                VALUES (?, 'email', 'request_submitted', 'Replacement request received',
                        ?, ?, 'pending')`,
          args: [actor.id, `Your replacement request ${trackingNumber} was received. Upload your payment receipt to continue.`, requestId],
        });
        await tx.commit();
      } catch (err) {
        await tx.rollback().catch(() => undefined);
        // Concurrent duplicate creation is caught by the partial unique index.
        if (String(err).includes("UNIQUE") || String(err).includes("unique")) {
          sendJson(res, 409, { ok: false, error: { code: "DUPLICATE_ACTIVE_REQUEST", message: "You already have an active replacement request." } });
          return;
        }
        throw err;
      }

      sendJson(res, 201, {
        ok: true,
        request: {
          id: requestId,
          trackingNumber,
          reason,
          status: "awaiting_payment",
          feeAmountEtb: REPLACEMENT_FEE_ETB,
          createdAt: now,
        },
      });
      return;
    }

    methodNotAllowed(res, ["GET", "POST"]);
  } catch {
    internalError(res, req);
  }
}

