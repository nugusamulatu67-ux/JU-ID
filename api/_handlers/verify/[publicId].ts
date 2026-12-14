import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getDb } from "../../_lib/db.js";
import { getDigitalIdByPublicId, isExpired, tokenMatchesHash } from "../../_lib/digital-id.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/verify/:publicId?t=<token>  (PUBLIC — no session required)
 * The QR code printed on the digital ID encodes /verify-id.html?id=<publicId>&t=<token>;
 * that page calls this endpoint. Responses are always well-formed 200s with a
 * `valid` flag so scanners/UIs can render one consistent result:
 *   valid=true  -> reason "valid" + minimal card fields for display
 *   valid=false -> reason not_found | invalid_token | deactivated |
 *                  expired | replaced | student_inactive
 * Never exposes email, phone, token hashes, or internal ids beyond publicId.
 */

const PUBLIC_ID_RE = /^JU-ID-\d{4}-\d{6}$/;

type Reason =
  | "valid"
  | "not_found"
  | "invalid_token"
  | "deactivated"
  | "expired"
  | "replaced"
  | "student_inactive";

function invalid(res: VercelResponse, publicId: string, reason: Exclude<Reason, "valid">): void {
  sendJson(res, 200, { ok: true, valid: false, reason, publicId });
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const publicId = String((req.query?.publicId as string | undefined) || (req.query?.id as string | undefined) || "").trim();
    const token = String((req.query?.t as string | undefined) || (req.query?.token as string | undefined) || "").trim();
    if (!PUBLIC_ID_RE.test(publicId)) {
      sendJson(res, 400, { ok: false, error: { code: "VALIDATION_ERROR", message: "Query parameter 'id' must look like JU-ID-YYYY-NNNNNN." } });
      return;
    }
    if (!token || token.length > 128) {
      invalid(res, publicId, "invalid_token");
      return;
    }

    const db = getDb();
    const record = await getDigitalIdByPublicId(db, publicId);
    if (!record) {
      invalid(res, publicId, "not_found");
      return;
    }
    const withHash = record as typeof record & { verificationTokenHash: string };
    if (!tokenMatchesHash(token, withHash.verificationTokenHash)) {
      invalid(res, publicId, "invalid_token");
      return;
    }
    if (record.status === "deactivated") { invalid(res, publicId, "deactivated"); return; }
    if (record.status === "replaced") { invalid(res, publicId, "replaced"); return; }
    if (record.status === "expired" || isExpired(record)) { invalid(res, publicId, "expired"); return; }

    const student = await db.execute({
      sql: "SELECT full_name, student_id, department, academic_year, status FROM students WHERE id = ?",
      args: [record.studentRef],
    });
    if (student.rows.length === 0) { invalid(res, publicId, "not_found"); return; }
    const s = student.rows[0];
    if (String(s.status) !== "active") { invalid(res, publicId, "student_inactive"); return; }

    sendJson(res, 200, {
      ok: true,
      valid: true,
      reason: "valid" as Reason,
      publicId,
      status: "active",
      issuedAt: record.issuedAt,
      expiresAt: record.expiresAt,
      student: {
        fullName: String(s.full_name),
        studentId: String(s.student_id),
        department: String(s.department),
        academicYear: String(s.academic_year),
      },
    });
  } catch {
    internalError(res, req);
  }
}
