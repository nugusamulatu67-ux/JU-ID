import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getClearanceRequestWithApprovals,
  transitionClearanceRequest,
  createApprovalRecordsForRequest,
  queueClearanceNotification,
  getOfficersForDepartment,
  getRequiredDepartments,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/student/clearance/request/[id]/submit
 * Submit a draft clearance request for department review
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
    if (request.studentRef !== sid) {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "Not your clearance request." } });
      return;
    }
    if (request.status !== "draft") {
      badRequest(res, `Cannot submit request with status '${request.status}'.`);
      return;
    }

    // Transition to submitted
    const result = await transitionClearanceRequest(db, id, "submitted", "student", sid, "Student submitted clearance request");
    if (!result.ok) {
      badRequest(res, result.message || "Failed to submit request.");
      return;
    }

    // Create approval records for each required department
    await createApprovalRecordsForRequest(db, id);

    // Notify department officers
    const departments = await getRequiredDepartments(db);
    for (const dept of departments) {
      const officers = await getOfficersForDepartment(db, dept.id);
      for (const officer of officers) {
        await queueOfficerNotification(db, {
          adminRef: officer.adminRef,
          type: "clearance_submitted",
          title: "New clearance request pending review",
          body: `Student ${request.student?.fullName || request.studentRef} (${request.trackingNumber}) has submitted a clearance request for ${dept.displayName}. Departure: ${request.departureDate}. Please review.`,
          relatedRequestRef: id,
        });
      }
    }

    // Notify student
    await queueClearanceNotification(db, {
      studentRef: sid,
      type: "clearance_submitted",
      title: "Clearance request submitted",
      body: `Your clearance request ${request.trackingNumber} has been submitted and is now under review by required departments.`,
      relatedRequestRef: id,
    });

    const updated = await getClearanceRequestWithApprovals(db, id);
    sendJson(res, 200, { ok: true, request: updated });
  } catch {
    internalError(res, req);
  }
}

async function queueOfficerNotification(
  db: ReturnType<typeof getDb>,
  input: { adminRef: number; type: string; title: string; body: string; relatedRequestRef: number }
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO notifications (admin_ref, channel, type, title, body, related_request_ref, status)
          VALUES (?, 'email', ?, ?, ?, ?, 'pending')`,
    args: [input.adminRef, input.type, input.title, input.body, input.relatedRequestRef],
  });
}