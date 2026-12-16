import type { VercelRequest, VercelResponse } from "@vercel/node";
import { internalError, sendJson } from "../_lib/http.js";
import health from "./health.js";
import login from "./auth/login.js";
import logout from "./auth/logout.js";
import me from "./auth/me.js";
import studentProfile from "./student/profile.js";
import studentProfilePhoto from "./student/profile-photo.js";
import studentDashboard from "./student/dashboard.js";
import studentDigitalId from "./student/digital-id.js";
import studentNotifications from "./student/notifications.js";
import requestOtp from "./identity/request-otp.js";
import verifyOtp from "./identity/verify-otp.js";
import completeLiveness from "./identity/complete-liveness.js";
import identityStatus from "./identity/status.js";
import requestsCollection from "./requests.js";
import requestDetail from "./requests/[id].js";
import requestPayment from "./requests/[id]/payment.js";
import adminDashboard from "./admin/dashboard.js";
import adminStudents from "./admin/students.js";
import adminStudentDetail from "./admin/students/[id].js";
import adminRequests from "./admin/requests.js";
import adminRequestDetail from "./admin/requests/[id].js";
import adminPaymentReview from "./admin/requests/[id]/payment-review.js";
import adminTransition from "./admin/requests/[id]/transition.js";
import adminIssueDigitalId from "./admin/requests/[id]/issue-digital-id.js";
import adminDeactivateDigitalId from "./admin/digital-ids/[id]/deactivate.js";
import adminDigitalIds from "./admin/digital-ids.js";
import adminBulkDeactivateDigitalIds from "./admin/digital-ids/bulk-deactivate.js";
import adminNotifications from "./admin/notifications.js";
import adminRequeueNotification from "./admin/notifications/[id]/requeue.js";
import processNotifications from "./notifications/process.js";
import verifyDigitalId from "./verify/[publicId].js";
import studentClearance from "./student/clearance.js";
import studentClearanceRequest from "./student/clearance-request.js";
import studentClearanceRequestDetail from "./student/clearance-request-detail.js";
import studentClearanceRequestSubmit from "./student/clearance-request-submit.js";
import officerClearancePending from "./officer/clearance-pending.js";
import officerClearanceApprove from "./officer/clearance-approve.js";
import securityClearanceVerify from "./security/clearance-verify.js";
import adminClearance from "./admin/clearance.js";
import adminClearanceDepartments from "./admin/clearance-departments.js";
import adminClearanceDetail from "./admin/clearance-detail.js";
import adminClearanceTransition from "./admin/clearance-transition.js";
import adminClearanceSettings from "./admin/clearance-settings.js";
import adminClearanceOfficers from "./admin/clearance-officers.js";
import studentCostSharing from "./student/cost-sharing.js";
import studentCostSharingForm from "./student/cost-sharing-form.js";
import studentCostSharingFormDetail from "./student/cost-sharing-form-detail.js";
import studentCostSharingFormSubmit from "./student/cost-sharing-form-submit.js";
import studentCostSharingFormUpdate from "./student/cost-sharing-form-update.js";
import adminCostSharing from "./admin/cost-sharing.js";
import adminCostSharingDetail from "./admin/cost-sharing-detail.js";
import adminCostSharingReview from "./admin/cost-sharing-review.js";
import adminCostSharingSettings from "./admin/cost-sharing-settings.js";
import { methodNotAllowed } from "../_lib/http.js";

