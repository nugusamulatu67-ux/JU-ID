import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getStudentProfile } from "../../_lib/student.js";
import {
  createClearanceRequest,
  getClearanceRequest,
  getActiveClearanceForStudent,
  getStudentClearanceHistory,
  getClearanceRequestWithApprovals,
  transitionClearanceRequest,
  queueClearanceNotification,
  getRequiredDepartments,
  type ClearanceStatus,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/student/clearance
 * Get student's clearance dashboard: active request, history, required departments
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();
    const sid = actor.id;

    const [activeRequest, history, departments] = await Promise.all([
      getActiveClearanceForStudent(db, sid),
      getStudentClearanceHistory(db, sid, 10, 0),
      getRequiredDepartments(db),
    ]);

    sendJson(res, 200, {
      ok: true,
      activeRequest,
      history,
      requiredDepartments: departments.map((d) => ({
        name: d.name,
        displayName: d.displayName,
        description: d.description,
      })),
    });
  } catch {
    internalError(res, req);
  }
}