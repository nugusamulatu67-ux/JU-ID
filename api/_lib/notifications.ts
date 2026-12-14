import type { Client } from "@libsql/client";
import { sendEmail, type SendResult } from "./email.js";
import { isoSeconds } from "./session.js";

/**
 * Notification delivery worker (Phase 9).
 *
 * Every feature phase queues rows in `notifications` with status 'pending';
 * this worker delivers them via Resend and flips status to 'sent'/'failed'.
 *
 * Semantics:
 * - Demo mode (no RESEND_API_KEY): sendEmail returns {demo:true}; the worker
 *   stops immediately, leaves rows 'pending', and reports demoMode so the
 *   system never falsely claims delivery. Rows send for real once a key is set.
 * - 'otp_sent' rows are skipped: the OTP route sends synchronously and its
 *   'pending' rows exist only as a demo-mode audit trail (the code was shown
 *   in-app). Emailing them later would send stale notices.
 * - Rows are claimed with a conditional UPDATE (status stays 'pending' as
 *   the lock signal via sent_at) so overlapping cron/admin runs do not
 *   double-send the same notification.
 * - A failed send marks the row 'failed' (terminal); admins can requeue it.
 */

export type NotificationSender = (input: { to: string; subject: string; text: string }) => Promise<SendResult>;

export interface ProcessSummary {
  demoMode: boolean;
  scanned: number;
  sent: number;
  failed: number;
  skippedOtpDemo: number;
  errors: string[];
}

interface PendingRow {
  id: number;
  student_ref: number | null;
  admin_ref: number | null;
  type: string;
  title: string;
  body: string | null;
}

export async function processPendingNotifications(
  db: Client,
  opts: { limit?: number; sender?: NotificationSender } = {},
): Promise<ProcessSummary> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const sender = opts.sender ?? sendEmail;
  const summary: ProcessSummary = { demoMode: false, scanned: 0, sent: 0, failed: 0, skippedOtpDemo: 0, errors: [] };

  const rows = (
    await db.execute({
      sql: `SELECT id, student_ref, admin_ref, type, title, body
            FROM notifications WHERE status = 'pending' ORDER BY id ASC LIMIT ?`,
      args: [limit],
    })
  ).rows as unknown as PendingRow[];
  summary.scanned = rows.length;

  for (const row of rows) {
    if (row.type === "otp_sent") {
      summary.skippedOtpDemo += 1;
      continue;
    }

    // Resolve recipient (student portal mail goes to the registered email).
    let to: string | null = null;
    if (row.student_ref != null) {
      const r = await db.execute({ sql: "SELECT email FROM students WHERE id = ?", args: [row.student_ref] });
      to = r.rows.length ? String(r.rows[0].email) : null;
    } else if (row.admin_ref != null) {
      const r = await db.execute({ sql: "SELECT email FROM administrators WHERE id = ?", args: [row.admin_ref] });
      to = r.rows.length ? String(r.rows[0].email) : null;
    }

    const now = isoSeconds(new Date());
    // Claim: only the run that flips a still-pending row proceeds.
    const claim = await db.execute({
      sql: "UPDATE notifications SET sent_at = ? WHERE id = ? AND status = 'pending' RETURNING id",
      args: [now, row.id],
    });
    if (claim.rows.length === 0) continue; // another run claimed it

    if (!to) {
      await db.execute({
        sql: "UPDATE notifications SET status = 'failed', sent_at = NULL WHERE id = ?",
        args: [row.id],
      });
      summary.failed += 1;
      summary.errors.push(`notification ${row.id}: recipient not found`);
      continue;
    }

    const text = [
      row.title,
      "",
      row.body || "",
      "",
      "— JU-SmartID, Jimma University (Jimma Institute of Technology) demonstration system",
      "This is an automated message; please do not reply.",
    ].join("\n");

    const result = await sender({ to, subject: row.title, text });
    if (result.demo) {
      // No mail configured: undo the claim and stop — nothing was delivered.
      await db.execute({ sql: "UPDATE notifications SET sent_at = NULL WHERE id = ?", args: [row.id] });
      summary.demoMode = true;
      break;
    }
    if (result.sent) {
      await db.execute({
        sql: "UPDATE notifications SET status = 'sent', sent_at = ? WHERE id = ?",
        args: [isoSeconds(new Date()), row.id],
      });
      summary.sent += 1;
    } else {
      await db.execute({
        sql: "UPDATE notifications SET status = 'failed', sent_at = NULL WHERE id = ?",
        args: [row.id],
      });
      summary.failed += 1;
      summary.errors.push(`notification ${row.id}: ${(result.error || "send failed").slice(0, 200)}`);
    }
  }

  return summary;
}

/** Pending count for dashboards/admin badges. */
export async function countPendingNotifications(db: Client): Promise<number> {
  const r = await db.execute({
    sql: "SELECT COUNT(*) AS c FROM notifications WHERE status = 'pending' AND type != 'otp_sent'",
    args: [],
  });
  return Number(r.rows[0].c);
}
