import type { VercelRequest, VercelResponse } from "@vercel/node";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { clearSessionCookie, destroySession } from "../../_lib/session.js";

/**
 * POST /api/auth/logout
 * Deletes the server-side session row (immediate revocation) and clears the
 * cookie. Idempotent: succeeds even if there was no session.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    await destroySession(req);
    clearSessionCookie(res);
    sendJson(res, 200, { ok: true });
  } catch {
    internalError(res, req);
  }
}
