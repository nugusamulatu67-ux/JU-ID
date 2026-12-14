import { getEnv } from "./env.js";

/**
 * Email sending via Resend (Phase 5, reused by Phase 9 notifications).
 * Uses the Resend HTTP API directly — no SDK dependency.
 *
 * When RESEND_API_KEY is not configured, returns { sent:false, demo:true }
 * and sends nothing. Callers may expose demo values ONLY when email is
 * unconfigured (demo deployments — the OTP route enforces this and labels
 * it DEMO in the UI); with a key configured, codes are never returned.
 */

export interface SendResult {
  sent: boolean;
  demo: boolean;
  error?: string;
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<SendResult> {
  const env = getEnv();
  if (!env.resendApiKey) return { sent: false, demo: true };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: env.resendFromEmail, to: [input.to], subject: input.subject, text: input.text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { sent: false, demo: false, error: `Resend error ${res.status}: ${detail.slice(0, 200)}` };
    }
    return { sent: true, demo: false };
  } catch (err) {
    return { sent: false, demo: false, error: err instanceof Error ? err.message : "Network error sending email" };
  }
}

export function otpEmailText(fullName: string, code: string, expiresMinutes: number): string {
  return [
    `Hello ${fullName},`,
    "",
    `Your JU-SmartID identity verification code is: ${code}`,
    "",
    `It expires in ${expiresMinutes} minutes and can be used once.`,
    "If you did not request this code, ignore this email — your account stays unverified.",
    "",
    "— JU-SmartID, Jimma University (Jimma Institute of Technology) demonstration system",
  ].join("\n");
}
