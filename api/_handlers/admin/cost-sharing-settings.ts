import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson, badRequest } from "../../_lib/http.js";

/**
 * GET /api/admin/cost-sharing/settings
 * GET /api/admin/cost-sharing/settings (admin only)
 * PATCH /api/admin/cost-sharing/settings - update settings
 * Body: { allowDraftEditing?, maxFileSizeMB?, allowedFileTypes?, requireDeclaration? }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const actor = await requireAdmin(req, res);
    if (!actor) return;
    const db = getDb();

    if (req.method === "GET") {
      const r = await db.execute({ sql: "SELECT * FROM cost_sharing_settings WHERE id = 1" });
      if (r.rows.length === 0) {
        sendJson(res, 200, {
          ok: true,
          settings: {
            allowDraftEditing: true,
            maxFileSizeMB: 10,
            allowedFileTypes: "application/pdf,image/jpeg,image/png",
            requireDeclaration: true,
          },
        });
        return;
      }
      const row = r.rows[0];
      sendJson(res, 200, {
        ok: true,
        settings: {
          allowDraftEditing: Number(row.allow_draft_editing) === 1,
          maxFileSizeMB: Number(row.max_file_size_mb),
          allowedFileTypes: String(row.allowed_file_types),
          requireDeclaration: Number(row.require_declaration) === 1,
        },
      });
      return;
    }

    if (req.method === "PATCH") {
      const {
        allowDraftEditing,
        maxFileSizeMB,
        allowedFileTypes,
        requireDeclaration,
      } = req.body || {};

      const updates: string[] = [];
      const args: (string | number | boolean | null)[] = [];

      if (typeof allowDraftEditing === "boolean") {
        updates.push("allow_draft_editing = ?");
        args.push(allowDraftEditing ? 1 : 0);
      }
      if (typeof maxFileSizeMB === "number" && maxFileSizeMB > 0) {
        updates.push("max_file_size_mb = ?");
        args.push(maxFileSizeMB);
      }
      if (typeof allowedFileTypes === "string" && allowedFileTypes.length > 0) {
        updates.push("allowed_file_types = ?");
        args.push(allowedFileTypes);
      }
      if (typeof requireDeclaration === "boolean") {
        updates.push("require_declaration = ?");
        args.push(requireDeclaration ? 1 : 0);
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
        sql: `UPDATE cost_sharing_settings SET ${updates.join(", ")} WHERE id = 1`,
        args,
      });

      const r = await db.execute({ sql: "SELECT * FROM cost_sharing_settings WHERE id = 1" });
      const row = r.rows[0];
      sendJson(res, 200, {
        ok: true,
        settings: {
          allowDraftEditing: Number(row.allow_draft_editing) === 1,
          maxFileSizeMB: Number(row.max_file_size_mb),
          allowedFileTypes: String(row.allowed_file_types),
          requireDeclaration: Number(row.require_declaration) === 1,
        },
      });
      return;
    }

    methodNotAllowed(res, ["GET", "PATCH"]);
  } catch {
    internalError(res, req);
  }
}