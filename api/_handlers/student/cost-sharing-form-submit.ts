import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getCostSharingForm,
  submitCostSharingForm,
  queueCostSharingNotification,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/student/cost-sharing/form/[id]/submit
 * Submit a draft or corrected form for review
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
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

    const result = await submitCostSharingForm(db, id, sid);
    if (!result.ok) {
      badRequest(res, result.message || "Failed to submit form.");
      return;
    }

    // Notify student
    await queueCostSharingNotification(db, {
      studentRef: sid,
      type: "costsharing_submitted",
      title: "Cost sharing form submitted",
      body: `Your cost sharing form ${form.trackingNumber} has been submitted for review.`,
      relatedRequestRef: id,
    });

    // Notify reviewers (for now, notify all admins - could be refined)
    const admins = await db.execute({
      sql: "SELECT id FROM administrators WHERE status = 'active' AND role IN ('admin', 'super_admin')",
    });
    for (const admin of admins.rows) {
      await db.execute({
        sql: `INSERT INTO notifications (admin_ref, channel, type, title, body, related_request_ref, status)
              VALUES (?, 'email', 'costsharing_submitted', 'New cost sharing form submitted', ?, ?, 'pending')`,
        args: [admin.id, `Student ${form.fullName} (${form.studentId}) submitted cost sharing form ${form.trackingNumber}.`, id],
      });
    }

    const updated = await getCostSharingForm(db, id);
    sendJson(res, 200, { ok: true, form: updated });
  } catch {
    internalError(res, req);
  }
}