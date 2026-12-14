import type { VercelRequest, VercelResponse } from "@vercel/node";
import { pingDb } from "../_lib/db.js";
import { getEnv } from "../_lib/env.js";
import { internalError, methodNotAllowed, sendJson } from "../_lib/http.js";

/**
 * GET /api/health
 * Liveness check: serverless API, env plumbing, and (Phase 2) a database
 * ping. Reports booleans/status only — never secret values.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const env = getEnv();
    const database = await pingDb();
    sendJson(res, 200, {
      ok: true,
      app: "JU-SmartID",
      institution: "Jimma University — Jimma Institute of Technology",
      version: "1.1.0",
      phase: 11,
      timestamp: new Date().toISOString(),
      database,
      env: {
        NODE_ENV: env.nodeEnv,
        databaseTarget: env.tursoDatabaseUrl ? "remote" : "local-file",
        databaseConfigured: Boolean(env.tursoDatabaseUrl && env.tursoAuthToken),
        emailConfigured: Boolean(env.resendApiKey),
        blobConfigured: Boolean(env.blobToken),
        sessionSecretConfigured: Boolean(env.sessionSecret),
        cronSecretConfigured: Boolean(env.cronSecret),
      },
    });
  } catch {
    internalError(res, req);
  }
}
