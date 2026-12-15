import { isIP } from "node:net";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireStudent } from "../../_lib/auth.js";
import { getDb } from "../../_lib/db.js";
import { internalError, methodNotAllowed, sendJson } from "../../_lib/http.js";

/**
 * GET /api/student/profile-photo  (student session required)
 *
 * Same-origin proxy for the signed-in student's OWN registered profile
 * photo. Why: the ID-card download (public/js/id-card-download.js) draws
 * the photo onto a <canvas>; browsers refuse to use cross-origin images
 * without CORS headers, so most external photo hosts (which send no CORS
 * headers) silently fell back to initials in the downloaded card. This
 * endpoint fetches the stored https URL server-side and re-serves the
 * bytes same-origin, so the photo always embeds.
 *
 * Safety: the URL is taken ONLY from the student's stored profile (never
 * from the query string), so this is not an open proxy / SSRF vector.
 * Additional guards: https only, private/loopback/link-local IP-literal
 * and .local/.internal hostnames blocked (also re-checked after
 * redirects), 8s timeout, image content-types only, 5 MB cap.
 */

const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 8_000;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const ipKind = isIP(host);
  if (ipKind === 4) {
    const parts = host.split(".").map(Number);
    const [a, b] = parts;
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) ||
      a >= 224
    );
  }
  if (ipKind === 6) {
    return host === "::1" || host.startsWith("fe8") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb") || host.startsWith("fc") || host.startsWith("fd");
  }
  return false;
}

function sendError(res: VercelResponse, status: number, code: string, message: string): void {
  sendJson(res, status, { ok: false, error: { code, message } });
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== "GET") {
      methodNotAllowed(res, ["GET"]);
      return;
    }
    const actor = await requireStudent(req, res);
    if (!actor) return;

    const db = getDb();
    const row = (
      await db.execute({
        sql: "SELECT profile_photo_url FROM students WHERE id = ?",
        args: [actor.id],
      })
    ).rows[0];
    const stored = row?.profile_photo_url ? String(row.profile_photo_url) : "";
    if (!stored) {
      sendError(res, 404, "NOT_FOUND", "No profile photo is registered for this student.");
      return;
    }

    let target: URL;
    try {
      target = new URL(stored);
    } catch {
      sendError(res, 400, "INVALID_PHOTO_URL", "The registered profile photo URL is invalid.");
      return;
    }
    if (target.protocol !== "https:" || isBlockedHost(target.hostname)) {
      sendError(res, 400, "INVALID_PHOTO_URL", "The registered profile photo URL is not allowed.");
      return;
    }

    let upstream: Response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      upstream = await fetch(target, {
        headers: { Accept: "image/*", "User-Agent": "JU-SmartID-PhotoProxy/1.0" },
        redirect: "follow",
        signal: controller.signal,
      });
    } catch {
      sendError(res, 502, "PHOTO_UPSTREAM_ERROR", "The profile photo could not be fetched.");
      return;
    } finally {
      clearTimeout(timer);
    }

    if (!upstream.ok) {
      sendError(res, 502, "PHOTO_UPSTREAM_ERROR", "The profile photo could not be fetched.");
      return;
    }
    // Re-check the final URL after redirects.
    try {
      const finalUrl = new URL(upstream.url || target.toString());
      if (finalUrl.protocol !== "https:" || isBlockedHost(finalUrl.hostname)) {
        sendError(res, 502, "PHOTO_UPSTREAM_ERROR", "The profile photo redirected to a disallowed location.");
        return;
      }
    } catch {
      // No final URL available — the pre-fetch checks already passed.
    }

    const contentType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(contentType)) {
      sendError(res, 415, "PHOTO_NOT_IMAGE", "The registered profile photo URL did not return an image.");
      return;
    }
    const declaredLength = Number(upstream.headers.get("content-length") || 0);
    if (declaredLength > MAX_BYTES) {
      sendError(res, 413, "PHOTO_TOO_LARGE", "The profile photo is too large.");
      return;
    }

    const bytes = Buffer.from(await upstream.arrayBuffer());
    if (bytes.length > MAX_BYTES) {
      sendError(res, 413, "PHOTO_TOO_LARGE", "The profile photo is too large.");
      return;
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(bytes.length));
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(bytes);
  } catch {
    internalError(res, req);
  }
}
