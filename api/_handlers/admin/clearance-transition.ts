import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getClearanceRequestWithApprovals,
  transitionClearanceRequest,
  queueClearanceNotification,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/admin/clearance/[id]/transition
 * Admin override: transition clearance request status
 * Body: { toStatus, note?, adminNote? }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();

    const id = Number(req.query.id);
    if (!id || isNaN(id)) {
      badRequest(res, "Invalid request ID.");
      return;
    }

    const { toStatus, note, adminNote } = req.body || {};
    if (!toStatus) {
      badRequest(res, "Target status is required.");
      return;
    }

    const request = await getClearanceRequestWithApprovals(db, id);
    if (!request) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Clearance request not found." } });
      return;
    }

    const result = await transitionClearanceRequest(db, id, toStatus, "admin", actor.id, note, adminNote);
    if (!result.ok) {
      badRequest(res, result.message || "Invalid transition.");
      return;
    }

    // Notify student
    await queueClearanceNotification(db, {
      studentRef: request.studentRef,
      type: "clearance_status_changed",
      title: "Clearance status updated by administrator",
      body: `Your clearance request ${request.trackingNumber} status changed from '${result.fromStatus}' to '${toStatus}' by an administrator.${adminNote ? ` Note: ${adminNote}` : ""}`,
      relatedRequestRef: id,
    });

    const updated = await getClearanceRequestWithApprovals(db, id);
    sendJson(res, 200, { ok: true, request: updated });
  } catch {
    internalError(res, req);
  }
}