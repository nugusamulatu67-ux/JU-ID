import handler from "./_handlers/router.js";

/**
 * The deployment's only Vercel function (Phase 10, Hobby 12-function cap).
 * vercel.json rewrites every /api/* request here with ?path=<sub-path>;
 * _handlers/router.ts dispatches to the per-route handlers.
 */
export default handler;
