import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getClearanceRequestsForAdmin,
  getClearanceRequestWithApprovals,
  getClearanceStats,
  getActiveClearanceDepartments,
  getAllDepartmentsWithOfficers,
  transitionClearanceRequest,
  queueClearanceNotification,
  getOfficersForDepartment,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/clearance
 * Admin clearance dashboard: list requests with filters
 * Query: status?, limit?, offset?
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

    const status = req.query.status as string | undefined;
    const department = req.query.department as string | undefined;
    const q = req.query.q as string | undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    const { requests, total } = await getClearanceRequestsForAdmin(db, {
      status: status as any,
      department,
      q,
      limit,
      offset,
    });

    const stats = await getClearanceStats(db);

    sendJson(res, 200, {
      ok: true,
      requests,
      total,
      limit,
      offset,
      stats,
    });
  } catch {
    internalError(res, req);
  }
}