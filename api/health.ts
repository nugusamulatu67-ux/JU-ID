import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getEnv } from "./_lib/env.js";
import { internalError, methodNotAllowed, sendJson } from "./_lib/http.js";

/**
 * GET /api/health
 * Phase 1 liveness check: proves the serverless API, TypeScript build, and
 * env plumbing work. Does NOT touch the database (that arrives in Phase 2).
 */
export default function handler(req: VercelRequest, res: VercelResponse): void {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const env = getEnv();
    sendJson(res, 200, {
      ok: true,
      app: "JU-SmartID",
      institution: "Jimma University — Jimma Institute of Technology",
      version: "0.1.0",
      phase: 1,
      timestamp: new Date().toISOString(),
      env: {
        NODE_ENV: env.nodeEnv,
        databaseConfigured: Boolean(env.tursoDatabaseUrl && env.tursoAuthToken),
        emailConfigured: Boolean(env.resendApiKey),
        blobConfigured: Boolean(env.blobToken),
        sessionSecretConfigured: Boolean(env.sessionSecret),
      },
    });
  } catch {
    internalError(res, req);
  }
}
