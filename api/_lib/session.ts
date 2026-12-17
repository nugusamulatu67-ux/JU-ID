import { createHash, createHmac, randomBytes } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { enableForeignKeys, getDb } from "./db.js";
import { getEnv } from "./env.js";

/**
 * Server-side session management (Phase 3).
 *
 * The browser cookie holds a random opaque token; the database stores only
 * its HMAC-SHA256 hash (keyed by SESSION_SECRET when set) in
 * `authentication_sessions.id`. A leaked database therefore cannot be used
 * to forge cookies, and logout/expiry revoke access immediately.
 */

export const SESSION_COOKIE = "ju_session";
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

export type ActorType = "student" | "admin" | "security_officer" | "clearance_officer";

export interface StudentActor {
  actorType: "student";
  id: number;
  studentId: string;
  fullName: string;
  email: string;
  department: string;
  academicYear: string;
  profilePhotoUrl: string | null;
  status: string;
}

export interface AdminActor {
  actorType: "admin";
  id: number;
  fullName: string;
  email: string;
  role: string;
  status: string;
}

export interface SecurityOfficerActor {
  actorType: "security_officer";
  id: number;
  fullName: string;
  email: string;
  role: string;
  status: string;
}

export interface ClearanceOfficerActor {
  actorType: "clearance_officer";
  id: number;
  fullName: string;
  email: string;
  role: string;
  status: string;
}

export type Actor = StudentActor | AdminActor | SecurityOfficerActor | ClearanceOfficerActor;

/** ISO-8601 UTC without milliseconds — matches the DB default timestamp format. */
export function isoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function hashToken(token: string): string {
  const secret = getEnv().sessionSecret;
  if (secret) return createHmac("sha256", secret).update(token).digest("hex");
  return createHash("sha256").update(token).digest("hex");
}

function sessionCookieValue(token: string, maxAgeSeconds: number): string {
  const env = getEnv();
  const secure = env.nodeEnv === "production" || env.appUrl.startsWith("https://");
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function setSessionCookie(res: VercelResponse, token: string): void {
  res.setHeader("Set-Cookie", sessionCookieValue(token, SESSION_MAX_AGE_SECONDS));
}

export function clearSessionCookie(res: VercelResponse): void {
  res.setHeader("Set-Cookie", sessionCookieValue("", 0));
}

export function readSessionToken(req: VercelRequest): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("=")) || undefined;
  }
  return undefined;
}

export async function createSession(
  actorType: ActorType,
  actorId: number,
): Promise<string> {
  const db = getDb();
  await enableForeignKeys(db);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = isoSeconds(new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000));
  await db.execute({
    sql: "INSERT INTO authentication_sessions (id, actor_type, student_ref, admin_ref, expires_at) VALUES (?, ?, ?, ?, ?)",
    args: [
      hashToken(token),
      actorType === "security_officer" || actorType === "clearance_officer" ? "admin" : actorType,
      actorType === "student" ? actorId : null,
      actorType === "admin" || actorType === "security_officer" || actorType === "clearance_officer" ? actorId : null,
      expiresAt,
    ],
  });
  return token;
}

export async function destroySession(req: VercelRequest): Promise<void> {
  const token = readSessionToken(req);
  if (!token) return;
  const db = getDb();
  await db.execute({
    sql: "DELETE FROM authentication_sessions WHERE id = ?",
    args: [hashToken(token)],
  });
}

const STUDENT_COLUMNS =
  "s.id, s.student_id, s.full_name, s.email, s.department, s.academic_year, s.profile_photo_url, s.status";
const ADMIN_COLUMNS = "a.id, a.full_name, a.email, a.role, a.status";

/** Resolve the current actor from the session cookie, or null if unauthenticated/expired.
 *  Phase 9 hardening: if the account is no longer active (student suspended/
 *  inactivated, admin inactivated), the session is deleted immediately so
 *  suspension takes effect without waiting for session expiry. Reactivating
 *  the account does NOT revive the deleted session — a fresh login is required. */
