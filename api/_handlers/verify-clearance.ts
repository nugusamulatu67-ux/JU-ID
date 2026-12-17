import { createHash } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDb } from "../_lib/db.js";
import {
  recordClearanceVerifyEvent,
  verifyClearance,
} from "../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson } from "../_lib/http.js";

/**
 * GET /api/verify-clearance?id=<CLR-ID-...>&t=<token>  (PUBLIC — no session required)
 * The QR code printed on a fully approved exit clearance encodes
 * /verify-clearance.html?id=<publicId>&t=<token>; this page calls this
 * endpoint. Always returns a well-formed 200 with a `valid` flag:
 *   valid=true   -> reason "valid" + minimal clearance details for display
 *   valid=false  -> reason not_found | invalid_token | expired | not_approved
 * Never exposes email, phone, token hashes, or internal ids beyond publicId.
 */

const PUBLIC_ID_RE = /^CLR-ID-\d{4}-[A-Z0-9]{6}$/;
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS_PER_IP = 60;
const MAX_FAILURES_PER_IP_PUBLIC_ID = 10;

type Reason = "valid" | "not_found" | "invalid_token" | "expired" | "used" | "not_approved";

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

function hashSha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type Db = ReturnType<typeof getDb>;

async function recordEvent(
  db: Db,
  req: VercelRequest,
  clearanceRef: number | null,
  publicId: string,
  result: Reason,
): Promise<void> {
  try {
    const ua = String(req.headers?.["user-agent"] || "").slice(0, 200) || null;
    await recordClearanceVerifyEvent(db, {
      clearanceRef,
      publicId,
      result,
      ipHash: hashSha256(clientIp(req)),
      userAgent: ua,
    });
  } catch {
    /* audit failure must never break verification */
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const publicId = String((req.query?.id as string | undefined) || "").trim();
    const token = String((req.query?.t as string | undefined) || "").trim();
    if (!PUBLIC_ID_RE.test(publicId)) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Query parameter 'id' must look like CLR-ID-YYYY-NNNNNN." } });
      return;
    }

    const ip = clientIp(req);
    if (bump(`ip:${ip}`) > MAX_ATTEMPTS_PER_IP) {
      sendJson(res, 429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many verification attempts. Please wait a minute and try again." } });
      return;
    }
    const failKey = `fail:${ip}:${publicId}`;
    const db = getDb();

    const fail = async (reason: Reason, clearanceRef: number | null): Promise<void> => {
      await recordEvent(db, req, clearanceRef, publicId, reason);
      if (bump(failKey) > MAX_FAILURES_PER_IP_PUBLIC_ID) {
        sendJson(res, 429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many failed verification attempts for this clearance. Please wait a minute and try again." } });
        return;
      }
      sendJson(res, 200, { ok: true, valid: false, reason, publicId });
    };

    if (!token || token.length > 128) {
      await fail("invalid_token", null);
      return;
    }

    const result = await verifyClearance(db, { publicId, token });
    if (!result.valid) {
      await fail(result.reason, result.clearance ? result.clearance.id : null);
      return;
    }
    await recordEvent(db, req, result.clearance!.id, publicId, "valid");

    const c = result.clearance!;
    sendJson(res, 200, {
      ok: true,
      valid: true,
      reason: "valid",
      publicId,
      status: c.status,
      departureDate: c.departureDate,
      returnDate: c.returnDate,
      student: {
        fullName: c.fullName,
        studentId: c.studentId,
        department: c.department,
        academicYear: c.academicYear,
      },
    });
  } catch {
    internalError(res, req);
  }
}
