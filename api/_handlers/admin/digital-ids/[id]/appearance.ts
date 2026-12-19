import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { setDigitalIdAppearance, toDigitalIdSummary } from "../../../../_lib/digital-id.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../../../_lib/http.js";

/**
 * POST /api/admin/digital-ids/:id/appearance  { enabled: boolean } (admin required)
 * Shows or hides a digital ID from its owning student. The record stays intact
 * (QR still verifies publicly); only the student-facing appearance changes.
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

    let body: { enabled?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    if (typeof body.enabled !== "boolean") {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "enabled must be a boolean." } });
      return;
    }

    const result = await setDigitalIdAppearance(getDb(), id, actor.id, body.enabled);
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
