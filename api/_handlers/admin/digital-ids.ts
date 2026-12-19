import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/admin/digital-ids (admin session required)
 * Filterable digital ID list for bulk management: q (public ID, student
 * name/ID/email), status (active|deactivated|replaced), department, year,
 * limit/offset. Joined with the owning student. Token hashes never exposed.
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
    const status = String(req.query?.status || "").trim();
    const department = String(req.query?.department || "").trim();
    const year = String(req.query?.year || "").trim();
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20) || 20));
    const offset = Math.max(0, Number(req.query?.offset || 0) || 0);

    const conditions: string[] = [];
    const args: Array<string | number> = [];
    if (["active", "deactivated", "replaced"].includes(status)) {
      conditions.push("d.status = ?");
      args.push(status);
    }
    if (department) { conditions.push("s.department = ?"); args.push(department); }
    if (year) { conditions.push("s.academic_year = ?"); args.push(year); }
    if (q) {
      conditions.push("(d.public_id LIKE ? OR s.full_name LIKE ? OR s.student_id LIKE ? OR s.email LIKE ?)");
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const joinSql = `FROM digital_ids d JOIN students s ON s.id = d.student_ref ${whereSql}`;

    const [totalRow, rows, deptRows, yearRows] = await Promise.all([
      db.execute({ sql: `SELECT COUNT(*) AS c ${joinSql}`, args }),
      db.execute({
        sql: `SELECT d.id, d.public_id, d.status, d.appearance_enabled, d.issued_at, d.expires_at, d.deactivated_at,
                     d.verification_count, d.last_verified_at,
                     s.id AS student_ref, s.student_id, s.full_name, s.email, s.department, s.academic_year
              ${joinSql}
              ORDER BY d.id DESC LIMIT ? OFFSET ?`,
        args: [...args, limit, offset],
      }),
      db.execute("SELECT DISTINCT department FROM students ORDER BY department ASC"),
      db.execute("SELECT DISTINCT academic_year FROM students ORDER BY academic_year ASC"),
    ]);

    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    sendJson(res, 200, {
      ok: true,
      total: Number(totalRow.rows[0].c),
      limit,
      offset,
      departments: deptRows.rows.map((r) => String(r.department)),
      years: yearRows.rows.map((r) => String(r.academic_year)),
      digitalIds: rows.rows.map((r) => {
        const rawStatus = String(r.status);
        const effectiveStatus =
          rawStatus === "active" && r.expires_at && String(r.expires_at) <= nowIso ? "expired" : rawStatus;
        return {
          id: Number(r.id),
          publicId: String(r.public_id),
          status: effectiveStatus,
          appearanceEnabled: Number(r.appearance_enabled ?? 1),
          issuedAt: String(r.issued_at),
          expiresAt: r.expires_at ? String(r.expires_at) : null,
          deactivatedAt: r.deactivated_at ? String(r.deactivated_at) : null,
          verificationCount: Number(r.verification_count || 0),
          lastVerifiedAt: r.last_verified_at ? String(r.last_verified_at) : null,
          student: {
            id: Number(r.student_ref),
            studentId: String(r.student_id),
            fullName: String(r.full_name),
            email: String(r.email),
            department: String(r.department),
            academicYear: String(r.academic_year),
          },
        };
      }),
    });
  } catch {
    internalError(res, req);
  }
}
