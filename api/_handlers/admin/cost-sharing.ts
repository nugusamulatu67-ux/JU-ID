import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getFormsForAdmin,
  getCostSharingStats,
  getCostSharingSettings,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/cost-sharing
 * Admin cost sharing dashboard: list forms with filters
 * Query: status?, department?, limit?, offset?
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

    const status = req.query.status as string | undefined;
    const department = req.query.department as string | undefined;
    const q = req.query.q as string | undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    const { forms, total } = await getFormsForAdmin(db, {
      status: status as any,
      department,
      q,
      limit,
      offset,
    });

    const stats = await getCostSharingStats(db);
    const settings = await getCostSharingSettings(db);

    sendJson(res, 200, {
      ok: true,
      forms,
      total,
      limit,
      offset,
      stats,
      settings,
    });
  } catch {
    internalError(res, req);
  }
}