export async function getActor(req: VercelRequest): Promise<Actor | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  const db = getDb();
  await enableForeignKeys(db);
  const hash = hashToken(token);

  const session = await db.execute({
    sql: "SELECT actor_type, student_ref, admin_ref, expires_at FROM authentication_sessions WHERE id = ?",
    args: [hash],
  });
  if (session.rows.length === 0) return null;
  const row = session.rows[0];
  const now = isoSeconds(new Date());
  if (String(row.expires_at) <= now) {
    await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
    return null;
  }

  if (row.actor_type === "student") {
    const r = await db.execute({
      sql: `SELECT ${STUDENT_COLUMNS} FROM authentication_sessions sess JOIN students s ON s.id = sess.student_ref WHERE sess.id = ?`,
      args: [hash],
    });
    if (r.rows.length === 0) return null;
    const s = r.rows[0];
    if (String(s.status) !== "active") {
      await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
      return null;
    }
    return {
      actorType: "student",
      id: Number(s.id),
      studentId: String(s.student_id),
      fullName: String(s.full_name),
      email: String(s.email),
      department: String(s.department),
      academicYear: String(s.academic_year),
      profilePhotoUrl: s.profile_photo_url ? String(s.profile_photo_url) : null,
      status: String(s.status),
    };
  }

  // Both 'admin' and 'security_officer' actor types live in the administrators
  // table (admin_ref). The actorType is derived from the role column so that
  // security officers are correctly identified without a separate code path.
  const r = await db.execute({
    sql: `SELECT ${ADMIN_COLUMNS} FROM authentication_sessions sess JOIN administrators a ON a.id = sess.admin_ref WHERE sess.id = ?`,
    args: [hash],
  });
    if (r.rows.length === 0) return null;
    const a = r.rows[0];
    if (String(a.status) !== "active") {
      await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
      return null;
    }
    return {
    actorType: String(a.role) === "security_officer" ? "security_officer" : String(a.role) === "clearance_officer" ? "clearance_officer" : "admin",
    id: Number(a.id),
    fullName: String(a.full_name),
    email: String(a.email),
    role: String(a.role),
    status: String(a.status),
  };
}

export async function getSecurityOfficerActor(req: VercelRequest): Promise<SecurityOfficerActor | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  const db = getDb();
  await enableForeignKeys(db);
  const hash = hashToken(token);

  const session = await db.execute({
    sql: "SELECT actor_type, admin_ref, expires_at FROM authentication_sessions WHERE id = ?",
    args: [hash],
  });
  if (session.rows.length === 0) return null;
  const row = session.rows[0];
  if (String(row.actor_type) !== "admin") return null;
  const now = isoSeconds(new Date());
  if (String(row.expires_at) <= now) {
    await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
    return null;
  }
  const adminRef = row.admin_ref;
  if (!adminRef) return null;
  const r = await db.execute({
    sql: `SELECT ${ADMIN_COLUMNS} FROM authentication_sessions sess JOIN administrators a ON a.id = sess.admin_ref WHERE sess.id = ? AND a.role = 'security_officer'`,
    args: [hash],
  });
  if (r.rows.length === 0) return null;
  const a = r.rows[0];
  if (String(a.status) !== "active") {
    await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
    return null;
  }
  return {
    actorType: "security_officer",
    id: Number(a.id),
    fullName: String(a.full_name),
    email: String(a.email),
    role: String(a.role),
    status: String(a.status),
  };
}

export async function getClearanceOfficerActor(req: VercelRequest): Promise<ClearanceOfficerActor | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  const db = getDb();
  await enableForeignKeys(db);
  const hash = hashToken(token);

  const session = await db.execute({
    sql: "SELECT actor_type, admin_ref, expires_at FROM authentication_sessions WHERE id = ?",
    args: [hash],
  });
  if (session.rows.length === 0) return null;
  const row = session.rows[0];
  if (String(row.actor_type) !== "admin") return null;
  const now = isoSeconds(new Date());
  if (String(row.expires_at) <= now) {
    await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
    return null;
  }
  const adminRef = row.admin_ref;
  if (!adminRef) return null;
  const r = await db.execute({
    sql: `SELECT ${ADMIN_COLUMNS} FROM authentication_sessions sess JOIN administrators a ON a.id = sess.admin_ref WHERE sess.id = ? AND a.role = 'clearance_officer'`,
    args: [hash],
  });
  if (r.rows.length === 0) return null;
  const a = r.rows[0];
  if (String(a.status) !== "active") {
    await db.execute({ sql: "DELETE FROM authentication_sessions WHERE id = ?", args: [hash] });
    return null;
  }
  return {
    actorType: "clearance_officer",
    id: Number(a.id),
    fullName: String(a.full_name),
    email: String(a.email),
    role: String(a.role),
    status: String(a.status),
  };
}
