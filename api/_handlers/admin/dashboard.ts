import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/admin/dashboard (admin session required)
 * Every statistic is a live COUNT() over Turso — nothing hardcoded.
 * Definitions:
 * - pendingRequests: active requests (not completed/rejected)
 * - pendingPaymentVerifications: payment_records with status 'pending'
 * - approvedRequests: payment_confirmed + processing + ready_for_collection
 * - completedReplacements: status 'completed'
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

    const count = async (sql: string) => Number((await db.execute(sql)).rows[0].c);
    const [totalStudents, totalRequests, pendingRequests, pendingPayments, approvedRequests, completedRequests, rejectedRequests, activeDigitalIds, totalDigitalIds] =
      await Promise.all([
        count("SELECT COUNT(*) AS c FROM students"),
        count("SELECT COUNT(*) AS c FROM replacement_requests"),
        count("SELECT COUNT(*) AS c FROM replacement_requests WHERE status NOT IN ('completed','rejected')"),
        count("SELECT COUNT(*) AS c FROM payment_records WHERE status = 'pending'"),
        count("SELECT COUNT(*) AS c FROM replacement_requests WHERE status IN ('payment_confirmed','processing','ready_for_collection')"),
        count("SELECT COUNT(*) AS c FROM replacement_requests WHERE status = 'completed'"),
        count("SELECT COUNT(*) AS c FROM replacement_requests WHERE status = 'rejected'"),
        count("SELECT COUNT(*) AS c FROM digital_ids WHERE status = 'active'"),
        count("SELECT COUNT(*) AS c FROM digital_ids"),
      ]);

    sendJson(res, 200, {
      ok: true,
      stats: {
        totalStudents,
        totalRequests,
        pendingRequests,
        pendingPaymentVerifications: pendingPayments,
        approvedRequests,
        completedReplacements: completedRequests,
        rejectedRequests,
        activeDigitalIds,
        totalDigitalIds,
      },
    });
  } catch {
    internalError(res, req);
  }
}
