import type { VercelRequest, VercelResponse } from "@vercel/node";
import { authenticate, isValidEmail } from "../../_lib/auth.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../_lib/http.js";
import { createSession, getActor, setSessionCookie } from "../../_lib/session.js";

/**
 * POST /api/auth/login  { role: "student"|"admin", email, password }
 * Student and admin portals are separate: credentials are only accepted
 * against the table matching `role`. On success sets an HttpOnly session
 * cookie and returns the public actor profile (never the password hash).
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }

    let body: { role?: unknown; email?: unknown; password?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }

    const role = body.role;
    const email = typeof body.email === "string" ? body.email : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (role !== "student" && role !== "admin") {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "role must be 'student' or 'admin'." } });
      return;
    }
    if (!isValidEmail(email.trim())) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Enter a valid email address." } });
      return;
    }
    if (!password || password.length > 128) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Enter your password." } });
      return;
    }

    const result = await authenticate(req, role, email, password);
    if (!result.ok) {
      if (result.reason === "locked_out") {
        sendJson(res, 429, { ok: false, error: { code: "TOO_MANY_ATTEMPTS", message: "Too many failed attempts. Try again in a few minutes." } });
      } else if (result.reason === "inactive") {
        sendJson(res, 403, { ok: false, error: { code: "ACCOUNT_INACTIVE", message: "This account is not active. Contact the administrator." } });
      } else {
        sendJson(res, 401, { ok: false, error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." } });
      }
      return;
    }

    const token = await createSession(role, result.actorId);
    setSessionCookie(res, token);

    // Re-read the actor through the normal session path for the response body.
    const actor = await getActor({ ...req, headers: { ...req.headers, cookie: `ju_session=${token}` } } as VercelRequest);
    sendJson(res, 200, { ok: true, actor });
  } catch {
    internalError(res, req);
  }
}
