import type { VercelRequest, VercelResponse } from "@vercel/node";
import QRCode from "qrcode";
import { requireStudent } from "../../_lib/auth.js";
import type { StudentActor } from "../../_lib/session.js";
import { getDb } from "../../_lib/db.js";
import {
  clearanceQrPayload,
  createClearanceRequest,
  getLatestClearance,
  type CreateClearanceInput,
} from "../../_lib/clearance.js";
import { badRequest, internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/clearance  — the student's latest exit clearance (status +
 * per-office approvals). Student session required.
 * POST /api/student/clearance  — submit a new exit clearance.
 *   Body: { reason, departureDate, returnDate? }
 *   Name, student ID, department and year are taken from the student profile.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();
    const a = actor as StudentActor;

    if (req.method === "GET") {
      const clearance = await getLatestClearance(db, a.id);
      let qrPayload: string | null = null;
      let qrDataUrl: string | null = null;
      if (clearance && clearance.status === "fully_approved" && clearance.qrPublicId) {
        qrPayload = clearanceQrPayload(clearance.qrPublicId);
        qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 2, width: 512, errorCorrectionLevel: "M" });
      }
      sendJson(res, 200, { ok: true, clearance, qrPayload, qrDataUrl });
      return;
    }

    if (req.method !== "POST") {
      methodNotAllowed(res, ["GET", "POST"]);
      return;
    }

    const body = (req as VercelRequest & { body?: unknown }).body as Record<string, unknown> | undefined;
    const reason = String(body?.reason || "").trim();
    const departureDate = String(body?.departureDate || "").trim();
    const returnDate = body?.returnDate ? String(body.returnDate).trim() || null : null;

    if (!reason || reason.length < 3 || reason.length > 500) {
      badRequest(res, "Reason for leaving is required (3–500 characters).");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate)) {
      badRequest(res, "Enter a valid departure date (YYYY-MM-DD).");
      return;
    }
    if (returnDate && !/^\d{4}-\d{2}-\d{2}$/.test(returnDate)) {
      badRequest(res, "Enter a valid return date (YYYY-MM-DD).");
      return;
    }
    if (returnDate && returnDate < departureDate) {
      badRequest(res, "Expected return date cannot be before the departure date.");
      return;
    }

    const input: CreateClearanceInput = {
      studentRef: a.id,
      fullName: a.fullName,
      studentId: a.studentId,
      department: a.department,
      academicYear: a.academicYear,
      reason,
      departureDate,
      returnDate,
    };

    const result = await createClearanceRequest(db, input);
    if (!result.ok) {
      const code = result.errorCode === "DUPLICATE_ACTIVE_CLEARANCE" ? 409 : 400;
      sendJson(res, code, { ok: false, error: { code: result.errorCode, message: result.message } });
      return;
    }
    sendJson(res, 201, { ok: true, clearance: result.request });
  } catch {
    internalError(res, req);
  }
}
