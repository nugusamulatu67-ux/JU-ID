/**
 * Environment accessors. Values are read only on the server (API functions).
 * Never import this file from frontend code.
 */

export interface ServerEnv {
  tursoDatabaseUrl: string | undefined;
  tursoAuthToken: string | undefined;
  resendApiKey: string | undefined;
  resendFromEmail: string;
  blobToken: string | undefined;
  sessionSecret: string | undefined;
  appUrl: string;
  nodeEnv: string;
}

export function getEnv(): ServerEnv {
  return {
    tursoDatabaseUrl: process.env.TURSO_DATABASE_URL || undefined,
    tursoAuthToken: process.env.TURSO_AUTH_TOKEN || undefined,
    resendApiKey: process.env.RESEND_API_KEY || undefined,
    resendFromEmail: process.env.RESEND_FROM_EMAIL || "JU-SmartID <onboarding@resend.dev>",
    blobToken: process.env.VERCEL_BLOB_READ_WRITE_TOKEN || undefined,
    sessionSecret: process.env.SESSION_SECRET || undefined,
    appUrl: (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, ""),
    nodeEnv: process.env.NODE_ENV || "development",
  };
}

export function missingEnv(names: Array<keyof ServerEnv>): string[] {
  const env = getEnv();
  return names.filter((name) => !env[name]);
}
