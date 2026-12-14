import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../../_lib/http.js";
import { getStudentProfile } from "../../../_lib/student.js";

/**
 * PATCH /api/admin/students/:id  { status: "active"|"suspended"|"inactive" }
 * Admin account management. Suspended/inactive students cannot log in
 * (enforced in authenticate()), and Phase 9 session hardening revokes any
 * existing session on next use (getActor deletes it when status != active).
 */
const ALLOWED = ["active", "suspended", "inactive"];

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "PATCH") {
      methodNotAllowed(res, ["PATCH"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;

    const id = Number((req.query?.id as string | undefined) || "");
    if (!Number.isInteger(id) || id <= 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "A numeric student id is required." } });
      return;
    }
    let body: { status?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    const status = typeof body?.status === "string" ? body.status : "";
    if (!ALLOWED.includes(status)) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: `status must be one of: ${ALLOWED.join(", ")}.` } });
      return;
    }

    const db = getDb();
    const updated = await db.execute({
      sql: "UPDATE students SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? RETURNING id",
      args: [status, id],
    });
    if (updated.rows.length === 0) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Student not found." } });
      return;
    }
    const profile = await getStudentProfile(db, id);
    sendJson(res, 200, { ok: true, profile });
  } catch {
    internalError(res, req);
  }
}
