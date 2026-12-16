import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getActiveClearanceDepartments,
  getAllDepartmentsWithOfficers,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/clearance/departments
 * Get all clearance departments with officers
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

    const departments = await getAllDepartmentsWithOfficers(db);

    sendJson(res, 200, { ok: true, departments });
  } catch {
    internalError(res, req);
  }
}