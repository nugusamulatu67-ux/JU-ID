import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { deactivateLaptop } from "../../../../_lib/laptop.js";
import { internalError, methodNotAllowed, sendJson } from "../../../../_lib/http.js";

/**
 * POST /api/admin/laptop-registrations/:id/deactivate (admin session required)
 * Deactivate a pending or approved laptop registration.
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

    const laptopId = Number((req.query?.id as string | undefined) || "0");
    if (!laptopId) {
      sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message: "Missing laptop id." } });
      return;
    }

    const result = await deactivateLaptop(db, laptopId, actor.id);
    if (!result.ok) {
      const code = result.errorCode === "NOT_FOUND" ? 404 : 400;
      sendJson(res, code, { ok: false, error: { code: result.errorCode, message: result.errorCode === "NOT_FOUND" ? "Laptop registration not found." : "Only pending or approved registrations can be deactivated." } });
      return;
    }
    sendJson(res, 200, { ok: true, laptop: result.record });
  } catch {
    internalError(res, req);
  }
}
