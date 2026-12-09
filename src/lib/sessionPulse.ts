/**
 * Session pulse client — RETIRED for unread badges (1.0.391).
 *
 * Unread digits: src/lib/unreadCounts.ts + GET /api/session/unread-count
 * Compliance flag: src/lib/complianceFlag.ts
 * Next mentoring session: src/lib/nextSessionLive.ts
 *
 * parseSessionPulse remains for session_bootstrap() seed fields only
 * (src/lib/sessionAccount.ts). Do not start a pulse store from Auth again.
 */

export { parseSessionPulse, parseEdgeSessionPulse, fetchEdgeSessionPulse } from './sessionPulseFetch';
export type { SessionPulse } from './sessionPulseStore';
export type { NextSession } from './nextSession';
