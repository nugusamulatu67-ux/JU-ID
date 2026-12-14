import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";
import { internalError, methodNotAllowed, readJsonBody, sendJson } from "../../../_lib/http.js";
import { isoSeconds } from "../../../_lib/session.js";
import { storeReceipt } from "../../../_lib/storage.js";

/**
 * POST /api/requests/:id/payment  (student session required, owner only)
 * Body: { filename, contentType, dataBase64 }
 * Validates size (≤3 MB decoded; API-strict under the 5 MB DB cap so payloads
 * fit serverless limits), declared type, and magic bytes. Images are
 * compressed client-side before upload. The receipt is stored via Vercel
 * Blob (local-demo fallback in development) and the request moves to
 * 'payment_under_review'. Uploading is NOT proof of payment — an admin
 * must approve it (Phase 7).
 */

export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;
const ALLOWED: Record<string, { extensions: string[]; sniff: (b: Buffer) => boolean }> = {
  "image/jpeg": {
    extensions: ["jpg", "jpeg"],
    sniff: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  "image/png": {
    extensions: ["png"],
    sniff: (b) => b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  "application/pdf": {
    extensions: ["pdf"],
    sniff: (b) => b.length >= 4 && b.toString("ascii", 0, 4) === "%PDF",
  },
};

function badRequest(res: VercelResponse, code: string, message: string): void {
  sendJson(res, 400, { ok: false, error: { code, message } });
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "POST") {
      methodNotAllowed(res, ["POST"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;

    const requestId = Number((req.query?.id as string | undefined) || "");
    if (!Number.isInteger(requestId) || requestId <= 0) {
      badRequest(res, "VALIDATION_ERROR", "A numeric request id is required.");
      return;
    }

    let body: { filename?: unknown; contentType?: unknown; dataBase64?: unknown };
    try {
      body = readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } });
      return;
    }
    const filename = typeof body?.filename === "string" ? body.filename : "";
    const contentType = typeof body?.contentType === "string" ? body.contentType : "";
    const dataBase64 = typeof body?.dataBase64 === "string" ? body.dataBase64 : "";

    const spec = ALLOWED[contentType];
    if (!spec) {
      badRequest(res, "VALIDATION_ERROR", "Receipt must be a JPEG, PNG, or PDF file.");
      return;
    }
    const ext = filename.split(".").pop()?.toLowerCase() || "";
    if (!spec.extensions.includes(ext)) {
      badRequest(res, "VALIDATION_ERROR", `File extension .${ext || "?"} does not match ${contentType}.`);
      return;
    }
    if (!dataBase64) {
      badRequest(res, "VALIDATION_ERROR", "No receipt file data received.");
      return;
    }
    const data = Buffer.from(dataBase64, "base64");
    if (data.length === 0 || data.length > MAX_RECEIPT_BYTES) {
      badRequest(res, "FILE_TOO_LARGE", `Receipt must be between 1 byte and ${Math.floor(MAX_RECEIPT_BYTES / (1024 * 1024))} MB.`);
      return;
    }
    if (!spec.sniff(data)) {
      badRequest(res, "VALIDATION_ERROR", "Receipt file contents do not match the declared type.");
      return;
    }

    const db = getDb();
    const found = await db.execute({
      sql: "SELECT id, tracking_number, status, fee_amount_etb FROM replacement_requests WHERE id = ? AND student_ref = ?",
      args: [requestId, actor.id],
    });
    if (found.rows.length === 0) {
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Request not found." } });
      return;
    }
    const request = found.rows[0];
    const status = String(request.status);
    if (status !== "awaiting_payment") {
      sendJson(res, 409, {
        ok: false,
        error: { code: "INVALID_REQUEST_STATE", message: `This request is '${status}' and cannot accept a payment receipt now.` },
      });
      return;
    }
    const pending = await db.execute({
      sql: "SELECT id FROM payment_records WHERE request_ref = ? AND status = 'pending' LIMIT 1",
      args: [requestId],
    });
    if (pending.rows.length > 0) {
      sendJson(res, 409, { ok: false, error: { code: "PAYMENT_ALREADY_UNDER_REVIEW", message: "A receipt is already under review for this request." } });
      return;
    }

    let stored: Awaited<ReturnType<typeof storeReceipt>>;
    try {
      stored = await storeReceipt({ requestId, filename, contentType, data });
    } catch (err) {
      const configured = String(err).includes("not configured");
      sendJson(res, configured ? 503 : 500, {
        ok: false,
        error: { code: configured ? "STORAGE_NOT_CONFIGURED" : "STORAGE_ERROR", message: configured ? "Receipt storage is not configured on the server." : "Could not store the receipt. Please try again." },
      });
      return;
    }

    const now = isoSeconds(new Date());
    const tx = await db.transaction("write");
    let paymentId: number;
    try {
      const inserted = await tx.execute({
        sql: `INSERT INTO payment_records
                (request_ref, student_ref, amount_etb, receipt_url, receipt_filename, receipt_content_type, receipt_size_bytes, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'pending') RETURNING id`,
        args: [requestId, actor.id, Number(request.fee_amount_etb), stored.url, filename, contentType, data.length],
      });
      paymentId = Number(inserted.rows[0].id);
      await tx.execute({
        sql: "UPDATE replacement_requests SET status = 'payment_under_review', updated_at = ? WHERE id = ?",
        args: [now, requestId],
      });
      await tx.execute({
        sql: `INSERT INTO request_status_history (request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
              VALUES (?, 'awaiting_payment', 'payment_under_review', 'student', ?, 'Payment receipt uploaded — under review (not yet proof of payment)', ?)`,
        args: [requestId, actor.id, now],
      });
      await tx.execute({
        sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
              VALUES (?, 'email', 'status_changed', 'Payment receipt under review',
                      ?, ?, 'pending')`,
        args: [actor.id, `Receipt for ${String(request.tracking_number)} is under administrator review.`, requestId],
      });
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }

    sendJson(res, 201, {
      ok: true,
      payment: {
        id: paymentId,
        amountEtb: Number(request.fee_amount_etb),
        status: "pending",
        receiptUrl: stored.url,
        storage: stored.storage,
        createdAt: now,
      },
      requestStatus: "payment_under_review",
    });
  } catch {
    internalError(res, req);
  }
}
