import type { VercelRequest, VercelResponse } from "@vercel/node";
import { authenticate, isValidEmail } from "../../_lib/auth.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../_lib/http.js";
import { createSession, getActor, setSessionCookie } from "../../_lib/session.js";

/**
 * POST /api/auth/login  { email, password, role? }
 * One general sign-in: when `role` is omitted the account type is identified
 * from the credentials (student table first, then administrators). An
 * explicit role ("student"|"admin") is still accepted for API compatibility
 * and restricts the lookup to that table. On success sets an HttpOnly
 * session cookie and returns the public actor profile (with actorType, so
 * the UI can route students/admins to their dashboards).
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

    if (role !== undefined && role !== "student" && role !== "admin" && role !== "security_officer") {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "role must be 'student', 'admin', or 'security_officer' when provided." } });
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

    // Identify the account type from the credentials when no role is given:
    // students first, then administrators (including security officers).
    let actorType: "student" | "admin" | "security_officer";
    let result: Awaited<ReturnType<typeof authenticate>>;
    if (role === "student" || role === "admin" || role === "security_officer") {
      actorType = role;
      result = await authenticate(req, role, email, password);
    } else {
      const asStudent = await authenticate(req, "student", email, password);
      if (asStudent.ok || asStudent.reason === "inactive") {
        actorType = "student";
        result = asStudent;
      } else {
        const asAdmin = await authenticate(req, "admin", email, password);
        const asSecOfficer = await authenticate(req, "security_officer", email, password);
        if (asAdmin.ok) {
          actorType = "admin";
          result = asAdmin;
        } else if (asSecOfficer.ok) {
          actorType = "security_officer";
          result = asSecOfficer;
        } else {
          // Both failed; surface the more informative failure (inactive > locked_out > invalid_credentials)
          const rank = (r: { reason: string }) => r.reason === "inactive" ? 3 : r.reason === "locked_out" ? 2 : 1;
          result = rank(asAdmin) >= rank(asSecOfficer) ? asAdmin : asSecOfficer;
          actorType = result === asAdmin ? "admin" : "security_officer";
        }
      }
    }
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

    const token = await createSession(actorType, result.actorId);
    setSessionCookie(res, token);

    // Re-read the actor through the normal session path for the response body.
    const actor = await getActor({ ...req, headers: { ...req.headers, cookie: `ju_session=${token}` } } as VercelRequest);
    sendJson(res, 200, { ok: true, actor });
  } catch {
    internalError(res, req);
  }
}
