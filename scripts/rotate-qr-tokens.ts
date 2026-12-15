/**
 * Recompute every digital ID's stored QR token hash using the v2
 * derivation (api/_lib/digital-id.ts). Run once after deploying the
 * Phase 16 token hardening so pre-existing cards verify under v2;
 * QR images already printed/downloaded before the rotation will be
 * replaced by the new codes shown in the app. Idempotent — safe to re-run.
 *
 * Usage: npm run db:rotate-qr-tokens
 */
import { getDb, isRemoteDbConfigured } from "../api/_lib/db.js";
import { deriveVerificationToken, hashVerificationToken } from "../api/_lib/digital-id.js";

async function main(): Promise<void> {
  const db = getDb();
  const rows = (
    await db.execute("SELECT id, public_id, student_ref, issued_at FROM digital_ids ORDER BY id ASC")
  ).rows;

  for (const r of rows) {
    const token = deriveVerificationToken({
      publicId: String(r.public_id),
      studentRef: Number(r.student_ref),
      issuedAt: String(r.issued_at),
    });
    await db.execute({
      sql: "UPDATE digital_ids SET verification_token_hash = ? WHERE id = ?",
      args: [hashVerificationToken(token), Number(r.id)],
    });
  }

  console.log(
    `Rotated QR token hashes for ${rows.length} digital ID(s). Target: ${
      isRemoteDbConfigured() ? "remote Turso (TURSO_DATABASE_URL)" : "local file:database/local.db"
    }`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
