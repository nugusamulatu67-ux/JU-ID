import type { Client } from "@libsql/client";

export interface IdentitySummary {
  id: number;
  status: string;
  livenessPassed: boolean;
  verifiedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

function toSummary(row: Record<string, unknown>): IdentitySummary {
  return {
    id: Number(row.id),
    status: String(row.status),
    livenessPassed: Number(row.liveness_passed) === 1,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at),
  };
}

const COLS = "id, status, liveness_passed, verified_at, expires_at, created_at";

export async function getLatestIdentityVerification(db: Client, studentId: number): Promise<IdentitySummary | null> {
  const r = await db.execute({
    sql: `SELECT ${COLS} FROM identity_verifications WHERE student_ref = ? ORDER BY id DESC LIMIT 1`,
    args: [studentId],
  });
  return r.rows.length ? toSummary(r.rows[0] as Record<string, unknown>) : null;
}

export async function getPendingIdentityVerification(db: Client, studentId: number): Promise<IdentitySummary | null> {
  const r = await db.execute({
    sql: `SELECT ${COLS} FROM identity_verifications WHERE student_ref = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`,
    args: [studentId],
  });
  return r.rows.length ? toSummary(r.rows[0] as Record<string, unknown>) : null;
}
