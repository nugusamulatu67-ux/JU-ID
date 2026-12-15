import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDb } from "../../_lib/db.js";
import {
  getDigitalIdByPublicId,
  hashVerificationToken,
  isExpired,
  verifyTokenForRecord,
} from "../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/verify/:publicId?t=<token>  (PUBLIC — no session required)
 * The QR code printed on the digital ID encodes /verify-id.html?id=<publicId>&t=<token>;
 * that page calls this endpoint. Responses are always well-formed 200s with a
 * `valid` flag so scanners/UIs can render one consistent result:
 *   valid=true  -> reason "valid" + minimal card fields for display,
 *                  including the student's registered photo (profilePhotoUrl)
 *                  so a human verifier can confirm the presenter. The photo
 *                  is ONLY returned for a fully valid card.
 *   valid=false -> reason not_found | invalid_token | deactivated |
 *                  expired | replaced | student_inactive
 * Never exposes email, phone, token hashes, or internal ids beyond publicId.
 *
 * Phase 16 hardening:
 *  - v2 token check (recomputed HMAC bound to publicId+student+issuedAt,
 *    constant-time, AND stored-hash match) in _lib/digital-id.ts.
 *  - Rate limiting (in-memory per instance): >60 attempts/min per IP, and
 *    >10 failed attempts/min per IP+card -> 429 RATE_LIMITED.
 *  - Audit: every attempt is appended to id_verification_events (IP hashed,
 *    never stored raw); successful verifications bump the card's
 *    verification_count / last_verified_at for registrar visibility.
 */

const PUBLIC_ID_RE = /^JU-ID-\d{4}-\d{6}$/;
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS_PER_IP = 60;
const MAX_FAILURES_PER_IP_CARD = 10;

type Reason =
  | "valid"
  | "not_found"
  | "invalid_token"
  | "deactivated"
  | "expired"
  | "replaced"
  | "student_inactive";

interface Bucket {
  count: number;
  resetAt: number;
}
const buckets = new Map<string, Bucket>();

function bump(key: string): number {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    if (buckets.size > 5000) buckets.clear();
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

function clientIp(req: VercelRequest): string {
  const forwarded = req.headers?.["x-forwarded-for"];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0];
  return (first || req.socket?.remoteAddress || "unknown").trim();
}

type Db = ReturnType<typeof getDb>;

async function recordEvent(
  db: Db,
  req: VercelRequest,
  digitalIdRef: number | null,
  publicId: string,
  result: Exclude<Reason, "valid"> | "valid",
): Promise<void> {
  try {
    const ua = String(req.headers?.["user-agent"] || "").slice(0, 200) || null;
    await db.execute({
      sql: "INSERT INTO id_verification_events (digital_id_ref, public_id, result, ip_hash, user_agent) VALUES (?, ?, ?, ?, ?)",
      args: [digitalIdRef, publicId, result, hashVerificationToken(clientIp(req)), ua],
    });
  } catch {
    // Audit failure must never break verification itself.
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const publicId = String((req.query?.publicId as string | undefined) || (req.query?.id as string | undefined) || "").trim();
    const token = String((req.query?.t as string | undefined) || (req.query?.token as string | undefined) || "").trim();
    if (!PUBLIC_ID_RE.test(publicId)) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Query parameter 'id' must look like JU-ID-YYYY-NNNNNN." } });
      return;
    }

    const ip = clientIp(req);
    if (bump(`ip:${ip}`) > MAX_ATTEMPTS_PER_IP) {
      sendJson(res, 429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many verification attempts. Please wait a minute and try again." } });
      return;
    }
    const failKey = `fail:${ip}:${publicId}`;
    const db = getDb();

    const fail = async (reason: Exclude<Reason, "valid">, recordId: number | null): Promise<void> => {
      await recordEvent(db, req, recordId, publicId, reason);
      if (bump(failKey) > MAX_FAILURES_PER_IP_CARD) {
        sendJson(res, 429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many failed verification attempts for this card. Please wait a minute and try again." } });
        return;
      }
      sendJson(res, 200, { ok: true, valid: false, reason, publicId });
    };

    if (!token || token.length > 128) {
      await fail("invalid_token", null);
      return;
    }

    const record = await getDigitalIdByPublicId(db, publicId);
    if (!record) {
      await fail("not_found", null);
      return;
    }
    const withHash = record as typeof record & { verificationTokenHash: string };
    if (!verifyTokenForRecord(token, record, withHash.verificationTokenHash)) {
      await fail("invalid_token", record.id);
      return;
    }
    if (record.status === "deactivated") { await fail("deactivated", record.id); return; }
    if (record.status === "replaced") { await fail("replaced", record.id); return; }
    if (record.status === "expired" || isExpired(record)) { await fail("expired", record.id); return; }

    const student = await db.execute({
      sql: "SELECT full_name, student_id, department, academic_year, status, profile_photo_url FROM students WHERE id = ?",
      args: [record.studentRef],
    });
    if (student.rows.length === 0) { await fail("not_found", record.id); return; }
    const s = student.rows[0];
    if (String(s.status) !== "active") { await fail("student_inactive", record.id); return; }

    await recordEvent(db, req, record.id, publicId, "valid");
    try {
      await db.execute({
        sql: "UPDATE digital_ids SET verification_count = verification_count + 1, last_verified_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?",
        args: [record.id],
      });
    } catch {
      // Counter update is best-effort; the audit row above is the record.
    }

    sendJson(res, 200, {
      ok: true,
      valid: true,
      reason: "valid" as Reason,
      publicId,
      status: "active",
      issuedAt: record.issuedAt,
      expiresAt: record.expiresAt,
      student: {
        fullName: String(s.full_name),
        studentId: String(s.student_id),
        department: String(s.department),
        academicYear: String(s.academic_year),
        // Registered photo for human confirmation by the verifier; valid cards only.
        profilePhotoUrl: s.profile_photo_url ? String(s.profile_photo_url) : null,
      },
    });
  } catch {
    internalError(res, req);
  }
}
