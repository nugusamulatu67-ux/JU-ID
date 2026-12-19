import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";
import { deleteDigitalId, toDigitalIdSummary } from "../../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../../_lib/http.js";

/**
 * DELETE /api/admin/digital-ids/:id (admin required)
 * Hard-deletes a digital ID record. The student is notified and the card no
 * longer appears anywhere. Irreversible.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "DELETE") {
      methodNotAllowed(res, ["DELETE"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;

    const id = Number((req.query?.id as string | undefined) || "");
    if (!Number.isInteger(id) || id <= 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "A numeric digital ID is required." } });
      return;
    }

    const result = await deleteDigitalId(getDb(), id);
    if (!result.ok) {
      if (result.errorCode === "NOT_FOUND") {
        sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Digital ID not found." } });
      }
      return;
    }
    sendJson(res, 200, { ok: true, digitalId: toDigitalIdSummary(result.record!) });
  } catch {
    internalError(res, req);
  }
}
