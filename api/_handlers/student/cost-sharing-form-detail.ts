import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getCostSharingForm,
  getDocumentsForForm,
  getReviewsForForm,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/cost-sharing/form/[id]
 * Get a specific cost sharing form with documents and reviews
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
    const sid = actor.id;

    const id = Number(req.query.id);
    if (!id || isNaN(id)) {
      sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message: "Invalid form ID." } });
      return;
    }

    const form = await getCostSharingForm(db, id);
    if (!form) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Form not found." } });
      return;
    }
    if (form.studentRef !== sid) {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "Not your form." } });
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