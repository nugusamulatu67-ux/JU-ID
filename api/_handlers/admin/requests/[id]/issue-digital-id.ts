import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import {
  issueDigitalIdForRequest,
  qrPayloadFor,
  toDigitalIdSummary,
} from "../../../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../../../_lib/http.js";

/**
 * POST /api/admin/requests/:id/issue-digital-id (admin session required)
 * Issues (or returns) the digital ID for a COMPLETED replacement request.
 * Completion normally auto-issues transactionally (Phase 8, _lib/admin.ts);
 * this endpoint is the idempotent retry/manual path: if the request already
 * has an active digital ID it is returned unchanged (alreadyIssued=true).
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
    const db = getDb();
    const found = await db.execute({
      sql: "SELECT student_ref, tracking_number, status FROM replacement_requests WHERE id = ?",
      args: [requestId],
    });
    if (found.rows.length === 0) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Request not found." } });
      return;
    }
    const request = found.rows[0];
    if (String(request.status) !== "completed") {
      sendJson(res, 409, {
        ok: false,
        error: {
          code: "REQUEST_NOT_COMPLETED",
          message: `Digital IDs are issued for completed requests only (this request is '${String(request.status)}').`,
        },
      });
      return;
    }

    const { record, alreadyIssued } = await issueDigitalIdForRequest(db, {
      requestId,
      studentRef: Number(request.student_ref),
      trackingNumber: String(request.tracking_number),
    });
    sendJson(res, alreadyIssued ? 200 : 201, {
      ok: true,
      alreadyIssued,
      digitalId: toDigitalIdSummary(record),
      qrPayload: qrPayloadFor(record),
    });
  } catch {
    internalError(res, req);
  }
}
