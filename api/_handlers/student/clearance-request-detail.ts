import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getClearanceRequestWithApprovals,
  getClearanceRequest,
} from "../../_lib/clearance.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/clearance/request/[id]
 * Get a specific clearance request with approvals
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
      sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message: "Invalid request ID." } });
      return;
    }

    const request = await getClearanceRequestWithApprovals(db, id);
    if (!request) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Clearance request not found." } });
      return;
    }
    if (request.studentRef !== sid) {
      sendJson(res, 403, { ok: false, error: { code: "FORBIDDEN", message: "Not your clearance request." } });
      return;
    }

    sendJson(res, 200, { ok: true, request });
  } catch {
    internalError(res, req);
  }
}