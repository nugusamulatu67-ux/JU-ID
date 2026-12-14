import { randomInt } from "node:crypto";
import type { Client } from "@libsql/client";
import { getLatestIdentityVerification, type IdentitySummary } from "./identity.js";
import { isoSeconds } from "./session.js";

/** Shared constants + helpers for replacement requests (Phase 6). */

export const REPLACEMENT_FEE_ETB = 250;

export const REQUEST_STATUSES = [
  "submitted",
  "identity_verification",
  "awaiting_payment",
  "payment_under_review",
  "payment_confirmed",
  "processing",
  "ready_for_collection",
  "completed",
  "rejected",
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REASONS = ["lost", "stolen", "damaged"] as const;

const TRACKING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous 0/O/1/I

export function generateTrackingNumber(): string {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += TRACKING_ALPHABET[randomInt(0, TRACKING_ALPHABET.length)];
  }
  return `JUSID-${new Date().getUTCFullYear()}-${suffix}`;
}

/**
 * Latest identity verification if (and only if) verified, still valid,
 * and NOT yet consumed by a replacement request. Each verification
 * authorizes exactly one request (linked via identity_verification_ref),
 * so every new replacement request requires a fresh verification.
 */
export async function getValidIdentityVerification(
  db: Client,
  studentId: number,
): Promise<IdentitySummary | null> {
  const latest = await getLatestIdentityVerification(db, studentId);
  if (!latest || latest.status !== "verified" || !latest.expiresAt) return null;
  if (latest.expiresAt <= isoSeconds(new Date())) return null;
  const used = await db.execute({
    sql: "SELECT id FROM replacement_requests WHERE identity_verification_ref = ? LIMIT 1",
    args: [latest.id],
  });
  return used.rows.length ? null : latest;
}

export async function getActiveRequestForStudent(db: Client, studentId: number) {
  const r = await db.execute({
    sql: `SELECT id, tracking_number, status FROM replacement_requests
          WHERE student_ref = ? AND status NOT IN ('completed','rejected')
          ORDER BY id DESC LIMIT 1`,
    args: [studentId],
  });
  return r.rows[0] ?? null;
}
