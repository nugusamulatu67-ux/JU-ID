import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { deactivateDigitalId, toDigitalIdSummary } from "../../../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../../../_lib/http.js";

/**
 * POST /api/admin/digital-ids/:id/deactivate (admin session required)
 * Immediately invalidates the QR code: public verification returns
 * valid=false/reason=deactivated and the student is notified.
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
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "A numeric digital ID is required." } });
      return;
    }
    const result = await deactivateDigitalId(getDb(), id, actor.id);
    if (!result.ok) {
      if (result.errorCode === "NOT_FOUND") {
        sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Digital ID not found." } });
      } else {
        sendJson(res, 409, {
          ok: false,
          error: { code: "NOT_ACTIVE", message: "This digital ID is not active and cannot be deactivated." },
        });
      }
      return;
    }
    sendJson(res, 200, { ok: true, digitalId: toDigitalIdSummary(result.record!) });
  } catch {
    internalError(res, req);
  }
}
