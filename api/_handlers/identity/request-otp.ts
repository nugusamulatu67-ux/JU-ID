import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { otpEmailText, sendEmail } from "../../_lib/email.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { generateOtpCode, hashOtp, OTP_MAX_ATTEMPTS, OTP_TTL_MINUTES } from "../../_lib/otp.js";
import { isoSeconds } from "../../_lib/session.js";
import { getStudentProfile } from "../../_lib/student.js";

/**
 * POST /api/identity/request-otp (student session required)
 * Creates a fresh single-active OTP (previous unconsumed codes are voided),
 * emails it via Resend, and logs a notification. The plaintext code is
 * returned ONLY when email is not configured (demo deployments), loudly
 * labelled DEMO in the UI — see the sendJson block below (Phase 10).
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();
    const profile = await getStudentProfile(db, actor.id);
    if (!profile) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Student profile not found." } });
      return;
    }

    const code = generateOtpCode();
    const expiresAt = isoSeconds(new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000));
    const now = isoSeconds(new Date());

    // Void any previous unconsumed OTP (schema allows only one active).
    await db.execute({
      sql: "UPDATE otp_verifications SET consumed_at = ? WHERE student_ref = ? AND consumed_at IS NULL",
      args: [now, actor.id],
    });
    const inserted = await db.execute({
      sql: `INSERT INTO otp_verifications (student_ref, email, otp_hash, attempts, max_attempts, expires_at)
            VALUES (?, ?, ?, 0, ?, ?) RETURNING id`,
      args: [actor.id, profile.email, hashOtp(code), OTP_MAX_ATTEMPTS, expiresAt],
    });
    const otpId = Number(inserted.rows[0].id);

    const emailResult = await sendEmail({
      to: profile.email,
      subject: "Your JU-SmartID verification code",
      text: otpEmailText(profile.fullName, code, OTP_TTL_MINUTES),
    });

    const demoMode = emailResult.demo; // no Resend key configured

    if (!emailResult.sent && !demoMode) {
      // Real email was attempted and failed: void the code so it cannot be used.
      await db.execute({ sql: "UPDATE otp_verifications SET consumed_at = ? WHERE id = ?", args: [now, otpId] });
      await db.execute({
        sql: `INSERT INTO notifications (student_ref, channel, type, title, body, status)
              VALUES (?, 'email', 'otp_sent', 'Verification code email failed', 'OTP email delivery failed.', 'failed')`,
        args: [actor.id],
      });
      sendJson(res, 502, { ok: false, error: { code: "EMAIL_FAILED", message: "Could not send the verification email. Please try again shortly." } });
      return;
    }

    await db.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, status)
            VALUES (?, 'email', 'otp_sent', 'Your JU-SmartID verification code',
                    ?, ?)`,
      args: [
        actor.id,
        demoMode ? "Demo mode: email not configured; code shown in the app instead." : "Verification code sent to your registered email.",
        emailResult.sent ? "sent" : "pending",
      ],
    });

    sendJson(res, 200, {
      ok: true,
      expiresAt,
      email: profile.email,
      demoMode,
      // Demo deployments WITHOUT email configured surface the code in-app,
      // loudly labelled DEMO in the UI (Phase 10 decision for the hackathon
      // live demo with fictional data). When a Resend key is configured,
      // demoMode is false and no code is ever returned. Never enable this
      // path for a real deployment holding real student data.
      ...(demoMode ? { demoOtp: code } : {}),
    });
  } catch {
    internalError(res, req);
  }
}
