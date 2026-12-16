import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getClearanceRequestWithApprovals,
  getClearanceStats,
  getAllDepartmentsWithOfficers,
  transitionClearanceRequest,
  queueClearanceNotification,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/clearance/[id]
 * Get detailed clearance request with approvals for admin review
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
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

    const request = await getClearanceRequestWithApprovals(db, id);
    if (!request) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Clearance request not found." } });
      return;
    }

    sendJson(res, 200, { ok: true, request });
  } catch {
    internalError(res, req);
  }
}