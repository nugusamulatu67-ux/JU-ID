import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getLatestIdentityVerification, getPendingIdentityVerification } from "../../_lib/identity.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/identity/status (student session required)
 * Latest verification + any pending (OTP-passed, awaiting liveness) row,
 * so the verify page can resume mid-flow after a refresh.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();
    const [latest, pending] = await Promise.all([
      getLatestIdentityVerification(db, actor.id),
      getPendingIdentityVerification(db, actor.id),
    ]);
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    sendJson(res, 200, {
      ok: true,
      latest,
      pending,
      // A 'verified' row only counts while inside its validity window.
      isVerified: Boolean(latest && latest.status === "verified" && latest.expiresAt && latest.expiresAt > nowIso),
    });
  } catch {
    internalError(res, req);
  }
}
