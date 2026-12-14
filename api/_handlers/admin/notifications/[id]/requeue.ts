import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../../../_lib/http.js";

/**
 * POST /api/admin/notifications/:id/requeue (admin session required)
 * Returns a failed notification to 'pending' so the next worker run
 * retries delivery. Only failed rows can be requeued.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;

    const id = Number((req.query?.id as string | undefined) || "");
    if (!Number.isInteger(id) || id <= 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "A numeric notification id is required." } });
      return;
    }
    const db = getDb();
    const updated = await db.execute({
      sql: "UPDATE notifications SET status = 'pending', sent_at = NULL WHERE id = ? AND status = 'failed' RETURNING id",
      args: [id],
    });
    if (updated.rows.length === 0) {
      const found = await db.execute({ sql: "SELECT id, status FROM notifications WHERE id = ?", args: [id] });
      if (found.rows.length === 0) {
        sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Notification not found." } });
      } else {
        sendJson(res, 409, {
          ok: false,
          error: { code: "NOT_FAILED", message: `Only failed notifications can be requeued (this one is '${String(found.rows[0].status)}').` },
        });
      }
      return;
    }
    sendJson(res, 200, { ok: true, id, status: "pending" });
  } catch {
    internalError(res, req);
  }
}
