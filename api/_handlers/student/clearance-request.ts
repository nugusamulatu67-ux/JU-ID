import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getStudentProfile } from "../../_lib/student.js";
import {
  createClearanceRequest,
  getActiveClearanceForStudent,
  getClearanceRequestWithApprovals,
  transitionClearanceRequest,
  queueClearanceNotification,
  getRequiredDepartments,
  createApprovalRecordsForRequest,
  type ClearanceStatus,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/student/clearance/request
 * Create a new clearance request (draft)
 * Body: { departureDate, returnDate?, reason? }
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

    // Check for existing active request
    const existing = await getActiveClearanceForStudent(db, sid);
    if (existing) {
      badRequest(res, "You already have an active clearance request. Please wait for it to complete or be rejected.");
      return;
    }

    const { departureDate, returnDate, reason } = req.body || {};
    if (!departureDate) {
      badRequest(res, "Departure date is required.");
      return;
    }

    // Validate date format (YYYY-MM-DD)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate)) {
      badRequest(res, "Invalid departure date format. Use YYYY-MM-DD.");
      return;
    }
    if (returnDate && !/^\d{4}-\d{2}-\d{2}$/.test(returnDate)) {
      badRequest(res, "Invalid return date format. Use YYYY-MM-DD.");
      return;
    }

    const profile = await getStudentProfile(db, sid);
    if (!profile) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Student profile not found." } });
      return;
    }

    const request = await createClearanceRequest(db, {
      studentRef: sid,
      departureDate,
      returnDate: returnDate || null,
      reason: reason || null,
    });

    sendJson(res, 201, { ok: true, request });
  } catch {
    internalError(res, req);
  }
}