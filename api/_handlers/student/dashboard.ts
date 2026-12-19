import type { VercelRequest, VercelResponse } from "@vercel/node";
import QRCode from "qrcode";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { getActiveDigitalId, isExpired, qrPayloadFor } from "../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";
import { getStudentProfile } from "../../_lib/student.js";

/**
 * GET /api/student/dashboard
 * One call for the student dashboard: profile, latest identity-verification
 * state, replacement-request counters, pending-payment count, active digital
 * ID summary, and pending-notification count. Every value comes from Turso —
 * empty states are real zeros/nulls until Phases 5–8 create records.
 * The active digital ID also carries its QR payload + PNG data URL so the
 * dashboard can render the card itself (same endpoint shape as
 * GET /api/student/digital-id).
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

    const profile = await getStudentProfile(db, sid);
    if (!profile) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Student profile not found." } });
      return;
    }

    const [idv, totals, activeReq, pendingPay, pendingNotif] = await Promise.all([
      db.execute({
        sql: `SELECT status, liveness_passed, verified_at, expires_at, created_at
              FROM identity_verifications WHERE student_ref = ? ORDER BY id DESC LIMIT 1`,
        args: [sid],
      }),
      db.execute({ sql: "SELECT COUNT(*) AS c FROM replacement_requests WHERE student_ref = ?", args: [sid] }),
      db.execute({
        sql: "SELECT COUNT(*) AS c FROM replacement_requests WHERE student_ref = ? AND status NOT IN ('completed','rejected')",
        args: [sid],
      }),
      db.execute({ sql: "SELECT COUNT(*) AS c FROM payment_records WHERE student_ref = ? AND status = 'pending'", args: [sid] }),
      db.execute({
        sql: "SELECT COUNT(*) AS c FROM notifications WHERE student_ref = ? AND status = 'pending'",
        args: [sid],
      }),
    ]);
    const digitalIdRecord = await getActiveDigitalId(db, sid);

    const identityVerification = idv.rows.length === 0
      ? null
      : {
          status: String(idv.rows[0].status),
          livenessPassed: Number(idv.rows[0].liveness_passed) === 1,
          verifiedAt: idv.rows[0].verified_at ? String(idv.rows[0].verified_at) : null,
          expiresAt: idv.rows[0].expires_at ? String(idv.rows[0].expires_at) : null,
          createdAt: String(idv.rows[0].created_at),
        };

    let activeDigitalId: Record<string, unknown> | null = null;
    if (digitalIdRecord && digitalIdRecord.appearanceEnabled !== 0 && !isExpired(digitalIdRecord)) {
      const qrPayload = qrPayloadFor(digitalIdRecord);
      const qrDataUrl = await QRCode.toDataURL(qrPayload, {
        margin: 2,
        width: 512,
        errorCorrectionLevel: "M",
      });
      activeDigitalId = {
        id: digitalIdRecord.id,
        publicId: digitalIdRecord.publicId,
        status: digitalIdRecord.status,
        issuedAt: digitalIdRecord.issuedAt,
        expiresAt: digitalIdRecord.expiresAt,
        qrPayload,
        qrDataUrl,
      };
    }

    sendJson(res, 200, {
      ok: true,
      profile,
      identityVerification,
      requests: {
        total: Number(totals.rows[0].c),
        active: Number(activeReq.rows[0].c),
      },
      paymentsPending: Number(pendingPay.rows[0].c),
      activeDigitalId,
      notificationsPending: Number(pendingNotif.rows[0].c),
    });
  } catch {
    internalError(res, req);
  }
}
