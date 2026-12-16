import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getCostSharingForm,
  getDocumentsForForm,
  getReviewsForForm,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/cost-sharing/[id]
 * Get detailed cost sharing form with documents and reviews for admin review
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

    const id = Number(req.query.id);
    if (!id || isNaN(id)) {
      badRequest(res, "Invalid form ID.");
      return;
    }

    const form = await getCostSharingForm(db, id);
    if (!form) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Form not found." } });
      return;
    }

    const [documents, reviews] = await Promise.all([
      getDocumentsForForm(db, id),
      getReviewsForForm(db, id),
    ]);

    sendJson(res, 200, { ok: true, form, documents, reviews });
  } catch {
    internalError(res, req);
  }
}