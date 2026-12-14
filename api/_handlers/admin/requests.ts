import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { REQUEST_STATUSES } from "../../_lib/requests.js";

/**
 * GET /api/admin/requests (admin session required)
 * Filterable request list: status, reason, department, year, q (tracking #,
 * student name, student ID, email), limit/offset. Joined with the owning
 * student and the latest payment status. Also returns the distinct
 * department and academic-year lists for filter dropdowns.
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
    const reason = String(req.query?.reason || "").trim();
    const department = String(req.query?.department || "").trim();
    const year = String(req.query?.year || "").trim();
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20) || 20));
    const offset = Math.max(0, Number(req.query?.offset || 0) || 0);

    const conditions: string[] = [];
    const args: Array<string | number> = [];
    if ((REQUEST_STATUSES as readonly string[]).includes(status)) {
      conditions.push("r.status = ?");
      args.push(status);
    }
    if (["lost", "stolen", "damaged"].includes(reason)) {
      conditions.push("r.reason = ?");
      args.push(reason);
    }
    if (department) { conditions.push("s.department = ?"); args.push(department); }
    if (year) { conditions.push("s.academic_year = ?"); args.push(year); }
    if (q) {
      conditions.push("(r.tracking_number LIKE ? OR s.full_name LIKE ? OR s.student_id LIKE ? OR s.email LIKE ?)");
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const joinSql = `FROM replacement_requests r JOIN students s ON s.id = r.student_ref ${whereSql}`;

    const [totalRow, rows, deptRows, yearRows] = await Promise.all([
      db.execute({ sql: `SELECT COUNT(*) AS c ${joinSql}`, args }),
      db.execute({
        sql: `SELECT r.id, r.tracking_number, r.reason, r.status, r.fee_amount_etb, r.created_at, r.updated_at,
                     s.id AS student_ref, s.student_id, s.full_name, s.email, s.department, s.academic_year,
                     (SELECT p.status FROM payment_records p WHERE p.request_ref = r.id ORDER BY p.id DESC LIMIT 1) AS payment_status
              ${joinSql}
              ORDER BY r.id DESC LIMIT ? OFFSET ?`,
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
      requests: rows.rows.map((r) => ({
        id: Number(r.id),
        trackingNumber: String(r.tracking_number),
        reason: String(r.reason),
        status: String(r.status),
        feeAmountEtb: Number(r.fee_amount_etb),
        paymentStatus: r.payment_status ? String(r.payment_status) : null,
        student: {
          id: Number(r.student_ref),
          studentId: String(r.student_id),
          fullName: String(r.full_name),
          email: String(r.email),
          department: String(r.department),
          academicYear: String(r.academic_year),
        },
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      })),
    });
  } catch {
    internalError(res, req);
  }
}
