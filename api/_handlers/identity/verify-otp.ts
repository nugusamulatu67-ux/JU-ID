import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../_lib/http.js";
import { otpMatches } from "../../_lib/otp.js";
import { isoSeconds } from "../../_lib/session.js";

/**
 * POST /api/identity/verify-otp  { code: "123456" } (student session required)
 * Validates format, expiry, and attempt limits; consumes the code on success
 * or exhaustion (single-use), then opens a pending identity verification
 * awaiting the liveness step.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;

    let body: { code?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!/^\d{6}$/.test(code)) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Enter the 6-digit code." } });
      return;
    }

    const db = getDb();
    const active = await db.execute({
      sql: `SELECT id, otp_hash, attempts, max_attempts, expires_at
            FROM otp_verifications
            WHERE student_ref = ? AND consumed_at IS NULL
            ORDER BY id DESC LIMIT 1`,
      args: [actor.id],
    });
    if (active.rows.length === 0) {
      sendJson(res, 400, { ok: false, error: { code: "NO_ACTIVE_OTP", message: "No active code. Request a new verification code." } });
      return;
    }
    const otp = active.rows[0];
    const otpId = Number(otp.id);
    const now = isoSeconds(new Date());

    if (String(otp.expires_at) <= now) {
      await db.execute({ sql: "UPDATE otp_verifications SET consumed_at = ? WHERE id = ?", args: [now, otpId] });
      sendJson(res, 400, { ok: false, error: { code: "OTP_EXPIRED", message: "This code has expired. Request a new one." } });
      return;
    }

    if (!otpMatches(code, String(otp.otp_hash))) {
      const attempts = Number(otp.attempts) + 1;
      const maxAttempts = Number(otp.max_attempts);
      const locked = attempts >= maxAttempts;
      await db.execute({
        sql: "UPDATE otp_verifications SET attempts = ?, consumed_at = CASE WHEN ? THEN ? ELSE consumed_at END WHERE id = ?",
        args: [attempts, locked ? 1 : 0, now, otpId],
      });
      if (locked) {
        sendJson(res, 429, { ok: false, error: { code: "OTP_LOCKED", message: "Too many incorrect attempts. This code is void — request a new one." } });
      } else {
        sendJson(res, 401, {
          ok: false,
          error: { code: "INVALID_OTP", message: "Incorrect code.", attemptsRemaining: maxAttempts - attempts },
        });
      }
      return;
    }

    // Correct: consume (single-use) and open the pending verification.
    await db.execute({ sql: "UPDATE otp_verifications SET consumed_at = ? WHERE id = ?", args: [now, otpId] });
    const created = await db.execute({
      sql: `INSERT INTO identity_verifications (student_ref, otp_ref, status, liveness_passed)
            VALUES (?, ?, 'pending', 0) RETURNING id`,
      args: [actor.id, otpId],
    });

    sendJson(res, 200, {
      ok: true,
      otpVerified: true,
      verificationId: Number(created.rows[0].id),
      nextStep: "liveness",
    });
  } catch {
    internalError(res, req);
  }
}
