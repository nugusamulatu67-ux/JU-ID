import type { VercelRequest, VercelResponse } from "@vercel/node";

export function setSecurityHeaders(res: VercelResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cache-Control", "no-store");
}

export function sendJson(res: VercelResponse, status: number, body: unknown): void {
  setSecurityHeaders(res);
  res.status(status).json(body);
}

export function methodNotAllowed(res: VercelResponse, allowed: string[]): void {
  res.setHeader("Allow", allowed.join(", "));
  sendJson(res, 405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: `Expected one of: ${allowed.join(", ")}` } });
}

export function badRequest(res: VercelResponse, message: string): void {
  sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message } });
}

export function internalError(res: VercelResponse, req: VercelRequest): void {
  const requestId = (req.headers["x-request-id"] as string) || crypto.randomUUID();
  sendJson(res, 500, {
    ok: false,
    error: { code: "INTERNAL_ERROR", message: "An unexpected server error occurred.", requestId },
  });
}

/** Read a JSON body from a Vercel request (parsed object or raw string). */
export function readJsonBody<T>(req: VercelRequest): T {
  const body = (req as VercelRequest & { body?: unknown }).body;
  if (body == null || body === "") return {} as T;
  if (typeof body === "string") return JSON.parse(body) as T;
  return body as T;
}
