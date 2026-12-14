import type { VercelRequest, VercelResponse } from "@vercel/node";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { getActor } from "../../_lib/session.js";

/**
 * GET /api/auth/me
 * Returns the currently authenticated actor (student or admin) from the
 * HttpOnly session cookie, or 401. Used by frontend pages to guard
 * dashboards — the real enforcement is backend requireStudent/requireAdmin.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await getActor(req);
    if (!actor) {
      sendJson(res, 401, { ok: false, error: { code: "UNAUTHENTICATED", message: "Not signed in." } });
      return;
    }
    sendJson(res, 200, { ok: true, actor });
  } catch {
    internalError(res, req);
  }
}
