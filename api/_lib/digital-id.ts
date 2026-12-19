import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Client } from "@libsql/client";
import { getEnv } from "./env.js";
import { isoSeconds } from "./session.js";

/**
 * Digital-ID issuance + QR verification tokens (Phase 8; hardened Phase 16).
 *
 * The QR payload is a public verify URL carrying the human-readable
 * public_id plus a secret token. Tokens are DERIVED deterministically
 * (v2): a key is first derived from SESSION_SECRET with domain separation
 * (HMAC "ju-smartid/qr-signing/v2"), then
 *   token = base64url(HMAC-SHA256(derivedKey,
 *             "ju-smartid/id-token/v2|<publicId>|<studentRef>|<issuedAt>"))[0..32]
 * (192 bits of HMAC output — brute force is infeasible). Binding the token
 * to the immutable card fields means it cannot be transplanted to another
 * card, and tampering with the stored issue date invalidates it. The
 * database stores ONLY SHA-256(token), so a leaked DB cannot mint valid
 * QR codes (it would still need the server secret), and verification
 * compares both the recomputed token and the stored hash in constant
 * time. In production a missing SESSION_SECRET now FAILS CLOSED instead
 * of silently using the local-development fallback key. Rotating
 * SESSION_SECRET invalidates outstanding QR codes; existing cards are
 * migrated to v2 by scripts/rotate-qr-tokens.ts.
 *
 * Honest limitation: an exact photograph/copy of a genuine QR code will
 * always verify while the card is active — that is inherent to static
 * QR codes. Mitigations: the verification result shows the registered
 * student photo for human comparison, every attempt is audit-logged
 * (id_verification_events + per-card counters), guessing is rate-limited,
 * and a registrar can deactivate a compromised card instantly.
 */

export type DigitalIdStatus = "active" | "deactivated" | "expired" | "replaced";

export interface DigitalIdRecord {
  id: number;
  studentRef: number;
  requestRef: number | null;
  publicId: string;
  status: DigitalIdStatus;
  issuedAt: string;
  expiresAt: string | null;
  deactivatedAt: string | null;
  deactivatedBy: number | null;
  appearanceEnabled: number;
}

const COLUMNS =
  "id, student_ref, request_ref, public_id, status, issued_at, expires_at, deactivated_at, deactivated_by, appearance_enabled";

type Executor = Pick<Client, "execute">;

function toRecord(row: Record<string, unknown>): DigitalIdRecord {
  return {
    id: Number(row.id),
    studentRef: Number(row.student_ref),
    requestRef: row.request_ref ? Number(row.request_ref) : null,
    publicId: String(row.public_id),
    status: String(row.status) as DigitalIdStatus,
    issuedAt: String(row.issued_at),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    deactivatedAt: row.deactivated_at ? String(row.deactivated_at) : null,
    deactivatedBy: row.deactivated_by ? Number(row.deactivated_by) : null,
    appearanceEnabled: Number(row.appearance_enabled),
  };
}

// ---------------------------------------------------------------------------
// Token derivation / hashing / verify URL
// ---------------------------------------------------------------------------

/** Server signing secret. Fails closed in production when unset instead
 * of falling back to a publicly known development key. */
function signingSecret(): string {
  const env = getEnv();
  const secret = env.sessionSecret?.trim();
  if (secret) return secret;
  if (env.nodeEnv === "production") {
    throw new Error("SESSION_SECRET is required in production to sign digital ID QR tokens");
  }
  return "ju-smartid-local-demo-signing-key";
}

function derivedSigningKey(): Buffer {
  return createHmac("sha256", signingSecret()).update("ju-smartid/qr-signing/v2").digest();
}

export interface TokenSubject {
  publicId: string;
  studentRef: number;
  issuedAt: string;
}

export function deriveVerificationToken(subject: TokenSubject): string {
  const message = `ju-smartid/id-token/v2|${subject.publicId}|${subject.studentRef}|${subject.issuedAt}`;
  return createHmac("sha256", derivedSigningKey()).update(message).digest("base64url").slice(0, 32);
}

