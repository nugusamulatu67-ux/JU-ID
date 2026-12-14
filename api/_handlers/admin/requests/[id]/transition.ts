import type { VercelRequest, VercelResponse } from "@vercel/node";
import { transitionRequest } from "../../../../_lib/admin.js";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../../../_lib/http.js";
import { REQUEST_STATUSES, type RequestStatus } from "../../../../_lib/requests.js";

/**
 * POST /api/admin/requests/:id/transition  { toStatus, note? }
 * Moves a request along the admin workflow (see ALLOWED_TRANSITIONS in
 * _lib/admin.ts): payment_confirmed → processing → ready_for_collection →
 * completed, or reject (requires a note, stored as admin_note) from
 * pre-payment states. Payment decisions use payment-review instead.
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
    let body: { toStatus?: unknown; note?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    const toStatus = body?.toStatus;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (typeof toStatus !== "string" || !(REQUEST_STATUSES as readonly string[]).includes(toStatus)) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: `toStatus must be one of: ${REQUEST_STATUSES.join(", ")}.` } });
      return;
    }
    if (toStatus === "rejected" && note.length < 3) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Rejecting a request requires an explanation note." } });
      return;
    }
    if (note.length > 500) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "note must be at most 500 characters." } });
      return;
    }

    const db = getDb();
    const result = await transitionRequest(db, {
      requestId,
      toStatus: toStatus as RequestStatus,
      changedByType: "admin",
      changedByRef: actor.id,
      note: note || null,
      adminNote: toStatus === "rejected" ? note : null,
      notificationTitle: toStatus === "rejected" ? "Replacement request rejected" : "Request status updated",
      notificationBody:
        toStatus === "rejected"
          ? `Your replacement request was rejected: ${note}`
          : undefined,
    });
    if (!result.ok) {
      sendJson(res, result.errorCode === "NOT_FOUND" ? 404 : 400, {
        ok: false,
        error: { code: result.errorCode || "INVALID_TRANSITION", message: result.message || "Transition failed." },
      });
      return;
    }
    sendJson(res, 200, { ok: true, requestId, fromStatus: result.fromStatus, toStatus, digitalId: result.digitalId ?? null });
  } catch {
    internalError(res, req);
  }
}
