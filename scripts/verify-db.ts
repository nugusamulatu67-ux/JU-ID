/**
 * Verify the Phase 2 database: table counts, seeded accounts (no secrets
 * printed), foreign-key integrity, and constraint enforcement (negative
 * tests run inside rolled-back transactions, so nothing persists).
 *
 * Usage: npm run db:verify   (exit code 1 if any check fails)
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { enableForeignKeys, getDb } from "../api/_lib/db.js";
import { verifyPassword } from "../api/_lib/passwords.js";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

const TABLES = [
  "students", "administrators", "authentication_sessions", "otp_verifications",
  "identity_verifications", "replacement_requests", "payment_records",
  "request_status_history", "digital_ids", "notifications",
  "clearance_departments", "clearance_requests", "clearance_approvals",
  "clearance_status_history", "clearance_verification_events",
] as const;

async function expectConstraintFail(
  db: ReturnType<typeof getDb>,
  name: string,
  fn: (tx: Awaited<ReturnType<typeof db.transaction>>) => Promise<void>,
): Promise<void> {
  const tx = await db.transaction("write");
  try {
    await fn(tx);
    await tx.rollback();
    check(name, false, "statement unexpectedly succeeded");
  } catch {
    await tx.rollback().catch(() => undefined);
    check(name, true);
  }
}

async function main(): Promise<void> {
  const db = getDb();
  await enableForeignKeys(db);

  console.log("== Table counts ==");
  for (const t of TABLES) {
    const r = await db.execute(`SELECT COUNT(*) AS c FROM "${t}"`);
    console.log(`  ${t}: ${r.rows[0].c}`);
  }

  console.log("\n== Seeded students (passwords/hashes never printed) ==");
  const students = await db.execute(
    "SELECT student_id, full_name, email, department, academic_year, status FROM students ORDER BY student_id",
  );
  for (const s of students.rows) {
    console.log(`  ${s.student_id} | ${s.full_name} | ${s.email} | ${s.department} | ${s.academic_year}`);
  }
  check("at least 10 students seeded", students.rows.length >= 10, `${students.rows.length} rows`);

  const admins = await db.execute("SELECT email, role, status FROM administrators");
  console.log("\n== Seeded administrators ==");
  for (const a of admins.rows) console.log(`  ${a.email} | role=${a.role} | status=${a.status}`);
  check("at least 1 administrator seeded", admins.rows.length >= 1, `${admins.rows.length} row(s)`);

  console.log("\n== Integrity ==");
  const fk = await db.execute("PRAGMA foreign_key_check");
  check("foreign_key_check is clean", fk.rows.length === 0, `${fk.rows.length} violation(s)`);

  const cfgPath = join(root, "database", "seed.config.local.json");
  if (existsSync(cfgPath)) {
    const pw = JSON.parse(readFileSync(cfgPath, "utf-8")) as { student: string };
    const first = students.rows[0] as unknown as { email: string };
    const row = await db.execute({ sql: "SELECT password_hash FROM students WHERE email = ?", args: [first.email] });
    const ok = await verifyPassword(pw.student, String(row.rows[0].password_hash));
    check("seeded student password verifies (scrypt)", ok);
  } else {
    check("seeded student password verifies (scrypt)", false, "seed.config.local.json missing — run db:seed first");
  }

  const firstStudent = await db.execute("SELECT id, email FROM students ORDER BY id LIMIT 1");
  const sid = Number(firstStudent.rows[0].id);

  console.log("\n== Constraint enforcement (rolled-back negative tests) ==");
  await expectConstraintFail(db, "duplicate student email rejected (UNIQUE)", async (tx) => {
    await tx.execute({
      sql: "INSERT INTO students (student_id, full_name, email, department, academic_year, password_hash) VALUES ('RU9999/99','Dup','dup@stu.ju.edu.et','X','Year 1','x')",
    });
    await tx.execute({
      sql: "INSERT INTO students (student_id, full_name, email, department, academic_year, password_hash) VALUES ('RU9998/99','Dup2',?, 'X','Year 1','x')",
      args: [String(firstStudent.rows[0].email)],
    });
  });
  await expectConstraintFail(db, "invalid student status rejected (CHECK)", async (tx) => {
    await tx.execute({
      sql: "INSERT INTO students (student_id, full_name, email, department, academic_year, password_hash, status) VALUES ('RU9997/99','Bad','bad@stu.ju.edu.et','X','Year 1','x','expelled')",
    });
  });
  await expectConstraintFail(db, "session for nonexistent student rejected (FK)", async (tx) => {
    await tx.execute({
      sql: "INSERT INTO authentication_sessions (id, actor_type, student_ref, expires_at) VALUES ('deadbeef','student',999999,'2099-01-01T00:00:00Z')",
    });
  });
  await expectConstraintFail(db, "second active replacement request rejected (partial UNIQUE)", async (tx) => {
    const ins = `INSERT INTO replacement_requests (tracking_number, student_ref, reason, description, contact_phone, contact_email)
                 VALUES (?, ${sid}, 'lost', 'test', '0900000000', 't@stu.ju.edu.et')`;
    await tx.execute({ sql: ins, args: ["JUSID-TEST-0001"] });
    await tx.execute({ sql: ins, args: ["JUSID-TEST-0002"] });
  });
  await expectConstraintFail(db, "second active OTP rejected (partial UNIQUE)", async (tx) => {
    const ins = `INSERT INTO otp_verifications (student_ref, email, otp_hash, expires_at)
                 VALUES (${sid}, 't@stu.ju.edu.et', ?, '2099-01-01T00:00:00Z')`;
    await tx.execute({ sql: ins, args: ["hash1"] });
    await tx.execute({ sql: ins, args: ["hash2"] });
  });
  await expectConstraintFail(db, "second active digital ID rejected (partial UNIQUE)", async (tx) => {
    const ins = `INSERT INTO digital_ids (student_ref, public_id, verification_token_hash)
                 VALUES (${sid}, ?, ?)`;
    await tx.execute({ sql: ins, args: ["JU-ID-TEST-1", "h1"] });
    await tx.execute({ sql: ins, args: ["JU-ID-TEST-2", "h2"] });
  });

  console.log(failures === 0 ? "\nAll Phase 2 database checks passed." : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
