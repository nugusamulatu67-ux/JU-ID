import type { VercelRequest, VercelResponse } from "@vercel/node";
import QRCode from "qrcode";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import {
  getActiveDigitalId,
  getLatestDigitalId,
  isExpired,
  qrPayloadFor,
  toDigitalIdSummary,
} from "../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { getStudentProfile } from "../../_lib/student.js";

/**
 * GET /api/student/digital-id (student session required)
 * The owner's card view: active digital ID if one exists, otherwise the
 * latest (deactivated/replaced/expired) so the UI can explain its state,
 * otherwise null. The QR payload + PNG data URL are generated here from a
 * server-derived token — the token hash in the DB is never exposed.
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

    const [profile, active, latest] = await Promise.all([
      getStudentProfile(db, actor.id),
      getActiveDigitalId(db, actor.id),
      getLatestDigitalId(db, actor.id),
    ]);
    const record = active ?? latest;
    if (!record || record.appearanceEnabled === 0) {
      sendJson(res, 200, { ok: true, profile, digitalId: null, active: false });
      return;
    }

    const expired = isExpired(record);
    const effectiveStatus = expired && record.status === "active" ? "expired" : record.status;
    let qrPayload: string | null = null;
    let qrDataUrl: string | null = null;
    if (record.status === "active") {
      qrPayload = qrPayloadFor(record);
      qrDataUrl = await QRCode.toDataURL(qrPayload, {
        margin: 2,
        width: 512,
        errorCorrectionLevel: "M",
      });
    }

    sendJson(res, 200, {
      ok: true,
      profile,
      active: record.status === "active" && !expired,
      digitalId: {
        ...toDigitalIdSummary(record),
        status: effectiveStatus,
        qrPayload,
        qrDataUrl,
      },
    });
  } catch {
    internalError(res, req);
  }
}
