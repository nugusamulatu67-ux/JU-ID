import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getDepartmentForOfficer,
  getPendingApprovalsForOfficer,
  getClearanceRequestWithApprovals,
  updateApproval,
  recalculateClearanceStatus,
  queueClearanceNotification,
  queueOfficerNotification,
  type ApprovalStatus,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/officer/clearance/pending
 * Get pending clearance approvals for the current officer's department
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

    const pending = await getPendingApprovalsForOfficer(db, actor.id);
    const department = await getDepartmentForOfficer(db, actor.id);

    sendJson(res, 200, {
      ok: true,
      department,
      pendingApprovals: pending,
    });
  } catch {
    internalError(res, req);
  }
}