import type { Client } from "@libsql/client";
import { issueDigitalId, toDigitalIdSummary, type DigitalIdRecord } from "./digital-id.js";
import type { RequestStatus } from "./requests.js";
import { isoSeconds } from "./session.js";

/**
 * Admin request-status workflow (Phase 7).
 * Single transition table shared by the transition endpoint; payment
 * decisions move requests via their own endpoint (payment-review.ts),
 * which also uses transitionRequest() for the history/notification writes.
 */

export const ALLOWED_TRANSITIONS: Record<string, RequestStatus[]> = {
  submitted: ["awaiting_payment", "rejected"],
  identity_verification: ["awaiting_payment", "rejected"],
  awaiting_payment: ["rejected"],
  payment_under_review: [], // resolve via payment review first
  payment_confirmed: ["processing"],
  processing: ["ready_for_collection"],
  ready_for_collection: ["completed"],
  completed: [],
  rejected: [],
};

export interface TransitionResult {
  ok: boolean;
  errorCode?: "NOT_FOUND" | "INVALID_TRANSITION";
  message?: string;
  fromStatus?: string;
  /** Set when completing a request auto-issued a digital ID (Phase 8). */
  digitalId?: ReturnType<typeof toDigitalIdSummary>;
}

/**
 * Apply a status transition transactionally: UPDATE request + append
 * history + queue a student notification (email sent in Phase 9).
 * Caller must have already validated role/body; this still enforces the
 * transition table inside the transaction read.
 */
export async function transitionRequest(
  db: Client,
  input: {
    requestId: number;
    toStatus: RequestStatus;
    changedByType: "admin" | "system" | "student";
    changedByRef: number | null;
    note?: string | null;
    adminNote?: string | null; // when set, also stored on the request row
    notificationType?: "status_changed" | "payment_reviewed" | "id_ready";
    notificationTitle?: string;
    notificationBody?: string;
  },
): Promise<TransitionResult> {
  const tx = await db.transaction("write");
  try {
    const found = await tx.execute({
      sql: "SELECT student_ref, tracking_number, status FROM replacement_requests WHERE id = ?",
      args: [input.requestId],
    });
    if (found.rows.length === 0) {
      await tx.rollback();
      return { ok: false, errorCode: "NOT_FOUND", message: "Request not found." };
    }
    const fromStatus = String(found.rows[0].status);
    const allowed = ALLOWED_TRANSITIONS[fromStatus] || [];
    if (!allowed.includes(input.toStatus)) {
      await tx.rollback();
      return {
        ok: false,
        errorCode: "INVALID_TRANSITION",
        message: `Cannot move a request from '${fromStatus}' to '${input.toStatus}'.` +
          (allowed.length ? ` Allowed: ${allowed.join(", ")}.` : " No further transitions are available (resolve the payment review first)."),
        fromStatus,
      };
    }

    const now = isoSeconds(new Date());
    if (input.adminNote != null) {
      await tx.execute({
        sql: "UPDATE replacement_requests SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?",
        args: [input.toStatus, input.adminNote, now, input.requestId],
      });
    } else {
      await tx.execute({
        sql: "UPDATE replacement_requests SET status = ?, updated_at = ? WHERE id = ?",
        args: [input.toStatus, now, input.requestId],
      });
    }
    await tx.execute({
      sql: `INSERT INTO request_status_history (request_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [input.requestId, fromStatus, input.toStatus, input.changedByType, input.changedByRef, input.note ?? null, now],
    });

    // Phase 8: completing a replacement atomically issues the student's
    // new digital ID in the same transaction (previous active -> replaced).
    let issued: DigitalIdRecord | null = null;
    if (input.toStatus === "completed") {
      issued = await issueDigitalId(tx, {
        studentRef: Number(found.rows[0].student_ref),
        requestRef: input.requestId,
      });
    }

    const studentRef = Number(found.rows[0].student_ref);
    const tracking = String(found.rows[0].tracking_number);
    await tx.execute({
      sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
            VALUES (?, 'email', ?, ?, ?, ?, 'pending')`,
      args: issued
        ? [
            studentRef,
            "id_ready",
            "Your digital ID is ready",
            `Your replacement request ${tracking} is complete and digital ID ${issued.publicId} has been issued. Open your digital ID page to view its QR code.`,
            input.requestId,
          ]
        : [
            studentRef,
            input.notificationType || "status_changed",
            input.notificationTitle || "Request status updated",
            input.notificationBody || `Your request ${tracking} is now '${input.toStatus.replace(/_/g, " ")}'.`,
            input.requestId,
          ],
    });
    await tx.commit();
    return { ok: true, fromStatus, digitalId: issued ? toDigitalIdSummary(issued) : undefined };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}
