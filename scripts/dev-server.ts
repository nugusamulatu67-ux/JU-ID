/**
 * Local development server.
 * Serves public/ statically and mounts the TypeScript API handlers under
 * /api/* (same paths Vercel uses). On Vercel the platform serves public/
 * and api/* functions directly — this file is only for local `npm run dev`.
 *
 * Add new API routes to ROUTES below as phases land.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import health from "../api/_handlers/health.js";
import login from "../api/_handlers/auth/login.js";
import logout from "../api/_handlers/auth/logout.js";
import me from "../api/_handlers/auth/me.js";
import studentProfile from "../api/_handlers/student/profile.js";
import studentProfilePhoto from "../api/_handlers/student/profile-photo.js";
import studentDashboard from "../api/_handlers/student/dashboard.js";
import requestOtp from "../api/_handlers/identity/request-otp.js";
import verifyOtp from "../api/_handlers/identity/verify-otp.js";
import completeLiveness from "../api/_handlers/identity/complete-liveness.js";
import identityStatus from "../api/_handlers/identity/status.js";
import requestsCollection from "../api/_handlers/requests.js";
import requestDetail from "../api/_handlers/requests/[id].js";
import requestPayment from "../api/_handlers/requests/[id]/payment.js";
import adminDashboard from "../api/_handlers/admin/dashboard.js";
import adminStudents from "../api/_handlers/admin/students.js";
import adminStudentDetail from "../api/_handlers/admin/students/[id].js";
import adminRequests from "../api/_handlers/admin/requests.js";
import adminRequestDetail from "../api/_handlers/admin/requests/[id].js";
import adminPaymentReview from "../api/_handlers/admin/requests/[id]/payment-review.js";
import adminTransition from "../api/_handlers/admin/requests/[id]/transition.js";
import adminIssueDigitalId from "../api/_handlers/admin/requests/[id]/issue-digital-id.js";
import adminDeactivateDigitalId from "../api/_handlers/admin/digital-ids/[id]/deactivate.js";
import adminDigitalIds from "../api/_handlers/admin/digital-ids.js";
import adminBulkDeactivateDigitalIds from "../api/_handlers/admin/digital-ids/bulk-deactivate.js";
import studentDigitalId from "../api/_handlers/student/digital-id.js";
import verifyDigitalId from "../api/_handlers/verify/[publicId].js";
import studentNotifications from "../api/_handlers/student/notifications.js";
import processNotifications from "../api/_handlers/notifications/process.js";
import adminNotifications from "../api/_handlers/admin/notifications.js";
import adminRequeueNotification from "../api/_handlers/admin/notifications/[id]/requeue.js";
import studentClearance from "../api/_handlers/student/clearance.js";
import studentClearanceRequest from "../api/_handlers/student/clearance-request.js";
import studentClearanceRequestDetail from "../api/_handlers/student/clearance-request-detail.js";
import studentClearanceRequestSubmit from "../api/_handlers/student/clearance-request-submit.js";
import officerClearancePending from "../api/_handlers/officer/clearance-pending.js";
import officerClearanceApprove from "../api/_handlers/officer/clearance-approve.js";
import securityClearanceVerify from "../api/_handlers/security/clearance-verify.js";
import adminClearance from "../api/_handlers/admin/clearance.js";
import adminClearanceDepartments from "../api/_handlers/admin/clearance-departments.js";
import adminClearanceDetail from "../api/_handlers/admin/clearance-detail.js";
import adminClearanceTransition from "../api/_handlers/admin/clearance-transition.js";
import adminClearanceSettings from "../api/_handlers/admin/clearance-settings.js";
import adminClearanceOfficers from "../api/_handlers/admin/clearance-officers.js";
import studentCostSharing from "../api/_handlers/student/cost-sharing.js";
import studentCostSharingForm from "../api/_handlers/student/cost-sharing-form.js";
import studentCostSharingFormDetail from "../api/_handlers/student/cost-sharing-form-detail.js";
import studentCostSharingFormSubmit from "../api/_handlers/student/cost-sharing-form-submit.js";
import studentCostSharingFormUpdate from "../api/_handlers/student/cost-sharing-form-update.js";
import adminCostSharing from "../api/_handlers/admin/cost-sharing.js";
import adminCostSharingDetail from "../api/_handlers/admin/cost-sharing-detail.js";
import adminCostSharingReview from "../api/_handlers/admin/cost-sharing-review.js";
import adminCostSharingSettings from "../api/_handlers/admin/cost-sharing-settings.js";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 3000);

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg",
  ".pdf": "application/pdf",
};

type Handler = (req: never, res: never) => Promise<void> | void;

const ROUTES: Record<string, Handler> = {
  "/api/health": health as Handler,
  "/api/auth/login": login as Handler,
  "/api/auth/logout": logout as Handler,
  "/api/auth/me": me as Handler,
  "/api/student/profile": studentProfile as Handler,
  "/api/student/profile-photo": studentProfilePhoto as Handler,
  "/api/student/dashboard": studentDashboard as Handler,
  "/api/identity/request-otp": requestOtp as Handler,
  "/api/identity/verify-otp": verifyOtp as Handler,
  "/api/identity/complete-liveness": completeLiveness as Handler,
  "/api/identity/status": identityStatus as Handler,
  "/api/requests": requestsCollection as Handler,
  "/api/admin/dashboard": adminDashboard as Handler,
  "/api/admin/students": adminStudents as Handler,
  "/api/admin/requests": adminRequests as Handler,
  "/api/student/digital-id": studentDigitalId as Handler,
  "/api/student/notifications": studentNotifications as Handler,
  "/api/notifications/process": processNotifications as Handler,
  "/api/admin/notifications": adminNotifications as Handler,
  "/api/admin/digital-ids": adminDigitalIds as Handler,
  "/api/student/clearance": studentClearance as Handler,
  "/api/student/clearance/request": studentClearanceRequest as Handler,
  "/api/officer/clearance/pending": officerClearancePending as Handler,
  "/api/officer/clearance/approve": officerClearanceApprove as Handler,
  "/api/security/clearance/verify": securityClearanceVerify as Handler,
  "/api/admin/clearance": adminClearance as Handler,
  "/api/admin/clearance/departments": adminClearanceDepartments as Handler,
  "/api/admin/clearance/officers": adminClearanceOfficers as Handler,
  "/api/admin/clearance/settings": adminClearanceSettings as Handler,
  "/api/student/cost-sharing": studentCostSharing as Handler,
  "/api/student/cost-sharing/form": studentCostSharingForm as Handler,
  "/api/admin/cost-sharing": adminCostSharing as Handler,
  "/api/admin/cost-sharing/settings": adminCostSharingSettings as Handler,
};

// Dynamic routes (Vercel populates req.query.id from the [id] segment).
const PATTERN_ROUTES: Array<{ pattern: RegExp; handler: Handler }> = [
  { pattern: /^\/api\/admin\/requests\/(\d+)\/payment-review$/, handler: adminPaymentReview as Handler },
  { pattern: /^\/api\/admin\/requests\/(\d+)\/transition$/, handler: adminTransition as Handler },
  { pattern: /^\/api\/admin\/requests\/(\d+)\/issue-digital-id$/, handler: adminIssueDigitalId as Handler },
  { pattern: /^\/api\/admin\/digital-ids\/deactivate$/, handler: adminBulkDeactivateDigitalIds as Handler },
  { pattern: /^\/api\/admin\/digital-ids\/(\d+)\/deactivate$/, handler: adminDeactivateDigitalId as Handler },
  { pattern: /^\/api\/admin\/notifications\/(\d+)\/requeue$/, handler: adminRequeueNotification as Handler },
  { pattern: /^\/api\/admin\/requests\/(\d+)$/, handler: adminRequestDetail as Handler },
  { pattern: /^\/api\/admin\/students\/(\d+)$/, handler: adminStudentDetail as Handler },
  { pattern: /^\/api\/verify\/([^/]+)$/, handler: verifyDigitalId as Handler },
  { pattern: /^\/api\/requests\/(\d+)$/, handler: requestDetail as Handler },
  { pattern: /^\/api\/requests\/(\d+)\/payment$/, handler: requestPayment as Handler },

  // --- Clearance (Phase 2) ---
  { pattern: /^\/api\/student\/clearance\/request\/(\d+)$/, handler: studentClearanceRequestDetail as Handler },
  { pattern: /^\/api\/student\/clearance\/request\/(\d+)\/submit$/, handler: studentClearanceRequestSubmit as Handler },
  { pattern: /^\/api\/admin\/clearance\/(\d+)$/, handler: adminClearanceDetail as Handler },
  { pattern: /^\/api\/admin\/clearance\/(\d+)\/transition$/, handler: adminClearanceTransition as Handler },

  // --- Cost Sharing (Phase 2) ---
  {
    pattern: /^\/api\/student\/cost-sharing\/form\/(\d+)$/,
    handler: async (req, res) => {
      const r = req as unknown as { method: string };
      const adapted = res as unknown as { status: (code: number) => { json: (body: unknown) => void } };
      if (r.method === "GET") return studentCostSharingFormDetail(req as never, res as never);
      if (r.method === "PATCH") return studentCostSharingFormUpdate(req as never, res as never);
      adapted.status(405).json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or PATCH." } });
    },
  },
  { pattern: /^\/api\/student\/cost-sharing\/form\/(\d+)\/submit$/, handler: studentCostSharingFormSubmit as Handler },
  { pattern: /^\/api\/admin\/cost-sharing\/(\d+)$/, handler: adminCostSharingDetail as Handler },
  { pattern: /^\/api\/admin\/cost-sharing\/(\d+)\/review$/, handler: adminCostSharingReview as Handler },
];

async function readBody(req: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf-8");
  if (!raw) return undefined;
  const type = String(req.headers["content-type"] || "");
  if (type.includes("application/json")) {
    try { return JSON.parse(raw); } catch { return raw; }
  }
  return raw;
}

function adaptRes(res: import("node:http").ServerResponse) {
  const adapted = Object.assign(res, {
    status(code: number) { res.statusCode = code; return adapted; },
    json(body: unknown) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
      return adapted;
    },
  });
  return adapted;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${port}`);
  let handler = ROUTES[url.pathname];
  let query: Record<string, string> = Object.fromEntries(url.searchParams.entries());
  if (!handler) {
    for (const route of PATTERN_ROUTES) {
      const match = url.pathname.match(route.pattern);
      if (match) { handler = route.handler; query = { ...query, id: match[1] }; break; }
    }
  }

  if (handler) {
    try {
      const body = req.method === "POST" || req.method === "PUT" || req.method === "PATCH"
        ? await readBody(req)
        : undefined;
      const vercelReq = Object.assign(req, { query, cookies: {}, body });
      await handler(vercelReq as never, adaptRes(res) as never);
    } catch (err) {
      console.error("API handler error:", err);
      if (!res.headersSent) { res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: { code: "INTERNAL_ERROR", message: "Dev server error." } })); }
    }
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: { code: "NOT_FOUND", message: `No API route for ${url.pathname}` } }));
    return;
  }

  // Local-demo receipt storage (uploads/) — production uses Vercel Blob URLs.
  if (url.pathname.startsWith("/uploads/")) {
    const uploadsDir = join(root, "uploads");
    const file = normalize(join(uploadsDir, url.pathname.slice("/uploads/".length)));
    if (!file.startsWith(uploadsDir)) { res.statusCode = 403; res.end("Forbidden"); return; }
    try {
      const data = await readFile(file);
      res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
      res.end(data);
    } catch {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain");
      res.end("Not found");
    }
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
