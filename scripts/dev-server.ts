/**
 * Local development server (Phase 1).
 * Serves public/ statically and mounts api/health.ts at /api/health.
 * On Vercel, the platform serves public/ and api/* functions directly —
 * this file is only for local `npm run dev` convenience.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import handler from "../api/health.js";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 3000);

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${port}`);

  if (url.pathname === "/api/health") {
    const vercelReq = Object.assign(req, { query: {}, cookies: {}, body: undefined });
    const vercelRes = Object.assign(res, {
      status(code: number) { res.statusCode = code; return vercelRes; },
      json(body: unknown) {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
        return vercelRes;
      },
    });
    await handler(vercelReq as never, vercelRes as never);
    return;
  }

  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  const file = normalize(join(publicDir, path));
  if (!file.startsWith(publicDir)) { res.statusCode = 403; res.end("Forbidden"); return; }
  try {
    const data = await readFile(file);
    res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain");
    res.end("Not found");
  }
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`\nERROR: port ${port} is already in use — another dev server is probably already running.`);
    console.error(`Open http://localhost:${port} in your browser, or stop the other server and retry.`);
    console.error(`To use a different port in PowerShell:  $env:PORT = 3001; npm run dev`);
    process.exit(1);
  }
  console.error("Failed to start dev server:", err);
  process.exit(1);
});

server.listen(port, () => {
  console.log(`JU-SmartID dev server is running:`);
  console.log(`  http://localhost:${port}`);
  console.log(`  http://127.0.0.1:${port}   (use this if localhost does not load)`);
  console.log(`API check: http://localhost:${port}/api/health`);
  console.log(`Keep this terminal open while using the site. Stop with Ctrl+C.`);
});
