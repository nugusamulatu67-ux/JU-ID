import type { Client } from "@libsql/client";

/** Student profile read-model shared by the Phase 4 API routes. */

export interface StudentProfile {
  id: number;
  studentId: string;
  fullName: string;
  email: string;
  department: string;
  academicYear: string;
  profilePhotoUrl: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS =
  "id, student_id, full_name, email, department, academic_year, profile_photo_url, status, created_at, updated_at";

export async function getStudentProfile(db: Client, studentId: number): Promise<StudentProfile | null> {
  const r = await db.execute({ sql: `SELECT ${COLUMNS} FROM students WHERE id = ?`, args: [studentId] });
  if (r.rows.length === 0) return null;
  const s = r.rows[0];
  return {
    id: Number(s.id),
    studentId: String(s.student_id),
    fullName: String(s.full_name),
    email: String(s.email),
    department: String(s.department),
    academicYear: String(s.academic_year),
    profilePhotoUrl: s.profile_photo_url ? String(s.profile_photo_url) : null,
    status: String(s.status),
    createdAt: String(s.created_at),
    updatedAt: String(s.updated_at),
  };
}
