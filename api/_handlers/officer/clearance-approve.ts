import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getDepartmentForOfficer,
  getClearanceRequestWithApprovals,
  updateApproval,
  recalculateClearanceStatus,
  queueClearanceNotification,
  queueOfficerNotification,
  type ApprovalStatus,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/officer/clearance/approve
 * Approve or reject a clearance request for the officer's department
 * Body: { requestId, status: 'approved'|'rejected'|'requires_info', remarks? }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();

    const { requestId, status, remarks } = req.body || {};
    if (!requestId || !status) {
      badRequest(res, "Request ID and status are required.");
      return;
    }
    const validStatuses: ApprovalStatus[] = ["approved", "rejected", "requires_info"];
    if (!validStatuses.includes(status)) {
      badRequest(res, "Invalid status. Must be 'approved', 'rejected', or 'requires_info'.");
      return;
    }

    // Verify officer has permission for this department
    const department = await getDepartmentForOfficer(db, actor.id);
    if (!department) {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "You are not assigned to any clearance department." } });
      return;
    }

    const request = await getClearanceRequestWithApprovals(db, requestId);
    if (!request) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Clearance request not found." } });
      return;
    }

    // Check if this department has an approval record for this request
    const approval = request.approvals.find((a) => a.departmentRef === department.id);
    if (!approval) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "No approval record for your department on this request." } });
      return;
    }
    if (approval.status !== "pending") {
      badRequest(res, `This request has already been ${approval.status} by your department.`);
      return;
    }

    // Update approval
    const updatedApproval = await updateApproval(db, requestId, department.id, {
      officerRef: actor.id,
      status,
      remarks: remarks || null,
    });

    // Recalculate overall clearance status
    const newOverallStatus = await recalculateClearanceStatus(
      db,
      requestId,
      "officer",
      actor.id,
      `${department.displayName} ${status}`
    );

    // Notify student
    const statusMessages: Record<ApprovalStatus, string> = {
      approved: "approved",
      rejected: "rejected",
      requires_info: "requested additional information for",
      pending: "pending",
    };
    await queueClearanceNotification(db, {
      studentRef: request.studentRef,
      type: status === "rejected" ? "clearance_dept_rejected" : status === "approved" ? "clearance_dept_approved" : "clearance_requires_info",
      title: `Clearance ${statusMessages[status as ApprovalStatus]} by ${department.displayName}`,
      body: `Your clearance request ${request.trackingNumber} has been ${statusMessages[status as ApprovalStatus]} by the ${department.displayName}.${remarks ? ` Remarks: ${remarks}` : ""}`,
      relatedRequestRef: requestId,
    });

    // If fully approved, notify all departments and student
    if (newOverallStatus === "fully_approved") {
      await queueClearanceNotification(db, {
        studentRef: request.studentRef,
        type: "clearance_fully_approved",
        title: "Clearance fully approved - ready for departure",
        body: `All required departments have approved your clearance request ${request.trackingNumber}. Your digital clearance is now ready.`,
        relatedRequestRef: requestId,
      });

      // Notify security department
      const securityDept = request.approvals.find((a) => a.departmentName === "security");
      if (securityDept) {
        const securityOfficers = await getOfficersForDepartment(db, securityDept.departmentRef);
        for (const officer of securityOfficers) {
          await queueOfficerNotification(db, {
            adminRef: officer.adminRef,
            type: "clearance_fully_approved",
            title: "Clearance ready for gate verification",
            body: `Clearance ${request.trackingNumber} for ${request.student?.fullName} is fully approved. Student may present QR code at gate.`,
            relatedRequestRef: requestId,
          });
        }
      }
    }

    // If rejected, notify student and other officers
    if (status === "rejected") {
      // Notify other department officers that this request is now rejected
      for (const appr of request.approvals) {
        if (appr.departmentRef !== department.id && appr.status === "pending") {
          const officers = await getOfficersForDepartment(db, appr.departmentRef);
          for (const officer of officers) {
            await queueOfficerNotification(db, {
              adminRef: officer.adminRef,
              type: "clearance_dept_rejected",
              title: "Clearance request rejected by another department",
              body: `Clearance ${request.trackingNumber} was rejected by ${department.displayName}. No further action needed.`,
              relatedRequestRef: requestId,
            });
          }
        }
      }
    }

    const updated = await getClearanceRequestWithApprovals(db, requestId);
    sendJson(res, 200, { ok: true, request: updated, approval: updatedApproval });
  } catch {
    internalError(res, req);
  }
}

async function getOfficersForDepartment(
  db: ReturnType<typeof getDb>,
  departmentId: number
): Promise<{ adminRef: number; adminName: string }[]> {
  const r = await db.execute({
    sql: `SELECT o.admin_ref, a.full_name as admin_name
          FROM department_officers o
          JOIN administrators a ON a.id = o.admin_ref
          WHERE o.department_ref = ? AND o.status = 'active' AND a.status = 'active'`,
    args: [departmentId],
  });
  return r.rows.map((row) => ({
    adminRef: Number(row.admin_ref),
    adminName: String(row.admin_name),
  }));
}