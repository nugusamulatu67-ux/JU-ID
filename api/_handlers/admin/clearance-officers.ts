import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/clearance/officers
 * GET /api/admin/clearance/officers?departmentId=1
 * POST /api/admin/clearance/officers - assign officer
 * Body: { departmentId, adminId, role? }
 * DELETE /api/admin/clearance/officers?departmentId=1&adminId=1 - remove officer
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();

    if (req.method === "GET") {
      const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;

      let sql = `
        SELECT o.id, o.department_ref, o.admin_ref, o.role, o.status, o.created_at,
               d.name as department_name, d.display_name as department_display_name,
               a.full_name as admin_name, a.email as admin_email
        FROM department_officers o
        JOIN clearance_departments d ON d.id = o.department_ref
        JOIN administrators a ON a.id = o.admin_ref
      `;
      const args: (string | number | boolean | null)[] = [];
      if (departmentId) {
        sql += " WHERE o.department_ref = ?";
        args.push(departmentId);
      }
      sql += " ORDER BY d.sort_order, o.role DESC, a.full_name";

      const r = await db.execute({ sql, args });
      sendJson(res, 200, {
        ok: true,
        officers: r.rows.map((row) => ({
          id: Number(row.id),
          departmentId: Number(row.department_ref),
          departmentName: String(row.department_name),
          departmentDisplayName: String(row.department_display_name),
          adminId: Number(row.admin_ref),
          adminName: String(row.admin_name),
          adminEmail: String(row.admin_email),
          role: String(row.role),
          status: String(row.status),
          createdAt: String(row.created_at),
        })),
      });
      return;
    }

    if (req.method === "POST") {
      const { departmentId, adminId, role } = req.body || {};
      if (!departmentId || !adminId) {
        badRequest(res, "Department ID and Admin ID are required.");
        return;
      }

      // Verify department exists
      const dept = await db.execute({ sql: "SELECT id FROM clearance_departments WHERE id = ? AND status = 'active'", args: [departmentId] });
      if (dept.rows.length === 0) {
        badRequest(res, "Invalid or inactive department.");
        return;
      }

      // Verify admin exists and is active
      const adm = await db.execute({ sql: "SELECT id FROM administrators WHERE id = ? AND status = 'active'", args: [adminId] });
      if (adm.rows.length === 0) {
        badRequest(res, "Invalid or inactive administrator.");
        return;
      }

      // Check if already assigned
      const existing = await db.execute({
        sql: "SELECT id FROM department_officers WHERE department_ref = ? AND admin_ref = ?",
        args: [departmentId, adminId],
      });
      if (existing.rows.length > 0) {
        badRequest(res, "This administrator is already assigned to this department.");
        return;
      }

      const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
      const inserted = await db.execute({
        sql: `INSERT INTO department_officers (department_ref, admin_ref, role, status, created_at, updated_at)
              VALUES (?, ?, ?, 'active', ?, ?)
              RETURNING id`,
        args: [departmentId, adminId, role || "officer", now, now],
      });

      sendJson(res, 201, {
        ok: true,
        officer: {
          id: Number(inserted.rows[0].id),
          departmentId,
          adminId,
          role: role || "officer",
          status: "active",
        },
      });
      return;
    }

    if (req.method === "DELETE") {
      const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
      const adminId = req.query.adminId ? Number(req.query.adminId) : null;
      if (!departmentId || !adminId) {
        badRequest(res, "Department ID and Admin ID are required.");
        return;
      }

      await db.execute({
        sql: "DELETE FROM department_officers WHERE department_ref = ? AND admin_ref = ?",
        args: [departmentId, adminId],
      });

      sendJson(res, 200, { ok: true, message: "Officer removed." });
      return;
    }

    methodNotAllowed(res, ["GET", "POST", "DELETE"]);
  } catch {
    internalError(res, req);
  }
}