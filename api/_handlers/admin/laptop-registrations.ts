import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { listLaptops } from "../../_lib/laptop.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/admin/laptop-registrations (admin session required)
 * Filterable laptop registry for administrators: q, status, limit/offset.
 * Joined with the owning student.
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
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20) || 20));
    const offset = Math.max(0, Number(req.query?.offset || 0) || 0);

    const result = await listLaptops(db, { q: q || undefined, status: status || undefined, limit, offset });
    sendJson(res, 200, { ok: true, total: result.total, limit, offset, laptops: result.laptops });
  } catch {
    internalError(res, req);
  }
}
