import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDb } from "../../_lib/db.js";
import { getEnv } from "../../_lib/env.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../_lib/http.js";
import { processPendingNotifications } from "../../_lib/notifications.js";
import { getActor } from "../../_lib/session.js";

/**
 * Notification delivery trigger (Phase 9).
 * - GET  /api/notifications/process — Vercel Cron (every 15 min, see
 *   vercel.json). Authorized by `Authorization: Bearer <CRON_SECRET>`.
 *   In non-production without CRON_SECRET set it is open for local dev.
 * - POST /api/notifications/process — admin session OR cron secret
 *   (the admin dashboard's "Process pending now" button uses the session).
 * Body (POST): { limit? } clamped to 1..100, default 20.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET" && req.method !== "POST") {
      methodNotAllowed(res, ["GET", "POST"]);
      return;
    }
    const env = getEnv();
    const authz = String(req.headers.authorization || "");
    const hasCronSecret = Boolean(env.cronSecret) && authz === `Bearer ${env.cronSecret}`;

    let authorized = hasCronSecret;
    if (!authorized && req.method === "POST") {
      const actor = await getActor(req);
      authorized = Boolean(actor && actor.actorType === "admin");
    }
    if (!authorized && !env.cronSecret && env.nodeEnv !== "production" && req.method === "GET") {
      authorized = true; // local-dev convenience only; production requires the secret
    }
    if (!authorized) {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "This endpoint requires the cron secret or an admin session." } });
      return;
    }

    let limit = 20;
    if (req.method === "POST") {
      try {
        const body = readJsonBody<{ limit?: unknown }>(req);
        const n = Number(body?.limit);
        if (Number.isFinite(n) && n > 0) limit = Math.min(100, Math.floor(n));
      } catch {
        sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
        return;
      }
    }

    const summary = await processPendingNotifications(getDb(), { limit });
    sendJson(res, 200, { ok: true, ...summary });
  } catch {
    internalError(res, req);
  }
}
