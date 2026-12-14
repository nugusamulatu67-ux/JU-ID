import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/admin/students (admin session required)
 * Searchable/filterable student list. Password hashes are NEVER selected.
 * Query: q (name/email/student ID), department, year, status, limit (≤100), offset.
 * Also returns the distinct department and academic-year lists for filter dropdowns.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();

    const q = String(req.query?.q || "").trim();
    const department = String(req.query?.department || "").trim();
    const year = String(req.query?.year || "").trim();
    const status = String(req.query?.status || "").trim();
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20) || 20));
    const offset = Math.max(0, Number(req.query?.offset || 0) || 0);

    const where: string[] = [];
    const args: Array<string | number> = [];
    if (q) {
      where.push("(full_name LIKE ? OR email LIKE ? OR student_id LIKE ?)");
      args.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (department) { where.push("department = ?"); args.push(department); }
    if (year) { where.push("academic_year = ?"); args.push(year); }
    if (["active", "suspended", "inactive"].includes(status)) { where.push("status = ?"); args.push(status); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const [totalRow, rows, deptRows, yearRows] = await Promise.all([
      db.execute({ sql: `SELECT COUNT(*) AS c FROM students ${whereSql}`, args }),
      db.execute({
        sql: `SELECT id, student_id, full_name, email, department, academic_year, profile_photo_url, status, created_at
              FROM students ${whereSql} ORDER BY full_name ASC LIMIT ? OFFSET ?`,
        args: [...args, limit, offset],
      }),
      db.execute("SELECT DISTINCT department FROM students ORDER BY department ASC"),
      db.execute("SELECT DISTINCT academic_year FROM students ORDER BY academic_year ASC"),
    ]);

    sendJson(res, 200, {
      ok: true,
      total: Number(totalRow.rows[0].c),
      limit,
      offset,
      departments: deptRows.rows.map((r) => String(r.department)),
      years: yearRows.rows.map((r) => String(r.academic_year)),
      students: rows.rows.map((s) => ({
        id: Number(s.id),
        studentId: String(s.student_id),
        fullName: String(s.full_name),
        email: String(s.email),
        department: String(s.department),
        academicYear: String(s.academic_year),
        profilePhotoUrl: s.profile_photo_url ? String(s.profile_photo_url) : null,
        status: String(s.status),
        createdAt: String(s.created_at),
      })),
    });
  } catch {
    internalError(res, req);
  }
}
