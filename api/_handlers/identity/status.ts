import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getLatestIdentityVerification, getPendingIdentityVerification } from "../../_lib/identity.js";
import { getValidIdentityVerification } from "../../_lib/requests.js";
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
    const [latest, pending, valid] = await Promise.all([
      getLatestIdentityVerification(db, actor.id),
      getPendingIdentityVerification(db, actor.id),
      getValidIdentityVerification(db, actor.id),
    ]);
    sendJson(res, 200, {
      ok: true,
      latest,
      pending,
      // True only for a verified, unexpired verification that no
      // replacement request has consumed yet (one verification = one request).
      isVerified: Boolean(valid),
    });
  } catch {
    internalError(res, req);
  }
}
