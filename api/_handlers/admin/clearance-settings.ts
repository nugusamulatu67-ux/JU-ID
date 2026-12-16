import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/clearance/settings
 * GET /api/admin/clearance/settings (admin only)
 * PATCH /api/admin/clearance/settings - update settings
 * Body: { allowMultipleActive?, clearanceValidityDays?, singleUseClearance?, requireAllDepartments?, autoExpireAfterDeparture? }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();

    if (req.method === "GET") {
      const r = await db.execute({ sql: "SELECT * FROM clearance_settings WHERE id = 1" });
      if (r.rows.length === 0) {
        sendJson(res, 200, {
          ok: true,
          settings: {
            allowMultipleActive: false,
            clearanceValidityDays: 30,
            singleUseClearance: true,
            requireAllDepartments: true,
            autoExpireAfterDeparture: true,
          },
        });
        return;
      }
      const row = r.rows[0];
      sendJson(res, 200, {
        ok: true,
        settings: {
          allowMultipleActive: Number(row.allow_multiple_active) === 1,
          clearanceValidityDays: Number(row.clearance_validity_days),
          singleUseClearance: Number(row.single_use_clearance) === 1,
          requireAllDepartments: Number(row.require_all_departments) === 1,
          autoExpireAfterDeparture: Number(row.auto_expire_after_departure) === 1,
        },
      });
      return;
    }

    if (req.method === "PATCH") {
      const {
        allowMultipleActive,
        clearanceValidityDays,
        singleUseClearance,
        requireAllDepartments,
        autoExpireAfterDeparture,
      } = req.body || {};

      const updates: string[] = [];
      const args: (string | number | boolean | null)[] = [];

      if (typeof allowMultipleActive === "boolean") {
        updates.push("allow_multiple_active = ?");
        args.push(allowMultipleActive ? 1 : 0);
      }
      if (typeof clearanceValidityDays === "number" && clearanceValidityDays > 0) {
        updates.push("clearance_validity_days = ?");
        args.push(clearanceValidityDays);
      }
      if (typeof singleUseClearance === "boolean") {
        updates.push("single_use_clearance = ?");
        args.push(singleUseClearance ? 1 : 0);
      }
      if (typeof requireAllDepartments === "boolean") {
        updates.push("require_all_departments = ?");
        args.push(requireAllDepartments ? 1 : 0);
      }
      if (typeof autoExpireAfterDeparture === "boolean") {
        updates.push("auto_expire_after_departure = ?");
        args.push(autoExpireAfterDeparture ? 1 : 0);
      }

      if (updates.length === 0) {
        badRequest(res, "No valid settings provided.");
        return;
      }

      updates.push("updated_at = ?");
      updates.push("updated_by = ?");
      args.push(new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
      args.push(actor.id);

      await db.execute({
        sql: `UPDATE clearance_settings SET ${updates.join(", ")} WHERE id = 1`,
        args,
      });

      const r = await db.execute({ sql: "SELECT * FROM clearance_settings WHERE id = 1" });
      const row = r.rows[0];
      sendJson(res, 200, {
        ok: true,
        settings: {
          allowMultipleActive: Number(row.allow_multiple_active) === 1,
          clearanceValidityDays: Number(row.clearance_validity_days),
          singleUseClearance: Number(row.single_use_clearance) === 1,
          requireAllDepartments: Number(row.require_all_departments) === 1,
          autoExpireAfterDeparture: Number(row.auto_expire_after_departure) === 1,
        },
      });
      return;
    }

    methodNotAllowed(res, ["GET", "PATCH"]);
  } catch {
    internalError(res, req);
  }
}