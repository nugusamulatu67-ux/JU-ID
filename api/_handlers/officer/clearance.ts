import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireClearanceOfficer } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  approveClearance,
  getPendingApprovalsForOfficer,
  type ApproveClearanceInput,
} from "../../_lib/clearance.js";
import { badRequest, internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * Clearance officer portal — separate from the administrator dashboard.
 *
 * GET /api/officer/clearance/pending
 *   All pending approvals grouped by department. The officer page renders one
 *   section (one set of Approve / Reject buttons) per office.
 * POST /api/officer/clearance/approve
 *   Body: { clearanceRequestId, departmentRef, decision: 'approve'|'reject', remarks? }
 *   When every required office approves, the clearance becomes fully approved
 *   and receives its scannable QR code.
 *
 * Only clearance_officer sessions may reach these routes; administrators and
 * students are rejected server-side, and the officer page is a separate URL
 * that never links into /admin.html.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireClearanceOfficer(req, res);
    if (!actor) return;
    const db = getDb();

    if (req.method === "GET") {
      const groups = await getPendingApprovalsForOfficer(db);
      sendJson(res, 200, { ok: true, groups });
      return;
    }

    if (req.method !== "POST") {
      methodNotAllowed(res, ["GET", "POST"]);
      return;
    }

    const body = (req as VercelRequest & { body?: unknown }).body as Record<string, unknown> | undefined;
    const clearanceRequestId = Number(body?.clearanceRequestId || 0);
    const departmentRef = Number(body?.departmentRef || 0);
    const decision = body?.decision === "approve" || body?.decision === "reject" ? body.decision : null;
    const remarks = body?.remarks ? String(body.remarks).trim() || null : null;

    if (!clearanceRequestId || !departmentRef || !decision) {
      badRequest(res, "clearanceRequestId, departmentRef and decision (approve/reject) are required.");
      return;
    }

    const input: ApproveClearanceInput = {
      clearanceRequestId,
      departmentRef,
      officerRef: actor.id,
      decision,
      remarks,
    };

    const result = await approveClearance(db, input);
    if (!result.ok) {
      const code = result.errorCode === "NOT_FOUND" ? 404 : 409;
      sendJson(res, code, { ok: false, error: { code: result.errorCode, message: result.message } });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      decision: result.decision,
      fullyApproved: result.fullyApproved,
      clearance: result.request,
    });
  } catch {
    internalError(res, req);
  }
}
