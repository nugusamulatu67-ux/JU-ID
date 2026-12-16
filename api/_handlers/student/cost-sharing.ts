import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getStudentProfile } from "../../_lib/student.js";
import {
  getActiveFormForStudent,
  getStudentCostSharingHistory,
  createCostSharingForm,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/cost-sharing
 * Student cost sharing dashboard: active form, history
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

    const [activeForm, history] = await Promise.all([
      getActiveFormForStudent(db, sid),
      getStudentCostSharingHistory(db, sid, 10, 0),
    ]);

    sendJson(res, 200, {
      ok: true,
      activeForm,
      history,
    });
  } catch {
    internalError(res, req);
  }
}