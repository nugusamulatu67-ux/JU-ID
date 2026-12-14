import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getPendingIdentityVerification } from "../../_lib/identity.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../_lib/http.js";
import { isoSeconds } from "../../_lib/session.js";

/** How long a completed verification stays valid for replacement requests. */
export const IDENTITY_VALIDITY_HOURS = 24;

/**
 * POST /api/identity/complete-liveness  { faceDetected, blinks, simulated? }
 * (student session required)
 *
 * SIMULATED LIVENESS (demonstration only): the browser reports whether a face
 * was detected and how many blink actions were observed (or confirmed in the
 * labelled simulated fallback). The backend records that evidence and marks
 * the pending verification 'verified' for 24 hours. This does NOT establish
 * the student's real identity and does not prevent spoofing — see verify.html.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;

    let body: { faceDetected?: unknown; blinks?: unknown; simulated?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }

    const faceDetected = body?.faceDetected === true;
    const blinks = typeof body?.blinks === "number" ? body.blinks : NaN;
    const simulated = body?.simulated === true;
    if (!faceDetected || !Number.isInteger(blinks) || blinks < 1 || blinks > 10) {
      sendJson(res, 400, {
        ok: false,
        error: { code: "VALIDATION_ERROR", message: "Complete the liveness action first (face detected with at least one blink/confirmation)." },
      });
      return;
    }

    const db = getDb();
    const pending = await getPendingIdentityVerification(db, actor.id);
    if (!pending) {
      sendJson(res, 400, { ok: false, error: { code: "NO_PENDING_VERIFICATION", message: "No pending verification. Verify a code first." } });
      return;
    }

    const now = new Date();
    const verifiedAt = isoSeconds(now);
    const expiresAt = isoSeconds(new Date(now.getTime() + IDENTITY_VALIDITY_HOURS * 60 * 60 * 1000));
    await db.execute({
      sql: `UPDATE identity_verifications
            SET status = 'verified', liveness_passed = 1, verified_at = ?, expires_at = ?
            WHERE id = ? AND status = 'pending'`,
      args: [verifiedAt, expiresAt, pending.id],
    });
    await db.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, status)
            VALUES (?, 'email', 'identity_verified', 'Identity verified',
                    ?, 'pending')`,
      args: [actor.id, simulated ? "Identity verification completed (simulated liveness demo)." : "Identity verification completed."],
    });

    sendJson(res, 200, {
      ok: true,
      verification: { id: pending.id, status: "verified", verifiedAt, expiresAt, simulated },
    });
  } catch {
    internalError(res, req);
  }
}
