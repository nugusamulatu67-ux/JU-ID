import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getCostSharingForm,
  updateCostSharingForm,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * PATCH /api/student/cost-sharing/form/[id]
 * Update a draft or requires_correction cost sharing form
 * Body: any updatable fields from UpdateFormInput
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "PATCH") {
      methodNotAllowed(res, ["PATCH"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;
    const db = getDb();
    const sid = actor.id;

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
    if (form.studentRef !== sid) {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "Not your form." } });
      return;
    }
    if (form.status !== "draft" && form.status !== "requires_correction") {
      badRequest(res, `Cannot edit form with status '${form.status}'.`);
      return;
    }

    const updated = await updateCostSharingForm(db, id, req.body || {});
    sendJson(res, 200, { ok: true, form: updated });
  } catch (err) {
    if (err instanceof Error && err.message.includes("Can only edit")) {
      badRequest(res, err.message);
      return;
    }
    internalError(res, req);
  }
}