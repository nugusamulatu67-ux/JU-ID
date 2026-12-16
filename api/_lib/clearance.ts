import { randomInt } from "node:crypto";
import type { Client } from "@libsql/client";
import { isoSeconds } from "./session.js";

/** Shared constants + helpers for Campus Clearance. */

export const CLEARANCE_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "partially_approved",
  "rejected",
  "fully_approved",
  "used",
  "expired",
  "cancelled",
] as const;

export type ClearanceStatus = (typeof CLEARANCE_STATUSES)[number];

export const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "requires_info",
] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const GATE_RESULTS = [
  "authorized",
  "not_approved",
  "rejected",
  "expired",
  "already_used",
  "invalid",
] as const;

export type GateResult = (typeof GATE_RESULTS)[number];

const TRACKING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous 0/O/1/I

export function generateClearanceTrackingNumber(): string {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += TRACKING_ALPHABET[randomInt(0, TRACKING_ALPHABET.length)];
  }
  return `CLR-${new Date().getUTCFullYear()}-${suffix}`;
}

export function generateCostSharingTrackingNumber(): string {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += TRACKING_ALPHABET[randomInt(0, TRACKING_ALPHABET.length)];
  }
  return `CSF-${new Date().getUTCFullYear()}-${suffix}`;
}

export interface ClearanceSettings {
  allowMultipleActive: boolean;
  clearanceValidityDays: number;
  singleUseClearance: boolean;
  requireAllDepartments: boolean;
  autoExpireAfterDeparture: boolean;
}

export async function getClearanceSettings(db: Client): Promise<ClearanceSettings> {
  const r = await db.execute({ sql: "SELECT * FROM clearance_settings WHERE id = 1" });
  if (r.rows.length === 0) {
    return {
      allowMultipleActive: false,
      clearanceValidityDays: 30,
      singleUseClearance: true,
      requireAllDepartments: true,
      autoExpireAfterDeparture: true,
    };
  }
  const row = r.rows[0];
  return {
    allowMultipleActive: Number(row.allow_multiple_active) === 1,
    clearanceValidityDays: Number(row.clearance_validity_days),
    singleUseClearance: Number(row.single_use_clearance) === 1,
    requireAllDepartments: Number(row.require_all_departments) === 1,
    autoExpireAfterDeparture: Number(row.auto_expire_after_departure) === 1,
  };
}

export interface ClearanceDepartment {
  id: number;
  name: string;
  displayName: string;
  description: string | null;
  isRequired: boolean;
  sortOrder: number;
  status: string;
}

export async function getActiveClearanceDepartments(db: Client): Promise<ClearanceDepartment[]> {
  const r = await db.execute({
    sql: `SELECT id, name, display_name, description, is_required, sort_order, status
          FROM clearance_departments WHERE status = 'active' ORDER BY sort_order, id`,
    args: [],
  });
  return r.rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    displayName: String(row.display_name),
    description: row.description ? String(row.description) : null,
    isRequired: Number(row.is_required) === 1,
    sortOrder: Number(row.sort_order),
    status: String(row.status),
  }));
}

export async function getRequiredDepartments(db: Client): Promise<ClearanceDepartment[]> {
  const all = await getActiveClearanceDepartments(db);
  return all.filter((d) => d.isRequired);
}

export interface ClearanceRequest {
  id: number;
  trackingNumber: string;
  studentRef: number;
  departureDate: string;
  returnDate: string | null;
  reason: string | null;
  status: ClearanceStatus;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  fullyApprovedAt: string | null;
  expiresAt: string | null;
}

const CLEARANCE_COLUMNS =
  "id, tracking_number, student_ref, departure_date, return_date, reason, status, admin_note, created_at, updated_at, submitted_at, fully_approved_at, expires_at";

