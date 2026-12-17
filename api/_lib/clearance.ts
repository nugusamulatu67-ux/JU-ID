import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Client } from "@libsql/client";
import { getEnv } from "./env.js";
import { isoSeconds } from "./session.js";

/**
 * Campus Exit Clearance business logic.
 *
 * A student submits an exit clearance (reason, departure / return dates).
 * Everything else (name, student ID, department, year) is read from the
 * system. Each required office gets a pending approval record. A clearance
 * officer approves/rejects per office; once every required office approves,
 * the clearance is fully approved and receives a scannable QR code verified
 * on a public page. Server-side RBAC keeps officers off the administrator
 * page and administrators off the officer page.
 */

const TRACKING_PREFIX = "CLR";
const QR_PUBLIC_PREFIX = "CLR-ID";

function serial6(): string {
  return randomBytes(3).toString("hex").toUpperCase().slice(0, 6);
}

export function trackingNumber(): string {
  return `${TRACKING_PREFIX}-${new Date().getFullYear()}-${serial6()}`;
}

export function qrPublicId(): string {
  return `${QR_PUBLIC_PREFIX}-${new Date().getFullYear()}-${serial6()}`;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Clearance QR token derivation (mirrors the digital-ID v2 design). */
function clearanceSigningSecret(): string {
  const env = getEnv();
  const secret = env.sessionSecret?.trim();
  if (secret) return secret;
  if (env.nodeEnv === "production") {
    throw new Error("SESSION_SECRET is required in production to sign clearance QR tokens");
  }
  return "ju-smartid-local-demo-signing-key";
}

function clearanceDerivedSigningKey(): Buffer {
  return createHmac("sha256", clearanceSigningSecret()).update("ju-smartid/clearance-signing/v2").digest();
}

/** Derive the verification token bound to the clearance's public id. */
export function deriveClearanceToken(publicId: string): string {
  return createHmac("sha256", clearanceDerivedSigningKey())
    .update(`ju-smartid/clearance-token/v2|${publicId}`)
    .digest("base64url")
    .slice(0, 32);
}

/** Full verification URL encoded in the clearance QR code. */
export function clearanceQrPayload(publicId: string): string {
  const env = getEnv();
  const token = deriveClearanceToken(publicId);
  return `${env.appUrl}/verify-clearance.html?id=${encodeURIComponent(publicId)}&t=${encodeURIComponent(token)}`;
}

function tokenEquals(expectedToken: string, presentedToken: string): boolean {
  const ea = Buffer.from(expectedToken, "utf8");
  const eb = Buffer.from(presentedToken, "utf8");
  return ea.length === eb.length && timingSafeEqual(ea, eb);
}

export interface ClearanceRequestSummary {
  id: number;
  trackingNumber: string;
  qrPublicId: string | null;
  status: string;
  reason: string;
  departureDate: string | null;
  returnDate: string | null;
  fullName: string;
  studentId: string;
  department: string;
  academicYear: string;
  fullyApprovedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  approvals: ClearanceApproval[];
}

export interface ClearanceApproval {
  id: number;
  departmentRef: number;
  department: string;
  displayName: string;
  sortOrder: number;
  isRequired: boolean;
  status: string;
  officerRef: number | null;
  officerName: string | null;
  remarks: string | null;
  reviewedAt: string | null;
}

const REQUEST_COLUMNS =
  "cr.id, cr.tracking_number, cr.qr_public_id, cr.student_ref, cr.full_name, cr.student_id, " +
  "cr.department, cr.academic_year, cr.reason, cr.departure_date, cr.return_date, cr.status, " +
  "cr.fully_approved_at, cr.expires_at, cr.created_at";

/** One active (non-terminal) clearance per student; returns null when none. */
export async function getMyClearance(
  db: Client,
  studentRef: number,
): Promise<ClearanceRequestSummary | null> {
  const req = await db.execute({
    sql: `SELECT ${REQUEST_COLUMNS} FROM clearance_requests cr
          WHERE cr.student_ref = ? AND cr.status NOT IN ('fully_approved','rejected','used','expired','cancelled')
          ORDER BY cr.id DESC LIMIT 1`,
    args: [studentRef],
  });
  if (req.rows.length === 0) return null;
  return toSummary(db, req.rows[0]);
}

/** Latest clearance for a student regardless of state (for the status page). */
export async function getLatestClearance(
  db: Client,
  studentRef: number,
): Promise<ClearanceRequestSummary | null> {
  const req = await db.execute({
    sql: `SELECT ${REQUEST_COLUMNS} FROM clearance_requests cr
          WHERE cr.student_ref = ? ORDER BY cr.id DESC LIMIT 1`,
    args: [studentRef],
  });
  if (req.rows.length === 0) return null;
  return toSummary(db, req.rows[0]);
}

async function toSummary(db: Client, row: Record<string, unknown>): Promise<ClearanceRequestSummary> {
  const id = Number(row.id);
  const approvals = await db.execute({
    sql: `SELECT ca.id, ca.department_ref, cd.name, cd.display_name, cd.sort_order, cd.is_required,
                 ca.status, ca.officer_ref, a.full_name AS officer_name, ca.remarks, ca.reviewed_at
          FROM clearance_approvals ca
          JOIN clearance_departments cd ON cd.id = ca.department_ref
          LEFT JOIN administrators a ON a.id = ca.officer_ref
          WHERE ca.clearance_request_ref = ?
          ORDER BY cd.sort_order, cd.name`,
    args: [id],
  });
  return {
    id,
    trackingNumber: String(row.tracking_number),
    qrPublicId: row.qr_public_id ? String(row.qr_public_id) : null,
    status: String(row.status),
    reason: String(row.reason),
    departureDate: row.departure_date ? String(row.departure_date) : null,
    returnDate: row.return_date ? String(row.return_date) : null,
    fullName: String(row.full_name),
    studentId: String(row.student_id),
    department: String(row.department),
    academicYear: String(row.academic_year),
    fullyApprovedAt: row.fully_approved_at ? String(row.fully_approved_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at),
    approvals: approvals.rows.map((r) => ({
      id: Number(r.id),
      departmentRef: Number(r.department_ref),
      department: String(r.name),
      displayName: String(r.display_name),
      sortOrder: Number(r.sort_order),
      isRequired: Number(r.is_required) === 1,
      status: String(r.status),
      officerRef: r.officer_ref == null ? null : Number(r.officer_ref),
      officerName: r.officer_name == null ? null : String(r.officer_name),
      remarks: r.remarks == null ? null : String(r.remarks),
      reviewedAt: r.reviewed_at == null ? null : String(r.reviewed_at),
    })),
  };
}

/** All pending approvals grouped by department, for the clearance officer page. */
export interface PendingApprovalGroup {
  departmentRef: number;
  department: string;
  displayName: string;
  sortOrder: number;
  isRequired: boolean;
  clearanceRequests: ClearanceApprovalWithRequest[];
}

export interface ClearanceApprovalWithRequest {
  approvalId: number;
  clearanceRequestId: number;
  trackingNumber: string;
  studentId: string;
  fullName: string;
  department: string;
  academicYear: string;
  reason: string;
  departureDate: string | null;
  returnDate: string | null;
  status: string;
  officerRef: number | null;
  officerName: string | null;
  remarks: string | null;
}

export async function getPendingApprovalsForOfficer(
  db: Client,
): Promise<PendingApprovalGroup[]> {
  const depts = await db.execute({
    sql: `SELECT id, name, display_name, sort_order, is_required
          FROM clearance_departments
          WHERE status = 'active'
          ORDER BY sort_order, name`,
  });
  const groups: PendingApprovalGroup[] = depts.rows.map((d) => ({
    departmentRef: Number(d.id),
    department: String(d.name),
    displayName: String(d.display_name),
    sortOrder: Number(d.sort_order),
    isRequired: Number(d.is_required) === 1,
    clearanceRequests: [],
  }));

  const rows = await db.execute({
    sql: `SELECT ca.id AS approval_id, ca.clearance_request_ref, ca.department_ref, ca.status,
                 ca.officer_ref, a.full_name AS officer_name, ca.remarks,
                 cr.tracking_number, cr.student_ref, cr.full_name, cr.student_id, cr.department,
                 cr.academic_year, cr.reason, cr.departure_date, cr.return_date
          FROM clearance_approvals ca
          JOIN clearance_requests cr ON cr.id = ca.clearance_request_ref
          JOIN students s ON s.id = cr.student_ref
          LEFT JOIN administrators a ON a.id = ca.officer_ref
          WHERE ca.status = 'pending'
          ORDER BY ca.department_ref, cr.created_at`,
  });
  for (const row of rows.rows) {
    const deptRef = Number(row.department_ref);
    const group = groups.find((g) => g.departmentRef === deptRef);
    if (!group) continue;
    group.clearanceRequests.push({
      approvalId: Number(row.approval_id),
      clearanceRequestId: Number(row.clearance_request_ref),
      trackingNumber: String(row.tracking_number),
      studentId: String(row.student_id),
      fullName: String(row.full_name),
      department: String(row.department),
      academicYear: String(row.academic_year),
      reason: String(row.reason),
      departureDate: row.departure_date ? String(row.departure_date) : null,
      returnDate: row.return_date ? String(row.return_date) : null,
      status: String(row.status),
      officerRef: row.officer_ref == null ? null : Number(row.officer_ref),
      officerName: row.officer_name == null ? null : String(row.officer_name),
      remarks: row.remarks == null ? null : String(row.remarks),
    });
  }
  return groups;
}

export interface CreateClearanceInput {
  studentRef: number;
  fullName: string;
  studentId: string;
  department: string;
  academicYear: string;
  reason: string;
  departureDate: string;
  returnDate: string | null;
}

export async function createClearanceRequest(
  db: Client,
  input: CreateClearanceInput,
): Promise<{ ok: true; request: ClearanceRequestSummary } | { ok: false; errorCode: string; message: string }> {
  // One active clearance per student is enforced by the partial unique index.
  const now = isoSeconds(new Date());
  const tracking = trackingNumber();
  const qrPublic = qrPublicId();

  const tx = await db.transaction("write");
  try {
    const existing = await tx.execute({
      sql: `SELECT id FROM clearance_requests
            WHERE student_ref = ? AND status NOT IN ('fully_approved','rejected','used','expired','cancelled')
            LIMIT 1`,
      args: [input.studentRef],
    });
    if (existing.rows.length > 0) {
      await tx.rollback();
      return {
        ok: false,
        errorCode: "DUPLICATE_ACTIVE_CLEARANCE",
        message: "You already have an active clearance request. Contact the registrar if you need a new one.",
      };
    }

    let insertId: number | null = null;
    const created = await tx.execute({
      sql: `INSERT INTO clearance_requests
            (tracking_number, qr_public_id, qr_token_hash, student_ref, full_name, student_id,
             department, academic_year, reason, departure_date, return_date, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?)`,
      args: [
        tracking,
        qrPublic,
        "", // filled once fully approved
        input.studentRef,
        input.fullName,
        input.studentId,
        input.department,
        input.academicYear,
        input.reason,
        input.departureDate,
        input.returnDate ?? null,
        now,
        now,
      ],
    });
    insertId = Number(created.lastInsertRowid);

    // Pending approval for every active required department.
    const depts = await tx.execute({
      sql: `SELECT id, display_name, sort_order, is_required
            FROM clearance_departments
            WHERE status = 'active' AND is_required = 1
            ORDER BY sort_order, id`,
    });
    for (const d of depts.rows) {
      await tx.execute({
        sql: `INSERT INTO clearance_approvals
              (clearance_request_ref, department_ref, status, created_at, updated_at)
              VALUES (?, ?, 'pending', ?, ?)`,
        args: [insertId, Number(d.id), now, now],
      });
    }

    await tx.execute({
      sql: `INSERT INTO clearance_status_history
            (clearance_request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
            VALUES (?, NULL, 'submitted', 'student', ?, ?, ?)`,
      args: [insertId, input.studentRef, "Exit clearance submitted for approval.", now],
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }

  const request = await getMyClearance(db, input.studentRef);
  return { ok: true, request: request! };
}

export interface ApproveClearanceInput {
  clearanceRequestId: number;
  departmentRef: number;
  officerRef: number;
  decision: "approve" | "reject";
  remarks: string | null;
}

export async function approveClearance(
  db: Client,
  input: ApproveClearanceInput,
): Promise<{
  ok: true;
  decision: string;
  fullyApproved: boolean;
  request: ClearanceRequestSummary;
} | { ok: false; errorCode: string; message: string }> {
  const tx = await db.transaction("write");
  let fullyApproved = false;
  try {
    const approval = await tx.execute({
      sql: `SELECT ca.id, ca.status, cr.status AS request_status, cr.student_ref
            FROM clearance_approvals ca
            JOIN clearance_requests cr ON cr.id = ca.clearance_request_ref
            WHERE ca.clearance_request_ref = ? AND ca.department_ref = ?`,
      args: [input.clearanceRequestId, input.departmentRef],
    });
    if (approval.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND", message: "No approval record for this department and clearance." };
    }
    const row = approval.rows[0];
    if (String(row.status) !== "pending") {
      await tx.rollback();
      return { ok: false, errorCode: "ALREADY_REVIEWED", message: "This department has already reviewed the clearance." };
    }
    if (String(row.request_status) !== "submitted" && String(row.request_status) !== "partially_approved") {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_REVIEWABLE", message: "This clearance is not in a reviewable state." };
    }

    const now = isoSeconds(new Date());
    const newStatus = input.decision === "approve" ? "approved" : "rejected";
    await tx.execute({
      sql: `UPDATE clearance_approvals SET status = ?, reviewed_at = ?, remarks = ?, updated_at = ?
            WHERE id = ?`,
      args: [newStatus, now, input.remarks ?? null, now, Number(row.id)],
    });

    // History row for the department decision.
    await tx.execute({
      sql: `INSERT INTO clearance_status_history
            (clearance_request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
            VALUES (?, ?, ?, 'officer', ?, ?, ?)`,
      args: [input.clearanceRequestId, String(row.request_status),
             input.decision === "approve" ? "partially_approved" : "rejected",
             input.officerRef, `${input.decision} by ${input.departmentRef}`, now],
    });

    // Determine whether all required departments have approved.
    const required = await tx.execute({
      sql: `SELECT COUNT(*) AS c FROM clearance_departments
            WHERE status = 'active' AND is_required = 1`,
    });
    const requiredCount = Number(required.rows[0].c);
    const approvedCount = await tx.execute({
      sql: `SELECT COUNT(*) AS c FROM clearance_approvals ca
            JOIN clearance_departments cd ON cd.id = ca.department_ref
            WHERE ca.clearance_request_ref = ? AND cd.is_required = 1 AND cd.status = 'active' AND ca.status = 'approved'`,
      args: [input.clearanceRequestId],
    });
    const allApproved = Number(approvedCount.rows[0].c) >= requiredCount;

    if (allApproved) {
      const qrPublicIdRow = await tx.execute({
        sql: "SELECT qr_public_id FROM clearance_requests WHERE id = ?",
        args: [input.clearanceRequestId],
      });
      const publicId = String(qrPublicIdRow.rows[0].qr_public_id);
      const token = deriveClearanceToken(publicId);
      const expiresAt = isoSeconds(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)); // 30 days valid
      await tx.execute({
        sql: `UPDATE clearance_requests
              SET status = 'fully_approved', qr_token_hash = ?, fully_approved_at = ?, expires_at = ?, updated_at = ?
              WHERE id = ?`,
        args: [hashToken(token), now, expiresAt, now, input.clearanceRequestId],
      });
      fullyApproved = true;

      await tx.execute({
        sql: `INSERT INTO clearance_status_history
              (clearance_request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
              VALUES (?, 'partially_approved', 'fully_approved', 'officer', ?, 'All required offices approved.', ?)`,
        args: [input.clearanceRequestId, input.officerRef, now],
      });
    } else {
      await tx.execute({
        sql: `UPDATE clearance_requests
              SET status = 'partially_approved', updated_at = ?
              WHERE id = ?`,
        args: [now, input.clearanceRequestId],
      });
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }

  const request = await getMyClearance(db, Number((await db.execute({
    sql: "SELECT student_ref FROM clearance_requests WHERE id = ?",
    args: [input.clearanceRequestId],
  })).rows[0].student_ref));
  return { ok: true, decision: input.decision, fullyApproved, request: request! };
}

interface VerifyClearanceInput {
  publicId: string;
  token: string;
}

export async function verifyClearance(
  db: Client,
  input: VerifyClearanceInput,
): Promise<{
  valid: boolean;
  reason: "valid" | "invalid_token" | "not_found" | "expired" | "used" | "not_approved";
  clearance?: ClearanceRequestSummary;
}> {
  if (!input.token || input.token.length > 128) {
    return { valid: false, reason: "invalid_token" };
  }
  const row = await db.execute({
    sql: `SELECT cr.*, s.status AS student_status
          FROM clearance_requests cr
          JOIN students s ON s.id = cr.student_ref
          WHERE cr.qr_public_id = ?`,
    args: [input.publicId],
  });
  if (row.rows.length === 0) {
    return { valid: false, reason: "not_found" };
  }
  const r = row.rows[0];
  const storedHash = String(r.qr_token_hash);
  const expectedToken = deriveClearanceToken(input.publicId);
  const tokenOk = tokenEquals(expectedToken, input.token);
  const hashOk = Boolean(storedHash) && storedHash === hashToken(input.token);
  if (!tokenOk || !hashOk) {
    return { valid: false, reason: "invalid_token" };
  }
  if (String(r.status) !== "fully_approved") {
    return { valid: false, reason: "not_approved" };
  }
  if (String(r.student_status) !== "active") {
    return { valid: false, reason: "not_approved" };
  }
  if (r.expires_at && String(r.expires_at) <= isoSeconds(new Date())) {
    return { valid: false, reason: "expired" };
  }
  return { valid: true, reason: "valid", clearance: await toSummary(db, r) };
}

/** Record a public verification attempt (audit only; never breaks verification). */
export async function recordClearanceVerifyEvent(
  db: Client,
  input: {
    clearanceRef: number | null;
    publicId: string;
    result: "valid" | "invalid_token" | "not_found" | "expired" | "used" | "not_approved";
    ipHash: string | null;
    userAgent: string | null;
  },
): Promise<void> {
  try {
    await db.execute({
      sql: `INSERT INTO clearance_verification_events
            (clearance_ref, public_id, result, ip_hash, user_agent)
            VALUES (?, ?, ?, ?, ?)`,
      args: [input.clearanceRef, input.publicId, input.result, input.ipHash, input.userAgent],
    });
  } catch {
    /* audit failure must never break verification */
  }
}
