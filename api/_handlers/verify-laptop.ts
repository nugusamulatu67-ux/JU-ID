import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHash } from "node:crypto";
import { getDb } from "../_lib/db.js";
import { verifyLaptopBySerial } from "../_lib/laptop.js";
import { internalError, methodNotAllowed, sendJson } from "../_lib/http.js";

const WINDOW_MS = 60_000;
const MAX_ATTEMPTS_PER_IP = 60;
const MAX_FAILURES_PER_IP_SERIAL = 10;

type Result = "valid" | "not_found" | "pending" | "deactivated" | "rejected" | "student_inactive";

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
  laptopRef: number | null,
  serialNumber: string,
  result: Result,
): Promise<void> {
  try {
    const ua = String(req.headers?.["user-agent"] || "").slice(0, 200) || null;
    await db.execute({
      sql: "INSERT INTO laptop_verification_events (laptop_ref, serial_number, result, ip_hash, user_agent) VALUES (?, ?, ?, ?, ?)",
      args: [laptopRef, serialNumber, result, hashSha256(clientIp(req)), ua],
    });
  } catch {
    /* audit failure must never break verification */
  }
}

function hashSha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const serial = String((req.query?.serial as string | undefined) || (req.query?.q as string | undefined) || "").trim();
    if (!serial) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Query parameter 'serial' is required." } });
      return;
    }

    const ip = clientIp(req);
    if (bump(`ip:${ip}`) > MAX_ATTEMPTS_PER_IP) {
      sendJson(res, 429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many verification attempts. Please wait a minute and try again." } });
      return;
    }
    const failKey = `fail:${ip}:${serial}`;
    const db = getDb();

    const verification = await verifyLaptopBySerial(db, serial);
    if (!verification.ok || !verification.valid) {
      await recordEvent(db, req, null, serial, verification.reason as Result);
      if (bump(failKey) > MAX_FAILURES_PER_IP_SERIAL) {
        sendJson(res, 429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many failed verification attempts for this serial. Please wait a minute and try again." } });
        return;
      }
      sendJson(res, 200, { ok: true, valid: false, reason: verification.reason, serial });
      return;
    }

    await recordEvent(db, req, null, serial, "valid");
    sendJson(res, 200, { ok: true, valid: true, reason: "valid", serial, laptop: verification.laptop });
  } catch {
    internalError(res, req);
  }
}
