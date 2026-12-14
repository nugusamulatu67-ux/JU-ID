import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { put } from "@vercel/blob";
import { getEnv } from "./env.js";

/**
 * Payment-receipt storage (Phase 6).
 *
 * - With VERCEL_BLOB_READ_WRITE_TOKEN: stores in Vercel Blob (production path).
 * - Without it (local development only): writes under uploads/receipts/ and
 *   returns a local URL served by the dev server. The result is labelled
 *   `storage: "local-demo"` so the UI/tests can tell the difference.
 * - In production without a token: refuses (503 upstream) instead of writing
 *   to ephemeral serverless filesystem.
 *
 * Uploading a receipt is never proof of payment — administrators confirm
 * payments in Phase 7 after reviewing the stored file.
 */

export type StoredReceipt = { url: string; storage: "vercel-blob" | "local-demo" };

function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() || "receipt";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+/, "").slice(0, 80);
  return cleaned || "receipt";
}

export async function storeReceipt(input: {
  requestId: number;
  filename: string;
  contentType: string;
  data: Buffer;
}): Promise<StoredReceipt> {
  const env = getEnv();
  const storedName = `${randomBytes(8).toString("hex")}-${safeFilename(input.filename)}`;

  if (env.blobToken) {
    const blob = await put(`receipts/req-${input.requestId}/${storedName}`, input.data, {
      access: "public",
      contentType: input.contentType,
      token: env.blobToken,
      addRandomSuffix: false,
    });
    return { url: blob.url, storage: "vercel-blob" };
  }

  if (env.nodeEnv === "production") {
    throw new Error("VERCEL_BLOB_READ_WRITE_TOKEN is not configured");
  }

  const dir = join(process.cwd(), "uploads", "receipts");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, storedName), input.data);
  return { url: `/uploads/receipts/${storedName}`, storage: "local-demo" };
}
