import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/admin/notifications (admin session required)
 * Delivery-operations view: recent notification rows across students with
 * delivery status, newest first. Optional ?status=pending|sent|failed.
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

    const status = String(req.query?.status || "").trim();
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20) || 20));
    const offset = Math.max(0, Number(req.query?.offset || 0) || 0);
    const where = ["pending", "sent", "failed"].includes(status) ? "WHERE n.status = ?" : "";
    const args: Array<string | number> = where ? [status] : [];

    const [pendingRow, failedRow, totalRow, rows] = await Promise.all([
      db.execute({ sql: "SELECT COUNT(*) AS c FROM notifications WHERE status = 'pending' AND type != 'otp_sent'", args: [] }),
      db.execute({ sql: "SELECT COUNT(*) AS c FROM notifications WHERE status = 'failed'", args: [] }),
      db.execute({ sql: `SELECT COUNT(*) AS c FROM notifications n ${where}`, args }),
      db.execute({
        sql: `SELECT n.id, n.channel, n.type, n.title, n.body, n.status, n.sent_at, n.created_at,
                     COALESCE(s.email, a.email) AS recipient_email, COALESCE(s.full_name, a.full_name) AS recipient_name
              FROM notifications n
              LEFT JOIN students s ON s.id = n.student_ref
              LEFT JOIN administrators a ON a.id = n.admin_ref
              ${where} ORDER BY n.id DESC LIMIT ? OFFSET ?`,
        args: [...args, limit, offset],
      }),
    ]);

    sendJson(res, 200, {
      ok: true,
      pendingCount: Number(pendingRow.rows[0].c),
      failedCount: Number(failedRow.rows[0].c),
      total: Number(totalRow.rows[0].c),
      limit,
      offset,
      notifications: rows.rows.map((n) => ({
        id: Number(n.id),
        channel: String(n.channel),
        type: String(n.type),
        title: String(n.title),
        body: n.body ? String(n.body) : null,
        status: String(n.status),
        sentAt: n.sent_at ? String(n.sent_at) : null,
        createdAt: String(n.created_at),
        recipientEmail: n.recipient_email ? String(n.recipient_email) : null,
        recipientName: n.recipient_name ? String(n.recipient_name) : null,
      })),
    });
  } catch {
    internalError(res, req);
  }
}
