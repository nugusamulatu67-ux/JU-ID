import { createHash, randomInt, timingSafeEqual } from "node:crypto";

/**
 * One-time passcodes for identity verification (Phase 5).
 * Codes are 6 digits from a CSPRNG; only their SHA-256 hash is stored.
 */

export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashOtp(code: string): string {
  return createHash("sha256").update(code, "utf-8").digest("hex");
}

export function otpMatches(code: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(code), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
