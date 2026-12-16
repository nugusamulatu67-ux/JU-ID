import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getLaptopsByStudent } from "../../_lib/laptop.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/laptop-registrations (student session required)
 * List the student's own registered laptops.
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
    const laptops = await getLaptopsByStudent(db, actor.id);
    sendJson(res, 200, { ok: true, laptops: laptops.map((l) => ({ ...l, studentRef: undefined })) });
  } catch {
    internalError(res, req);
  }
}