function toClearanceRequest(row: Record<string, unknown>): ClearanceRequest {
  return {
    id: Number(row.id),
    trackingNumber: String(row.tracking_number),
    studentRef: Number(row.student_ref),
    departureDate: String(row.departure_date),
    returnDate: row.return_date ? String(row.return_date) : null,
    reason: row.reason ? String(row.reason) : null,
    status: String(row.status) as ClearanceStatus,
    adminNote: row.admin_note ? String(row.admin_note) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    fullyApprovedAt: row.fully_approved_at ? String(row.fully_approved_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
  };
}

export async function createClearanceRequest(
  db: Client,
  input: {
    studentRef: number;
    departureDate: string;
    returnDate: string | null;
    reason: string | null;
  }
): Promise<ClearanceRequest> {
  const now = isoSeconds(new Date());
  const trackingNumber = generateClearanceTrackingNumber();
  const settings = await getClearanceSettings(db);
  const expiresAt = new Date(input.departureDate);
  expiresAt.setUTCDate(expiresAt.getUTCDate() + settings.clearanceValidityDays);
  const expiresAtIso = isoSeconds(expiresAt);

  const inserted = await db.execute({
    sql: `INSERT INTO clearance_requests (tracking_number, student_ref, departure_date, return_date, reason, status, expires_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?)
          RETURNING ${CLEARANCE_COLUMNS}`,
    args: [trackingNumber, input.studentRef, input.departureDate, input.returnDate, input.reason, expiresAtIso, now, now],
  });
  return toClearanceRequest(inserted.rows[0] as Record<string, unknown>);
}

export async function getClearanceRequest(db: Client, id: number): Promise<ClearanceRequest | null> {
  const r = await db.execute({
    sql: `SELECT ${CLEARANCE_COLUMNS} FROM clearance_requests WHERE id = ?`,
    args: [id],
  });
  return r.rows.length ? toClearanceRequest(r.rows[0] as Record<string, unknown>) : null;
}

export async function getClearanceRequestByTracking(db: Client, trackingNumber: string): Promise<ClearanceRequest | null> {
  const r = await db.execute({
    sql: `SELECT ${CLEARANCE_COLUMNS} FROM clearance_requests WHERE tracking_number = ?`,
    args: [trackingNumber],
  });
  return r.rows.length ? toClearanceRequest(r.rows[0] as Record<string, unknown>) : null;
}

export async function getActiveClearanceForStudent(db: Client, studentId: number): Promise<ClearanceRequest | null> {
  const r = await db.execute({
    sql: `SELECT ${CLEARANCE_COLUMNS} FROM clearance_requests
          WHERE student_ref = ? AND status NOT IN ('fully_approved','rejected','used','expired','cancelled')
          ORDER BY id DESC LIMIT 1`,
    args: [studentId],
  });
  return r.rows.length ? toClearanceRequest(r.rows[0] as Record<string, unknown>) : null;
}

export async function getStudentClearanceHistory(db: Client, studentId: number, limit = 20, offset = 0): Promise<ClearanceRequest[]> {
  const r = await db.execute({
    sql: `SELECT ${CLEARANCE_COLUMNS} FROM clearance_requests
          WHERE student_ref = ? ORDER BY id DESC LIMIT ? OFFSET ?`,
    args: [studentId, limit, offset],
  });
  return r.rows.map((row) => toClearanceRequest(row as Record<string, unknown>));
}

export interface ClearanceApproval {
  id: number;
  clearanceRequestRef: number;
  departmentRef: number;
  officerRef: number | null;
  status: ApprovalStatus;
  remarks: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  departmentName?: string;
  departmentDisplayName?: string;
  officerName?: string;
}

/** A pending approval enriched with the student + request context an officer needs to act on it. */
export interface ClearanceApprovalWithStudent extends ClearanceApproval {
  departmentName: string;
  departmentDisplayName: string;
  student: {
    studentId: string;
    fullName: string;
    department: string;
    academicYear: string;
    profilePhotoUrl: string | null;
  };
  trackingNumber: string | null;
  departureDate: string | null;
  returnDate: string | null;
  reason: string | null;
}

const APPROVAL_COLUMNS =
  "id, clearance_request_ref, department_ref, officer_ref, status, remarks, reviewed_at, created_at, updated_at";

function toClearanceApproval(row: Record<string, unknown>): ClearanceApproval {
  return {
    id: Number(row.id),
    clearanceRequestRef: Number(row.clearance_request_ref),
    departmentRef: Number(row.department_ref),
    officerRef: row.officer_ref ? Number(row.officer_ref) : null,
    status: String(row.status) as ApprovalStatus,
    remarks: row.remarks ? String(row.remarks) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function createApprovalRecordsForRequest(
  db: Client,
  clearanceRequestId: number
): Promise<void> {
  const departments = await getRequiredDepartments(db);
  const now = isoSeconds(new Date());
  for (const dept of departments) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO clearance_approvals (clearance_request_ref, department_ref, status, created_at, updated_at)
            VALUES (?, ?, 'pending', ?, ?)`,
      args: [clearanceRequestId, dept.id, now, now],
    });
  }
}

export async function getApprovalsForRequest(db: Client, clearanceRequestId: number): Promise<ClearanceApproval[]> {
  const r = await db.execute({
    // Fully qualified columns (joined tables share a `status` column).
    sql: `SELECT a.id, a.clearance_request_ref, a.department_ref, a.officer_ref, a.status, a.remarks, a.reviewed_at, a.created_at, a.updated_at,
                 d.name as department_name, d.display_name as department_display_name,
                 adm.full_name as officer_name
          FROM clearance_approvals a
          JOIN clearance_departments d ON d.id = a.department_ref
          LEFT JOIN administrators adm ON adm.id = a.officer_ref
          WHERE a.clearance_request_ref = ?
          ORDER BY d.sort_order, d.id`,
    args: [clearanceRequestId],
  });
  return r.rows.map((row) => ({
    ...toClearanceApproval(row as Record<string, unknown>),
    departmentName: String(row.department_name),
    departmentDisplayName: String(row.department_display_name),
    officerName: row.officer_name ? String(row.officer_name) : undefined,
  }));
}

export async function getApproval(db: Client, clearanceRequestId: number, departmentId: number): Promise<ClearanceApproval | null> {
  const r = await db.execute({
    sql: `SELECT ${APPROVAL_COLUMNS} FROM clearance_approvals WHERE clearance_request_ref = ? AND department_ref = ?`,
    args: [clearanceRequestId, departmentId],
  });
  return r.rows.length ? toClearanceApproval(r.rows[0] as Record<string, unknown>) : null;
}

export async function updateApproval(
  db: Client,
  clearanceRequestId: number,
  departmentId: number,
  input: {
    officerRef: number;
    status: ApprovalStatus;
    remarks: string | null;
  }
): Promise<ClearanceApproval> {
  const now = isoSeconds(new Date());
  const reviewedAt = input.status === "pending" ? null : now;
  const updated = await db.execute({
    sql: `UPDATE clearance_approvals
          SET status = ?, officer_ref = ?, remarks = ?, reviewed_at = ?, updated_at = ?
          WHERE clearance_request_ref = ? AND department_ref = ?
          RETURNING ${APPROVAL_COLUMNS}`,
    args: [input.status, input.officerRef, input.remarks, reviewedAt, now, clearanceRequestId, departmentId],
  });
  if (updated.rows.length === 0) {
    throw new Error("Approval record not found");
  }
  return toClearanceApproval(updated.rows[0] as Record<string, unknown>);
}

export async function recalculateClearanceStatus(
  db: Client,
  clearanceRequestId: number,
  changedByType: "system" | "student" | "admin" | "officer",
  changedByRef: number | null,
  note?: string
): Promise<ClearanceStatus> {
  const request = await getClearanceRequest(db, clearanceRequestId);
  if (!request) throw new Error("Clearance request not found");

  const approvals = await getApprovalsForRequest(db, clearanceRequestId);
  const settings = await getClearanceSettings(db);

  let newStatus: ClearanceStatus;
  const hasRejected = approvals.some((a) => a.status === "rejected");
  const hasRequiresInfo = approvals.some((a) => a.status === "requires_info");
  const allApproved = approvals.length > 0 && approvals.every((a) => a.status === "approved");
  const requiredCount = approvals.filter((a) => {
    // Only count required departments if setting enabled
    return settings.requireAllDepartments ? true : true; // all departments in approvals are required by design
  }).length;
  const approvedCount = approvals.filter((a) => a.status === "approved").length;

  if (hasRejected) {
    newStatus = "rejected";
  } else if (hasRequiresInfo) {
    newStatus = "under_review";
  } else if (allApproved) {
    newStatus = "fully_approved";
  } else if (approvedCount > 0) {
    newStatus = "partially_approved";
  } else {
    newStatus = "under_review";
  }

  const fromStatus = request.status;
  if (fromStatus !== newStatus) {
    const now = isoSeconds(new Date());
    const updates: string[] = ["status = ?", "updated_at = ?"];
    const args: (string | number | boolean | null)[] = [newStatus, now];
    if (newStatus === "fully_approved") {
      updates.push("fully_approved_at = ?");
      args.push(now);
    }
    if (newStatus === "rejected" || newStatus === "fully_approved") {
      updates.push("submitted_at = ?");
      args.push(request.submittedAt || now);
    }
    args.push(clearanceRequestId);
    await db.execute({
      sql: `UPDATE clearance_requests SET ${updates.join(", ")} WHERE id = ?`,
      args,
    });

    await db.execute({
      sql: `INSERT INTO clearance_status_history (clearance_request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [clearanceRequestId, fromStatus, newStatus, changedByType, changedByRef, note ?? null, now],
    });
  }

  return newStatus;
}

export async function transitionClearanceRequest(
  db: Client,
  clearanceRequestId: number,
  toStatus: ClearanceStatus,
  changedByType: "system" | "student" | "admin" | "officer",
  changedByRef: number | null,
  note?: string,
  adminNote?: string | null
): Promise<{ ok: boolean; fromStatus?: ClearanceStatus; errorCode?: string; message?: string }> {
  const request = await getClearanceRequest(db, clearanceRequestId);
  if (!request) return { ok: false, errorCode: "NOT_FOUND", message: "Clearance request not found" };

  const allowedTransitions: Record<ClearanceStatus, ClearanceStatus[]> = {
    draft: ["submitted", "cancelled"],
    submitted: ["under_review", "cancelled"],
    under_review: ["partially_approved", "rejected", "cancelled"],
    partially_approved: ["fully_approved", "rejected", "cancelled"],
    rejected: [], // terminal
    fully_approved: ["used", "expired", "cancelled"],
    used: ["expired"], // terminal-ish
    expired: [], // terminal
    cancelled: [], // terminal
  };

  const allowed = allowedTransitions[request.status] || [];
  if (!allowed.includes(toStatus)) {
    return {
      ok: false,
      errorCode: "INVALID_TRANSITION",
      fromStatus: request.status,
      message: `Cannot move from '${request.status}' to '${toStatus}'. Allowed: ${allowed.join(", ") || "none"}.`,
    };
  }

  const now = isoSeconds(new Date());
  const updates: string[] = ["status = ?", "updated_at = ?"];
  const args: (string | number | boolean | null)[] = [toStatus, now];
  if (adminNote != null) {
    updates.push("admin_note = ?");
    args.push(adminNote);
  }
  if (toStatus === "submitted") {
    updates.push("submitted_at = ?");
    args.push(now);
  }
  if (toStatus === "fully_approved") {
    updates.push("fully_approved_at = ?");
    args.push(now);
    const settings = await getClearanceSettings(db);
    const expiresAt = new Date();
    expiresAt.setUTCDate(expiresAt.getUTCDate() + settings.clearanceValidityDays);
    updates.push("expires_at = ?");
    args.push(isoSeconds(expiresAt));
  }
  args.push(clearanceRequestId);

  await db.execute({
    sql: `UPDATE clearance_requests SET ${updates.join(", ")} WHERE id = ?`,
    args,
  });

  await db.execute({
    sql: `INSERT INTO clearance_status_history (clearance_request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [clearanceRequestId, request.status, toStatus, changedByType, changedByRef, note ?? null, now],
  });

  return { ok: true, fromStatus: request.status };
}

export interface GateVerification {
  id: number;
  clearanceRequestRef: number;
  securityOfficerRef: number;
  gateLocation: string | null;
  verificationResult: GateResult;
  departureRecordedAt: string;
  notes: string | null;
  ipHash: string | null;
  userAgent: string | null;
}

const GATE_COLUMNS =
  "id, clearance_request_ref, security_officer_ref, gate_location, verification_result, departure_recorded_at, notes, ip_hash, user_agent, created_at";

function toGateVerification(row: Record<string, unknown>): GateVerification {
  return {
    id: Number(row.id),
    clearanceRequestRef: Number(row.clearance_request_ref),
    securityOfficerRef: Number(row.security_officer_ref),
    gateLocation: row.gate_location ? String(row.gate_location) : null,
    verificationResult: String(row.verification_result) as GateResult,
    departureRecordedAt: String(row.departure_recorded_at),
    notes: row.notes ? String(row.notes) : null,
    ipHash: row.ip_hash ? String(row.ip_hash) : null,
    userAgent: row.user_agent ? String(row.user_agent) : null,
  };
}

export async function recordGateVerification(
  db: Client,
  input: {
    clearanceRequestRef: number;
    securityOfficerRef: number;
    gateLocation: string | null;
    verificationResult: GateResult;
    notes: string | null;
    ipHash: string | null;
    userAgent: string | null;
  }
): Promise<GateVerification> {
  const now = isoSeconds(new Date());
  const inserted = await db.execute({
    sql: `INSERT INTO gate_verifications (clearance_request_ref, security_officer_ref, gate_location, verification_result, notes, ip_hash, user_agent, departure_recorded_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          RETURNING ${GATE_COLUMNS}`,
    args: [
      input.clearanceRequestRef,
      input.securityOfficerRef,
      input.gateLocation,
      input.verificationResult,
      input.notes,
      input.ipHash,
      input.userAgent,
      now,
      now,
    ],
  });
  return toGateVerification(inserted.rows[0] as Record<string, unknown>);
}

export async function getGateVerificationsForRequest(db: Client, clearanceRequestId: number): Promise<GateVerification[]> {
  const r = await db.execute({
    sql: `SELECT ${GATE_COLUMNS} FROM gate_verifications WHERE clearance_request_ref = ? ORDER BY departure_recorded_at DESC`,
    args: [clearanceRequestId],
  });
  return r.rows.map((row) => toGateVerification(row as Record<string, unknown>));
}

export async function getGateVerificationsByOfficer(db: Client, officerId: number, limit = 50): Promise<GateVerification[]> {
  const r = await db.execute({
    sql: `SELECT ${GATE_COLUMNS} FROM gate_verifications WHERE security_officer_ref = ? ORDER BY departure_recorded_at DESC LIMIT ?`,
    args: [officerId, limit],
  });
  return r.rows.map((row) => toGateVerification(row as Record<string, unknown>));
}

export interface DepartmentOfficer {
  id: number;
  departmentRef: number;
  adminRef: number;
  role: string;
  status: string;
  departmentName?: string;
  adminName?: string;
  adminEmail?: string;
}

export async function getOfficersForDepartment(db: Client, departmentId: number): Promise<DepartmentOfficer[]> {
  const r = await db.execute({
    sql: `SELECT o.id, o.department_ref, o.admin_ref, o.role, o.status,
                 d.name as department_name, a.full_name as admin_name, a.email as admin_email
          FROM department_officers o
          JOIN clearance_departments d ON d.id = o.department_ref
          JOIN administrators a ON a.id = o.admin_ref
          WHERE o.department_ref = ? AND o.status = 'active' AND a.status = 'active'
          ORDER BY o.role DESC, a.full_name`,
    args: [departmentId],
  });
  return r.rows.map((row) => ({
    id: Number(row.id),
    departmentRef: Number(row.department_ref),
    adminRef: Number(row.admin_ref),
    role: String(row.role),
    status: String(row.status),
    departmentName: String(row.department_name),
    adminName: String(row.admin_name),
    adminEmail: String(row.admin_email),
  }));
}

export async function getDepartmentForOfficer(db: Client, adminId: number): Promise<ClearanceDepartment | null> {
  const r = await db.execute({
    sql: `SELECT d.id, d.name, d.display_name, d.description, d.is_required, d.sort_order, d.status
          FROM department_officers o
          JOIN clearance_departments d ON d.id = o.department_ref
          WHERE o.admin_ref = ? AND o.status = 'active' AND d.status = 'active'
          LIMIT 1`,
    args: [adminId],
  });
  if (r.rows.length === 0) return null;
  const row = r.rows[0];
  return {
    id: Number(row.id),
    name: String(row.name),
    displayName: String(row.display_name),
    description: row.description ? String(row.description) : null,
    isRequired: Number(row.is_required) === 1,
    sortOrder: Number(row.sort_order),
    status: String(row.status),
  };
}

export async function getAllDepartmentsWithOfficers(db: Client): Promise<(ClearanceDepartment & { officers: DepartmentOfficer[] })[]> {
  const departments = await getActiveClearanceDepartments(db);
  const result = [];
  for (const dept of departments) {
    const officers = await getOfficersForDepartment(db, dept.id);
    result.push({ ...dept, officers });
  }
  return result;
}

export async function getPendingApprovalsForOfficer(db: Client, officerId: number): Promise<ClearanceApprovalWithStudent[]> {
  const dept = await getDepartmentForOfficer(db, officerId);
  if (!dept) return [];
  const r = await db.execute({
    // Fully qualified columns: several joined tables share a `status` column,
    // and unqualified names would collide (SQLITE_ERROR ambiguous column).
    sql: `SELECT a.id, a.clearance_request_ref, a.department_ref, a.officer_ref, a.status, a.remarks, a.reviewed_at, a.created_at, a.updated_at,
                 d.name as department_name, d.display_name as department_display_name,
                 cr.tracking_number, cr.departure_date, cr.return_date, cr.reason,
                 s.student_id, s.full_name, s.department as student_department, s.academic_year, s.profile_photo_url
          FROM clearance_approvals a
          JOIN clearance_requests cr ON cr.id = a.clearance_request_ref
          JOIN students s ON s.id = cr.student_ref
          JOIN clearance_departments d ON d.id = a.department_ref
          WHERE a.department_ref = ? AND a.status = 'pending' AND cr.status IN ('submitted','under_review','partially_approved')
          ORDER BY cr.created_at`,
    args: [dept.id],
  });
  return r.rows.map((row) => {
    const approval = toClearanceApproval(row as Record<string, unknown>);
    return {
      ...approval,
      departmentName: String(row.department_name),
      departmentDisplayName: String(row.department_display_name),
      // Student + request context the officer needs to act on the request
      student: {
        studentId: String(row.student_id),
        fullName: String(row.full_name),
        department: String(row.student_department),
        academicYear: String(row.academic_year),
        profilePhotoUrl: row.profile_photo_url ? String(row.profile_photo_url) : null,
      },
      trackingNumber: row.tracking_number ? String(row.tracking_number) : null,
      departureDate: row.departure_date ? String(row.departure_date) : null,
      returnDate: row.return_date ? String(row.return_date) : null,
      reason: row.reason ? String(row.reason) : null,
    };
  });
}

export interface ClearanceRequestWithApprovals extends ClearanceRequest {
  approvals: ClearanceApproval[];
  student?: {
    studentId: string;
    fullName: string;
    department: string;
    academicYear: string;
    profilePhotoUrl: string | null;
  };
}

export async function getClearanceRequestWithApprovals(db: Client, id: number): Promise<ClearanceRequestWithApprovals | null> {
  const request = await getClearanceRequest(db, id);
  if (!request) return null;

  const approvals = await getApprovalsForRequest(db, id);

  const studentResult = await db.execute({
    sql: "SELECT student_id, full_name, department, academic_year, profile_photo_url FROM students WHERE id = ?",
    args: [request.studentRef],
  });
  let student: ClearanceRequestWithApprovals["student"] | undefined;
  if (studentResult.rows.length) {
    const s = studentResult.rows[0];
    student = {
      studentId: String(s.student_id),
      fullName: String(s.full_name),
      department: String(s.department),
      academicYear: String(s.academic_year),
      profilePhotoUrl: s.profile_photo_url ? String(s.profile_photo_url) : null,
    };
  }

  return { ...request, approvals, student };
}

export async function getClearanceRequestsForAdmin(
  db: Client,
  opts: { status?: ClearanceStatus; department?: string; q?: string; limit?: number; offset?: number } = {}
): Promise<{ requests: (ClearanceRequest & { student: { fullName: string; studentId: string; department: string } })[]; total: number }> {
  const conditions: string[] = [];
  const args: (string | number | boolean | null)[] = [];
  if (opts.status) {
    conditions.push("cr.status = ?");
    args.push(opts.status);
  }
  if (opts.department) {
    conditions.push("s.department = ?");
    args.push(opts.department);
  }
  if (opts.q && opts.q.trim()) {
    const like = `%${opts.q.trim()}%`;
    conditions.push("(cr.tracking_number LIKE ? OR s.full_name LIKE ? OR s.student_id LIKE ?)");
    args.push(like, like, like);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const offset = Math.max(0, opts.offset ?? 0);

  const fromClause = `FROM clearance_requests cr LEFT JOIN students s ON s.id = cr.student_ref ${whereClause}`;

  const [totalResult, rows] = await Promise.all([
    db.execute({ sql: `SELECT COUNT(*) AS c ${fromClause}`, args }),
    db.execute({
      sql: `SELECT cr.id, cr.tracking_number, cr.student_ref, cr.departure_date, cr.return_date, cr.reason, cr.status, cr.admin_note, cr.created_at, cr.updated_at, cr.submitted_at, cr.fully_approved_at, cr.expires_at,
            s.full_name as student_full_name, s.student_id as student_student_id, s.department as student_department
            ${fromClause}
            ORDER BY cr.created_at DESC LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    }),
  ]);

  return {
    total: Number(totalResult.rows[0].c),
    requests: rows.rows.map((row) => ({
      ...toClearanceRequest(row as Record<string, unknown>),
      student: {
        fullName: String(row.student_full_name ?? ""),
        studentId: String(row.student_student_id ?? ""),
        department: String(row.student_department ?? ""),
      },
    })),
  };
}

