import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAuth } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { registerLaptop } from "../../_lib/laptop.js";
import { getStudentByStudentId } from "../../_lib/laptop.js";
import { badRequest, internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * POST /api/admin/laptop-registration (admin or security_officer session required)
 * Gate security / administrator registers a laptop on behalf of a student.
 * Body: { studentId, serialNumber, brand, model, description? }
 * Laptop is approved immediately upon registration; only an administrator can
 * later deactivate it.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireAuth(req, res);
    if (!actor) return;
    if (actor.actorType !== "admin" && actor.actorType !== "security_officer") {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "This action requires an administrator or security officer account." } });
      return;
    }
    const db = getDb();

    const body = (req as VercelRequest & { body?: unknown }).body as Record<string, unknown> | undefined;
    const studentId = String(body?.studentId || "").trim();
    const serialNumber = String(body?.serialNumber || "").trim();
    const brand = String(body?.brand || "").trim();
    const model = String(body?.model || "").trim();
    const description = body?.description ? String(body.description).trim() || null : null;

    if (!studentId || !serialNumber || !brand || !model) {
      badRequest(res, "studentId, serialNumber, brand and model are required.");
      return;
    }

    const student = await getStudentByStudentId(db, studentId);
    if (!student) {
      sendJson(res, 404, { ok: false, error: { code: "STUDENT_NOT_FOUND", message: "No student with that student ID." } });
      return;
    }

    const record = await registerLaptop(db, { studentRef: student.id, serialNumber, brand, model, description, registeredBy: actor.id });
    sendJson(res, 201, { ok: true, laptop: { ...record, status: "approved", student: { studentId: student.studentId, fullName: student.fullName, department: student.department } } });
  } catch {
    internalError(res, req);
  }
}