export function hashVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function tokenMatchesHash(token: string, expectedHashHex: string): boolean {
  const actual = Buffer.from(hashVerificationToken(token), "hex");
  const expected = Buffer.from(expectedHashHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Full v2 check for a presented token: it must equal the token recomputed
 * from the card's immutable fields AND hash-match the stored hash. Both
 * comparisons are constant-time. Fails closed if signing is unavailable.
 */
export function verifyTokenForRecord(token: string, record: TokenSubject, expectedHashHex: string): boolean {
  try {
    return timingSafeStringEqual(token, deriveVerificationToken(record)) && tokenMatchesHash(token, expectedHashHex);
  } catch {
    return false;
  }
}

export function buildVerifyUrl(publicId: string, token: string): string {
  return `${getEnv().appUrl}/verify-id.html?id=${encodeURIComponent(publicId)}&t=${encodeURIComponent(token)}`;
}

export function qrPayloadFor(record: DigitalIdRecord): string {
  return buildVerifyUrl(
    record.publicId,
    deriveVerificationToken({ publicId: record.publicId, studentRef: record.studentRef, issuedAt: record.issuedAt }),
  );
}

/** 4-year validity from issuance (typical undergraduate programme length). */
export function digitalIdExpiry(from: Date): string {
  const d = new Date(from);
  d.setUTCFullYear(d.getUTCFullYear() + 4);
  return isoSeconds(d);
}

export function isExpired(record: DigitalIdRecord, now = new Date()): boolean {
  return Boolean(record.expiresAt) && String(record.expiresAt) <= isoSeconds(now);
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function getActiveDigitalId(db: Client, studentRef: number): Promise<DigitalIdRecord | null> {
  const r = await db.execute({
    sql: `SELECT ${COLUMNS} FROM digital_ids WHERE student_ref = ? AND status = 'active' ORDER BY id DESC LIMIT 1`,
    args: [studentRef],
  });
  return r.rows.length ? toRecord(r.rows[0] as Record<string, unknown>) : null;
}

export async function getLatestDigitalId(db: Client, studentRef: number): Promise<DigitalIdRecord | null> {
  const r = await db.execute({
    sql: `SELECT ${COLUMNS} FROM digital_ids WHERE student_ref = ? ORDER BY id DESC LIMIT 1`,
    args: [studentRef],
  });
  return r.rows.length ? toRecord(r.rows[0] as Record<string, unknown>) : null;
}

export async function getDigitalIdByRequest(db: Client, requestRef: number): Promise<DigitalIdRecord | null> {
  const r = await db.execute({
    sql: `SELECT ${COLUMNS} FROM digital_ids WHERE request_ref = ? ORDER BY id DESC LIMIT 1`,
    args: [requestRef],
  });
  return r.rows.length ? toRecord(r.rows[0] as Record<string, unknown>) : null;
}

export async function getDigitalIdByPublicId(db: Client, publicId: string): Promise<DigitalIdRecord | null> {
  const r = await db.execute({
    sql: `SELECT ${COLUMNS}, verification_token_hash FROM digital_ids WHERE public_id = ?`,
    args: [publicId],
  });
  if (!r.rows.length) return null;
  const row = r.rows[0] as Record<string, unknown>;
  return { ...toRecord(row), verificationTokenHash: String(row.verification_token_hash) } as DigitalIdRecord & {
    verificationTokenHash: string;
  };
}

// ---------------------------------------------------------------------------
// Issuance
// ---------------------------------------------------------------------------

async function nextPublicId(exec: Executor, year: number): Promise<string> {
  const prefix = `JU-ID-${year}-`;
  const counted = await exec.execute({ sql: "SELECT COUNT(*) AS c FROM digital_ids", args: [] });
  let n = Number(counted.rows[0].c) + 1;
  for (;;) {
    const candidate = `${prefix}${String(n).padStart(6, "0")}`;
    const exists = await exec.execute({
      sql: "SELECT id FROM digital_ids WHERE public_id = ?",
      args: [candidate],
    });
    if (exists.rows.length === 0) return candidate;
    n += 1;
  }
}

/**
 * Issue a new active digital ID inside the caller's executor/transaction:
 * any previous active ID for the student becomes 'replaced' first (the
 * partial unique index allows only one active). Returns the new record.
 * Caller handles commit/rollback and notifications.
 */
export async function issueDigitalId(
  exec: Executor,
  input: { studentRef: number; requestRef: number | null },
): Promise<DigitalIdRecord> {
  const now = new Date();
  const nowIso = isoSeconds(now);
  await exec.execute({
    sql: "UPDATE digital_ids SET status = 'replaced' WHERE student_ref = ? AND status = 'active'",
    args: [input.studentRef],
  });
  const publicId = await nextPublicId(exec, now.getUTCFullYear());
  const token = deriveVerificationToken({ publicId, studentRef: input.studentRef, issuedAt: nowIso });
  const inserted = await exec.execute({
    sql: `INSERT INTO digital_ids (student_ref, request_ref, public_id, verification_token_hash, status, issued_at, expires_at, created_at)
          VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
          RETURNING ${COLUMNS}`,
    args: [input.studentRef, input.requestRef, publicId, hashVerificationToken(token), nowIso, digitalIdExpiry(now), nowIso],
  });
  return toRecord(inserted.rows[0] as Record<string, unknown>);
}

export interface IssueForRequestResult {
  record: DigitalIdRecord;
  alreadyIssued: boolean;
}

/**
 * Standalone (own-transaction) issuance for a completed request.
 * Idempotent: if the request already has an ACTIVE digital ID, that
 * record is returned with alreadyIssued=true and nothing is written.
 * Queues an 'id_ready' notification for newly issued IDs.
 */
export async function issueDigitalIdForRequest(
  db: Client,
  input: { requestId: number; studentRef: number; trackingNumber?: string },
): Promise<IssueForRequestResult> {
  const existing = await getDigitalIdByRequest(db, input.requestId);
  if (existing && existing.status === "active") {
    return { record: existing, alreadyIssued: true };
  }
  const tx = await db.transaction("write");
  try {
    const recheck = await tx.execute({
      sql: `SELECT ${COLUMNS} FROM digital_ids WHERE request_ref = ? AND status = 'active' ORDER BY id DESC LIMIT 1`,
      args: [input.requestId],
    });
    if (recheck.rows.length) {
      await tx.rollback();
      return { record: toRecord(recheck.rows[0] as Record<string, unknown>), alreadyIssued: true };
    }
    const record = await issueDigitalId(tx, { studentRef: input.studentRef, requestRef: input.requestId });
    await tx.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
            VALUES (?, 'email', 'id_ready', 'Your digital ID is ready', ?, ?, 'pending')`,
      args: [
        input.studentRef,
        `Your replacement digital ID ${record.publicId} is ready. Open your digital ID page to view and download its QR code.`,
        input.requestId,
      ],
    });
    await tx.commit();
    return { record, alreadyIssued: false };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Deactivation
// ---------------------------------------------------------------------------

export interface DeactivateResult {
  ok: boolean;
  errorCode?: "NOT_FOUND" | "NOT_ACTIVE";
  record?: DigitalIdRecord;
}

/** Deactivate an active digital ID (own transaction) + notify the student. */
export async function deactivateDigitalId(
  db: Client,
  digitalIdId: number,
  adminRef: number,
): Promise<DeactivateResult> {
  const tx = await db.transaction("write");
  try {
    const found = await tx.execute({
      sql: `SELECT ${COLUMNS} FROM digital_ids WHERE id = ?`,
      args: [digitalIdId],
    });
    if (found.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    const before = toRecord(found.rows[0] as Record<string, unknown>);
    if (before.status !== "active") {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_ACTIVE", record: before };
    }
    const now = isoSeconds(new Date());
    const updated = await tx.execute({
      sql: `UPDATE digital_ids SET status = 'deactivated', deactivated_at = ?, deactivated_by = ?
            WHERE id = ? AND status = 'active' RETURNING ${COLUMNS}`,
      args: [now, adminRef, digitalIdId],
    });
    if (updated.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_ACTIVE", record: before };
    }
    await tx.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
            VALUES (?, 'email', 'status_changed', 'Digital ID deactivated', ?, ?, 'pending')`,
      args: [
        before.studentRef,
        `Your digital ID ${before.publicId} was deactivated by an administrator. Its QR code no longer verifies. Contact the registrar if you believe this is an error.`,
        before.requestRef,
      ],
    });
    await tx.commit();
    return { ok: true, record: toRecord(updated.rows[0] as Record<string, unknown>) };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Appearance (hide/show card for its owner)
// ---------------------------------------------------------------------------

export interface AppearanceResult {
  ok: boolean;
  errorCode?: "NOT_FOUND";
  record?: DigitalIdRecord;
}

/** Show or hide a digital ID from its owning student. The record stays intact
 * (QR still verifies publicly); only the student-facing appearance changes.
 * Notifies the student either way. */
export async function setDigitalIdAppearance(
  db: Client,
  digitalIdId: number,
  adminRef: number,
  enabled: boolean,
): Promise<AppearanceResult> {
  const tx = await db.transaction("write");
  try {
    const found = await tx.execute({
      sql: `SELECT ${COLUMNS} FROM digital_ids WHERE id = ?`,
      args: [digitalIdId],
    });
    if (found.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    const before = toRecord(found.rows[0] as Record<string, unknown>);
    const now = isoSeconds(new Date());
    const updated = await tx.execute({
      sql: `UPDATE digital_ids SET appearance_enabled = ?, appearance_changed_at = ?, appearance_changed_by = ?
            WHERE id = ? RETURNING ${COLUMNS}`,
      args: [enabled ? 1 : 0, now, adminRef, digitalIdId],
    });
    if (updated.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    await tx.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
            VALUES (?, 'email', 'status_changed', 'Digital ID visibility changed', ?, ?, 'pending')`,
      args: [
        before.studentRef,
        `Your digital ID ${before.publicId} was ${enabled ? "shown again to you" : "hidden from your digital ID page"} by an administrator. The card itself is unchanged.`,
        before.requestRef,
      ],
    });
    await tx.commit();
    return { ok: true, record: toRecord(updated.rows[0] as Record<string, unknown>) };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Deletion
// ---------------------------------------------------------------------------

export interface DeleteResult {
  ok: boolean;
  errorCode?: "NOT_FOUND";
  record?: DigitalIdRecord;
}

/** Hard-delete a digital ID record (registrar action). The student is notified
 * and the card no longer appears anywhere. Irreversible. */
export async function deleteDigitalId(
  db: Client,
  digitalIdId: number,
): Promise<DeleteResult> {
  const tx = await db.transaction("write");
  try {
    const found = await tx.execute({
      sql: `SELECT ${COLUMNS} FROM digital_ids WHERE id = ?`,
      args: [digitalIdId],
    });
    if (found.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    const before = toRecord(found.rows[0] as Record<string, unknown>);
    await tx.execute({ sql: `DELETE FROM digital_ids WHERE id = ?`, args: [digitalIdId] });
    await tx.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
            VALUES (?, 'email', 'status_changed', 'Digital ID removed', ?, ?, 'pending')`,
      args: [
        before.studentRef,
        `Your digital ID ${before.publicId} was removed by an administrator. It no longer appears on your digital ID page and its QR code no longer verifies.`,
        before.requestRef,
      ],
    });
    await tx.commit();
    return { ok: true, record: before };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

/** Public summary safe to serialize (never includes token/hash). */
export function toDigitalIdSummary(record: DigitalIdRecord) {
  return {
    id: record.id,
    publicId: record.publicId,
    status: record.status,
    issuedAt: record.issuedAt,
    expiresAt: record.expiresAt,
    requestRef: record.requestRef,
    appearanceEnabled: record.appearanceEnabled,
  };
}