/**
 * Single-entry API router (Phase 10).
 *
 * Why: the Vercel Hobby plan caps a deployment at 12 serverless functions,
 * and JU-SmartID has 28 routes. Files under api/_lib/ and api/_handlers/
 * are not counted as functions (underscore prefix), so `api/index.ts` is
 * the deployment's only function. vercel.json rewrites every /api/*
 * request to it with the original sub-path in ?path=..., and this router
 * dispatches by that path to the original per-route handlers (unchanged
 * logic), injecting path params into req.query exactly as filesystem
 * routing would (`id` for [id] segments, `publicId` for verify).
 * (A [...route] catch-all file was tried first, but on this project layout
 * Vercel matched only single-segment paths; the rewrite+index pattern is
 * the reliable equivalent.) Local development does not use this file
 * (scripts/dev-server.ts routes directly); tests import handlers from
 * api/_handlers/ and this router via api/index.ts. When no ?path= param
 * is present, the router falls back to parsing req.url (local tests).
 */

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<void>;

interface Route {
  pattern: RegExp;
  handler: Handler;
  /** placeholder capture names, aligned with regex groups */
  params?: string[];
}

const ROUTES: Route[] = [
  { pattern: /^\/api\/health$/, handler: health as Handler },
  { pattern: /^\/api\/auth\/login$/, handler: login as Handler },
  { pattern: /^\/api\/auth\/logout$/, handler: logout as Handler },
  { pattern: /^\/api\/auth\/me$/, handler: me as Handler },
  { pattern: /^\/api\/student\/profile$/, handler: studentProfile as Handler },
  { pattern: /^\/api\/student\/profile-photo$/, handler: studentProfilePhoto as Handler },
  { pattern: /^\/api\/student\/dashboard$/, handler: studentDashboard as Handler },
  { pattern: /^\/api\/student\/digital-id$/, handler: studentDigitalId as Handler },
  { pattern: /^\/api\/student\/notifications$/, handler: studentNotifications as Handler },
  { pattern: /^\/api\/identity\/request-otp$/, handler: requestOtp as Handler },
  { pattern: /^\/api\/identity\/verify-otp$/, handler: verifyOtp as Handler },
  { pattern: /^\/api\/identity\/complete-liveness$/, handler: completeLiveness as Handler },
  { pattern: /^\/api\/identity\/status$/, handler: identityStatus as Handler },
  { pattern: /^\/api\/requests$/, handler: requestsCollection as Handler },
  { pattern: /^\/api\/requests\/(\d+)\/payment$/, handler: requestPayment as Handler, params: ["id"] },
  { pattern: /^\/api\/requests\/(\d+)$/, handler: requestDetail as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/dashboard$/, handler: adminDashboard as Handler },
  { pattern: /^\/api\/admin\/students$/, handler: adminStudents as Handler },
  { pattern: /^\/api\/admin\/students\/(\d+)$/, handler: adminStudentDetail as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/requests$/, handler: adminRequests as Handler },
  { pattern: /^\/api\/admin\/requests\/(\d+)\/payment-review$/, handler: adminPaymentReview as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/requests\/(\d+)\/transition$/, handler: adminTransition as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/requests\/(\d+)\/issue-digital-id$/, handler: adminIssueDigitalId as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/requests\/(\d+)$/, handler: adminRequestDetail as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/digital-ids$/, handler: adminDigitalIds as Handler },
  { pattern: /^\/api\/admin\/digital-ids\/deactivate$/, handler: adminBulkDeactivateDigitalIds as Handler },
  { pattern: /^\/api\/admin\/digital-ids\/(\d+)\/deactivate$/, handler: adminDeactivateDigitalId as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/notifications$/, handler: adminNotifications as Handler },
  { pattern: /^\/api\/admin\/notifications\/(\d+)\/requeue$/, handler: adminRequeueNotification as Handler, params: ["id"] },
  { pattern: /^\/api\/notifications\/process$/, handler: processNotifications as Handler },
  { pattern: /^\/api\/verify\/([^/]+)$/, handler: verifyDigitalId as Handler, params: ["publicId"] },

  // --- Clearance (Phase 2) ---
  { pattern: /^\/api\/student\/clearance$/, handler: studentClearance as Handler },
  { pattern: /^\/api\/student\/clearance\/request$/, handler: studentClearanceRequest as Handler },
  { pattern: /^\/api\/student\/clearance\/request\/(\d+)$/, handler: studentClearanceRequestDetail as Handler, params: ["id"] },
  { pattern: /^\/api\/student\/clearance\/request\/(\d+)\/submit$/, handler: studentClearanceRequestSubmit as Handler, params: ["id"] },
  { pattern: /^\/api\/officer\/clearance\/pending$/, handler: officerClearancePending as Handler },
  { pattern: /^\/api\/officer\/clearance\/approve$/, handler: officerClearanceApprove as Handler },
  { pattern: /^\/api\/security\/clearance\/verify$/, handler: securityClearanceVerify as Handler },
  { pattern: /^\/api\/admin\/clearance$/, handler: adminClearance as Handler },
  { pattern: /^\/api\/admin\/clearance\/departments$/, handler: adminClearanceDepartments as Handler },
  { pattern: /^\/api\/admin\/clearance\/officers$/, handler: adminClearanceOfficers as Handler },
  { pattern: /^\/api\/admin\/clearance\/settings$/, handler: adminClearanceSettings as Handler },
  { pattern: /^\/api\/admin\/clearance\/(\d+)$/, handler: adminClearanceDetail as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/clearance\/(\d+)\/transition$/, handler: adminClearanceTransition as Handler, params: ["id"] },

  // --- Cost Sharing (Phase 2) ---
  { pattern: /^\/api\/student\/cost-sharing$/, handler: studentCostSharing as Handler },
  { pattern: /^\/api\/student\/cost-sharing\/form$/, handler: studentCostSharingForm as Handler },
  {
    pattern: /^\/api\/student\/cost-sharing\/form\/(\d+)$/,
    handler: async (req, res) => {
      if (req.method === "GET") return studentCostSharingFormDetail(req, res);
      if (req.method === "PATCH") return studentCostSharingFormUpdate(req, res);
      methodNotAllowed(res, ["GET", "PATCH"]);
    },
    params: ["id"],
  },
  { pattern: /^\/api\/student\/cost-sharing\/form\/(\d+)\/submit$/, handler: studentCostSharingFormSubmit as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/cost-sharing$/, handler: adminCostSharing as Handler },
  { pattern: /^\/api\/admin\/cost-sharing\/settings$/, handler: adminCostSharingSettings as Handler },
  { pattern: /^\/api\/admin\/cost-sharing\/(\d+)$/, handler: adminCostSharingDetail as Handler, params: ["id"] },
  { pattern: /^\/api\/admin\/cost-sharing\/(\d+)\/review$/, handler: adminCostSharingReview as Handler, params: ["id"] },
];

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    const rawUrl = String(req.url || "");
    let pathname: string;
    const searchParams = new URLSearchParams();
    try {
      const parsed = new URL(rawUrl, "http://local");
      pathname = parsed.pathname;
      parsed.searchParams.forEach((value, key) => searchParams.set(key, value));
    } catch {
      pathname = rawUrl.split("?")[0];
    }
    // Primary path source on Vercel: ?path=<sub-path> added by the rewrite.
    const rewritten = searchParams.get("path");
    if (rewritten) {
      pathname = "/api/" + rewritten.replace(/^\/+/, "");
      searchParams.delete("path");
    }
    if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);

    for (const route of ROUTES) {
      const match = pathname.match(route.pattern);
      if (!match) continue;
      const query: Record<string, string> = Object.fromEntries(searchParams.entries());
      // Vercel also merges routing params into req.query; drop routing keys.
      const existing = (req.query || {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(existing)) {
        if (k === "route" || k === "path") continue;
        if (query[k] === undefined && typeof v === "string") query[k] = v;
      }
      route.params?.forEach((name, i) => {
        query[name] = decodeURIComponent(match[i + 1]);
      });
      (req as VercelRequest & { query: Record<string, string> }).query = query;
      await route.handler(req, res);
      return;
    }

    sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "API route not found." } });
  } catch {
    internalError(res, req);
  }
}
