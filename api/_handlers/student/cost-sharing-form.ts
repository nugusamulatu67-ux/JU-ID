import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getStudentProfile } from "../../_lib/student.js";
import {
  createCostSharingForm,
  getActiveFormForStudent,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/student/cost-sharing/form
 * Create a new cost sharing form (draft) with auto-populated Section A
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();
    const sid = actor.id;

    // Check for existing active form
    const existing = await getActiveFormForStudent(db, sid);
    if (existing) {
      badRequest(res, "You already have an active cost sharing form. Please complete or wait for review.");
      return;
    }

    const profile = await getStudentProfile(db, sid);
    if (!profile) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Student profile not found." } });
      return;
    }

    const form = await createCostSharingForm(db, {
      studentRef: sid,
      fullName: profile.fullName,
      studentId: profile.studentId,
      department: profile.department,
      academicYear: profile.academicYear,
      universityEmail: profile.email,
    });

    sendJson(res, 201, { ok: true, form });
  } catch {
    internalError(res, req);
  }
}