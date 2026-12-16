/**
 * Seed demonstration data: 12 fictional students across JiT departments
 * + 1 fictional administrator. NO real student records.
 *
 * Demo passwords: generated on first run (or taken from env
 * DEMO_STUDENT_PASSWORD / DEMO_ADMIN_PASSWORD), then stored ONLY in the
 * gitignored local files database/seed.config.local.json and
 * DEMO_CREDENTIALS.local.md. They are never committed to source control.
 *
 * Idempotent: re-running upserts by email and refreshes all seeded fields.
 * Usage: npm run db:migrate && npm run db:seed
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { enableForeignKeys, getDb, isRemoteDbConfigured } from "../api/_lib/db.js";
import { hashPassword } from "../api/_lib/passwords.js";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const CONFIG_PATH = join(root, "database", "seed.config.local.json");
const CREDS_PATH = join(root, "DEMO_CREDENTIALS.local.md");

interface DemoPasswords { student: string; admin: string }

function genPassword(): string {
  return `JuDemo!${randomBytes(6).toString("hex")}`;
}

function loadDemoPasswords(): DemoPasswords {
  if (existsSync(CONFIG_PATH)) {
    return JSON.parse(readFileSync(CONFIG_PATH, "utf-8")) as DemoPasswords;
  }
  const student = process.env.DEMO_STUDENT_PASSWORD || genPassword();
  const admin = process.env.DEMO_ADMIN_PASSWORD || genPassword();
  const cfg = { student, admin };
  writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n", "utf-8");
  writeFileSync(
    CREDS_PATH,
    [
      "# JU-SmartID — DEMO CREDENTIALS (LOCAL ONLY, gitignored — never commit or share in production)",
      "",
      "Fictional demonstration accounts only. Created by `npm run db:seed`.",
      "",
      `- Administrator: registrar-admin@ju.edu.et / \`${admin}\``,
      `- All seeded students (list via: npm run db:verify): password \`${student}\``,
      "- Student IDs/emails are printed by `npm run db:verify` (passwords are not).",
      "",
    ].join("\n"),
    "utf-8",
  );
  console.log("Generated demo passwords -> DEMO_CREDENTIALS.local.md (local only, gitignored)");
  return cfg;
}

// Fictional people. pravatar img numbers are placeholder demo photos only.
// Student ID format: RU<serial>/<enrollment year in Ethiopian calendar>
//   RU     = regular undergraduate intake prefix
//   <serial> = the student's number among all students enrolled that year
//   <YY>     = enrollment year (Ethiopian calendar), e.g. /16 = enrolled in 2016 EC
// With the current Ethiopian year 2019 EC: Year 5 -> /15, Year 4 -> /16,
// Year 3 -> /17, Year 2 -> /18.
const STUDENTS = [
  { studentId: "RU1729/16", fullName: "Selam Tesfaye Mekonnen", email: "selam.tesfaye@stu.ju.edu.et", department: "Software Engineering", year: "Year 4", photo: 47 },
  { studentId: "RU1741/16", fullName: "Abebe Tadesse Girma", email: "abebe.tadesse@stu.ju.edu.et", department: "Software Engineering", year: "Year 4", photo: 12 },
  { studentId: "RU2214/17", fullName: "Hanna Girma Desta", email: "hanna.girma@stu.ju.edu.et", department: "Computer Science", year: "Year 3", photo: 44 },
  { studentId: "RU2318/17", fullName: "Yonas Alemu Bekele", email: "yonas.alemu@stu.ju.edu.et", department: "Computer Science", year: "Year 3", photo: 22 },
  { studentId: "RU0987/15", fullName: "Meron Worku Hailu", email: "meron.worku@stu.ju.edu.et", department: "Electrical Engineering", year: "Year 5", photo: 45 },
  { studentId: "RU1853/17", fullName: "Dawit Shiferaw Lemma", email: "dawit.shiferaw@stu.ju.edu.et", department: "Electrical Engineering", year: "Year 3", photo: 68 },
  { studentId: "RU0412/18", fullName: "Tigist Abebe Wolde", email: "tigist.abebe@stu.ju.edu.et", department: "Civil Engineering", year: "Year 2", photo: 26 },
  { studentId: "RU1560/16", fullName: "Samuel Bekele Tola", email: "samuel.bekele@stu.ju.edu.et", department: "Civil Engineering", year: "Year 4", photo: 15 },
  { studentId: "RU0971/17", fullName: "Birhanu Mekonnen Assefa", email: "birhanu.mekonnen@stu.ju.edu.et", department: "Mechanical Engineering", year: "Year 3", photo: 33 },
  { studentId: "RU2330/18", fullName: "Eden Tadesse Fikru", email: "eden.tadesse@stu.ju.edu.et", department: "Chemical Engineering", year: "Year 2", photo: 32 },
  { studentId: "RU0608/16", fullName: "Girma Tesfaye Abara", email: "girma.tesfaye@stu.ju.edu.et", department: "Biomedical Engineering", year: "Year 4", photo: 59 },
  { studentId: "RU1189/18", fullName: "Kebede Alemayehu Reta", email: "kebede.alemayehu@stu.ju.edu.et", department: "Architecture", year: "Year 2", photo: 5 },
];

const ADMIN = {
  fullName: "Registrar Administrator",
  email: "registrar-admin@ju.edu.et",
};

// Department officer demo accounts (linked to departments via department_officers).
// One officer per clearance/cost-sharing department. Preserves the existing admin account.
const DEPARTMENT_OFFICERS = [
  { fullName: "Cafeteria Office Officer", email: "cafeteria.officer@ju.edu.et", department: "cafeteria", role: "officer" },
  { fullName: "Dormitory Office Officer", email: "dormitory.officer@ju.edu.et", department: "dormitory", role: "officer" },
  { fullName: "Library Office Officer", email: "library.officer@ju.edu.et", department: "library", role: "officer" },
  { fullName: "Registrar Office Officer", email: "registrar.officer@ju.edu.et", department: "registrar", role: "officer" },
  { fullName: "Security Gate Officer", email: "security.officer@ju.edu.et", department: "security", role: "officer" },
];

async function main(): Promise<void> {
  const db = getDb();
  await enableForeignKeys(db);
  const pw = loadDemoPasswords();
  const studentHash = await hashPassword(pw.student);
  const adminHash = await hashPassword(pw.admin);

  const tx = await db.transaction("write");
  try {
    for (const s of STUDENTS) {
      await tx.execute({
        sql: `INSERT INTO students (student_id, full_name, email, department, academic_year, profile_photo_url, password_hash, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
              ON CONFLICT(email) DO UPDATE SET
                student_id=excluded.student_id, full_name=excluded.full_name,
                department=excluded.department, academic_year=excluded.academic_year,
                profile_photo_url=excluded.profile_photo_url,
                password_hash=excluded.password_hash, status='active',
                updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')`,
        args: [s.studentId, s.fullName, s.email, s.department, s.year, `https://i.pravatar.cc/300?img=${s.photo}`, studentHash],
      });
    }
    await tx.execute({
      sql: `INSERT INTO administrators (full_name, email, password_hash, role, status)
            VALUES (?, ?, ?, 'admin', 'active')
            ON CONFLICT(email) DO UPDATE SET
              full_name=excluded.full_name, password_hash=excluded.password_hash,
              status='active', updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')`,
      args: [ADMIN.fullName, ADMIN.email, adminHash],
    });
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  // Seed department officers (idempotent: upsert by email, then link via department_officers).
  const deptByName = new Map<String, number>();
  const deptRows = await db.execute("SELECT id, name FROM clearance_departments");
  for (const d of deptRows.rows) {
    deptByName.set(String(d.name), Number(d.id));
  }

  const officerTx = await db.transaction("write");
  try {
    for (const o of DEPARTMENT_OFFICERS) {
      await officerTx.execute({
        sql: `INSERT INTO administrators (full_name, email, password_hash, role, status)
              VALUES (?, ?, ?, 'admin', 'active')
              ON CONFLICT(email) DO UPDATE SET
                full_name=excluded.full_name, password_hash=excluded.password_hash,
                status='active', updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')`,
        args: [o.fullName, o.email, adminHash],
      });
      const inserted = await officerTx.execute({
        sql: "SELECT id FROM administrators WHERE email = ?",
        args: [o.email],
      });
      const officerId = Number(inserted.rows[0].id);
      const deptId = deptByName.get(o.department);
      if (deptId == null) throw new Error(`Unknown department: ${o.department}`);
      await officerTx.execute({
        sql: `INSERT INTO department_officers (department_ref, admin_ref, role, status)
              VALUES (?, ?, 'officer', 'active')
              ON CONFLICT(department_ref, admin_ref) DO UPDATE SET
                role=excluded.role, status='active', updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')`,
        args: [deptId, officerId],
      });
    }
    await officerTx.commit();
  } catch (err) {
    await officerTx.rollback();
    throw err;
  }

  const students = await db.execute("SELECT COUNT(*) AS c FROM students");
  const admins = await db.execute("SELECT COUNT(*) AS c FROM administrators");
  console.log(`Seeded: ${students.rows[0].c} students, ${admins.rows[0].c} administrator(s).`);
  console.log(`Target: ${isRemoteDbConfigured() ? "remote Turso" : "local file:database/local.db"}`);
  console.log("Demo logins are in DEMO_CREDENTIALS.local.md (local only). Run `npm run db:verify` to list accounts.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
