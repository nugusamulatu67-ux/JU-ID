import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { REQUEST_STATUSES } from "../../_lib/requests.js";

/**
 * GET /api/admin/requests (admin session required)
 * Filterable request list: status, reason, q (tracking #, student name,
 * student ID, email), limit/offset. Joined with the owning student and the
 * latest payment status.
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
    if (q) {
      conditions.push("(r.tracking_number LIKE ? OR s.full_name LIKE ? OR s.student_id LIKE ? OR s.email LIKE ?)");
      args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const joinSql = `FROM replacement_requests r JOIN students s ON s.id = r.student_ref ${whereSql}`;

    const [totalRow, rows] = await Promise.all([
      db.execute({ sql: `SELECT COUNT(*) AS c ${joinSql}`, args }),
      db.execute({
        sql: `SELECT r.id, r.tracking_number, r.reason, r.status, r.fee_amount_etb, r.created_at, r.updated_at,
                     s.id AS student_ref, s.student_id, s.full_name, s.email, s.department,
                     (SELECT p.status FROM payment_records p WHERE p.request_ref = r.id ORDER BY p.id DESC LIMIT 1) AS payment_status
              ${joinSql}
              ORDER BY r.id DESC LIMIT ? OFFSET ?`,
        args: [...args, limit, offset],
      }),
    ]);

    sendJson(res, 200, {
      ok: true,
      total: Number(totalRow.rows[0].c),
      limit,
      offset,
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
        },
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      })),
    });
  } catch {
    internalError(res, req);
  }
}
