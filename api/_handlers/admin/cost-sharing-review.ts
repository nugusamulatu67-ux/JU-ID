import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getCostSharingForm,
  transitionCostSharingForm,
  queueCostSharingNotification,
  queueReviewerNotification,
  type CostSharingStatus,
} from "../../_lib/cost-sharing.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * POST /api/admin/cost-sharing/[id]/review
 * Admin review: approve, reject, or request correction
 * Body: { action: 'approve'|'reject'|'request_correction', note? }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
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

    const { action, note } = req.body || {};
    if (!action || !["approve", "reject", "request_correction"].includes(action)) {
      badRequest(res, "Invalid action. Must be 'approve', 'reject', or 'request_correction'.");
      return;
    }

    const form = await getCostSharingForm(db, id);
    if (!form) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Form not found." } });
      return;
    }

    // A freshly submitted form must move to under_review before a decision.
    if (form.status === "submitted") {
      const start = await transitionCostSharingForm(db, id, "under_review", "admin", actor.id, "Moved to review");
      if (!start.ok) {
        badRequest(res, start.message || "Could not start review.");
        return;
      }
    }

    // Map action to status
    let toStatus: CostSharingStatus;
    let notificationType: string;
    let notificationTitle: string;
    let notificationBody: string;

    if (action === "approve") {
      toStatus = "approved";
      notificationType = "costsharing_approved";
      notificationTitle = "Cost sharing form approved";
      notificationBody = `Your cost sharing form ${form.trackingNumber} has been approved.`;
    } else if (action === "reject") {
      toStatus = "rejected";
      notificationType = "costsharing_rejected";
      notificationTitle = "Cost sharing form rejected";
      notificationBody = `Your cost sharing form ${form.trackingNumber} has been rejected.${note ? ` Reason: ${note}` : ""}`;
    } else {
      toStatus = "requires_correction";
      notificationType = "costsharing_requires_correction";
      notificationTitle = "Cost sharing form requires correction";
      notificationBody = `Your cost sharing form ${form.trackingNumber} requires correction.${note ? ` Details: ${note}` : ""} Please update and resubmit.`;
    }

    const result = await transitionCostSharingForm(db, id, toStatus, "admin", actor.id, note, note);
    if (!result.ok) {
      badRequest(res, result.message || "Invalid transition.");
      return;
    }

    // Notify student
    await queueCostSharingNotification(db, {
      studentRef: form.studentRef,
      type: notificationType,
      title: notificationTitle,
      body: notificationBody,
      relatedRequestRef: id,
    });

    // If requires_correction, student can now edit
    if (action === "request_correction") {
      await queueCostSharingNotification(db, {
        studentRef: form.studentRef,
        type: "costsharing_requires_correction",
        title: "Cost sharing form returned for correction",
        body: `Your cost sharing form ${form.trackingNumber} has been returned for correction. Please review the feedback, make changes, and resubmit.`,
        relatedRequestRef: id,
      });
    }

    const updated = await getCostSharingForm(db, id);
    sendJson(res, 200, { ok: true, form: updated });
  } catch {
    internalError(res, req);
  }
}