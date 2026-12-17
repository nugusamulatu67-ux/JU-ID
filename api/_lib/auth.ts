import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDb } from "./db.js";
import { sendJson } from "./http.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { getActor, type Actor, type ActorType } from "./session.js";

/**
 * Credential verification + backend RBAC guards (Phase 3).
 *
 * Role checks happen HERE on the server for every protected route — hiding
 * links/pages in the frontend is never treated as authorization.
 */

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}

// ---------------------------------------------------------------------------
// Per-process login attempt limiter (demo-grade backstop).
// Serverless instances are ephemeral, so this complements — never replaces —
// hashed passwords, single-use OTPs (Phase 5), and Portal separation.
// ---------------------------------------------------------------------------
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const attempts = new Map<string, { count: number; until: number }>();

function attemptKey(actorType: ActorType, email: string, req: VercelRequest): string {
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "local";
  return `${actorType}:${email.toLowerCase()}:${ip}`;
}

export function isLockedOut(req: VercelRequest, actorType: ActorType, email: string): boolean {
  const entry = attempts.get(attemptKey(actorType, email, req));
  return Boolean(entry && entry.count >= MAX_FAILURES && entry.until > Date.now());
}

function recordFailure(req: VercelRequest, actorType: ActorType, email: string): void {
  const key = attemptKey(actorType, email, req);
  const entry = attempts.get(key);
  const now = Date.now();
  if (!entry || entry.until <= now) {
    attempts.set(key, { count: 1, until: now + LOCKOUT_MS });
  } else {
    entry.count += 1;
  }
}

function recordSuccess(req: VercelRequest, actorType: ActorType, email: string): void {
  attempts.delete(attemptKey(actorType, email, req));
}

// Dummy hash verified against when the account does not exist, so unknown
// emails take a similar code path to wrong passwords (no account oracle).
let dummyHashPromise: Promise<string> | undefined;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword("ju-smartid-timing-equalizer-password");
  return dummyHashPromise;
}

export type LoginResult =
  | { ok: true; actorId: number; status: string }
  | { ok: false; reason: "invalid_credentials" | "inactive" | "locked_out" };

export async function authenticate(
  req: VercelRequest,
  actorType: ActorType,
  emailRaw: string,
  password: string,
): Promise<LoginResult> {
  const email = emailRaw.trim().toLowerCase();
  if (isLockedOut(req, actorType, email)) return { ok: false, reason: "locked_out" };

  const db = getDb();
  const table = actorType === "student" ? "students" : "administrators";
  const roleFilter =
    actorType === "security_officer" ? " AND role = 'security_officer'" :
    actorType === "clearance_officer" ? " AND role = 'clearance_officer'" :
    actorType === "admin" ? " AND role IN ('admin', 'super_admin')" : "";
  const found = await db.execute({
    sql: `SELECT id, password_hash, status FROM ${table} WHERE email = ?${roleFilter}`,
    args: [email],
  });

  const row = found.rows[0];
  const passwordOk = await verifyPassword(password, row ? String(row.password_hash) : await dummyHash());
  if (!row || !passwordOk) {
    recordFailure(req, actorType, email);
    return { ok: false, reason: "invalid_credentials" };
  }
  if (String(row.status) !== "active") return { ok: false, reason: "inactive" };

  recordSuccess(req, actorType, email);
  return { ok: true, actorId: Number(row.id), status: String(row.status) };
}

// ---------------------------------------------------------------------------
// Guards for protected API routes.
// ---------------------------------------------------------------------------

/** Returns the actor, or writes 401 and returns null. */
export async function requireAuth(req: VercelRequest, res: VercelResponse): Promise<Actor | null> {
  const actor = await getActor(req);
  if (!actor) {
    sendJson(res, 401, { ok: false, error: { code: "UNAUTHENTICATED", message: "Please sign in to continue." } });
    return null;
  }
  return actor;
}

/** Returns the actor only if it has the required type, else writes 401/403. */
export async function requireRole(
  req: VercelRequest,
  res: VercelResponse,
  role: ActorType,
): Promise<Actor | null> {
  const actor = await requireAuth(req, res);
  if (!actor) return null;
  if (actor.actorType !== role) {
    sendJson(res, 403, {
      ok: false,
      error: { code: "FORBIDDEN", message: `This action requires a ${role} account.` },
    });
    return null;
  }
  return actor;
}

export const requireStudent = (req: VercelRequest, res: VercelResponse) => requireRole(req, res, "student");
export const requireAdmin = (req: VercelRequest, res: VercelResponse) => requireRole(req, res, "admin");
export const requireSecurityOfficer = (req: VercelRequest, res: VercelResponse) => requireRole(req, res, "security_officer");
export const requireClearanceOfficer = (req: VercelRequest, res: VercelResponse) => requireRole(req, res, "clearance_officer");
