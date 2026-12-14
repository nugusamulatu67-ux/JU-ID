import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/notifications (student session required)
 * The student's own notification history (newest first). `status` is the
 * email-delivery state written by the Phase 9 worker
 * (pending|sent|failed) — there is no separate read flag in the schema,
 * so viewing never mutates delivery state. Demo-mode OTP audit rows
 * (type otp_sent, forever 'pending' while email is unconfigured) are
 * included and labelled by the UI.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();

    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 50) || 50));
    const offset = Math.max(0, Number(req.query?.offset || 0) || 0);

    const [totalRow, pendingRow, rows] = await Promise.all([
      db.execute({ sql: "SELECT COUNT(*) AS c FROM notifications WHERE student_ref = ?", args: [actor.id] }),
      db.execute({ sql: "SELECT COUNT(*) AS c FROM notifications WHERE student_ref = ? AND status = 'pending'", args: [actor.id] }),
      db.execute({
        sql: `SELECT id, channel, type, title, body, related_request_ref, status, sent_at, created_at
              FROM notifications WHERE student_ref = ? ORDER BY id DESC LIMIT ? OFFSET ?`,
        args: [actor.id, limit, offset],
      }),
    ]);

    sendJson(res, 200, {
      ok: true,
      total: Number(totalRow.rows[0].c),
      pendingCount: Number(pendingRow.rows[0].c),
      limit,
      offset,
      notifications: rows.rows.map((n) => ({
        id: Number(n.id),
        channel: String(n.channel),
        type: String(n.type),
        title: String(n.title),
        body: n.body ? String(n.body) : null,
        relatedRequestRef: n.related_request_ref ? Number(n.related_request_ref) : null,
        status: String(n.status),
        sentAt: n.sent_at ? String(n.sent_at) : null,
        createdAt: String(n.created_at),
      })),
    });
  } catch {
    internalError(res, req);
  }
}
