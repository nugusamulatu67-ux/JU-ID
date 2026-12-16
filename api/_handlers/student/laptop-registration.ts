import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { registerLaptop } from "../../_lib/laptop.js";
import { getActiveDigitalId } from "../../_lib/digital-id.js";
import { badRequest, internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * POST /api/student/laptop-registration (student session required)
 * Register a laptop linked to the student's active Digital ID.
 * Body: { serialNumber, brand, model, description? }
 * Creates a 'pending' registration awaiting administrator approval.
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

    const activeId = await getActiveDigitalId(db, actor.id);
    if (!activeId) {
      sendJson(res, 400, { ok: false, error: { code: "NO_ACTIVE_DIGITAL_ID", message: "You must have an active Digital ID before registering a laptop." } });
      return;
    }

    const body = (req as VercelRequest & { body?: unknown }).body as Record<string, unknown> | undefined;
    const serialNumber = String(body?.serialNumber || "").trim();
    const brand = String(body?.brand || "").trim();
    const model = String(body?.model || "").trim();
    const description = body?.description ? String(body.description).trim() || null : null;

    if (!serialNumber || !brand || !model) {
      badRequest(res, "serialNumber, brand and model are required.");
      return;
    }

    const record = await registerLaptop(db, { studentRef: actor.id, serialNumber, brand, model, description });
    sendJson(res, 201, { ok: true, laptop: { ...record, status: "pending" } });
  } catch {
    internalError(res, req);
  }
}
