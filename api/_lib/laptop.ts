import type { Client } from "@libsql/client";
import { getDigitalIdByPublicId } from "./digital-id.js";

export type LaptopStatus = "pending" | "approved" | "deactivated" | "rejected";

export interface LaptopRecord {
  id: number;
  studentRef: number;
  serialNumber: string;
  brand: string;
  model: string;
  description: string | null;
  status: LaptopStatus;
  registeredBy: number | null;
  approvedAt: string | null;
  approvedBy: number | null;
  deactivatedAt: string | null;
  deactivatedBy: number | null;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS =
  "id, student_ref, serial_number, brand, model, description, status, registered_by, approved_at, approved_by, deactivated_at, deactivated_by, created_at, updated_at";

type Executor = Pick<Client, "execute">;

function toRecord(row: Record<string, unknown>): LaptopRecord {
  return {
    id: Number(row.id),
    studentRef: Number(row.student_ref),
    serialNumber: String(row.serial_number),
    brand: String(row.brand),
    model: String(row.model),
    description: row.description ? String(row.description) : null,
    status: String(row.status) as LaptopStatus,
    registeredBy: row.registered_by ? Number(row.registered_by) : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    approvedBy: row.approved_by ? Number(row.approved_by) : null,
    deactivatedAt: row.deactivated_at ? String(row.deactivated_at) : null,
    deactivatedBy: row.deactivated_by ? Number(row.deactivated_by) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function toLaptopSummary(record: LaptopRecord) {
  return {
    id: record.id,
    serialNumber: record.serialNumber,
    brand: record.brand,
    model: record.model,
    description: record.description,
    status: record.status,
    createdAt: record.createdAt,
  };
}

/** Public-safe summary for verification (no email, no internal ids beyond serial). */
export function toLaptopVerificationSummary(record: LaptopRecord, owner: { studentId: string; fullName: string; department: string; academicYear: string; profilePhotoUrl: string | null }) {
  return {
    serialNumber: record.serialNumber,
    brand: record.brand,
    model: record.model,
    status: record.status,
    owner: {
      studentId: owner.studentId,
      fullName: owner.fullName,
      department: owner.department,
      academicYear: owner.academicYear,
      profilePhotoUrl: owner.profilePhotoUrl,
    },
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function getLaptopBySerial(db: Client, serialNumber: string): Promise<(LaptopRecord & { verificationTokenHash?: string }) | null> {
  const r = await db.execute({
    sql: `SELECT ${COLUMNS} FROM laptop_registrations WHERE serial_number = ?`,
    args: [serialNumber],
  });
  if (!r.rows.length) return null;
  return toRecord(r.rows[0] as Record<string, unknown>) as LaptopRecord;
}

export async function getLaptopsByStudent(db: Client, studentRef: number): Promise<LaptopRecord[]> {
  const r = await db.execute({
    sql: `SELECT ${COLUMNS} FROM laptop_registrations WHERE student_ref = ? ORDER BY id DESC`,
    args: [studentRef],
  });
  return r.rows.map((row) => toRecord(row as Record<string, unknown>));
}

export async function getStudentByStudentId(db: Client, studentId: string): Promise<{ id: number; studentId: string; fullName: string; email: string; department: string; academicYear: string; status: string } | null> {
  const r = await db.execute({
    sql: `SELECT id, student_id, full_name, email, department, academic_year, status FROM students WHERE student_id = ?`,
    args: [studentId],
  });
  if (!r.rows.length) return null;
  const s = r.rows[0];
  return {
    id: Number(s.id),
    studentId: String(s.student_id),
    fullName: String(s.full_name),
    email: String(s.email),
    department: String(s.department),
    academicYear: String(s.academic_year),
    status: String(s.status),
  };
}

const LAPTOP_COLUMNS_ALIASED =
  "l.id, l.student_ref, l.serial_number, l.brand, l.model, l.description, l.status, l.registered_by, l.approved_at, l.approved_by, l.deactivated_at, l.deactivated_by, l.created_at, l.updated_at";

export interface LaptopWithStudent extends LaptopRecord {
  student: {
    studentId: string;
    fullName: string;
    email: string;
    department: string;
    academicYear: string;
  };
}

export interface LaptopListResult {
  total: number;
  laptops: LaptopWithStudent[];
}

export async function listLaptops(
  db: Client,
  { q, status, limit, offset }: { q?: string; status?: string; limit: number; offset: number },
): Promise<LaptopListResult> {
  const conditions: string[] = [];
  const args: Array<string | number> = [];
  if (status && ["pending", "approved", "deactivated", "rejected"].includes(status)) {
    conditions.push("l.status = ?");
    args.push(status);
  }
  if (q) {
    conditions.push("(l.serial_number LIKE ? OR l.brand LIKE ? OR l.model LIKE ? OR s.full_name LIKE ? OR s.student_id LIKE ? OR s.email LIKE ?)");
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const joinSql = `FROM laptop_registrations l JOIN students s ON s.id = l.student_ref ${whereSql}`;

  const [totalRow, rows] = await Promise.all([
    db.execute({ sql: `SELECT COUNT(*) AS c ${joinSql}`, args }),
    db.execute({
      sql: `SELECT ${LAPTOP_COLUMNS_ALIASED}, s.student_id, s.full_name, s.email, s.department, s.academic_year
               ${joinSql}
               ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    }),
  ]);

  const laptops = rows.rows.map((row) => ({
    ...toRecord(row as Record<string, unknown>),
    student: {
      studentId: String(row.student_id),
      fullName: String(row.full_name),
      email: String(row.email),
      department: String(row.department),
      academicYear: String(row.academic_year),
    },
  }));

  return { total: Number(totalRow.rows[0].c), laptops };
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export interface RegisterInput {
  studentRef: number;
  serialNumber: string;
  brand: string;
  model: string;
  description?: string | null;
  registeredBy?: number | null;
}

export async function registerLaptop(
  exec: Executor,
  input: RegisterInput,
): Promise<LaptopRecord> {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const inserted = await exec.execute({
    sql: `INSERT INTO laptop_registrations (student_ref, serial_number, brand, model, description, status, registered_by, approved_at, approved_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?)
          RETURNING ${COLUMNS}`,
    args: [
      input.studentRef, input.serialNumber, input.brand, input.model,
      input.description ?? null, input.registeredBy ?? null, now,
      input.registeredBy ?? null, now, now,
    ],
  });
  return toRecord(inserted.rows[0] as Record<string, unknown>);
}

// ---------------------------------------------------------------------------
// Approval / deactivation
// ---------------------------------------------------------------------------

export interface ApproveResult {
  ok: boolean;
  errorCode?: "NOT_FOUND" | "NOT_PENDING";
  record?: LaptopRecord;
}

export async function approveLaptop(
  db: Client,
  laptopId: number,
  adminRef: number,
): Promise<ApproveResult> {
  const tx = await db.transaction("write");
  try {
    const found = await tx.execute({ sql: `SELECT ${COLUMNS} FROM laptop_registrations WHERE id = ?`, args: [laptopId] });
    if (found.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    const before = toRecord(found.rows[0] as Record<string, unknown>);
    if (before.status !== "pending") {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_PENDING", record: before };
    }
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const updated = await tx.execute({
      sql: `UPDATE laptop_registrations SET status = 'approved', approved_at = ?, approved_by = ?, updated_at = ?
            WHERE id = ? AND status = 'pending' RETURNING ${COLUMNS}`,
      args: [now, adminRef, now, laptopId],
    });
    if (updated.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_PENDING", record: before };
    }
    await tx.commit();
    return { ok: true, record: toRecord(updated.rows[0] as Record<string, unknown>) };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

export interface DeactivateResult {
  ok: boolean;
  errorCode?: "NOT_FOUND" | "NOT_ACTIVE";
  record?: LaptopRecord;
}

export async function deactivateLaptop(
  db: Client,
  laptopId: number,
  adminRef: number,
): Promise<DeactivateResult> {
  const tx = await db.transaction("write");
  try {
    const found = await tx.execute({ sql: `SELECT ${COLUMNS} FROM laptop_registrations WHERE id = ?`, args: [laptopId] });
    if (found.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    const before = toRecord(found.rows[0] as Record<string, unknown>);
    if (before.status !== "approved" && before.status !== "pending") {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_ACTIVE", record: before };
    }
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const updated = await tx.execute({
      sql: `UPDATE laptop_registrations SET status = 'deactivated', deactivated_at = ?, deactivated_by = ?, updated_at = ?
            WHERE id = ? AND status IN ('approved', 'pending') RETURNING ${COLUMNS}`,
      args: [now, adminRef, now, laptopId],
    });
    if (updated.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_ACTIVE", record: before };
    }
    await tx.commit();
    return { ok: true, record: toRecord(updated.rows[0] as Record<string, unknown>) };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Public verification
// ---------------------------------------------------------------------------

export async function verifyLaptopBySerial(
  db: Client,
  serialNumber: string,
): Promise<{ ok: boolean; valid: boolean; reason: string; laptop?: ReturnType<typeof toLaptopVerificationSummary> }> {
  const record = await getLaptopBySerial(db, serialNumber);
  if (!record) return { ok: true, valid: false, reason: "not_found" };
  if (record.status !== "approved") {
    const reasonMap: Record<LaptopStatus, string> = {
      pending: "pending",
      deactivated: "deactivated",
      rejected: "rejected",
      approved: "approved",
    };
    return { ok: true, valid: false, reason: reasonMap[record.status] };
  }

  const owner = await db.execute({
    sql: `SELECT student_id, full_name, department, academic_year, status, profile_photo_url FROM students WHERE id = ?`,
    args: [record.studentRef],
  });
  if (owner.rows.length === 0) return { ok: true, valid: false, reason: "not_found" };
  const s = owner.rows[0];
  if (String(s.status) !== "active") return { ok: true, valid: false, reason: "student_inactive" };

  return {
    ok: true,
    valid: true,
    reason: "valid",
    laptop: toLaptopVerificationSummary(record, {
      studentId: String(s.student_id),
      fullName: String(s.full_name),
      department: String(s.department),
      academicYear: String(s.academic_year),
      profilePhotoUrl: s.profile_photo_url ? String(s.profile_photo_url) : null,
    }),
  };
}
