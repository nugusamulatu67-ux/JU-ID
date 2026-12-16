import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getClearanceRequestWithApprovals,
  recordGateVerification,
  getGateVerificationsForRequest,
  type GateResult,
  type ClearanceStatus,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";
import { createHash } from "node:crypto";

/**
 * POST /api/security/clearance/verify
 * Verify a clearance QR code at the gate
 * Body: { trackingNumber, gateLocation?, notes? }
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

    const { trackingNumber, gateLocation, notes } = req.body || {};
    if (!trackingNumber) {
      badRequest(res, "Tracking number is required.");
      return;
    }

    // Find clearance request by tracking number
    const r = await db.execute({
      sql: `SELECT id FROM clearance_requests WHERE tracking_number = ?`,
      args: [trackingNumber],
    });
    if (r.rows.length === 0) {
      // Record invalid verification attempt
      const ipHash = hashIp(req);
      await recordGateVerification(db, {
        clearanceRequestRef: 0,
        securityOfficerRef: actor.id,
        gateLocation: gateLocation || null,
        verificationResult: "invalid",
        notes: notes || "Invalid tracking number",
        ipHash,
        userAgent: req.headers["user-agent"] || null,
      });

      sendJson(res, 404, {
        ok: true,
        verification: {
          result: "INVALID CLEARANCE",
          authorized: false,
          message: "No clearance found with this tracking number.",
        },
      });
      return;
    }

    const requestId = Number(r.rows[0].id);
    const request = await getClearanceRequestWithApprovals(db, requestId);
    if (!request) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Clearance request not found." } });
      return;
    }

    // Determine verification result
    let result: GateResult;
    let authorized = false;
    let message = "";

    if (request.status !== "fully_approved") {
      result = "not_approved";
      message = `Clearance not fully approved. Current status: ${request.status}.`;
    } else if (request.expiresAt && new Date(request.expiresAt) < new Date()) {
      result = "expired";
      message = "Clearance has expired.";
    } else {
      // Check if already used (based on single-use policy)
      const existingVerifications = await getGateVerificationsForRequest(db, requestId);
      const hasValidDeparture = existingVerifications.some((v) => v.verificationResult === "authorized");

      // Check if single-use clearance policy
      const settings = await getClearanceSettings(db);
      if (settings.singleUseClearance && hasValidDeparture) {
        result = "already_used";
        message = "This clearance has already been used for departure.";
      } else {
        result = "authorized";
        authorized = true;
        message = "AUTHORIZED TO DEPART";
      }
    }

    // Record the verification
    const ipHash = hashIp(req);
    const verification = await recordGateVerification(db, {
      clearanceRequestRef: requestId,
      securityOfficerRef: actor.id,
      gateLocation: gateLocation || null,
      verificationResult: result,
      notes: notes || null,
      ipHash,
      userAgent: req.headers["user-agent"] || null,
    });

    // If authorized and single-use, update clearance status to 'used'
    if (authorized) {
      const settings = await getClearanceSettings(db);
      if (settings.singleUseClearance) {
        await db.execute({
          sql: `UPDATE clearance_requests SET status = 'used', updated_at = ? WHERE id = ?`,
          args: [new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), requestId],
        });

        // Record status history
        await db.execute({
          sql: `INSERT INTO clearance_status_history (clearance_request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
                VALUES (?, 'fully_approved', 'used', 'officer', ?, 'Departure recorded at gate', ?)`,
          args: [requestId, actor.id, new Date().toISOString().replace(/\.\d{3}Z$/, "Z")],
        });
      }
    }

    // Build response with student info for display
    const studentInfo = request.student
      ? {
          fullName: request.student.fullName,
          studentId: request.student.studentId,
          department: request.student.department,
          academicYear: request.student.academicYear,
          profilePhotoUrl: request.student.profilePhotoUrl,
        }
      : null;

    sendJson(res, 200, {
      ok: true,
      verification: {
        result: result.toUpperCase().replace(/_/g, " "),
        authorized,
        message,
        trackingNumber: request.trackingNumber,
        departureDate: request.departureDate,
        returnDate: request.returnDate,
        student: studentInfo,
        approvalSummary: request.approvals.map((a) => ({
          department: a.departmentDisplayName,
          status: a.status,
          officer: a.officerName,
          reviewedAt: a.reviewedAt,
        })),
        gateVerification: {
          officer: actor.fullName,
          gate: gateLocation,
          timestamp: verification.departureRecordedAt,
        },
      },
    });
  } catch {
    internalError(res, req);
  }
}

async function getClearanceSettings(db: ReturnType<typeof getDb>) {
  const r = await db.execute({ sql: "SELECT * FROM clearance_settings WHERE id = 1" });
  if (r.rows.length === 0) {
    return { singleUseClearance: true };
  }
  const row = r.rows[0];
  return { singleUseClearance: Number(row.single_use_clearance) === 1 };
}

function hashIp(req: VercelRequest): string | null {
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "local";
  return createHash("sha256").update(ip).digest("hex");
}