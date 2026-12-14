import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";
import { deactivateDigitalId, toDigitalIdSummary } from "../../../_lib/digital-id.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../../_lib/http.js";

/**
 * POST /api/admin/digital-ids/deactivate  { ids: number[] } (admin required)
 * Bulk-deactivates every ACTIVE digital ID in the list (max 100). Each ID is
 * deactivated in its own transaction via the shared lib (student notified,
 * QR stops verifying immediately). Unknown / non-active IDs are reported in
 * `skipped` instead of failing the whole batch.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireAdmin(req, res);
    if (!actor) return;

    let body: { ids?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Send a non-empty ids array of digital ID numbers." } });
      return;
    }
    const ids = [...new Set(body.ids.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length === 0 || ids.length > 100) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "ids must contain between 1 and 100 positive integers." } });
      return;
    }

    const db = getDb();
    const deactivated: ReturnType<typeof toDigitalIdSummary>[] = [];
    const skipped: Array<{ id: number; reason: string }> = [];
    for (const id of ids) {
      const result = await deactivateDigitalId(db, id, actor.id);
      if (result.ok && result.record) {
        deactivated.push(toDigitalIdSummary(result.record));
      } else {
        skipped.push({ id, reason: result.errorCode === "NOT_FOUND" ? "not_found" : "not_active" });
      }
    }

    sendJson(res, 200, {
      ok: true,
      deactivatedCount: deactivated.length,
      skippedCount: skipped.length,
      deactivated,
      skipped,
    });
  } catch {
    internalError(res, req);
  }
}
