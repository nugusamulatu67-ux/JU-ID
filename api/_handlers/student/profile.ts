import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../_lib/http.js";
import { getStudentProfile } from "../../_lib/student.js";

/**
 * GET   /api/student/profile — full signed-in student profile.
 * PATCH /api/student/profile — update allow-listed fields only:
 *   { fullName?, profilePhotoUrl? }
 * Registrar-controlled fields (studentId, email, department, academicYear,
 * status) are never accepted here. profilePhotoUrl must be an https URL
 * (or null/"" to clear).
 */

function badRequest(res: VercelResponse, message: string): void {
  sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message } });
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();

    if (req.method === "GET") {
      const profile = await getStudentProfile(db, actor.id);
      if (!profile) {
        sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Student profile not found." } });
        return;
      }
      sendJson(res, 200, { ok: true, profile });
      return;
    }

    if (req.method === "PATCH") {
      let body: { fullName?: unknown; profilePhotoUrl?: unknown };
      try {
        body = readJsonBody(req);
      } catch {
        sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
        return;
      }
      if (body == null || typeof body !== "object") {
        badRequest(res, "Send a JSON object with fullName and/or profilePhotoUrl.");
        return;
      }

      const sets: string[] = [];
      const args: Array<string | number> = [];
      let touched = false;

      if ("fullName" in body) {
        const name = typeof body.fullName === "string" ? body.fullName.trim() : "";
        if (name.length < 2 || name.length > 100) {
          badRequest(res, "fullName must be between 2 and 100 characters.");
          return;
        }
        sets.push("full_name = ?");
        args.push(name);
        touched = true;
      }

      if ("profilePhotoUrl" in body) {
        const url = body.profilePhotoUrl;
        if (url === null || url === "") {
          sets.push("profile_photo_url = NULL");
        } else if (typeof url === "string" && /^https:\/\/[^\s"'<>]+$/.test(url) && url.length <= 2048) {
          sets.push("profile_photo_url = ?");
          args.push(url);
        } else {
          badRequest(res, "profilePhotoUrl must be a valid https URL (or empty to clear).");
          return;
        }
        touched = true;
      }

      if (!touched) {
        badRequest(res, "Nothing to update: send fullName and/or profilePhotoUrl.");
        return;
      }

      sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')");
      args.push(actor.id);
      await db.execute({ sql: `UPDATE students SET ${sets.join(", ")} WHERE id = ?`, args });

      const profile = await getStudentProfile(db, actor.id);
      sendJson(res, 200, { ok: true, profile });
      return;
    }

    methodNotAllowed(res, ["GET", "PATCH"]);
  } catch {
    internalError(res, req);
  }
}
