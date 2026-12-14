import { createClient, type Client } from "@libsql/client";
import { getEnv } from "./env.js";

/**
 * Server-only Turso/libSQL client. Never import from frontend code.
 *
 * Target selection:
 * - If TURSO_DATABASE_URL is set, use it (remote Turso in production/demo).
 * - Otherwise (local dev only), fall back to a local file database at
 *   database/local.db so Phases 2+ work with zero accounts.
 * Set TURSO_AUTH_TOKEN only for remote `libsql://` URLs.
 */

let cached: Client | undefined;

export function isRemoteDbConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.tursoDatabaseUrl);
}

export function getDb(): Client {
  if (cached) return cached;
  const env = getEnv();

  if (env.tursoDatabaseUrl) {
    cached = createClient({
      url: env.tursoDatabaseUrl,
      authToken: env.tursoAuthToken,
    });
  } else if (env.nodeEnv !== "production") {
    cached = createClient({ url: "file:database/local.db" });
  } else {
    throw new Error("TURSO_DATABASE_URL is not configured");
  }
  return cached;
}

/** Lightweight liveness probe used by GET /api/health. Never throws. */
export async function pingDb(): Promise<"connected" | "not_configured" | "error"> {
  try {
    if (!isRemoteDbConfigured() && getEnv().nodeEnv === "production") return "not_configured";
    const db = getDb();
    await db.execute("SELECT 1 AS ok");
    return "connected";
  } catch {
    return "error";
  }
}

/**
 * Enable SQLite foreign-key enforcement on this connection.
 * libSQL honours PRAGMA foreign_keys per connection; call once after getDb()
 * in scripts (serverless functions get a fresh connection per invocation —
 * Phase 3+ code paths that rely on FK cascades must call this too).
 */
export async function enableForeignKeys(db: Client): Promise<void> {
  await db.execute("PRAGMA foreign_keys = ON");
}
