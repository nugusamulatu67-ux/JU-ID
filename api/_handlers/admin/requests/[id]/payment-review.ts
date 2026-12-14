import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../../../_lib/http.js";
import { isoSeconds } from "../../../../_lib/session.js";

/**
 * POST /api/admin/requests/:id/payment-review  { paymentId, decision, note? }
 * decision: "approve" | "reject". Rejection REQUIRES a note (sent to the
 * student and stored on the payment + request counts as admin_note via
 * history). Approve: payment -> approved, request -> payment_confirmed.
 * Reject: payment -> rejected, request -> awaiting_payment (student may
 * upload a corrected receipt). Only pending payments on requests in
 * 'payment_under_review' can be reviewed.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;

    const requestId = Number((req.query?.id as string | undefined) || "");
    if (!Number.isInteger(requestId) || requestId <= 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "A numeric request id is required." } });
      return;
    }
    let body: { paymentId?: unknown; decision?: unknown; note?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    const paymentId = Number(body?.paymentId);
    const decision = body?.decision;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (!Number.isInteger(paymentId) || paymentId <= 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "paymentId is required." } });
      return;
    }
    if (decision !== "approve" && decision !== "reject") {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "decision must be 'approve' or 'reject'." } });
      return;
    }
    if (decision === "reject" && note.length < 3) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Rejection requires an explanation note for the student." } });
      return;
    }
    if (note.length > 500) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "note must be at most 500 characters." } });
      return;
    }

    const db = getDb();
    const tx = await db.transaction("write");
    try {
      const found = await tx.execute({
        sql: "SELECT student_ref, tracking_number, status FROM replacement_requests WHERE id = ?",
        args: [requestId],
      });
      if (found.rows.length === 0) {
        await tx.rollback();
        sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Request not found." } });
        return;
      }
      const request = found.rows[0];
      if (String(request.status) !== "payment_under_review") {
        await tx.rollback();
        sendJson(res, 409, {
          ok: false,
          error: { code: "INVALID_REQUEST_STATE", message: `Request is '${String(request.status)}', not 'payment_under_review'.` },
        });
        return;
      }
      const payFound = await tx.execute({
        sql: "SELECT id, status FROM payment_records WHERE id = ? AND request_ref = ?",
        args: [paymentId, requestId],
      });
      if (payFound.rows.length === 0) {
        await tx.rollback();
        sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Payment not found for this request." } });
        return;
      }
      if (String(payFound.rows[0].status) !== "pending") {
        await tx.rollback();
        sendJson(res, 409, { ok: false, error: { code: "INVALID_PAYMENT_STATE", message: "This payment has already been reviewed." } });
        return;
      }

      const now = isoSeconds(new Date());
      const approved = decision === "approve";
      const toStatus = approved ? "payment_confirmed" : "awaiting_payment";
      await tx.execute({
        sql: `UPDATE payment_records SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ? WHERE id = ?`,
        args: [approved ? "approved" : "rejected", actor.id, note || null, now, paymentId],
      });
      if (approved) {
        await tx.execute({
          sql: "UPDATE replacement_requests SET status = ?, updated_at = ? WHERE id = ?",
          args: [toStatus, now, requestId],
        });
      } else {
        await tx.execute({
          sql: "UPDATE replacement_requests SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?",
          args: [toStatus, note, now, requestId],
        });
      }
      await tx.execute({
        sql: `INSERT INTO request_status_history (request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
              VALUES (?, 'payment_under_review', ?, 'admin', ?, ?, ?)`,
        args: [
          requestId,
          toStatus,
          actor.id,
          approved ? `Payment approved${note ? ` — ${note}` : ""}` : `Payment rejected — ${note}`,
          now,
        ],
      });
      await tx.execute({
        sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
              VALUES (?, 'email', 'payment_reviewed', ?, ?, ?, 'pending')`,
        args: [
          Number(request.student_ref),
          approved ? "Payment confirmed" : "Payment receipt rejected",
          approved
            ? `Your payment for ${String(request.tracking_number)} was confirmed.`
            : `Your receipt for ${String(request.tracking_number)} was rejected: ${note}. Please upload a corrected receipt.`,
          requestId,
        ],
      });
      await tx.commit();

      sendJson(res, 200, {
        ok: true,
        payment: { id: paymentId, status: approved ? "approved" : "rejected", reviewNote: note || null, reviewedAt: now },
        requestStatus: toStatus,
      });
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  } catch {
    internalError(res, req);
  }
}
