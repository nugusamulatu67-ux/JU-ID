import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";
import { getDigitalIdByRequest, qrPayloadFor, toDigitalIdSummary } from "../../../_lib/digital-id.js";
import { getLatestIdentityVerification } from "../../../_lib/identity.js";
import { internalError, methodNotAllowed, sendJson } from "../../../_lib/http.js";
import { getStudentProfile } from "../../../_lib/student.js";

/**
 * GET /api/admin/requests/:id (admin session required)
 * Full review view: request, owning student, identity-verification summary,
 * all payments (with receipt URLs for review), and status history.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;

    const requestId = Number((req.query?.id as string | undefined) || "");
    if (!Number.isInteger(requestId) || requestId <= 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "A numeric request id is required." } });
      return;
    }
    const db = getDb();
    const found = await db.execute({
      sql: `SELECT id, tracking_number, student_ref, reason, description, contact_phone, contact_email,
                   identity_verification_ref, status, fee_amount_etb, admin_note, created_at, updated_at
            FROM replacement_requests WHERE id = ?`,
      args: [requestId],
    });
    if (found.rows.length === 0) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Request not found." } });
      return;
    }
    const r = found.rows[0];
    const studentRef = Number(r.student_ref);

    const [student, identity, history, payments, digitalIdRecord] = await Promise.all([
      getStudentProfile(db, studentRef),
      getLatestIdentityVerification(db, studentRef),
      db.execute({
        sql: `SELECT from_status, to_status, changed_by_type, changed_by_ref, note, created_at
              FROM request_status_history WHERE request_ref = ? ORDER BY id ASC`,
        args: [requestId],
      }),
      db.execute({
        sql: `SELECT id, amount_etb, receipt_url, receipt_filename, receipt_content_type, receipt_size_bytes,
                     status, reviewed_by, review_note, reviewed_at, created_at
              FROM payment_records WHERE request_ref = ? ORDER BY id DESC`,
        args: [requestId],
      }),
      getDigitalIdByRequest(db, requestId),
    ]);

    sendJson(res, 200, {
      ok: true,
      request: {
        id: Number(r.id),
        trackingNumber: String(r.tracking_number),
        reason: String(r.reason),
        description: String(r.description),
        contactPhone: String(r.contact_phone),
        contactEmail: String(r.contact_email),
        identityVerificationRef: r.identity_verification_ref ? Number(r.identity_verification_ref) : null,
        status: String(r.status),
        feeAmountEtb: Number(r.fee_amount_etb),
        adminNote: r.admin_note ? String(r.admin_note) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      },
      student,
      identityVerification: identity,
      digitalId: digitalIdRecord
        ? { ...toDigitalIdSummary(digitalIdRecord), qrPayload: qrPayloadFor(digitalIdRecord) }
        : null,
      history: history.rows.map((h) => ({
        fromStatus: h.from_status ? String(h.from_status) : null,
        toStatus: String(h.to_status),
        changedByType: String(h.changed_by_type),
        changedByRef: h.changed_by_ref ? Number(h.changed_by_ref) : null,
        note: h.note ? String(h.note) : null,
        createdAt: String(h.created_at),
      })),
      payments: payments.rows.map((p) => ({
        id: Number(p.id),
        amountEtb: Number(p.amount_etb),
        receiptUrl: String(p.receipt_url),
        receiptFilename: p.receipt_filename ? String(p.receipt_filename) : null,
        receiptContentType: p.receipt_content_type ? String(p.receipt_content_type) : null,
        receiptSizeBytes: p.receipt_size_bytes ? Number(p.receipt_size_bytes) : null,
        status: String(p.status),
        reviewedBy: p.reviewed_by ? Number(p.reviewed_by) : null,
        reviewNote: p.review_note ? String(p.review_note) : null,
        reviewedAt: p.reviewed_at ? String(p.reviewed_at) : null,
        createdAt: String(p.created_at),
      })),
    });
  } catch {
    internalError(res, req);
  }
}