export async function getClearanceStats(db: Client) {
  const [
    totalResult,
    pendingResult,
    underReviewResult,
    partiallyApprovedResult,
    fullyApprovedResult,
    rejectedResult,
    usedResult,
    expiredResult,
    deptStatsResult,
  ] = await Promise.all([
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'draft'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'under_review'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'partially_approved'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'fully_approved'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'rejected'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'used'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM clearance_requests WHERE status = 'expired'" }),
    db.execute({
      sql: `SELECT d.name, d.display_name,
                   COUNT(a.id) as total_approvals,
                   SUM(CASE WHEN a.status = 'pending' THEN 1 ELSE 0 END) as pending,
                   SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END) as approved,
                   SUM(CASE WHEN a.status = 'rejected' THEN 1 ELSE 0 END) as rejected,
                   SUM(CASE WHEN a.status = 'requires_info' THEN 1 ELSE 0 END) as requires_info
            FROM clearance_departments d
            LEFT JOIN clearance_approvals a ON a.department_ref = d.id
            WHERE d.status = 'active'
            GROUP BY d.id, d.name, d.display_name
            ORDER BY d.sort_order`,
    }),
  ]);

  const deptStats = deptStatsResult.rows.map((row) => ({
    name: String(row.name),
    displayName: String(row.display_name),
    totalApprovals: Number(row.total_approvals),
    pending: Number(row.pending),
    approved: Number(row.approved),
    rejected: Number(row.rejected),
    requiresInfo: Number(row.requires_info),
  }));

  return {
    total: Number(totalResult.rows[0].c),
    draft: Number(pendingResult.rows[0].c),
    underReview: Number(underReviewResult.rows[0].c),
    partiallyApproved: Number(partiallyApprovedResult.rows[0].c),
    fullyApproved: Number(fullyApprovedResult.rows[0].c),
    rejected: Number(rejectedResult.rows[0].c),
    used: Number(usedResult.rows[0].c),
    expired: Number(expiredResult.rows[0].c),
    deptStats,
  };
}

export async function queueClearanceNotification(
  db: Client,
  input: {
    studentRef: number;
    type: string;
    title: string;
    body: string;
    relatedRequestRef: number | null;
  }
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
          VALUES (?, 'email', ?, ?, ?, ?, 'pending')`,
    args: [input.studentRef, input.type, input.title, input.body, input.relatedRequestRef],
  });
}

export async function queueOfficerNotification(
  db: Client,
  input: {
    adminRef: number;
    type: string;
    title: string;
    body: string;
    relatedRequestRef: number | null;
  }
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO notifications (admin_ref, channel, type, title, body, related_request_ref, status)
          VALUES (?, 'email', ?, ?, ?, ?, 'pending')`,
    args: [input.adminRef, input.type, input.title, input.body, input.relatedRequestRef],
  });
}