/**
 * Immigration — Cloudflare Worker (production backend)
 *
 * Replaces the Express `server.ts` in production. Responsibilities:
 *   - POST /api/generate  → authenticated generation-model proxy (JWT + KV rate limit, AI-credit deduction,
 *                           model cascade). Used for vision-dependent calls (document/photo image
 *                           analysis) that a text-only chat model cannot perform, AND for the
 *                           rarer/high-value one-shot generations (document generation, interview
 *                           prep, situation analysis, auto-list-documents) where the stronger
 *                           model is worth the extra cost. Everything else stays on GLM below.
 *   - POST /api/chat      → the same journey model chain as /api/ai/turn (the premium
 *                           model first, when its key is set). Streams the chat-completions SSE
 *                           shape the older callers still read. The separate fast-only chain is gone.
 *   - POST /api/credits/checkout, POST /api/billing/{subscribe,confirm,cancel}, GET /api/billing/methods
 *                         → authenticated card payments through HandyPay (worker/billing/payments/api.ts,
 *                           the only router for these paths): the server looks up the item and its
 *                           price itself — never trusts a client-supplied amount.
 *   - POST /api/credits/webhook  → PUBLIC (no user session): the HandyPay webhook. Verifies the
 *                           X-HandyPay-Signature HMAC over the raw bytes before any database work;
 *                           the money moves only through the payment_* functions that
 *                           worker/billing/payments/service.ts allowlists.
 *   - GET/POST /api/billing/admin/* → staff only (the database decides): the card switch, per-item
 *                           enablement, refunds and the unmatched-event queue.
 *   - POST /api/upload    → authenticated upload to R2 (public → /media, or private → signed URL)
 *   - POST /api/sign      → authenticated: mint a short-lived signed URL for an own private object
 *   - POST /api/delete    → authenticated delete of an own R2 object
 *   - GET  /media/<key>   → serve a PUBLIC R2 object (long-cache); refuses private/ and the
 *                           token-gated Short and story-video keys (MEDIA_ROUTE_REFUSED_PREFIXES)
 *   - GET  /private/<key> → serve a PRIVATE R2 object, only with a valid ?exp&sig signature
 *   - POST /api/mentoring/join, GET /api/mentoring/upcoming
 *                         → video mentoring (worker/mentoring/api.ts): the caller's OWN RealtimeKit
 *                           participant token for an approved booking's session, and the sessions
 *                           ahead. Who may join is the database's answer on every request; the
 *                           token is sealed in the row and opened here. Every answer carries `now`,
 *                           this Worker's clock, which the browser's timers follow instead of the
 *                           device's.
 *   - GET  /api/bookings/slots → a service's free booking times (worker/bookings/api.ts): one shared
 *                           cache entry per service-week, filled through the shared-read semaphore,
 *                           never a database read per viewer.
 *   - everything else     → static SPA assets (env.ASSETS, SPA fallback)
 *
 * AI credits: both AI routes above debit a per-user Postgres wallet (ai_credit_wallets, see
 * supabase/migrations/20260726000000_ai_credits_system.sql) BEFORE calling the actual model, so
 * a drained wallet can never trigger generation-model/Workers-AI spend. This sits in front of, and does not
 * replace, the per-minute/per-hour Durable Object rate limits below.
 *
 * Bindings (see wrangler.worker.jsonc): ASSETS (static), MEDIA (R2), RATE_LIMITER
 * (Durable Object). The Durable Object makes limit increments serializable; KV is
 * eventually consistent and must not be used for a spend-control limit.
 * Secrets (wrangler secret put): SUPABASE_ANON_KEY, SIGNING_SECRET, CLOUDFLARE_API_TOKEN
 *   (Workers AI scope), CF_AI_GATEWAY_TOKEN (AI Gateway "Run" scope — sent as the
 *   `cf-aig-authorization` header for both the GLM chat calls and the vision calls
 *   below, since the immigration-chatbot gateway has Authenticated Gateway enabled).
 *   GEMINI_API_KEY is now OPTIONAL: generation-model calls are routed through the AI Gateway's
 *   `google-ai-studio` provider, which holds that key as a managed Provider Key
 *   (Cloudflare Secrets Store) — the raw key is only needed as a fallback if the gateway
 *   is ever unconfigured (see generationRequest()).
 *   SUPABASE_SERVICE_ROLE_KEY, HIMMIH_PAY, HIMMIH_PAY_WEBHOOK_SECRET (and, only during a rotation,
 *   HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS) are for the payments system. In this file's own code
 *   SUPABASE_SERVICE_ROLE_KEY is used only by the RateLimiter object below and by
 *   `callServiceRoleRpc` (the native app's push cleanup, `push_forget_token`, and nothing else); every
 *   other use goes through an allowlist of named functions, one per module: the payments' `paymentsServiceRpc`
 *   (worker/billing/payments/service.ts, the payment_* functions only), HIMMIH Ads'
 *   `adsServiceRpc`, video mentoring's `mentoringServiceRpc` (worker/mentoring/api.ts, the lease
 *   functions only), the bank-transfer evidence's own `serviceRpc` (worker/transferEvidence.ts: record,
 *   purge_due, forget_keys) and the shared-read semaphore's SHARED_READ_SERVICE_RPC_FUNCTIONS (reached
 *   only through worker/cache/rpc.ts callSharedServiceRpc). The card flow opens only when both
 *   HandyPay secrets exist AND the database says so; a `hp_test_` key belongs in the gitignored
 *   `.dev.vars` of a developer machine, never in production (see .dev.vars.example).
 *   REALTIMEKIT_API_TOKEN (an account-owned Cloudflare API token with ONLY the Realtime Admin
 *   permission), MENTORING_TOKEN_KEY and MENTORING_TOKEN_KEY_PREVIOUS (base64 of 32 bytes each)
 *   are video mentoring's — docs/runbooks/mentoring-video.md has the `wrangler secret put` list.
 * Vars: SUPABASE_URL, CLOUDFLARE_ACCOUNT_ID, AI_GATEWAY_ID (optional — enables caching/spend
 *   limits/rate limiting configured on the AI Gateway dashboard; falls back to calling
 *   Workers AI / Google directly when unset).
 */

import {
  normalizeUserText,
  sanitizeAiContents,
  sanitizeAiContentsWithReport,
  sanitizeAiSystemInstruction,
  TEXT_LIMITS,
} from '../src/lib/textSecurity';
import { ATTACHMENT_REJECTED_MESSAGE, withServerSafetyRules } from './ai/safety';
import { handlePanfiloCaseMessage, handlePanfiloCaseStream } from './panfilo/message';
import { isPanfiloCvAsk } from '../src/lib/panfiloCvProtocol';
import { withTalentJobPathForModel } from '../src/lib/panfiloLaunch';
import {
  parseSpecialistFlags,
  resolvePanfiloSpecialist,
} from '../src/lib/panfiloSpecialists';
import { delegateAgentTurn, runtimeOwnsTurn, tripConversationId } from './panfilo/runtimeTurn';
import { handleAssistantModelProxy } from './panfilo/assistantModelProxy';
import { ASSISTANT_PROMPTS } from './ai/prompts';
import { AI_USER_HEADER } from './ai/assistant';
import { AI_LIMITS, isUuid } from './ai/validation';
import {
  TURN_MAX_OUTPUT_TOKENS,
  ensureLegacyImported,
  interviewPlan,
  isTurnAssistant,
  runAssistantTurn,
  type AssistantObjectCall,
  type TextModelDeps,
  type TurnModelCall,
  type TurnPlan,
} from './ai/turn';
import {
  eraseLegacyConversations,
  loadDiscoveryState,
  loadBrain,
  loadInterviewProfile,
  loadLegacyDiscoveryMessages,
  loadLegacyInterviewMessages,
  loadReviewContext,
  loadReviewDocument,
  logBrainUsage,
} from './ai/journeyContext';
import { REVIEW_MAX_FILE_BYTES, REVIEW_MAX_OUTPUT_TOKENS, runDocumentReview, type VisionCall } from './ai/documentReview';
import { findPlatformItemsWithin, platformSources, readPlatformQuery } from './ai/platformContext';
import { dashboardPlan, type StreamedRound, type ToolRound } from './ai/toolTurn';
import { panelPlan } from './ai/panelTurn';
import { panfiloUpdateTurn, readPanfiloEvent } from './ai/panfiloUpdate';
import { translateRequestText } from './ai/panfiloTranslate';
import { callGenerationStreamed } from './ai/generationStream';
import { isPanfiloUpdateMessage } from '../src/lib/panfiloUpdates';
import { readToolStream, type ContinueAfter } from './ai/toolStream';
import { meterChatBody } from './ai/chatUsage';
import { askPremiumVision, PREMIUM_CHAT_MODEL, streamPremiumChat } from './ai/premiumChat';
import { parseDocumentReview } from '../src/lib/panfiloDocumentReview';
import { signRefund } from './ai/refundSignature';
import { readUpstream } from './ai/turn';
import { isProviderFault, providerHealth, providersInOrder, retryAfterMs } from './ai/providerHealth';
import { runAssessment, type AssessmentModelCall } from './ai/assessment';
import { describeTools, runTool, type ExecutorDeps, type ToolRunOutcome } from './ai/tools/executor';
import { TOOL_DEFINITIONS, type MentoringUpcoming, type ToolDeps, type ToolKind } from './ai/tools/registry';
import { configuredTravelProviders, type TravelEnv } from './travel/providers';
import { AI_FEATURE, beginTurn as beginAiTurn, releaseTurn as releaseAiTurn, settleTurn as settleAiTurn, type AIFeature, type TurnLimit } from './ai/usage';
import { isPanfiloLanguage } from '../src/lib/panfiloDiscovery';
import { isInterviewMode, isInterviewRole } from '../src/lib/panfiloInterview';
import { formatPromptNow } from '../src/lib/panfiloText';
import { advanceSourceRefresh, sourceFactUpsertForStaff, sourceFactsForStaff, sourceRefreshForStaff } from './ai/sourceRefresh';
import { panfiloRuntimeStatusForStaff } from './panfilo/runtimeStatus';
import { handleRuntimeMemberTool } from './panfilo/runtimeTools';
import { runRuntimeBusinessRead } from './panfilo/runtimeBusinessTools';
import { adsRevenueForStaff, parseAdsRevenueQuery } from './financeAdsRevenue';
import { buildRpcRequest, callUserRpc, callUserSelect, shouldUseReplicaGet } from './supabaseRpc';
import { handleSimilarTo, similarToDeps, SIMILAR_TO_ROUTE } from './similarTo';
import { handleRecSuggest, recSuggestDeps, REC_SUGGEST_ROUTE } from './recSuggest';
import {
  handleStoriesActiveAuthors,
  storiesActiveAuthorsDeps,
  STORIES_ACTIVE_AUTHORS_ROUTE,
} from './storiesActiveAuthors';
import {
  GROUP_TOPICS_FEED_ROUTE,
  groupTopicsFeedDeps,
  handleGroupTopicsFeed,
} from './feed/groupTopics';
import {
  PLACES_TO_VISIT_FEED_ROUTE,
  placesToVisitFeedDeps,
  handlePlacesToVisitFeed,
} from './feed/placesToVisit';
import {
  VIRAL_EXPLORERS_FEED_ROUTE,
  viralExplorersFeedDeps,
  handleViralExplorersFeed,
} from './feed/viralExplorers';
import {
  CREATOR_EXPLORER_ROUTE,
  creatorExplorerDeps,
  handleCreatorExplorer,
} from './feed/creatorExplorer';
import { POST_VIEWS_ROUTE, handlePostViews } from './postViews';
import { POST_AUDIO_LISTEN_ROUTE, handlePostAudioListen } from './postAudioListen';
import { handleArticleRecommendGet, handleArticleRecommendPost } from './articleRecommend';
import {
  COUNTRY_VISITORS_ROUTE,
  countryVisitorsDeps,
  handleCountryVisitors,
} from './country/visitors';
import { botDefenseResponse } from './botDefense';
import { appCorsPreflight, isPublicLibraryPath, withAppCors } from './appCors';
import { handleAppVersion, isAppVersionRequest } from './appVersion';
import { handleLegalSeller, LEGAL_SELLER_ROUTE } from './legalSeller';
import { PUSH_FORGET_ROUTE, PUSH_REGISTER_ROUTE, handlePushForget, handlePushRegister } from './push/routes';
import { ACCOUNT_DELETE_ROUTE, handleAccountDelete, purgePrefixes, userObjectPrefixes } from './account/delete';
import { ACCOUNT_EXIT_HOLD_ROUTE, handleAccountExitHold } from './account/exitHold';
import { NOTIFICATION_PREFERENCES_ROUTE, handleNotificationPreferences } from './account/notifications';
import { GUIDE_ROUTE, handleGuide } from './account/guide';
import { ACCOUNT_STANDING_ROUTE, handleAccountStanding } from './account/standing';
import { ACCOUNT_APPEAL_ROUTE, handleAccountAppeal } from './account/appeal';
import { LISTING_REPORT_ROUTE, handleListingReport } from './trust/listingReport';
import { TRUST_APPEAL_DECIDE_ROUTE, TRUST_BOARD_ROUTE, TRUST_SHADOWBAN_ROUTE, TRUST_STRIKE_ROUTE, TRUST_UNFREEZE_ROUTE, handleTrustAppealDecide, handleTrustBoard, handleTrustShadowban, handleTrustStrike, handleTrustUnfreeze } from './trust/staffBoard';
import { parseTrustSnapshot, trustDmCaps, type TrustLevel } from './trust/dmCaps';
import { forgetTrustStanding, readTrustFlag, trustGateSnapshotCached } from './trust/standingCache';
import { setContentReach } from './trust/reach';
import { dropLimitedReach } from './trust/reachFilter';
import { dmSentCount, dmSentOverCap, recordDmSent } from './trust/dmSent';
import {
  EXTERNAL_VIDEO_CHECK_ROUTE,
  externalVideoClaim,
  fetchExternalVideoTitle,
  normalizeExternalVideoId,
} from './externalVideoCheck';
import { signExternalVideoCheck } from './externalVideoSignature';
import { handleAuthRequest, type AuthGatewayDeps } from './auth/gateway';
import { denyAuthUser, isAuthDenied } from './auth/denylist';
import { applyAuthGuard, parseAuthGuardOp, type AuthGuardOp, type AuthGuardResult, type AuthGuardState } from './auth/guard';
import { adsServiceRpc, handleAdsRequest, type AdsDeps } from './ads/api';
import type { HandyPayEnv } from './billing/handypay/config';
import { handlePaymentsRequest } from './billing/payments/api';
import type { PaymentsDeps } from './billing/payments/env';
import { runPaymentSweep, type SweepDeps } from './billing/payments/sweeper';
import { handleBusinessRequest, type BusinessDeps } from './business/api';
import { loadReferenceGeo } from './cache/referenceGeo';
import { loadHomeSidebar } from './cache/homeSidebar';
import { loadFeedPage, type FeedPagePayload } from './cache/feed';
import { loadProfileView } from './cache/profileView';
import { loadBusinessSuggestions } from './cache/businessSuggestions';
import { loadShortHub, shortHubForViewer, shortHubOwnerIds } from './cache/shortHub';
import { loadStoryComments, invalidateStoryComments } from './cache/storyComments';
import { loadPlaybackFacts, type PlaybackFact } from './cache/playback';
import { cacheKeys } from './cache/keys';
import {
  isAdInventory,
  isSeoEntity,
  loadPublicAdInventory,
  loadPublicReferenceGeo,
  loadPublicSeoDetail,
  loadPublicSitemapData,
  seoDetailTtl,
  type SeoEntity,
} from './cache/publicSurface';
import {
  SHORTS_HARD_LIMITS,
  finalKeyFor,
  isShortId,
  mintPlaybackToken,
  posterKeyFor,
  probeMp4,
  checkDeliveryProfile,
  judgePosterImage,
  resolvePlaybackKey,
  verifyPlaybackToken,
} from './shorts';
import {
  IMAGE_HARD_LIMITS,
  IMAGE_PROFILES,
  isHeifContainerHeader,
  judgeImage,
  measureImage,
  normalizeImage,
  storedImageType,
  type ImagesBinding,
} from './imageProfile';
import {
  VARIANT_BUCKETS,
  deleteImageDerivatives,
  sanitizeBlurhashHeader,
  storePublicImageDerivatives,
} from './imageVariants';
import {
  STORY_VIDEO_LIMITS,
  isStoryId,
  mintStoryPlaybackToken,
  posterExtensionFor,
  resolveStoryPlaybackKey,
  storyPosterCandidateKeys,
  storyPosterKeyFor,
  storyVideoKeyFor,
  verifyStoryPlaybackToken,
} from './storyVideo';
import {
  SEARCH_MAX_LIMIT,
  isValidationError,
  parseSearchParams,
  parseSuggestParams,
  toPayload,
  type SearchDeps,
} from './search/api';
import { aiSearchAvailable, type AiSearchInstance } from './search/retrieval';
import { drainSearchIndex, type SearchIndexerEnv } from './search/indexer';
import { createAlgoliaSearchProvider } from './search/providers/algolia';
import { createPostgresSearchProvider } from './search/providers/postgres';
import { searchWithFallback } from './search/providers/orchestrator';
import { bumpAlgoliaSearchCount, readAlgoliaQuota } from './search/providers/quota';
import { planQuery } from './search/planner';
import { groupResults } from './search/ranking';
import { observeRequest } from './requestLog';
import { ENGAGEMENT_ROUTE, handleShortsEngagementIngest, type EngagementEnv } from './events/api';
import { consumeEngagementBatch } from './events/consumer';
import { FOLD_CRON, foldEngagementCounters } from './events/fold';
import {
  EVENT_MY_CHATS_ROUTE,
  handleEventGroupChat,
  handleEventMyChats,
  parseEventIdFromPath,
} from './events/groupChat';
import { withRequestMetrics, type ApiMetricsEnv } from './platform/metrics';
import { HOME_PAGE_ROUTE, handleHomePage, type HomeApiEnv } from './feed/api';
import { bumpCounter, markSeenWithCounts } from './cache/redisStructures';
import { invalidateViewerVector, refreshFeedPools } from './feed/leaves';
import { runDatabaseJobs } from './jobs/dbJobs';
import { runSuggestionNotify } from './jobs/suggestionNotify';
import { runTrustJobs } from './jobs/trustJobs';
import { SHORTS_VIRAL_ROUTE, handleShortsViral } from './shortsFeed';
import { ORG_PAGE_ROUTE, handleOrgPage } from './orgPage';
import { GROUP_STORIES_ROUTE, handleGroupStories } from './groups/stories';
import { PROFILE_STORIES_ROUTE, handleProfileStories, loadOwnShadowbannedStories, mergeOwnShadowbannedStories } from './profile/stories';
import {
  PROFILE_VISITS_ROUTE,
  PROFILE_VISITS_COUNT_ROUTE,
  PROFILE_VISITS_CHECK_IN_ROUTE,
  PROFILE_LOCATION_RESOLVE_ROUTE,
  handleProfileVisitsList,
  handleProfileVisitsCount,
  handleProfileVisitsCheckIn,
  handleProfileLocationResolve,
} from './profile/visits';
import {
  PROFILE_VISITS_PROOF_ROUTE,
  handleProfileVisitsProof,
} from './profile/visitProof';
import { CONFIG_BUNDLE_ROUTE, handleConfigBundle, type ConfigBundleEnv } from './configBundle';
import { SESSION_PULSE_ROUTE, handleSessionPulse, sessionPulseEdgeOn, type SessionPulseEnv } from './session/pulse';
import {
  SESSION_UNREAD_COUNT_ROUTE,
  handleSessionUnreadCountGet,
  handleSessionUnreadCountPost,
  unreadCounterPipelineOn,
} from './session/unreadCount';
import { invalidatePulseAfterSend } from './events/pulseEvents';
import { DB_EVENT_ROUTE, handleDbEvent, type DbEventsEnv } from './events/dbEvents';
import { FEED_QUEUE_NAME, consumeFeedEventBatch } from './events/feedConsumer';
import { buildSocialToggleMessage, isSocialToggleKind } from './events/socialToggle';
import { consumeSocialToggleBatch, SOCIAL_QUEUE_NAME } from './events/socialConsumer';
import { buildUnreadBumpMessage } from './events/unreadCounter';
import { consumeUnreadCounterBatch, UNREAD_COUNTER_QUEUE_NAME } from './events/unreadConsumer';
import {
  CHAT_HISTORY_ROUTE, CHAT_REVOKE_ROUTE, CHAT_TICKET_ROUTE, handleChatHistory, handleChatRevoke, handleChatTicket,
  type ChatHubDeps, type ChatHubEnv,
} from './realtime/api';
import { chatEventFromRow, chatHubMode, publishChatEvent, senderDisplayName } from './realtime/publish';
import type { ChatTable } from '../src/lib/chatHub/protocol';
import {
  MENTORING_JOIN_ROUTE, MENTORING_UPCOMING_ROUTE, UPCOMING_MAX_ROWS, handleMentoringJoin, handleMentoringUpcoming, readUpcomingRow, type MentoringDeps,
} from './mentoring/api';
import { businessServed, mentoringEnabled, type MentoringEnv } from './mentoring/config';
import { runMentoringProvisioning } from './mentoring/provision';
import { BOOKING_SLOTS_ROUTE, handleBookingSlots, readServiceSlots, type BookingSlotsDeps } from './bookings/api';
import { PLAN_TASK_COLUMNS, PLAN_TASK_LIMIT, orderedPlanTasks } from './relocation/tasks';
import { callSharedServiceRpc } from './cache/rpc';
import {
  TRANSFER_EVIDENCE_BODY_MAX_BYTES, TRANSFER_EVIDENCE_FOLDER, TRANSFER_EVIDENCE_PURPOSES, deleteTransferEvidencePhoto, edgeCountry,
  decideProductTransfer, listMemberTransferEvidence, listProductTransfers, listTransferEvidence, purgeTransferEvidence, recordTransferEvidence, streamTransferEvidencePhoto, type EvidenceOutcome,
} from './transferEvidence';

/**
 * Video mentoring's own vars and secrets (MENTORING_VIDEO, REALTIMEKIT_*, MENTORING_TOKEN_KEY…)
 * are declared, with their doc comments, in MentoringEnv (worker/mentoring/config.ts), the one
 * module that reads them — the same arrangement as the chat hub's ChatHubEnv. The card payments'
 * three secrets (HIMMIH_PAY, HIMMIH_PAY_WEBHOOK_SECRET, HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS) are
 * declared the same way, in HandyPayEnv (worker/billing/handypay/config.ts).
 */
export interface Env extends EngagementEnv, ApiMetricsEnv, HomeApiEnv, DbEventsEnv, ChatHubEnv, MentoringEnv, ConfigBundleEnv, SessionPulseEnv, TravelEnv, HandyPayEnv {
  ASSETS: Fetcher;
  MEDIA: R2Bucket;
  /**
   * Cloudflare Images, used ONLY to re-encode an uploaded image that arrived outside the
   * upload profile (worker/imageProfile.ts). Optional on purpose: without it such an image
   * is refused rather than stored, so a missing binding fails closed.
   */
  IMAGES?: ImagesBinding;
  /**
   * Optional. A Cloudflare API token with Zone > Cache Purge, and the zone it belongs to.
   * With both set, deleting a media object also purges it from Cloudflare's CDN at once;
   * without them the CDN copy simply ages out within MEDIA_EDGE_CACHE_SECONDS. Either way
   * a deleted object stops being served — these only decide how soon.
   */
  CF_PURGE_TOKEN?: string;
  CF_ZONE_ID?: string;
  CACHE_KV: KVNamespace;
  RATE_LIMITER: DurableObjectNamespace;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  GEMINI_API_KEY?: string;
  SIGNING_SECRET: string;
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_API_TOKEN: string;
  AI_GATEWAY_ID?: string;
  CF_AI_GATEWAY_TOKEN?: string;
  // AI credits system — see the header comment above for the scoping rule on the service key.
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** The native app (worker/appVersion.ts): the oldest version still served, and the store pages. */
  APP_MIN_VERSION?: string;
  APP_STORE_URL_IOS?: string;
  APP_STORE_URL_ANDROID?: string;
  /** The Firebase service account JSON, for push notifications to the native app (worker/push/fcm.ts). Absent: none sent. */
  FCM_SERVICE_ACCOUNT?: string;
  // Third-tier chat fallback (GLM/Llama -> second tier -> third tier). Optional: the chain simply
  // skips this stage when unset, exactly like GEMINI_API_KEY/AI_GATEWAY_ID being optional.
  OPENAI_API_KEY?: string;
  // The premium chat model (worker/ai/premiumChat.ts): when set, the journey chats' first model, tools included.
  ANTHROPIC_API_KEY?: string;
  // Upstash Redis (cache only — never authoritative). Both are Cloudflare Worker Secrets and
  // are read exclusively inside worker/cache/redis.ts. Optional by design: with either one
  // absent the cache reports itself disabled and every read falls through to Postgres, which
  // is what keeps local `wrangler dev` working without credentials.
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  /** Kill switch: set to the string "false" to bypass Redis without a code deploy. */
  REDIS_CACHE_ENABLED?: string;
  /**
   * "on": the Home aggregator reads the viewer's Redis structures (following list, seen set —
   * worker/cache/redisStructures.ts) for FEED_FOLLOWING_LIST_PERCENT of accounts.
   */
  FEED_FOLLOWING_LIST?: string;
  FEED_FOLLOWING_LIST_PERCENT?: string;
  /** "off" | "on" — async social toggles via himmih-social-toggles (capacity-100k). */
  SOCIAL_TOGGLE_PIPELINE?: string;
  SOCIAL_TOGGLE_QUEUE?: Queue;
  /** "off" | "on" — precomputed unread badge counters via himmih-unread-counters. */
  UNREAD_COUNTER_PIPELINE?: string;
  UNREAD_COUNTER_QUEUE?: Queue;
  // Producer binding only — this Worker never consumes it. The immigration-chatbot Worker
  // (deployed separately, source under worker-chatbot/) is the sole consumer and persists
  // the job to Supabase. Optional: local `wrangler dev` has no queue backend by default.
  CHATBOT_HISTORICO?: Queue<ChatHistoryJobV1>;
  // Producer binding only — this Worker never consumes it. The immigration-social Worker
  // (deployed separately, source under worker-social/) is the sole consumer.
  MODERACAO?: Queue<ModerationJobV1>;
  // --- Unified search -------------------------------------------------------------
  // Cloudflare AI Search instance binding. OPTIONAL, and the feature is designed around
  // that: with the binding absent, the query planner selects the LEXICAL strategy for
  // every request, which is one indexed query against the search_documents projection.
  // Search therefore works fully before the instance is provisioned, and gains semantic
  // retrieval when it is, with no code change. See docs/unified-search.md.
  AI_SEARCH?: AiSearchInstance;
  /** Kill switch: the string "false" disables semantic retrieval without a code deploy. */
  SEARCH_AI_ENABLED?: string;
  /** Algolia Free accelerator: "on" + app id + search/admin key. Off by default. */
  ALGOLIA_ENABLED?: string;
  ALGOLIA_APP_ID?: string;
  /** Server-only. Never expose to Pages or the browser. */
  ALGOLIA_ADMIN_KEY?: string;
  ALGOLIA_SEARCH_KEY?: string;
  /**
   * R2 bucket the AI Search instance indexes from. Separate from MEDIA on purpose: that
   * bucket carries user uploads and a lifecycle rule that expires the `stories/` prefix,
   * and search documents must not share a lifecycle with story media.
   */
  SEARCH_INDEX?: R2Bucket;
  // --- AI assistant v2 ---------------------------------------------------------------
  /** One SQLite-backed Durable Object per user (worker/ai/assistant.ts), EU jurisdiction. */
  AI_ASSISTANT?: DurableObjectNamespace;
  /** "off" (default) | "staff" (AI staff only) | "on". The /api/ai/* routes 404 while off. */
  AI_ASSISTANT_V2?: string;
  /** One Durable Object per active Panfilo case session (worker/panfilo/caseSession.ts). */
  CASE_SESSION?: DurableObjectNamespace;
  /** "on" opens /api/panfilo/case/message. The handler enqueues; it does not run the model. */
  PANFILO_CASE_AGENT?: string;
  /** "on": the journey and business chats enqueue and return. The model runs in apps/ai.
   * "off": those chats keep the Worker model. Turn this on only when the AI runtime is deployed.
   */
  PANFILO_RUNTIME?: string;
  /** CSV of specialist packs, or off/all. Default off — additive Panfilo specialists (R0). */
  PANFILO_SPECIALISTS?: string;
  /** Shared with apps/ai. The runtime uses it to run member read tools during an open turn. */
  AI_RUNTIME_SHARED_SECRET?: string;
  /** Service binding to immigration-ai (admin runtime health). Prefer this over workers.dev. */
  AI_RUNTIME?: Fetcher;
  /** Apify account token for source actors. Absent: those tools say the source is not connected. */
  APIFY_TOKEN?: string;
  /** Chat lane. A message is acknowledged in this request; the model runs in apps/ai. */
  PANFILO_AI_CHAT_QUEUE?: Queue;
  /** Document lane. Analysis does not share the chat queue. */
  PANFILO_AI_DOC_QUEUE?: Queue;
  /** HMAC key for document verdicts; the same value lives in Vault as journey_ai_review_signing_key. */
  AI_REVIEW_SIGNING_KEY?: string;
  // --- Password sign-in, registration and recovery (worker/auth/gateway.ts) -----------
  /**
   * The Turnstile widget's secret. Lives ONLY here: Supabase Auth's own captcha secret is set to a
   * value no widget can satisfy, so the gateway is the only way to sign in by password. Absent →
   * the auth routes answer 503 (never skip the check).
   */
  TURNSTILE_SECRET_KEY?: string;
  /** Comma-separated origins allowed to call /api/auth/*. Defaults to https://immitrip.com and www. */
  AUTH_ALLOWED_ORIGINS?: string;
  /**
   * Shared ONLY with the staff console's Worker (worker/console/link.ts): opens the console's
   * sign-in route. Absent → that route refuses everything. _PREVIOUS is accepted during a rotation.
   */
  CONSOLE_LINK_SECRET?: string;
  CONSOLE_LINK_SECRET_PREVIOUS?: string;
  /** How a token is confirmed against Supabase Auth: "always" (default) | "shared" | "local" — see getUserId. */
  AUTH_REMOTE_CHECK?: string;
  // --- The edge database transport (worker/db/, docs/runbooks/edge-db.md) ------------------
  /**
   * Hyperdrive: the pooled Postgres connection for the service-role batch paths, logged in as a
   * role that can execute ten functions and read no table. Read ONLY by worker/db/hyperdrive.ts.
   * Absent (local dev, or before the enablement release) every path keeps going through PostgREST.
   */
  HYPERDRIVE?: Hyperdrive;
  /** "off" (default) | "shadow" | "on", the paths it applies to, and the engagement share (worker/db/transport.ts). */
  EDGE_DB?: string;
  EDGE_DB_PATHS?: string;
  EDGE_DB_PERCENT?: string;
  /** Analytics Engine dataset `himmih_db`: one point per service call, no ids (worker/platform/dbMetrics.ts). */
  DB_METRICS?: AnalyticsEngineDataset;
  /**
   * "off" (default) | "on": run the database's recurring jobs from this Worker's cron instead of
   * pg_cron (worker/jobs/dbJobs.ts). Born off, and it MUST stay off until the matching pg_cron jobs
   * are unscheduled — two of the three it took over send email or advance advertising state, so
   * running both schedulers at once fires them twice. booking_housekeeping has no pg_cron
   * counterpart: while this is off, nothing expires or completes bookings.
   */
  DB_JOBS?: string;
  /** "off" (default) | "on": suggestion_notify_tick for people/community notices. */
  SUGGESTION_NOTIFY?: string;
  /** "off" (default) | "on": trust_jobs_tick (expire locks, strike decay, L0→L1 / L1→L2). */
  TRUST_JOBS?: string;
  /**
   * "off" (default) | "on": serve GET /api/shorts/viral from the edge, ranking the shared pool the
   * cron already keeps instead of letting every viewer re-run `shorts_viral_feed` in Postgres
   * (worker/shortsFeed.ts). SHORTS_EDGE_PERCENT is the share of accounts while "on", default 100.
   * With "off" the route answers 404 SHORTS_EDGE_OFF and the client keeps its direct RPC.
   */
  SHORTS_EDGE?: string;
  SHORTS_EDGE_PERCENT?: string;
  /**
   * "off" (default) | "on": answer GET /api/config/bundle?parts=… — the app's configuration reads
   * (rec, paths, shorts, support contact) through the Worker, only the parts asked for; the per-viewer
   * parts with the caller's token, the support contact from the edge cache (worker/configBundle.ts).
   * CONFIG_BUNDLE_PERCENT is the share of accounts while "on", default 100. With "off", or without
   * the CONFIG_RATE_LIMIT binding, the route answers 404 CONFIG_BUNDLE_OFF and the client keeps its
   * direct RPCs.
   */
  CONFIG_BUNDLE?: string;
  CONFIG_BUNDLE_PERCENT?: string;
  CONFIG_RATE_LIMIT?: RateLimit;
}

export type ModerationContentType = "comment" | "post";

// Versioned so the consumer can reject a shape it doesn't recognize instead of guessing.
export interface ModerationJobV1 {
  version: 1;
  eventId: string;
  targetId: string;
  userId: string;
  contentType: ModerationContentType;
  content: string;
  createdAt: string;
}

// Versioned so the consumer can reject a shape it doesn't recognize instead of guessing.
export interface ChatHistoryJobV1 {
  version: 1;
  eventId: string;
  userId: string;
  question: string;
  answer: string;
  createdAt: string;
}

const RATE_LIMIT_MAX = 15; // AI requests per user per minute (generation endpoint: vision + heavy generations)
const CHAT_RATE_LIMIT_MAX = 100; // streaming chat messages per user per hour
const CHAT_MAX_MESSAGES = 12; // recent turns are enough for continuity and materially reduce TTFT
const CHAT_MAX_CHARS = 2400; // per-message character cap (defense against abuse/cost)
const CHAT_MAX_TOTAL_CHARS = 18_000; // total conversation budget, applied newest-first
const GLM_MODEL = "@cf/zai-org/glm-4.7-flash"; // journey fallback, thinking off
// The journey chats' model (discovery and interview, /api/ai/turn). Chosen 2026-10-05 against the
// live prompt and brain: GLM-4.7-Flash ignored reasoning_effort "low" and spent 1,000–1,536 hidden
// tokens (25 s) before answering, so half the answers were cut at the 1,536 cap; GLM-5.3-Flash
// honours "low" (a few dozen reasoning tokens, ~3 s), follows the [FIELD_SET] rules the others
// skipped, and costs about the same per turn. GLM-4.7 with thinking disabled is its fallback.
const JOURNEY_CHAT_MODEL = "@cf/zai-org/glm-5.3-flash";
// gemini-2.5-flash was retired (404 on every fallback, seen 2026-10-24); 3.5 Flash is the one vision already uses.
const CHAT_FALLBACK_MODEL = "google-ai-studio/gemini-3.5-flash"; // 2nd-tier fallback
const THIRD_TIER_FALLBACK_MODEL = "gpt-4.1-mini"; // 3rd-tier fallback, only when OPENAI_API_KEY is set
const MAX_JSON_BYTES = 512 * 1024;
const MAX_CHAT_TOKENS = 1536;
const MAX_GENERATION_TOKENS = 8192;
const MAX_GENERATION_CASCADE_ATTEMPTS = 3;
const UPLOAD_RATE_LIMIT_MAX = 40; // uploads per account/hour
const UPLOAD_DAILY_BYTES_MAX = 250 * 1024 * 1024; // 250 MiB/account/day
const ALLOWED_GENERATION_MODELS = new Set([
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
]);

const POST_API_PATHS = new Set([
  "/api/generate",
  "/api/chat",
  "/api/credits/checkout",
  "/api/credits/webhook",
  // The card payments (worker/billing/payments/api.ts owns the routing; these keep a wrong method a 405).
  "/api/billing/subscribe",
  "/api/billing/confirm",
  "/api/billing/cancel",
  "/api/billing/admin/switch",
  "/api/billing/admin/items",
  "/api/billing/admin/refund",
  "/api/billing/admin/refund/resolve",
  "/api/billing/admin/resolve",
  "/api/billing/admin/recheck",
  "/api/upload",
  "/api/sign",
  "/api/specialist-docs/sign",
  "/api/delete",
  // Bank-transfer evidence (worker/transferEvidence.ts): the member records it; staff list it and delete a selfie.
  "/api/transfer-evidence",
  "/api/transfer-evidence/staff",
  "/api/transfer-evidence/photo/delete",
  // The staff console's Business and Ads transfer queues, and a decision on one of their requests.
  "/api/transfer-evidence/product-queues",
  "/api/transfer-evidence/product-decide",
  "/api/shorts/upload/init",
  "/api/shorts/upload/complete",
  "/api/shorts/upload/abort",
  "/api/shorts/delete",
  "/api/shorts/poster",
  "/api/shorts/playback-token",
  "/api/stories/upload/init",
  "/api/stories/upload/complete",
  "/api/stories/upload/abort",
  "/api/stories/poster",
  "/api/stories/publish",
  "/api/stories/playback-token",
  "/api/social/stamp",
  "/api/articles/recommend",
  "/api/social/repost",
  "/api/social/save",
  "/api/social/short-like",
  POST_VIEWS_ROUTE,
  POST_AUDIO_LISTEN_ROUTE,
  "/api/social/short-save",
  "/api/social/short-repost",
  "/api/social/comment-like",
  "/api/social/comment-dislike",
  "/api/social/comment",
  "/api/social/external-video/check",
  "/api/social/comment-delete",
  "/api/social/audio-post",
  "/api/social/message",
  "/api/social/admin-message",
  "/api/social/direct-message-react",
  "/api/social/group-message-react",
  "/api/social/group-message",
  "/api/social/ad-events",
  "/api/social/ad-report",
  "/api/ai/conversation/delete",
  "/api/ai/conversation/archive",
  "/api/ai/conversation/new",
  "/api/ai/conversation/activate",
  "/api/ai/data/delete",
  "/api/ai/turn",
  "/api/panfilo/case/message",
  "/api/ai/document-review",
  // Panfilo.ai's typed tools, run directly by the dashboard (worker/ai/tools).
  "/api/ai/tools/run",
  // The AI immigration assessment (worker/ai/assessment.ts).
  "/api/ai/assessment",
  // Relocation (HIMMIH Business product): the member accepts or ends an organization's invitation to follow their progress.
  "/api/relocation/employer-invitation",
  // No session by definition — see worker/auth/gateway.ts for the checks that stand in for one.
  "/api/auth/signin",
  "/api/auth/signup",
  "/api/auth/recover",
  ENGAGEMENT_ROUTE,
  DB_EVENT_ROUTE,
  CHAT_TICKET_ROUTE,
  CHAT_REVOKE_ROUTE,
  MENTORING_JOIN_ROUTE,
  PROFILE_VISITS_CHECK_IN_ROUTE,
  PROFILE_LOCATION_RESOLVE_ROUTE,
  TRUST_STRIKE_ROUTE,
  TRUST_SHADOWBAN_ROUTE,
  TRUST_UNFREEZE_ROUTE,
  TRUST_APPEAL_DECIDE_ROUTE,
]);

/** Read-only API paths. Kept beside POST_API_PATHS so a wrong method gets a 405, not a 404. */
const GET_API_PATHS = new Set([
  "/api/search",
  // A staff member opens a bank-transfer selfie (worker/transferEvidence.ts).
  "/api/transfer-evidence/photo",
  // The card payments' reads (worker/billing/payments/api.ts): what the member may pay with, and the staff panel.
  "/api/billing/methods",
  "/api/billing/admin/state",
  "/api/billing/admin/payments",
  "/api/billing/admin/events",
  // GET-only (worker/shortsFeed.ts). Was filed under POST_API_PATHS on first release, so a POST to
  // it answered 405 with `Allow: POST` — the wrong hint. Caught by the 2026-10-09 review.
  "/api/shorts/viral",
  CONFIG_BUNDLE_ROUTE,
  // The session pulse at the edge (worker/session/pulse.ts). GET-only, like the RPC it fronts.
  SESSION_PULSE_ROUTE,
  "/api/search/suggestions",
  SIMILAR_TO_ROUTE,
  STORIES_ACTIVE_AUTHORS_ROUTE,
  REC_SUGGEST_ROUTE,
  GROUP_TOPICS_FEED_ROUTE,
  PLACES_TO_VISIT_FEED_ROUTE,
  VIRAL_EXPLORERS_FEED_ROUTE,
  CREATOR_EXPLORER_ROUTE,
  COUNTRY_VISITORS_ROUTE,
  "/api/reference/geo",
  "/api/home/sidebar",
  EVENT_MY_CHATS_ROUTE,
  HOME_PAGE_ROUTE,
  CHAT_HISTORY_ROUTE,
  "/api/feed/page",
  "/api/profile/view",
  PROFILE_STORIES_ROUTE,
  PROFILE_VISITS_ROUTE,
  PROFILE_VISITS_COUNT_ROUTE,
  PROFILE_VISITS_PROOF_ROUTE,
  "/api/social/story-comments",
  "/api/business/suggestions",
  ORG_PAGE_ROUTE,
  GROUP_STORIES_ROUTE,
  "/api/paths/short-hub",
  "/api/ai/conversations",
  "/api/ai/conversation",
  "/api/ai/export",
  "/api/ai/tools",
  // The Intelligent Immigration Dashboard, in one read as the member (relocation_dashboard_v1).
  "/api/relocation/dashboard",
  // GET: the member's latest (or one, by id) stored assessment with its sources.
  "/api/ai/assessment",
  "/api/public/reference/geo",
  "/api/public/sitemap-data",
  "/api/public/specialist",
  "/api/public/blog",
  "/api/public/job",
  "/api/public/accommodation",
  "/api/public/event",
  "/api/public/ads",
  "/api/public/ads/pixel",
  "/api/public/ad-inventory",
  "/api/social/ad-context",
  "/api/social/ad-inventory-preview",
  MENTORING_UPCOMING_ROUTE,
  BOOKING_SLOTS_ROUTE,
  TRUST_BOARD_ROUTE,
]);

/**
 * The /api/public/ namespace: routes that intentionally serve callers with NO session.
 *
 * Every other /api/ route in this Worker starts with a getUserId() check. These do not, so the
 * namespace exists to make that deliberate and greppable — an auditor asking "what can a
 * logged-out visitor reach?" reads this list rather than every handler.
 *
 * ADDING A ROUTE HERE IS A SECURITY REVIEW. The payload must be safe for an anonymous caller
 * and, because responses are marked publicly cacheable below, identical for every caller. A
 * route whose result varies by user, role, ownership, or membership does not belong here — put
 * it behind getUserId() with the authenticated routes instead.
 */
const PUBLIC_API_PATHS = new Set([
  "/api/public/reference/geo",
  "/api/public/sitemap-data",
  "/api/public/specialist",
  "/api/public/blog",
  "/api/public/job",
  "/api/public/accommodation",
  "/api/public/event",
  "/api/public/ads",
  "/api/public/ads/pixel",
  "/api/public/ad-inventory",
]);

// Shorts rate limits, layered on top of the per-page quotas the database enforces.
// Counting PARTS rather than only sessions is what stops a caller from opening one upload
// and then hammering the part endpoint.
// Paths metadata enrichment. Each run makes one outbound request per video to the video host's
// public oEmbed endpoint, so it is rate limited per admin as well as bounded per batch.
const PATHS_ENRICH_RATE_LIMIT_MAX = 20;  // enrichment runs per admin per hour
const PATHS_ENRICH_MAX_BATCH = 25;       // videos resolved in one run

const SHORTS_INIT_RATE_LIMIT_MAX = 20;   // upload sessions per user per hour
const SHORTS_PART_RATE_LIMIT_MAX = 400;  // part uploads per user per hour
const SHORTS_TOKEN_RATE_LIMIT_MAX = 600; // playback-token mints per user per hour
const SHORTS_MAX_TOKEN_IDS = 30;         // ids accepted per playback-token request
const SHORTS_TOKEN_LOOKUP_MAX = 600;     // per-viewer visibility lookups (shorts_get_one) per user per hour

// Story video. Lower than the Shorts equivalents across the board: a story is one 30-second
// clip posted from a phone, not a publishing workflow, so a person legitimately hitting
// these numbers is not posting stories.
const STORY_INIT_RATE_LIMIT_MAX = 10;    // upload sessions per user per hour
const STORY_PART_RATE_LIMIT_MAX = 120;   // part uploads per user per hour
const STORY_TOKEN_RATE_LIMIT_MAX = 300;  // playback-token mints per user per hour
const STORY_MAX_TOKEN_IDS = 30;          // ids accepted per playback-token request
// The default chat prompt now lives in the versioned registry (worker/ai/prompts.ts).
const DEFAULT_CHAT_SYSTEM_PROMPT = ASSISTANT_PROMPTS.general.system;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file
/** Voice notes only (see handleUpload): ~2 min at 32 kbps is well under 1 MB; 2 MB leaves room for AAC. */
const AUDIO_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
/** `audio/webm;codecs=opus` → `audio/webm`; empty → octet-stream (refused by the allow-list). */
function normalizeUploadType(declared: string | null | undefined): string {
  const bare = (declared ?? "").split(";")[0].trim().toLowerCase();
  // Browsers/OS often label the same iPhone container as heif or heic — one allow-list entry.
  if (bare === "image/heif") return "image/heic";
  return bare || "application/octet-stream";
}
/** Private document signed URLs (passport/journey/etc.): 5 minutes. Trust/safety brief; audit C5. */
export const SIGNED_URL_TTL = 300;
const PRIVATE_PREFIX = "private/";
/** Bank-transfer selfies (worker/transferEvidence.ts): staff-held evidence, never the member's to delete. */
const TRANSFER_EVIDENCE_KEY_PREFIX = `${PRIVATE_PREFIX}${TRANSFER_EVIDENCE_FOLDER}/`;
const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/jfif",
  "image/heic",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/ogg",
  "audio/webm",
  "audio/mpeg",
  "audio/mp4",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
// `stories` and `group-images` are the EPHEMERAL prefixes in this bucket; everything else
// is meant to live forever. Story media used to be written under `publicity-screens/`
// alongside the permanent publicity and journey uploads, which is why nothing could ever
// clean it up: `turismo_posts` rows are deleted 48h after they expire (pg_cron
// `delete-expired-turism-post`), the row's media_url dies with it, and the R2 object was
// left behind — 94 orphans / ~120 MB before this was split out. A prefix of its own is
// what lets an R2 lifecycle rule expire a class of media wholesale without touching
// anything else, and it is the only mechanism that works when the deletion is decided by
// Postgres, which cannot reach the bucket. See docs/story-media-lifecycle.md for both.
//
// `message-images` is the group chat's OLD prefix, kept readable for photos already posted
// there; new group photos go to `group-images`, which carries the 30-day rule.
// `market` left this list on 2026-10-08: product photos are uploaded by the organization's shop in
// HIMMIH Business (worker/business/api.ts, market-listings/<org>/…), never from the social app.
const ALLOWED_UPLOAD_BUCKETS = new Set([
  "avatars", "publicity-screens", "journey", "chat_images", "publicity",
  "accommodation-photos", "message-images", "audios", "business_profile_images",
  "stories", "group-images", "talent-cv", "talent-photos", "specialist-docs",
]);
const SPECIALIST_DOCS_BUCKET = "specialist-docs";
// HIMMIH Talent CVs: private only, PDF only, 5 MB. The key carries the uploader's id, which
// talent_apply() checks, and only the Business Worker streams it to a reviewer (with a record).
const TALENT_CV_BUCKET = "talent-cv";
const TALENT_CV_MAX_BYTES = 5 * 1024 * 1024;
// Professional Profile photos: public images (like avatars), JPEG/PNG/WebP only, 5 MB. The key's
// user segment is what talent_profile_save() checks before accepting the photo.
const TALENT_PHOTO_BUCKET = "talent-photos";
const TALENT_PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function hasPrefix(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((value, index) => bytes[index] === value);
}

/** Server-side file-signature validation; MIME supplied by a browser is not authoritative. */
async function hasExpectedFileSignature(file: File, contentType: string): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  switch (contentType) {
    case "image/jpeg":
    case "image/jfif": return hasPrefix(bytes, [0xff, 0xd8, 0xff]);
    case "image/png": return hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/gif": return hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    case "image/webp": return hasPrefix(bytes, [0x52, 0x49, 0x46, 0x46]) && hasPrefix(bytes.slice(8), [0x57, 0x45, 0x42, 0x50]);
    case "image/avif":
    case "image/heic":
    case "image/heif":
      // Same brand set as measureImage (mif1/heix/…): a literal "heic" substring refused
      // most real iPhone library photos and blocked story upload before R2.
      return isHeifContainerHeader(bytes);
    case "video/webm":
    case "audio/webm": return hasPrefix(bytes, [0x1a, 0x45, 0xdf, 0xa3]);
    case "video/mp4":
    case "video/quicktime":
    case "audio/mp4": return new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp";
    case "audio/ogg": return hasPrefix(bytes, [0x4f, 0x67, 0x67, 0x53]);
    case "audio/mpeg": return hasPrefix(bytes, [0xff, 0xfb]) || hasPrefix(bytes, [0xff, 0xf3]) || hasPrefix(bytes, [0x49, 0x44, 0x33]);
    case "application/pdf": return hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46]);
    case "application/msword": return hasPrefix(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": return hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04]);
    default: return false;
  }
}

// CSP is the main defense against XSS actually executing: the app renders rich text /
// AI-generated markdown via dangerouslySetInnerHTML in a few places (post slides, covers),
// so even a sanitizer bug can't get a <script> tag to run without 'unsafe-inline'/'unsafe-eval'
// in script-src, which this deliberately never grants. style-src needs 'unsafe-inline' because
// the app (and Framer Motion) sets inline `style` attributes everywhere — that's a much smaller
// attack surface than script execution. img/media allow Supabase (avatars/legacy storage) and
// Unsplash (seeded demo content) plus blob:/data: for local previews (cropper, QR codes,
// getUserMedia recordings) before upload.
//
// 'self' resolves to the domain serving the page. Historical uploads stored absolute
// immi7.pages.dev media URLs before public uploads switched to stable /media paths.
// Keep the legacy domain allowlisted while the remaining historical media tables are migrated.
//
// Historical records can also contain either immitrip.com or www.immitrip.com.
// Both remain allowed until those records are normalized; otherwise the browser can
// receive the image with HTTP 200 and still refuse to paint it because of CSP.
//
// picsum.photos is an external placeholder-avatar seed source used the same way
// as Unsplash. picsum.photos redirects to fastly.picsum.photos, and a redirect is
// re-checked against the policy, so both hosts are named (same pattern as
// img.youtube.com → i.ytimg.com).
//
// UI Inter is self-hosted at /fonts/inter/ (font-src 'self'). fonts.googleapis.com
// / fonts.gstatic.com remain listed for any legacy third-party embed; product CSS
// must not load UI faces from Google.
// challenges.cloudflare.com is the Turnstile CAPTCHA widget on the signup/login/
// reset-password forms (AuthPage.tsx, ResetPassword.tsx): script-src loads its
// JS, frame-src is the widget's own iframe, connect-src is its challenge calls.
//
// frame-src has to spell out 'self' and the media hosts: naming any source at all
// stops it falling back to default-src, so Turnstile alone silently blocked every
// other iframe the app renders — external video posts (PostCard and ChatGroupPage
// embed www.youtube.com/embed/<id>) and the PDF document viewer in
// MyJourneyPage, whose src is a stored document URL on 'self', the legacy
// immi7.pages.dev domain, or Supabase storage. img.youtube.com/i.ytimg.com are the
// video thumbnails ChatGroupPage builds from the id (img.youtube.com redirects to
// i.ytimg.com, and a redirect is re-checked against the policy, so both are named).
// worker-src keeps blob: for browser APIs that spin short-lived workers from
// object URLs (same pattern as the console Worker CSP).
//
// The *.realtime.cloudflare.com hosts are video mentoring's RealtimeKit SDK
// (worker/mentoring/): the browser joins the call with the participant token
// this Worker hands it, and from there talks to the provider directly —
// api/api-silos (the meeting's state), location (the nearest media edge),
// da-collector (the SDK's own call-quality telemetry), socket-edge over wss
// (the signalling socket), rtk-assets (the UI kit's icons and sounds, hence
// img-src and media-src too). The media itself is WebRTC, which CSP does not
// govern. script-src is unchanged: the SDK ships inside our own bundle.
// Permissions-Policy gains display-capture=(self) for the screen-share button.
// js.stripe.com / *.stripe.com: Stripe.js + Payment Element iframes for in-app card checkout
// (HandyPay Connect). Settlement stays on our Worker + webhook — never trust the browser alone.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com https://js.stripe.com",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https://images.unsplash.com https://*.supabase.co https://immi7.pages.dev https://immitrip.com https://www.immitrip.com https://picsum.photos https://fastly.picsum.photos https://img.youtube.com https://i.ytimg.com https://api.maptiler.com https://upload.wikimedia.org https://thumb.wikimedia.org https://flagcdn.com https://rtk-assets.realtime.cloudflare.com https://*.stripe.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "media-src 'self' blob: https://*.supabase.co https://immi7.pages.dev https://immitrip.com https://www.immitrip.com https://rtk-assets.realtime.cloudflare.com",
  // The chat hub's WebSocket is same-site, but not every browser extends 'self' to wss:, so the
  // three hosts the app is served from are named. Additive — nothing else in the policy moves.
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co wss://immitrip.com wss://www.immitrip.com wss://immi7.pages.dev https://challenges.cloudflare.com https://api.realtime.cloudflare.com https://api-silos.realtime.cloudflare.com https://da-collector.realtime.cloudflare.com https://location.realtime.cloudflare.com wss://api.realtime.cloudflare.com wss://socket-edge.realtime.cloudflare.com https://rtk-assets.realtime.cloudflare.com https://api.maptiler.com https://*.maptiler.com https://tile.openstreetmap.org https://api.stripe.com https://*.stripe.com",
  "frame-src 'self' https://challenges.cloudflare.com https://www.youtube.com https://*.supabase.co https://immi7.pages.dev https://immitrip.com https://www.immitrip.com https://js.stripe.com https://hooks.stripe.com https://*.stripe.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Permissions-Policy": "geolocation=(self), camera=(self), microphone=(self), payment=(self), display-capture=(self)",
  "Cross-Origin-Opener-Policy": "same-origin",
  // Default: only same-site requests may read these responses (blocks cross-origin
  // Spectre-style reads of API JSON/private objects). serveMedia() below overrides
  // this to "cross-origin" for /media/* specifically — the CSP's img-src/media-src
  // comments explain why: historical uploads have their public URL permanently baked
  // in as an absolute https://immi7.pages.dev/media/... link, a DIFFERENT registrable
  // domain from immitrip.com, so "same-site" alone would break loading them.
  "Cross-Origin-Resource-Policy": "same-site",
};

// Bounds every outbound fetch this Worker makes. Without this, an upstream hang
// (Supabase, HandyPay, Workers AI, the generation model) propagates into a request that never
// resolves — the caller waits until the platform itself kills the connection,
// with no error surfaced. Durations are per-call-shape, not one global number:
// auth/RPC calls hit PostgREST and should be fast; the AI calls are given more
// room since they're bounded by max_tokens anyway, not by us guessing right.
const FETCH_TIMEOUT = {
  AUTH_MS: 10_000, // getUserId() — on the critical path of every authenticated route
  RPC_MS: 10_000, // PostgREST RPC calls
  REVIEW_MS: 25_000, // callGenerationModel() — the document review's single call
  // POST /api/generate reads the answer as it is written (worker/ai/generationStream.ts): silence allowed before the
  // first words (a thinking model can take a while) and between two pieces, and the whole cascade's deadline —
  // under the page's own 90 s (GENERATE_TIMEOUT_MS in src/lib/aiClient.ts).
  GENERATE_FIRST_BYTE_MS: 30_000,
  GENERATE_IDLE_MS: 20_000,
  GENERATE_DEADLINE_MS: 80_000,
  CHAT_FIRST_BYTE_MS: 12_000, // primary/fallback must begin streaming promptly; the timer
  //                            is cleared after the first byte and never cuts a healthy stream
  // A tool round reads the whole panel prompt and the tool list before its first byte. GLM-5.3 starts
  // in 3–8 s when it has capacity and 12–30 s (or never) when its 20/min account cap is spent; past
  // this, GLM-4.7 — which has the tools too — gets the round, so a "Oi" never waits on a saturated model.
  JOURNEY_TOOL_FIRST_BYTE_MS: 8_000,
  TOOL_ROUND_FIRST_BYTE_MS: 30_000,
  ASSISTANT_OBJECT_MS: 8_000, // the member's AI Durable Object (conversation, turn lock): a stuck
  //                            object answers 503 instead of holding a turn — and its lock — forever
} as const;

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    // no-store: API responses are per-user (auth'd) — they must never land in the
    // browser/CDN cache where another session on the same machine could read them.
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...SECURITY_HEADERS, ...extra },
  });
}

// --- Auth: validate a Supabase access token, returns the user id or null ---
function getBearerToken(request: Request): string | null {
  const auth = request.headers.get("Authorization") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
}

// --- Local access-token verification (ES256) ----------------------------------------------
//
// Supabase signs access tokens with ES256 and publishes the public keys at
// /auth/v1/.well-known/jwks.json. Verifying the signature HERE means a forged, malformed or
// expired token is rejected without any network call. Before this, every request carrying any
// token — including a flood of random junk ones — forced a GET /auth/v1/user, which turned this
// Worker into an amplifier pointed at our own Auth service (found during authorized load
// testing). A genuine token still gets a real /auth/v1/user check, so revocation, ban and
// deletion are all still enforced; that result is just cached briefly per token.
//
// Two deliberate choices:
//   * The algorithm is PINNED to ES256 and never read from the token to pick a verifier — that
//     is the classic algorithm-confusion bug. A token declaring anything else is rejected here
//     outright: this project issues ES256 tokens only (its JWKS holds EC keys), so a token that
//     says otherwise was not issued by it.
//   * `iss` is not asserted, because tokens are issued with the project's original
//     <ref>.supabase.co issuer while the app now calls the himmih.supabase.co vanity host. The
//     signature already proves the issuer, so asserting the string would only break on rename.
//
// THE REMOTE CHECK AT SCALE (architecture plan 2026-10-07). The confirmation against
// /auth/v1/user ran once per token per minute PER ISOLATE, from a 500-entry cache. For 5 M
// people over hundreds of isolates that is one Auth request per API request in the worst case
// — Supabase Auth is one service in front of one database, and it is the hard ceiling long
// before anything else. AUTH_REMOTE_CHECK chooses how the confirmation is made:
//   "always"  every isolate confirms every token every minute.
//   "shared"  the verdict for a token is shared across isolates in KV for the same minute
//             (keyed by the token's SHA-256, never the token): one Auth call per active token
//             per minute platform-wide.
//   "local"   (production default from 1.0.7) ES256 signature + expiry, then auth denylist KV
//             (ban / account-delete). No GoTrue on the hot path. Bans land via
//             db-event → CACHE_KV within seconds. Routes that spend money or storage keep the
//             remote check in every mode (getUserIdFresh).
// A verdict is only ever cached when it is DEFINITIVE — Auth answered. A timeout or a 5xx is
// not remembered, so a struggling Auth service cannot lock a valid account out for a minute.
const JWKS_MIN_REFETCH_MS = 60_000;      // floor between JWKS fetches, so an unknown kid cannot be used to hammer the JWKS endpoint
const JWKS_MAX_AGE_MS = 10 * 60_000;
const JWKS_KV_KEY = "auth:jwks:es256:v1";
const JWKS_KV_TTL_SECONDS = 6 * 60 * 60; // shared across isolates — cold starts must not depend on Auth/JWKS HTTP
const AUTH_CACHE_TTL_MS = 60_000;        // revocation/ban is detected within this window
const AUTH_CACHE_MAX_ENTRIES = 5_000;    // bounded: a flood of distinct valid tokens must not grow memory without limit
const AUTH_KV_PREFIX = "auth:v1:";

type AuthRemoteCheckMode = "always" | "shared" | "local";
function authRemoteCheckMode(env: Env): AuthRemoteCheckMode {
  const raw = env.AUTH_REMOTE_CHECK?.trim().toLowerCase();
  return raw === "shared" || raw === "local" ? raw : "always";
}

let jwksKeys: Map<string, CryptoKey> | null = null;
let jwksFetchedAt = 0;
let jwksLoadedAt = 0;
let jwksLoadInFlight: Promise<Map<string, CryptoKey> | null> | null = null;
const authCache = new Map<string, { userId: string | null; expiresAt: number }>();

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function importEs256Jwks(keys: unknown): Promise<Map<string, CryptoKey>> {
  const imported = new Map<string, CryptoKey>();
  if (!Array.isArray(keys)) return imported;
  for (const jwk of keys) {
    if (!jwk || typeof jwk !== "object" || Array.isArray(jwk)) continue;
    const row = jwk as Record<string, unknown>;
    if (row.kty !== "EC" || row.alg !== "ES256" || typeof row.kid !== "string") continue;
    try {
      imported.set(
        row.kid,
        await crypto.subtle.importKey("jwk", row as unknown as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]),
      );
    } catch {
      // A single unusable key must not discard the rest of the set.
    }
  }
  return imported;
}

async function readJwksFromKv(env: Env): Promise<Map<string, CryptoKey> | null> {
  if (!env.CACHE_KV) return null;
  try {
    const body = await env.CACHE_KV.get<{ keys?: unknown }>(JWKS_KV_KEY, { type: "json" });
    if (!body?.keys) return null;
    const imported = await importEs256Jwks(body.keys);
    if (imported.size === 0) return null;
    jwksKeys = imported;
    jwksLoadedAt = Date.now();
    return jwksKeys;
  } catch {
    return null;
  }
}

/** Fetches and imports the project's ES256 public keys. Returns null if they cannot be loaded. */
async function loadJwks(env: Env, force = false): Promise<Map<string, CryptoKey> | null> {
  // Concurrent requests must await the same key load instead of falling back to Auth
  // while the refetch floor is active and local signature verification is unavailable.
  if (jwksLoadInFlight) return jwksLoadInFlight;
  const now = Date.now();
  const stale = Boolean(jwksKeys && now - jwksLoadedAt >= JWKS_MAX_AGE_MS);
  // Keep the last good set while refreshing — never null it first. Under OOM/load a failed
  // JWKS refetch used to leave keys=null → "unknown" → Auth storm (401s) in local mode.
  if (!force && jwksKeys && !stale) return jwksKeys;
  if (jwksKeys && now - jwksFetchedAt < JWKS_MIN_REFETCH_MS) return jwksKeys;
  jwksFetchedAt = now;
  // KV read + HTTP refresh share one in-flight promise so concurrent page opens do not interleave
  // unverified gaps (and so authInFlight joining stays aligned with a single JWKS warm).
  jwksLoadInFlight = (async () => {
    if (!force) {
      const fromKv = await readJwksFromKv(env);
      if (fromKv) return fromKv;
    }
    return (await fetchJwks(env)) ?? jwksKeys;
  })();
  try {
    return await jwksLoadInFlight;
  } finally {
    jwksLoadInFlight = null;
  }
}

async function fetchJwks(env: Env): Promise<Map<string, CryptoKey> | null> {
  try {
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`, {
      headers: { apikey: env.SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(FETCH_TIMEOUT.AUTH_MS),
    });
    if (!response.ok) return (await readJwksFromKv(env)) ?? jwksKeys;
    const body = (await response.json()) as { keys?: Array<Record<string, unknown>> };
    const imported = await importEs256Jwks(body.keys ?? []);
    if (imported.size === 0) return (await readJwksFromKv(env)) ?? jwksKeys;
    jwksKeys = imported;
    jwksLoadedAt = Date.now();
    if (env.CACHE_KV) {
      try {
        await env.CACHE_KV.put(JWKS_KV_KEY, JSON.stringify({ keys: body.keys ?? [] }), {
          expirationTtl: JWKS_KV_TTL_SECONDS,
        });
      } catch {
        // Isolate memory still holds the keys; the next isolate will refetch or read KV later.
      }
    }
    return jwksKeys;
  } catch {
    return (await readJwksFromKv(env)) ?? jwksKeys;
  }
}

/**
 * Verifies the signature and expiry locally.
 *   "valid"    — genuine, unexpired token; `sub` is trustworthy
 *   "invalid"  — provably not ours (bad signature/expired/malformed): reject with no network call
 *   "unknown"  — cannot decide here (unrecognised alg, JWKS unavailable): fall back to the remote check
 */
async function verifyAccessTokenLocally(
  token: string,
  env: Env,
): Promise<{ state: "valid"; sub: string; sessionId: string | null } | { state: "invalid" | "unknown" }> {
  const parts = token.split(".");
  if (parts.length !== 3) return { state: "invalid" };

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch {
    return { state: "invalid" };
  }

  if (!header || typeof header !== "object" || Array.isArray(header)
    || !payload || typeof payload !== "object" || Array.isArray(payload)) return { state: "invalid" };
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds) return { state: "invalid" };
  if (payload.nbf !== undefined && (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf) || payload.nbf > nowSeconds)) return { state: "invalid" };

  // Pinned algorithm — never taken from the token to select a verifier.
  if (header.alg !== "ES256" || typeof header.kid !== "string") return { state: "invalid" };

  let keys = await loadJwks(env);
  if (!keys) return { state: "unknown" };
  let key = keys?.get(header.kid);
  if (!key) {
    // Unknown kid: the signing key may have rotated. Re-fetch once (rate-floored above).
    keys = await loadJwks(env, true);
    if (!keys) return { state: "unknown" };
    key = keys?.get(header.kid);
  }
  if (!key) return { state: "invalid" };

  let signatureOk = false;
  try {
    signatureOk = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      base64UrlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
  } catch {
    return { state: "invalid" };
  }
  if (!signatureOk) return { state: "invalid" };

  if (typeof payload.sub !== "string" || payload.sub.length === 0) return { state: "invalid" };
  const sessionId = typeof payload.session_id === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.session_id)
    ? payload.session_id
    : null;

  return { state: "valid", sub: payload.sub, sessionId };
}

/**
 * Confirms the token against Supabase Auth (catches revoked/banned/deleted users).
 * `definitive` says whether Auth actually answered: only a definitive verdict may be cached.
 */
async function fetchUserIdRemotely(token: string, env: Env): Promise<{ userId: string | null; definitive: boolean }> {
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(FETCH_TIMEOUT.AUTH_MS),
    });
    if (r.status === 401 || r.status === 403) return { userId: null, definitive: true };
    if (!r.ok) return { userId: null, definitive: false };
    const user = (await r.json()) as { id?: string };
    return { userId: typeof user?.id === "string" && user.id ? user.id : null, definitive: true };
  } catch {
    // Timeout or network failure — treat exactly like "not authenticated" rather
    // than letting every route this gates (every authenticated endpoint) hang.
    return { userId: null, definitive: false };
  }
}

/** Isolate auth verdict cache — keyed by SHA-256 of the JWT, never the JWT (OOM under multi-k distinct tokens). */
function rememberAuthVerdict(digest: string, userId: string | null): void {
  if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) {
    const oldest = authCache.keys().next();
    if (!oldest.done) authCache.delete(oldest.value);
  }
  authCache.set(digest, { userId, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The shared verdict for a token ("shared" mode): KV, keyed by the token's digest, one minute. */
async function sharedAuthVerdict(digest: string, env: Env): Promise<string | null | undefined> {
  if (!env.CACHE_KV) return undefined;
  try {
    const value = await env.CACHE_KV.get<{ u?: unknown }>(`${AUTH_KV_PREFIX}${digest}`, { type: "json", cacheTtl: 60 });
    return value && typeof value.u === "string" ? value.u : undefined;
  } catch {
    return undefined;
  }
}

async function shareAuthVerdict(digest: string, userId: string, env: Env): Promise<void> {
  if (!env.CACHE_KV) return;
  try {
    await env.CACHE_KV.put(`${AUTH_KV_PREFIX}${digest}`, JSON.stringify({ u: userId }), { expirationTtl: 60 });
  } catch {
    // A verdict that fails to share is confirmed again by the next isolate. Never an error.
  }
}

// ONE CONFIRMATION PER TOKEN AT A TIME (2026-10-10). Opening a page fires several Worker requests
// at once with the same token — the Home aggregator, the sidebar, the configuration route — and
// when that token had not been confirmed in the last minute, EACH of them used to send its own
// GET /auth/v1/user: five statements on the database per call (sessions, mfa_amr_claims,
// mfa_factors, identities, users), all for the same answer. Now the first one confirms and the
// others, in the same isolate, wait for its answer.
//   * Keyed by the token's SHA-256, never the token itself, and only ever joined by a request
//     carrying that exact token: a verdict is never handed to a different token.
//   * The entry is removed the moment the confirmation settles, BEFORE anyone waiting on it is
//     resumed, whatever it answered. So nothing is remembered beyond authCache's existing rules:
//     a definitive verdict for a minute (a refusal included); a timeout or a 5xx not at all — the
//     next request after it asks again.
//   * Bounded: past AUTH_IN_FLIGHT_MAX_ENTRIES distinct tokens being confirmed at the same moment,
//     a request confirms on its own, exactly as before — never refused for want of a slot.
//   * Bounded in time: a request joins a confirmation for at most AUTH_IN_FLIGHT_WAIT_MS after it
//     started, then confirms on its own. Measured in workerd 1.20260820 (scratchpad
//     wave1r3/configs/workerd-xreq): when the request that STARTED a confirmation is torn down with
//     its Auth call outstanding, the runtime cancels that call and its promise never settles — the
//     waiter, and every later request with that token, hung. (A client disconnect alone did not do
//     it, directly or through a service binding: the call completed and the waiter was answered.)
//     So a lost confirmation can delay a request by at most this much; it can never block a token.
//   * Per isolate. Across isolates, "shared" mode's KV verdict covers a request that arrives after
//     another isolate's confirmation finished; two isolates confirming at the same instant still
//     make two calls.
//   * getUserIdFresh (money, storage, AI) does NOT use it: it keeps confirming on its own.
const AUTH_IN_FLIGHT_MAX_ENTRIES = 1_000;
const AUTH_IN_FLIGHT_WAIT_MS = 3_000;    // Auth answers in tens of ms; FETCH_TIMEOUT.AUTH_MS is the caller's own bound
const authInFlight = new Map<string, { promise: Promise<string | null>; startedAt: number }>();

/** The promise's value if it settles within `ms`, else `{ settled: false }`. A rejection passes through. */
function settleWithin<T>(promise: Promise<T>, ms: number): Promise<{ settled: true; value: T } | { settled: false }> {
  let cancelTimer = () => {};
  const expiry = new Promise<{ settled: false }>((resolve) => {
    const timer = setTimeout(() => resolve({ settled: false }), ms);
    cancelTimer = () => clearTimeout(timer);
  });
  return Promise.race([promise.then((value) => ({ settled: true as const, value })), expiry])
    .finally(() => cancelTimer());
}

/** Drops confirmations too old to be joined, oldest first (the map keeps insertion order). */
function sweepStaleConfirmations(now: number): void {
  for (const [digest, entry] of authInFlight) {
    if (now - entry.startedAt < AUTH_IN_FLIGHT_WAIT_MS) break;
    authInFlight.delete(digest);
  }
}

/** The confirmation itself — the steps getUserId always ran after a cache miss, unchanged. */
async function confirmUserId(
  token: string,
  digest: string,
  local: Awaited<ReturnType<typeof verifyAccessTokenLocally>>,
  mode: AuthRemoteCheckMode,
  env: Env,
): Promise<string | null> {
  if (local.state === "valid" && mode === "shared") {
    // Another isolate's confirmation this minute is reused.
    const shared = await sharedAuthVerdict(digest, env);
    if (shared === local.sub) {
      rememberAuthVerdict(digest, shared);
      return shared;
    }
  }

  const remote = await fetchUserIdRemotely(token, env);

  // Only a locally-verified token is worth remembering, and only a verdict Auth actually gave.
  // Caching an "unknown" token's answer would let a caller pin a result for a token we could not
  // authenticate ourselves; caching a timeout would lock a valid account out for a minute.
  if (local.state === "valid" && remote.definitive) {
    rememberAuthVerdict(digest, remote.userId);
    if (mode === "shared" && remote.userId === local.sub) await shareAuthVerdict(digest, remote.userId, env);
  }
  return remote.userId;
}

async function getUserId(token: string | null, env: Env): Promise<string | null> {
  if (!token) return null;

  // Cheap, network-free rejection of anything not signed by this project.
  let local = await verifyAccessTokenLocally(token, env);
  if (local.state === "invalid") return null;
  // Cold isolate: JWKS may land a moment after the first verify. Re-check once so a genuine
  // token is not stuck as "unknown" (which skips rememberAuthVerdict and re-hits Auth every time).
  if (local.state === "unknown") {
    await loadJwks(env, true);
    local = await verifyAccessTokenLocally(token, env);
    if (local.state === "invalid") return null;
  }

  const mode = authRemoteCheckMode(env);
  // Local mode: signature + denylist only. No per-token digest cache (25k distinct soak JWTs
  // were filling AUTH_CACHE and contributing to isolate OOM). Never Auth on "unknown".
  if (mode === "local") {
    if (local.state !== "valid") return null;
    if (await isAuthDenied(env, local.sub, local.sessionId)) return null;
    return local.sub;
  }

  const digest = await sha256Hex(token);
  const cached = authCache.get(digest);
  if (cached && cached.expiresAt > Date.now()) return cached.userId;

  // Ban / account-delete denylist (KV) — applies before Auth accept in shared/always.
  if (local.state === "valid" && await isAuthDenied(env, local.sub, local.sessionId)) {
    rememberAuthVerdict(digest, null);
    return null;
  }

  // A confirmation that settled while the denylist was checked has already left its verdict.
  const settled = authCache.get(digest);
  if (settled && settled.expiresAt > Date.now()) return settled.userId;

  const running = authInFlight.get(digest);
  if (running) {
    const waitMs = running.startedAt + AUTH_IN_FLIGHT_WAIT_MS - Date.now();
    if (waitMs > 0) {
      const joined = await settleWithin(running.promise, waitMs);
      if (joined.settled) {
        // Leader already remembered a definitive verdict; re-check cache first. If the leader
        // timed out (non-definitive), do not invent a cache entry from the joined value alone.
        const after = authCache.get(digest);
        if (after && after.expiresAt > Date.now()) return after.userId;
        return joined.value;
      }
      // Not answered in time: that confirmation is lost or stuck. Nobody waits on it again, and
      // this request confirms on its own, as every request did before this map existed.
      if (authInFlight.get(digest) === running) authInFlight.delete(digest);
      return confirmUserId(token, digest, local, mode, env);
    }
    // Too old to join: it should have answered long ago. Replaced below.
    authInFlight.delete(digest);
  }

  // From the lookup above to the set below nothing awaits, so two requests cannot both start one.
  const forget = () => {
    if (authInFlight.get(digest) === entry) authInFlight.delete(digest);
  };
  const entry: { promise: Promise<string | null>; startedAt: number } = {
    startedAt: Date.now(),
    promise: confirmUserId(token, digest, local, mode, env).then(
      (userId) => { forget(); return userId; },
      (error: unknown) => { forget(); throw error; },
    ),
  };
  if (authInFlight.size >= AUTH_IN_FLIGHT_MAX_ENTRIES) sweepStaleConfirmations(entry.startedAt);
  if (authInFlight.size < AUTH_IN_FLIGHT_MAX_ENTRIES) authInFlight.set(digest, entry);
  return entry.promise;
}

/**
 * Signature and expiry only, for the one route whose owner chose it (SESSION_PULSE_AUTH="local",
 * worker/session/pulse.ts): the same trust the direct PostgREST call it replaces gives a JWT.
 * When the keys cannot be loaded ("unknown"), the platform's own confirmation decides.
 */
async function getUserIdSignatureOnly(token: string | null, env: Env): Promise<string | null> {
  if (!token) return null;
  const local = await verifyAccessTokenLocally(token, env);
  if (local.state === "valid") return local.sub;
  if (local.state === "invalid") return null;
  return getUserId(token, env);
}

/**
 * The confirmation that never trusts the signature alone, for routes that spend money or
 * storage: the credits checkout, uploads, the AI turns. Honours the per-isolate cache (a minute),
 * so a burst of uploads is one Auth call, but ignores AUTH_REMOTE_CHECK's "local" shortcut.
 */
async function getUserIdFresh(token: string | null, env: Env): Promise<string | null> {
  if (!token) return null;
  const local = await verifyAccessTokenLocally(token, env);
  if (local.state === "invalid") return null;
  const digest = await sha256Hex(token);
  if (local.state === "valid" && await isAuthDenied(env, local.sub, local.sessionId)) {
    rememberAuthVerdict(digest, null);
    return null;
  }
  const cached = authCache.get(digest);
  if (cached && cached.expiresAt > Date.now()) return cached.userId;
  const remote = await fetchUserIdRemotely(token, env);
  if (local.state === "valid" && remote.definitive) rememberAuthVerdict(digest, remote.userId);
  return remote.userId;
}

const SHARED_READ_RPC_MAX_CONCURRENCY = 3;
const SHARED_READ_RPC_MAX_QUEUE = 24;
const SHARED_READ_RPC_FUNCTIONS = new Set([
  "get_cached_feed_page",
  "get_cached_profile_view",
  "get_cached_business_suggestions",
  "get_story_comments",
  "get_cached_short_context",
  "get_cached_short_hub",
]);
/**
 * Shared reads granted to service_role only (worker/cache/rpc.ts callSharedServiceRpc): the
 * object, not the caller, authenticates upstream with SUPABASE_SERVICE_ROLE_KEY, so a function
 * here needs no caller token and ignores any it receives. booking_slots_shared is the free-times
 * generator behind GET /api/bookings/slots — viewer-independent, cached per service-week, and
 * out of the browser's reach. Adding a name is a security review: the key bypasses RLS.
 */
const SHARED_READ_SERVICE_RPC_FUNCTIONS = new Set(["booking_slots_shared"]);

/** A serialized, durable counter used for cost and abuse controls. */
// The AI assistant's per-user conversation store. Durable Object classes must be exported
// from the Worker's main module; the implementation lives in worker/ai/assistant.ts.
export { AiAssistant } from './ai/assistant';
// The feed pool refresher: folds database change events into one pool rebuild per five
// seconds (worker/feed/refresher.ts). One global instance.
export { FeedPoolRefresher } from './feed/refresher';
// Panfilo case session DO — ephemeral lock/stream only; LangGraph stays in apps/ai.
export { CaseSessionDO } from './panfilo/caseSession';

export class RateLimiter implements DurableObject {
  private sharedRpcActive = 0;
  private readonly sharedRpcQueue: Array<() => void> = [];

  constructor(private readonly state: DurableObjectState, private readonly env?: Env) {}

  private acquireSharedRpcSlot(): Promise<void> {
    if (this.sharedRpcActive < SHARED_READ_RPC_MAX_CONCURRENCY) {
      this.sharedRpcActive += 1;
      return Promise.resolve();
    }
    if (this.sharedRpcQueue.length >= SHARED_READ_RPC_MAX_QUEUE) {
      return Promise.reject(new Error("shared_rpc_queue_full"));
    }
    return new Promise((resolve) => this.sharedRpcQueue.push(resolve));
  }

  private releaseSharedRpcSlot(): void {
    const next = this.sharedRpcQueue.shift();
    if (next) next();
    else this.sharedRpcActive = Math.max(0, this.sharedRpcActive - 1);
  }

  private async proxySharedReadRpc(request: Request): Promise<Response> {
    if (!this.env) return Response.json({ error: "RPC coordinator unavailable." }, { status: 503 });
    let input: { functionName?: unknown; body?: unknown };
    try {
      input = await readBoundedJson<typeof input>(request, 4096);
    } catch {
      return Response.json({ error: "Invalid RPC request." }, { status: 400 });
    }
    const functionName = typeof input.functionName === "string" ? input.functionName : "";
    const asService = SHARED_READ_SERVICE_RPC_FUNCTIONS.has(functionName);
    if ((!asService && !SHARED_READ_RPC_FUNCTIONS.has(functionName)) || !input.body || typeof input.body !== "object" || Array.isArray(input.body)) {
      return Response.json({ error: "RPC not allowed." }, { status: 400 });
    }
    let apikey: string;
    let bearer: string;
    if (asService) {
      const serviceKey = this.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!serviceKey) return Response.json({ error: "RPC coordinator unavailable." }, { status: 503 });
      apikey = serviceKey;
      bearer = serviceKey;
    } else {
      const token = getBearerToken(request);
      if (!token || token.length > 4096) return Response.json({ error: "Unauthorized." }, { status: 401 });
      apikey = this.env.SUPABASE_ANON_KEY;
      bearer = token;
    }
    const queuedAt = Date.now();
    try {
      await this.acquireSharedRpcSlot();
    } catch {
      return Response.json({ error: "RPC queue full." }, { status: 503, headers: { "Retry-After": "2" } });
    }
    const startedAt = Date.now();
    try {
      // Prefer GET so `-all` can geo-route to a Read Replica; fall back to POST if GET is
      // refused (some PostgREST/RPC shapes reject GET). These functions are read-only.
      const body = input.body as Record<string, unknown>;
      const headers = { apikey, Authorization: `Bearer ${bearer}` };
      const useGet = shouldUseReplicaGet(functionName);
      const first = buildRpcRequest(this.env.SUPABASE_URL, functionName, body, headers, useGet, FETCH_TIMEOUT.RPC_MS);
      let method = first.init.method ?? (useGet ? 'GET' : 'POST');
      let response = await fetch(first.url, first.init);
      if (useGet && !response.ok && response.status !== 401 && response.status !== 403) {
        await response.body?.cancel().catch(() => {});
        const fallback = buildRpcRequest(this.env.SUPABASE_URL, functionName, body, headers, false, FETCH_TIMEOUT.RPC_MS);
        method = 'POST';
        response = await fetch(fallback.url, fallback.init);
      }
      console.log(JSON.stringify({
        msg: "shared_read_rpc",
        function: functionName,
        method,
        status: response.status,
        queued_ms: startedAt - queuedAt,
        upstream_ms: Date.now() - startedAt,
      }));
      return new Response(response.body, {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
      });
    } catch {
      return Response.json({ error: "RPC upstream timeout." }, { status: 504 });
    } finally {
      this.releaseSharedRpcSlot();
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/shared-read-rpc") {
      return this.proxySharedReadRpc(request);
    }
    if (new URL(request.url).pathname === "/auth-guard") {
      // Sign-in locks and the daily recovery limit (worker/auth/guard.ts), one key per instance,
      // applied one request at a time so two parallel wrong passwords both count.
      let op: AuthGuardOp | null;
      try { op = parseAuthGuardOp(await readBoundedJson<unknown>(request, 1024)); } catch { op = null; }
      if (!op) return Response.json({ error: "Invalid guard request." }, { status: 400 });
      const guardOp = op;
      return this.state.blockConcurrencyWhile(async () => {
        const { state, result } = applyAuthGuard(await this.state.storage.get<AuthGuardState>("auth-guard"), guardOp, Date.now());
        await this.state.storage.put("auth-guard", state);
        return Response.json(result);
      });
    }

    let input: { windowSeconds?: unknown; max?: unknown; cost?: unknown };
    try { input = await readBoundedJson<typeof input>(request, 2048); } catch { return Response.json({ allowed: false }, { status: 400 }); }
    const windowSeconds = Number(input.windowSeconds);
    const max = Number(input.max);
    const cost = Number(input.cost ?? 1);
    if (!Number.isInteger(windowSeconds) || windowSeconds < 1 || !Number.isSafeInteger(max) || max < 1 ||
        !Number.isSafeInteger(cost) || cost < 1 || cost > max) {
      return Response.json({ allowed: false }, { status: 400 });
    }

    return this.state.blockConcurrencyWhile(async () => {
      const now = Date.now();
      const current = await this.state.storage.get<{ resetAt: number; used: number }>("counter");
      const counter = !current || current.resetAt <= now
        ? { resetAt: now + windowSeconds * 1000, used: 0 }
        : current;
      if (counter.used + cost > max) return Response.json({ allowed: false });
      counter.used += cost;
      await this.state.storage.put("counter", counter);
      return Response.json({ allowed: true, retryAfter: Math.ceil((counter.resetAt - now) / 1000) });
    });
  }
}

function contentLengthExceeds(request: Request, limit: number): boolean {
  const raw = request.headers.get("Content-Length");
  if (!raw) return false;
  const length = Number(raw);
  return !Number.isSafeInteger(length) || length < 0 || length > limit;
}

/** Enforces the actual byte ceiling even without a trustworthy Content-Length. */
export async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (contentLengthExceeds(request, maxBytes)) throw new RangeError("Request body too large.");
  if (!request.body) throw new SyntaxError("Missing request body.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new RangeError("Request body too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}

/** Reads JSON with an enforced byte ceiling, including chunked requests. */
async function readBoundedJson<T>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await readBoundedBody(request, maxBytes))) as T;
}

/**
 * A raw media body (an upload part, a poster frame), read through its route's own cap. The
 * Content-Length check each route makes first only sees a DECLARED length; a chunked body
 * declares none, and request.arrayBuffer() would buffer whatever arrived before the size could
 * be judged — enough to exhaust the isolate. An unreadable or missing body counts as empty.
 */
async function readMediaBody(request: Request, maxBytes: number): Promise<Uint8Array | "empty" | "too_large"> {
  try {
    const bytes = await readBoundedBody(request, maxBytes);
    return bytes.byteLength === 0 ? "empty" : bytes;
  } catch (error) {
    return error instanceof RangeError ? "too_large" : "empty";
  }
}

async function allowRateLimit(
  userId: string, kind: string, windowSeconds: number, max: number, env: Env, cost = 1
): Promise<boolean> {
  try {
    const id = env.RATE_LIMITER.idFromName(`${kind}:${userId}`);
    const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limit/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ windowSeconds, max, cost }),
    });
    return response.ok && (await response.json() as { allowed?: boolean }).allowed === true;
  } catch (error) {
    // This gates billable work. Fail closed if the limiter is unavailable.
    console.error("Rate limiter unavailable:", kind, error);
    return false;
  }
}

const allowRequest = (userId: string, env: Env) => allowRateLimit(userId, "ai", 60, RATE_LIMIT_MAX, env);
const allowChatRequest = (userId: string, env: Env) => allowRateLimit(userId, "chat", 3600, CHAT_RATE_LIMIT_MAX, env);
// The client batches ad events (one flush per few seconds of activity, ≤50 events each, and the
// delivery settings cap a reader at 12 ads per session and 40 per day), so a real reader sends a
// few dozen batches an hour at most. 60/hour leaves room for Shorts sessions and bounds a scripted
// caller to one batch a minute — and none of it is billable beyond what ingestion itself allows.
const allowAdsEventsRequest = (userId: string, env: Env) => allowRateLimit(userId, "ads-events", 3600, 60, env);
// Reporting an ad is a deliberate act; the database also caps it at 20 a day per person.
const allowAdReportRequest = (userId: string, env: Env) => allowRateLimit(userId, "ads-report", 3600, 20, env);
// Staff preview of the full inventory (`?adsPreview=1`) — uncached, so bounded per staff member.
const allowAdPreviewRequest = (userId: string, env: Env) => allowRateLimit(userId, "ads-preview", 3600, 120, env);
/** Site conversion pixel (anonymous): soft cap per IP; fail open — conversion is not billable. */
async function allowAdsPixelRequest(ip: string, env: Env): Promise<boolean> {
  try {
    const id = env.RATE_LIMITER.idFromName(`ads-pixel:${ip || "anon"}`);
    const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limit/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ windowSeconds: 3600, max: 120, cost: 1 }),
    });
    if (!response.ok) return true;
    return (await response.json() as { allowed?: boolean }).allowed !== false;
  } catch (error) {
    console.error("Ads pixel rate limiter unavailable:", error);
    return true;
  }
}

/** 1×1 transparent GIF — the only body `/api/public/ads/pixel` ever returns. */
const ADS_PIXEL_GIF = Uint8Array.of(
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0xff, 0xff, 0xff,
  0x00, 0x00, 0x00, 0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
);

function adsPixelGifResponse(): Response {
  return new Response(ADS_PIXEL_GIF, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store",
      "Content-Length": String(ADS_PIXEL_GIF.byteLength),
    },
  });
}

/**
 * Advertiser site conversion pixel. Query: himmih_click (or click) + optional e/event.
 * Always returns the same GIF so the response never reveals whether the token was known.
 */
async function handleAdsPixel(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const token = leftTrim(
    url.searchParams.get("himmih_click") ?? url.searchParams.get("click") ?? "",
    128,
  );
  const eventName = leftTrim(
    (url.searchParams.get("e") ?? url.searchParams.get("event") ?? "conversion").toLowerCase(),
    40,
  );
  if (token.length < 16) return adsPixelGifResponse();

  const ip = request.headers.get("CF-Connecting-IP") ?? "anon";
  if (!(await allowAdsPixelRequest(ip, env))) return adsPixelGifResponse();

  try {
    await adsServiceRpc(env, "ads_record_site_conversion", {
      p_token: token,
      p_event_name: eventName || "conversion",
    });
  } catch (error) {
    console.error("ads pixel:", error instanceof Error ? error.message : "unknown");
  }
  return adsPixelGifResponse();
}

function leftTrim(value: string, max: number): string {
  return value.trim().slice(0, max);
}

// =====================================================================================
// Production hardening — social toggle writes (stamp/repost/save, Shorts and comment likes).
//
// These used to go straight from the browser to Supabase with nothing but RLS between
// a tap and a row. RLS is authorization ("is this your row"), not throttling ("how many
// of these per minute"), so a scripted client could hammer any of them at line speed.
// This section moves the write behind the existing Durable Object RateLimiter and an
// authenticated Worker route, WITHOUT changing the optimistic-UI contract the frontend
// already relies on: same idempotent insert/delete semantics (a repeat of the same
// desired state is success, not an error), same normalized shape either way.
//
// Two independent windows per action — a short burst cap (stops a machine-gunned tap
// sequence) and a per-minute sustained cap (stops a scripted client) — both must pass.
// Numbers are chosen to sit comfortably above real human tapping speed while bounding a
// scripted client to roughly one action per second at most; revisit with real telemetry
// rather than treating these as final.
//
// Fail-OPEN on limiter outage (unlike the AI/chat/checkout limits above, which fail
// closed): these guard reversible, non-financial, low-blast-radius actions. A rare
// Durable Object outage should not stop every like/save/repost on the platform, so a
// limiter failure here is logged and the action is allowed through instead.
//
// Following a person is not a toggle here: it is the Acompanhar RPC (follow_user /
// unfollow_user, rate-limited in the database), one relation for members and specialists
// alike since 2026-10-23 — the page-follow toggle this section used to carry is gone.
// =====================================================================================
const SOCIAL_TOGGLE_LIMITS = {
  stamp: { burst: [20, 10], sustained: [90, 60] },
  repost: { burst: [15, 10], sustained: [60, 60] },
  save: { burst: [20, 10], sustained: [90, 60] },
  shortLike: { burst: [20, 10], sustained: [90, 60] },
  shortSave: { burst: [20, 10], sustained: [90, 60] },
  // A Short's repost: the same pace as a post's (2026-10-24).
  shortRepost: { burst: [15, 10], sustained: [60, 60] },
  commentLike: { burst: [20, 10], sustained: [90, 60] },
  commentDislike: { burst: [20, 10], sustained: [90, 60] },
} as const satisfies Record<string, { burst: readonly [number, number]; sustained: readonly [number, number] }>;

type SocialToggleKind = keyof typeof SOCIAL_TOGGLE_LIMITS;

async function allowSocialAction(
  userId: string, kind: SocialToggleKind, env: Env
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const policy = SOCIAL_TOGGLE_LIMITS[kind];
  for (const [label, [max, windowSeconds]] of [["burst", policy.burst], ["sustained", policy.sustained]] as const) {
    try {
      const id = env.RATE_LIMITER.idFromName(`social:${kind}:${label}:${userId}`);
      const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limit/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ windowSeconds, max, cost: 1 }),
      });
      const result = response.ok
        ? (await response.json() as { allowed?: boolean })
        : { allowed: false };
      if (!result.allowed) return { allowed: false, retryAfterSeconds: windowSeconds };
    } catch (error) {
      console.error("Social rate limiter unavailable, allowing through:", kind, label, error);
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ToggleTableConfig {
  table: string;
  /** Column holding the entity id (post_id / short_id / comment_id). */
  idField: string;
  /** Column holding the acting user's id (author_id / user_id). */
  ownerField: string;
  extraInsertFields?: Record<string, unknown>;
  /** Insert should be refused while the account has a pending compliance demand. */
  gateCompliance?: boolean;
}

const TOGGLE_TABLES: Record<SocialToggleKind, ToggleTableConfig> = {
  stamp: { table: "stamps", idField: "post_id", ownerField: "author_id" },
  repost: { table: "reposts", idField: "post_id", ownerField: "author_id" },
  save: { table: "saved_items", idField: "post_id", ownerField: "user_id", extraInsertFields: { item_type: "post" }, gateCompliance: true },
  // Shorts use a separate likes table and a discriminated column on the shared
  // saved_items table — same abuse profile as the feed-post equivalents above.
  shortLike: { table: "short_likes", idField: "short_id", ownerField: "user_id", gateCompliance: true },
  shortSave: { table: "saved_items", idField: "short_id", ownerField: "user_id", extraInsertFields: { item_type: "short" }, gateCompliance: true },
  // A Short's repost (2026-10-24): its own table, the same rules as a Short's like.
  shortRepost: { table: "short_reposts", idField: "short_id", ownerField: "user_id", gateCompliance: true },
  commentLike: { table: "comment_likes", idField: "comment_id", ownerField: "author_id" },
  commentDislike: { table: "comment_dislikes", idField: "comment_id", ownerField: "author_id" },
};

/**
 * Shared handler for the social toggles. Desired-state semantics (not
 * "toggle from"): the caller says what it wants the end state to be, so a
 * retried or duplicated request converges on the same result instead of
 * flipping the value twice. Author/owner id is always the authenticated
 * caller — never trusted from the request body.
 */
async function handleSocialToggle(request: Request, env: Env, kind: SocialToggleKind, bodyIdField: string): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const entityId = body[bodyIdField];
  const desiredState = body.desiredState;
  if (typeof entityId !== "string" || !UUID_RE.test(entityId) || typeof desiredState !== "boolean") {
    return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
  }

  const { allowed, retryAfterSeconds } = await allowSocialAction(userId, kind, env);
  if (!allowed) {
    return json(
      { error: "Too many requests. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds },
      429,
      { "Retry-After": String(retryAfterSeconds) },
    );
  }

  const cfg = TOGGLE_TABLES[kind];

  if (desiredState && cfg.gateCompliance && (await hasPendingCompliance(token, env))) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE, code: "FORBIDDEN" }, 423);
  }

  if (desiredState && (kind === "repost" || kind === "shortRepost")) {
    const refused = await refuseIfCannotPublish(userId, token, env);
    if (refused) return refused;
  }

  // Display counters + seen/fatigue first (fail-open) so the optimistic UI stays ahead of Postgres.
  // Stamps go through engageRedis (likes counter + seen + low-dwell kill from home inbox).
  if (kind === "stamp") {
    await import("./feed/engage").then(({ engageRedis }) =>
      engageRedis(env, {
        viewerId: userId,
        postId: entityId,
        action: desiredState ? "like" : "unlike",
      }),
    ).catch(() => null);
  } else {
    const counterKind =
      kind === "repost" ? "post_reposts"
      : kind === "shortLike" ? "short_likes"
      : kind === "shortRepost" ? "short_reposts"
      : kind === "commentLike" ? "comment_likes"
      : kind === "commentDislike" ? "comment_dislikes"
      : null;
    if (counterKind) {
      await bumpCounter(env, counterKind, entityId, desiredState ? 1 : -1).catch(() => null);
    }
    // Fatigue / seen counts for feed entities (fail-open) — Redis only; Postgres stays on the toggle path.
    if (kind === "repost" || kind === "shortLike" || kind === "shortRepost") {
      await markSeenWithCounts(env, userId, [entityId]).catch(() => null);
    }
  }

  // Capacity-100k: enqueue via himmih-social-toggles (same pipeline as production).
  // Queue send failure falls back to the synchronous PostgREST path below.
  const queueOn = (env.SOCIAL_TOGGLE_PIPELINE ?? "").trim().toLowerCase() === "on"
    && !!env.SOCIAL_TOGGLE_QUEUE
    && !!env.SUPABASE_SERVICE_ROLE_KEY
    && isSocialToggleKind(kind);

  if (queueOn) {
    const message = buildSocialToggleMessage({
      userId,
      toggle: kind,
      entityId,
      desired: desiredState,
    });
    let enqueued = false;
    try {
      await env.SOCIAL_TOGGLE_QUEUE!.send(message, { contentType: "json" });
      enqueued = true;
    } catch (error) {
      console.error(JSON.stringify({
        msg: "social_toggle_enqueue_failed",
        kind,
        err: String((error as Error)?.message || error).slice(0, 200),
      }));
    }
    if (enqueued) {
      // shortRepost stays on the sync path (not in SOCIAL_TOGGLE_KINDS); queue kinds only.
      if (kind === "shortLike" || kind === "shortSave") {
        await invalidateViewerVector(env, userId).catch(() => undefined);
      }
      return json({ success: true, state: desiredState, queued: true });
    }
  }

  if (desiredState) {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${cfg.table}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: env.SUPABASE_ANON_KEY,
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ [cfg.idField]: entityId, [cfg.ownerField]: userId, ...cfg.extraInsertFields }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
    });
    if (!r.ok) {
      const errBody = (await r.json().catch(() => ({}))) as { code?: string };
      // 23505 (unique_violation): the row already exists — the desired state already
      // holds, which is exactly what was asked for. Idempotent success, not an error.
      if (errBody?.code !== "23505") {
        console.error(`social ${kind} insert failed:`, r.status, errBody);
        const forbidden = r.status === 403 || errBody?.code === "42501";
        return json(
          { error: forbidden ? "You cannot perform this action." : "Could not complete the action.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
          forbidden ? 403 : 502,
        );
      }
    }
  } else {
    const params = new URLSearchParams({ [cfg.idField]: `eq.${entityId}`, [cfg.ownerField]: `eq.${userId}` });
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${cfg.table}?${params.toString()}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY, Prefer: "return=minimal" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
    });
    // A delete matching zero rows (already removed) is still a 2xx from PostgREST —
    // idempotent by construction, nothing special to handle.
    if (!r.ok) {
      console.error(`social ${kind} delete failed:`, r.status, await r.text().catch(() => ""));
      return json({ error: "Could not complete the action.", code: "SERVER_ERROR" }, 502);
    }
  }

  // Like and dislike on a comment are mutually exclusive — clear the other row so the
  // database matches what the sheet shows (and so a refresh does not resurrect the opposite).
  if (desiredState) {
    const opposite =
      kind === "commentLike" ? { table: "comment_dislikes", idField: "comment_id", ownerField: "author_id" }
      : kind === "commentDislike" ? { table: "comment_likes", idField: "comment_id", ownerField: "author_id" }
      : null;
    if (opposite) {
      const params = new URLSearchParams({
        [opposite.idField]: `eq.${entityId}`,
        [opposite.ownerField]: `eq.${userId}`,
      });
      await fetch(`${env.SUPABASE_URL}/rest/v1/${opposite.table}?${params.toString()}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY, Prefer: "return=minimal" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
      }).catch(() => null);
    }
  }

  // The Home aggregator ranks from a cached copy of the viewer's likes, saves and follows
  // (worker/feed/leaves.ts). The toggles this Worker handles itself refresh that copy at once,
  // so a Short liked a second ago is shown liked on the next Home page. A follow is the
  // Acompanhar RPC, which this Worker never sees: it reaches the copy when the entry expires.
  if (kind === "shortLike" || kind === "shortSave" || kind === "shortRepost") {
    await invalidateViewerVector(env, userId).catch(() => undefined);
  }

  return json({ success: true, state: desiredState });
}

const handleSocialStamp = (request: Request, env: Env) => handleSocialToggle(request, env, "stamp", "postId");

/**
 * The reader's country as Cloudflare resolved it from the connecting address — the one targeting
 * signal a browser cannot be trusted to report about itself. `XX` (unknown) and `T1` (Tor) are not
 * countries; both come back as null, which means "unknown": a country-targeted ad is then neither
 * shown by the client nor billed by ingestion.
 */
function cloudflareCountry(request: Request): string | null {
  const country = (request as { cf?: { country?: unknown } }).cf?.country;
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null;
}

function adsBodyError(error: unknown): Response {
  return json(
    { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
    error instanceof RangeError ? 413 : 400,
  );
}

/**
 * HIMMIH Ads delivery events (impression, viewable, click, link click, video complete), reported by
 * the client for whichever placement showed the ad. Never cached — every call is per-viewer and
 * mutates.
 *
 * The route stays thin; the judgement — is the campaign running, is the placement switched on, is
 * the reader inside the targeting, under the caps, past the new-user grace, is there budget left
 * today — is `ads_ingest_events_v2` (supabase/migrations/20261003120000). What the Worker adds is
 * the two inputs the browser cannot be allowed to state: WHO is watching (from the verified token,
 * not a body field) and WHERE they are (Cloudflare's country). That is why the function is called
 * with the service key and is executable by nobody else: a direct call from a browser could
 * otherwise claim any user and any country.
 *
 * The answer says nothing about billing. Telling a client which of its events were counted would
 * hand a click-fraud script exactly the feedback it needs.
 *
 * Named under /api/social/, not /api/ads/: the latter prefix is host-isolated to the Ads
 * Manager backend (worker/ads/api.ts) and returns 404 for everything but the SSO handoff on
 * this (social) surface — see "Host isolation runs before every other route" below.
 */
async function handleAdsEvents(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  if (!(await allowAdsEventsRequest(userId, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED" }, 429);
  }

  let body: { events?: unknown; preview?: unknown };
  try {
    body = await readBoundedJson<{ events?: unknown; preview?: unknown }>(request, 16 * 1024);
  } catch (error) {
    return adsBodyError(error);
  }

  // Event-level validation (shape, type, placement, unit) is the RPC's job — malformed events are
  // dropped there one by one. This only rejects a payload that is wrong as a whole without
  // spending a round trip to Postgres on it.
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > 50) {
    return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
  }

  try {
    const { ok, status, data } = await adsServiceRpc(env, "ads_ingest_events_v2", {
      p_user_id: userId,
      p_viewer_country: cloudflareCountry(request),
      p_events: body.events,
      // Staff preview events are recorded but never billed; the RPC verifies the staff role itself.
      p_preview: body.preview === true,
    });
    if (!ok) {
      console.error("ads_ingest_events_v2 failed:", status, data?.code);
      return json({ error: "Could not record events.", code: "SERVER_ERROR" }, 502);
    }
    return json({ success: true });
  } catch (error) {
    console.error("ads_ingest_events_v2 unavailable:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Could not record events.", code: "SERVER_ERROR" }, 503);
  }
}

/** Kept in step with the `reason` check on `public.ad_unit_reports`. */
const AD_REPORT_REASONS = new Set(["MISLEADING", "SCAM", "INAPPROPRIATE", "ILLEGAL", "IRRELEVANT", "OTHER"]);
const AD_REPORT_DETAILS_MAX = 500;

/**
 * "Report this ad" (the DSA's notice-and-action, art. 16) from any placement. The report lands in
 * `ad_unit_reports`, which only staff can read — the advertiser never learns who reported them.
 * Called with the service key for the same reason as ingestion: the reporter is the verified
 * token's user, never a body field.
 */
async function handleAdReport(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  if (!(await allowAdReportRequest(userId, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED" }, 429);
  }

  let body: { unitId?: unknown; reason?: unknown; details?: unknown };
  try {
    body = await readBoundedJson<{ unitId?: unknown; reason?: unknown; details?: unknown }>(request, 4 * 1024);
  } catch (error) {
    return adsBodyError(error);
  }

  const unitId = typeof body.unitId === "string" && UUID_RE.test(body.unitId) ? body.unitId : null;
  const reason = typeof body.reason === "string" && AD_REPORT_REASONS.has(body.reason) ? body.reason : null;
  const rawDetails = body.details === undefined || body.details === null ? "" : body.details;
  if (!unitId || !reason || typeof rawDetails !== "string") {
    return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
  }
  // Refused rather than cut: the details are the reporter's own statement, and silently dropping
  // the end of it would change what they said.
  if (Array.from(rawDetails).length > AD_REPORT_DETAILS_MAX) {
    return json({ error: "The report details are too long.", code: "DETAILS_TOO_LONG" }, 400);
  }
  const details = normalizeUserText(rawDetails, AD_REPORT_DETAILS_MAX).trim();

  try {
    const { ok, status, data } = await adsServiceRpc(env, "ads_report_unit", {
      p_user_id: userId,
      p_unit_id: unitId,
      p_reason: reason,
      p_details: details || null,
    });
    if (ok) return json({ success: true });
    const code = typeof data?.code === "string" ? data.code : "";
    if (code === "P0002") return json({ error: "This ad is no longer available.", code: "NOT_FOUND" }, 404);
    if (code === "54000") return json({ error: "Too many reports today. Try again tomorrow.", code: "REPORT_LIMIT" }, 429);
    if (code === "22023" || code === "22001") return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
    console.error("ads_report_unit failed:", status, code);
    return json({ error: "Could not send the report.", code: "SERVER_ERROR" }, 502);
  } catch (error) {
    console.error("ads_report_unit unavailable:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Could not send the report.", code: "SERVER_ERROR" }, 503);
  }
}

/**
 * The reader's delivery context: today, only the country Cloudflare resolved for this connection.
 * The ad inventory is one shared, edge-cached copy for every visitor, so nothing per-reader can
 * ride along with it; this is the small private answer the client matches it against. Signed-in
 * only, so it is not an open geolocation service.
 */
async function handleAdContext(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);
  return json({ country: cloudflareCountry(request) }, 200, { "Cache-Control": "private, no-store" });
}

/**
 * Staff preview (`?adsPreview=1`): the inventory with every placement — switched on or not — and
 * the ads still in review, so a surface can be seen working in production before it opens. Never
 * cached anywhere. The staff check is the database's (`ads_inventory_preview` raises 42501 for
 * anyone else), with the user id taken from the verified token.
 */
async function handleAdInventoryPreview(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  if (!(await allowAdPreviewRequest(userId, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED" }, 429);
  }

  try {
    const { ok, status, data } = await adsServiceRpc(env, "ads_inventory_preview", { p_user_id: userId });
    if (ok && isAdInventory(data)) return json(data, 200, { "Cache-Control": "private, no-store" });
    if (data?.code === "42501") return json({ error: "Not allowed.", code: "FORBIDDEN" }, 403);
    console.error("ads_inventory_preview failed:", status, data?.code);
    return json({ error: "Could not load the preview.", code: "SERVER_ERROR" }, 502);
  } catch (error) {
    console.error("ads_inventory_preview unavailable:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Could not load the preview.", code: "SERVER_ERROR" }, 503);
  }
}
const handleSocialRepost = (request: Request, env: Env) => handleSocialToggle(request, env, "repost", "postId");
const handleSocialSave = (request: Request, env: Env) => handleSocialToggle(request, env, "save", "postId");
const handleSocialShortLike = (request: Request, env: Env) => handleSocialToggle(request, env, "shortLike", "shortId");
const handleSocialShortSave = (request: Request, env: Env) => handleSocialToggle(request, env, "shortSave", "shortId");
const handleSocialShortRepost = (request: Request, env: Env) => handleSocialToggle(request, env, "shortRepost", "shortId");
const handleSocialCommentLike = (request: Request, env: Env) => handleSocialToggle(request, env, "commentLike", "commentId");
const handleSocialCommentDislike = (request: Request, env: Env) => handleSocialToggle(request, env, "commentDislike", "commentId");

// =====================================================================================
// Production hardening — comment writes (posts and shorts).
//
// Unlike the toggles above, a comment is HIGH abuse risk: it is public content, not a
// private flag, so a spam/harassment flood here is far more damaging than an extra like.
// The rate limiter therefore fails CLOSED (same choice as the AI/checkout limits, opposite
// of the toggles' fail-open), and the max length mirrors the real product limit already
// enforced by comments_content_length_check in the database.
//
// The client-generated id is preserved end to end (same pattern CommentSection.tsx already
// relied on before this migration): the caller may supply its own `id`, and a retried send
// of that same id lands on the row's unique-violation and is treated as success rather than
// a duplicate — the same idempotency shape the toggles use for insert/delete.
// =====================================================================================
const COMMENT_MAX_LENGTH = 5000; // matches comments_content_length_check on public.comments
const COMMENT_CREATE_BURST_MAX = 8;       // per minute
const COMMENT_CREATE_SUSTAINED_MAX = 50;  // per hour — both within a 5-10/min, 30-60/hour band

/** Fail-closed by construction: reuses allowRateLimit's own fail-closed catch twice. */
async function allowCommentCreate(userId: string, env: Env): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!(await allowRateLimit(userId, "comment-create-burst", 60, COMMENT_CREATE_BURST_MAX, env))) {
    return { allowed: false, retryAfterSeconds: 60 };
  }
  if (!(await allowRateLimit(userId, "comment-create-sustained", 3600, COMMENT_CREATE_SUSTAINED_MAX, env))) {
    return { allowed: false, retryAfterSeconds: 3600 };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

interface CommentCreateConfig {
  table: string;
  contentType: ModerationContentType;
  gateCompliance?: boolean;
  /** Validates the body and returns the DB column+value to set, or null if invalid. */
  resolveTarget: (body: Record<string, unknown>) => { column: string; value: string } | null;
}

// Fire-and-forget by design: called from ctx.waitUntil after the primary write already
// succeeded. A missing binding (e.g. local `wrangler dev`) or a transient Queues error must
// not throw — moderation is a secondary safety net, not part of the comment-creation contract.
// COMMENT_MAX_LENGTH already bounds `content`, so no separate truncation is needed here.
export async function enqueueModeration(
  env: Env,
  userId: string,
  contentType: ModerationContentType,
  targetId: string,
  content: string
): Promise<void> {
  if (!env.MODERACAO || !content.trim()) return;
  try {
    await env.MODERACAO.send({
      version: 1,
      eventId: crypto.randomUUID(),
      targetId,
      userId,
      contentType,
      content,
      createdAt: new Date().toISOString(),
    });
  } catch {
    console.error("moderation_enqueue_failed");
  }
}

function resolvePostOrShortTarget(body: Record<string, unknown>): { column: string; value: string } | null {
  const postId = body.postId;
  const shortId = body.shortId;
  const storyId = body.storyId;
  const postValid = typeof postId === "string" && UUID_RE.test(postId);
  const shortValid = typeof shortId === "string" && UUID_RE.test(shortId);
  const storyValid = typeof storyId === "string" && UUID_RE.test(storyId);
  if (Number(postValid) + Number(shortValid) + Number(storyValid) !== 1) return null; // exactly one target
  if (postValid) return { column: "post_id", value: postId as string };
  if (shortValid) return { column: "short_id", value: shortId as string };
  return { column: "story_id", value: storyId as string };
}

/** Public voice-note URL this member uploaded under /media/audios/{userId}/… */
function isOwnedVoiceNoteMediaUrl(url: string, userId: string): boolean {
  if (typeof url !== "string" || !userId || url.length > 2048) return false;
  const prefix = `/media/audios/${userId}/`;
  if (!url.startsWith(prefix)) return false;
  const rest = url.slice(prefix.length);
  if (!rest || rest.includes("..") || rest.includes("\\") || rest.includes("\0")) return false;
  return /^[A-Za-z0-9._%-]+$/.test(rest.split("/")[0] ?? "");
}

async function handleCommentCreate(request: Request, env: Env, ctx: ExecutionContext, cfg: CommentCreateConfig): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, COMMENT_MAX_LENGTH + 2048 + 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const target = cfg.resolveTarget(body);
  const parentId = body.parentId;
  const parentValid = parentId === null || parentId === undefined || (typeof parentId === "string" && UUID_RE.test(parentId));
  if (!target || !parentValid) {
    return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
  }
  const trimmed = typeof body.content === "string" ? body.content.trim() : "";
  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl.trim() : "";
  const hasText = trimmed.length > 0;
  const hasAudio = mediaUrl.length > 0;
  if (hasAudio && !isOwnedVoiceNoteMediaUrl(mediaUrl, userId)) {
    return json({ error: "Invalid voice note.", code: "INVALID_INPUT" }, 400);
  }
  if ((!hasText && !hasAudio) || trimmed.length > COMMENT_MAX_LENGTH) {
    return json({ error: `Comment must be between 1 and ${COMMENT_MAX_LENGTH} characters, or a voice note.`, code: "INVALID_INPUT" }, 400);
  }
  const commentId = typeof body.id === "string" && UUID_RE.test(body.id) ? body.id : crypto.randomUUID();

  if (await readTrustFlag(env, cacheKeys.userCanComment(userId), "trust_can_comment") === 0) {
    return json({ error: "Comments are restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const trust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, body, tok) => callUserRpc(name, body, tok, env),
  });
  if (trust.unavailable || trust.restrictedComment) {
    return json({ error: "Comments are restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }

  const { allowed, retryAfterSeconds } = await allowCommentCreate(userId, env);
  if (!allowed) {
    return json(
      { error: "Too many comments. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds },
      429,
      { "Retry-After": String(retryAfterSeconds) },
    );
  }

  const level = trust.level;
  if (!Number.isFinite(level) || level <= 0) {
    if (/(https?:\/\/|www\.)/i.test(trimmed)) {
      return json({ error: "New accounts cannot post links.", code: "TRUST_L0_LINK" }, 403);
    }
  }

  if (cfg.gateCompliance && (await hasPendingCompliance(token, env))) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE, code: "FORBIDDEN" }, 423);
  }

  const insertRow: Record<string, unknown> = {
    id: commentId,
    [target.column]: target.value,
    author_id: userId,
    parent_id: typeof parentId === "string" ? parentId : null,
    content: trimmed,
  };
  if (hasAudio) insertRow.media_url = mediaUrl;

  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${cfg.table}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
      Prefer: "return=representation",
    },
    body: JSON.stringify(insertRow),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });

  if (!r.ok) {
    const errBody = (await r.json().catch(() => ({}))) as { code?: string };
    if (errBody?.code === "23505") {
      // Retried send of the same client-generated id — the comment already exists.
      return json({ success: true, id: commentId, created_at: new Date().toISOString() });
    }
    console.error(`${cfg.table} insert failed:`, r.status, errBody);
    const forbidden = r.status === 403 || errBody?.code === "42501";
    return json(
      { error: forbidden ? "You cannot comment here." : "Could not post the comment.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
      forbidden ? 403 : 502,
    );
  }

  const rows = (await r.json().catch(() => [])) as Array<{ id: string; created_at: string }>;
  const row = rows[0];
  const finalId = row?.id ?? commentId;
  // Enqueue only after the write is confirmed durable, and never let a moderation-queue
  // hiccup affect the response the commenter sees.
  ctx.waitUntil(enqueueModeration(env, userId, cfg.contentType, finalId, trimmed));
  // Same rule: only after the insert is confirmed durable (cache.ts's contract), so a
  // failed insert can never invalidate a cache entry that still correctly reflects the
  // database. Fire-and-forget — a missed invalidation just means the next reader waits out
  // TTL.STORY_COMMENTS instead of seeing the new comment immediately.
  if (target.column === "story_id") {
    ctx.waitUntil(invalidateStoryComments(env, target.value));
  }
  return json({ success: true, id: finalId, created_at: row?.created_at ?? new Date().toISOString() });
}

const handleComment = (request: Request, env: Env, ctx: ExecutionContext) =>
  handleCommentCreate(request, env, ctx, { table: "comments", contentType: "comment", gateCompliance: true, resolveTarget: resolvePostOrShortTarget });

/**
 * Creates a feed post that is a voice note — same upload path as group chat
 * (`/media/audios/{userId}/…`, 2 MB / 120 s). No new browser Postgres write.
 */
async function handleAudioPostCreate(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 4096);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const audioUrl = typeof body.audioUrl === "string" ? body.audioUrl.trim() : "";
  // Audio posts are the recording only — no caption / content field (owner 2026-12-14).
  if (typeof body.content === "string" && body.content.trim().length > 0) {
    return json({ error: "Audio posts cannot include a caption.", code: "INVALID_INPUT" }, 400);
  }
  if (!isOwnedVoiceNoteMediaUrl(audioUrl, userId)) {
    return json({ error: "Invalid voice note.", code: "INVALID_INPUT" }, 400);
  }

  if (!(await allowRateLimit(userId, "audio-post-burst", 60, 6, env))) {
    return json({ error: "Too many audio posts. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds: 60 }, 429, { "Retry-After": "60" });
  }
  if (await hasPendingCompliance(token, env)) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE, code: "FORBIDDEN" }, 423);
  }
  if (await readTrustFlag(env, cacheKeys.userCanPost(userId), "trust_can_post") === 0) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const audioTrust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (audioTrust.unavailable || audioTrust.restrictedPost) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  if (audioTrust.level < 1) {
    return json({ error: "New accounts cannot publish yet.", code: "TRUST_L0_PUBLISH" }, 403);
  }

  const postId = typeof body.id === "string" && UUID_RE.test(body.id) ? body.id : crypto.randomUUID();
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/posts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      id: postId,
      author_id: userId,
      content: null,
      audio_url: audioUrl,
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });

  if (!r.ok) {
    const errBody = (await r.json().catch(() => ({}))) as { code?: string };
    if (errBody?.code === "23505") {
      return json({ success: true, id: postId, created_at: new Date().toISOString() });
    }
    console.error("audio post insert failed:", r.status, errBody);
    const forbidden = r.status === 403 || errBody?.code === "42501";
    return json(
      { error: forbidden ? "You cannot publish here." : "Could not publish the audio post.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
      forbidden ? 403 : 502,
    );
  }

  const rows = (await r.json().catch(() => [])) as Array<{ id: string; created_at: string }>;
  const row = rows[0];
  const finalId = row?.id ?? postId;
  // Posts enter the existing moderation queue via their insert/status path — no comment ModerationJob here.
  return json({ success: true, id: finalId, created_at: row?.created_at ?? new Date().toISOString() });
}

/**
 * Deletes a comment the caller owns. No rate limit: deleting your own content is
 * inherently bounded by how much of it you could have created, which the burst/
 * sustained caps above already limit.
 */
async function handleCommentDelete(request: Request, env: Env, ctx: ExecutionContext, table: string): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 512);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }
  const commentId = body.commentId;
  if (typeof commentId !== "string" || !UUID_RE.test(commentId)) {
    return json({ error: "Invalid commentId.", code: "INVALID_INPUT" }, 400);
  }

  const params = new URLSearchParams({ id: `eq.${commentId}`, author_id: `eq.${userId}` });
  // `return=representation` only matters for the "comments" table, so a story comment's
  // deletion can be told apart from a post/short one and invalidate the right cache entry.
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY, Prefer: "return=representation" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });
  if (!r.ok) {
    console.error(`${table} delete failed:`, r.status, await r.text().catch(() => ""));
    return json({ error: "Could not delete the comment.", code: "SERVER_ERROR" }, 502);
  }
  const rows = (await r.json().catch(() => [])) as Array<{ story_id?: string | null }>;
  const storyId = rows[0]?.story_id;
  if (typeof storyId === "string") {
    ctx.waitUntil(invalidateStoryComments(env, storyId));
  }
  return json({ success: true });
}

const handleCommentDeleteRoute = (request: Request, env: Env, ctx: ExecutionContext) =>
  handleCommentDelete(request, env, ctx, "comments");

// =====================================================================================
// Production hardening — direct message writes.
//
// Same treatment as comments (HIGH abuse risk — a flood here lands directly in another
// user's inbox, not just a public thread), but with the higher throughput a private
// 1:1 conversation actually needs: sustained is per-minute, not per-hour. Rate limiting
// fails CLOSED, matching comments and the AI/checkout limits — the opposite of the
// social toggles above, which fail open on purpose because they guard reversible,
// low-blast-radius actions.
//
// Two backing tables, same as the frontend already knows (see messagePayload.ts):
// direct_messages (ordinary user-to-user, compliance-gated) and admin_user_messages
// (support conversations — RLS lets ANY authenticated user send one, not just admins,
// since this is also how a user reaches support; no compliance gate on that one either,
// matching the live RLS exactly). Both carry a real FK from receiver_id to auth.users,
// so a bogus receiver is rejected by the database itself (23503) rather than needing a
// separate membership check invented here.
//
// The client-generated message id is preserved end to end: MessagesPage already treats
// its own optimistic bubble's id as the row's real primary key (for realtime-echo dedup
// AND for safe retry), and this endpoint keeps that contract — a retried send of the
// same id lands on 23505 and is idempotent success, never a duplicate message.
//
// Images are never proxied through this endpoint: the frontend uploads to R2 first
// (uploadToR2('chat_images', ...)) and only the resulting URL string reaches here as
// `imageUrl` — this endpoint just caps its length, it does not touch bytes.
// =====================================================================================
const MESSAGE_MAX_LENGTH = 5000;      // no DB constraint exists today; same conservative default as comments
const MESSAGE_IMAGE_URL_MAX_LENGTH = 2048;

async function handleExternalVideoCheck(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;
  if (!(await allowRateLimit(userId, "external-video-check", 60, 20, env))) {
    return json({ error: "Too many requests.", code: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 2048);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const videoId = normalizeExternalVideoId(body.videoId);
  const title = typeof body.title === "string" ? body.title : "";
  const content = typeof body.content === "string" ? body.content : "";
  if (!videoId) return json({ error: "Invalid video id.", code: "EXTERNAL_VIDEO_ID" }, 400);
  if (externalVideoClaim(title) || externalVideoClaim(content)) {
    return json({ error: "A video post cannot promise a guaranteed visa or job.", code: "EXTERNAL_VIDEO_CLAIM" }, 422);
  }

  const meta = await fetchExternalVideoTitle(videoId);
  if (!meta.ok) {
    return json({ error: "That video is missing or private.", code: "EXTERNAL_VIDEO_MISSING" }, 422);
  }
  if (externalVideoClaim(meta.title)) {
    return json({ error: "A video post cannot promise a guaranteed visa or job.", code: "EXTERNAL_VIDEO_CLAIM" }, 422);
  }
  if (!env.AI_REVIEW_SIGNING_KEY || env.AI_REVIEW_SIGNING_KEY.length < 32) {
    return json({ error: "That video could not be confirmed.", code: "EXTERNAL_VIDEO_UNCONFIRMED" }, 503);
  }
  const issuedAtMs = Date.now();
  const signature = await signExternalVideoCheck(env.AI_REVIEW_SIGNING_KEY, { userId, videoId, issuedAtMs });
  const recorded = await callUserRpc(
    "trust_record_external_video_check",
    { p_video_id: videoId, p_issued_at_ms: issuedAtMs, p_signature: signature },
    token,
    env,
  );
  if (!recorded.ok) {
    return json({ error: "That video could not be confirmed.", code: "EXTERNAL_VIDEO_UNCONFIRMED" }, 503);
  }
  return json({ ok: true, title: meta.title });
}

/**
 * Trust-aware DM gates (Phase 1). Caps match enforce_dm_trust_rate_limit() in
 * 20261215190000_trust_levels_and_dm_caps.sql. Missing snapshot → L0 (fail closed).
 */
async function allowMessageCreate(
  userId: string,
  token: string,
  env: Env,
): Promise<{ allowed: boolean; retryAfterSeconds: number; code?: string; level: TrustLevel }> {
  if (await readTrustFlag(env, cacheKeys.userCanDm(userId), "trust_can_dm") === 0) {
    const snap = await trustGateSnapshotCached(env, {
      userId,
      token,
      call: (name, body, tok) => callUserRpc(name, body, tok, env),
    });
    return { allowed: false, retryAfterSeconds: 0, code: "TRUST_RESTRICTED", level: snap.level };
  }
  const { level, restrictedDm } = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, body, tok) => callUserRpc(name, body, tok, env),
  });
  if (restrictedDm) {
    return { allowed: false, retryAfterSeconds: 0, code: "TRUST_RESTRICTED", level };
  }
  const caps = trustDmCaps(level);
  if (dmSentOverCap(await dmSentCount(env, userId, level), level)) {
    return { allowed: false, retryAfterSeconds: caps.windowSeconds, code: "TRUST_DM_CAP", level };
  }
  if (!(await allowRateLimit(userId, "message-create-burst", caps.burstWindowSeconds, caps.burstMax, env))) {
    return { allowed: false, retryAfterSeconds: caps.burstWindowSeconds, code: "RATE_LIMITED", level };
  }
  if (!(await allowRateLimit(userId, `message-create-trust-${caps.windowSeconds}`, caps.windowSeconds, caps.max, env))) {
    return { allowed: false, retryAfterSeconds: caps.windowSeconds, code: "TRUST_DM_CAP", level };
  }
  return { allowed: true, retryAfterSeconds: 0, level };
}

interface MessageTableConfig {
  table: "direct_messages" | "admin_user_messages";
  textField: "content" | "message";
  supportsImage: boolean;
  supportsReply: boolean;
  supportsBusiness: boolean;
  supportsAccommodation: boolean;
  supportsStoryReply: boolean;
  gateCompliance?: boolean;
}

const MESSAGE_TABLES: Record<"direct" | "admin", MessageTableConfig> = {
  direct: { table: "direct_messages", textField: "content", supportsImage: false, supportsReply: false, supportsBusiness: true, supportsAccommodation: true, supportsStoryReply: true, gateCompliance: true },
  admin: { table: "admin_user_messages", textField: "message", supportsImage: true, supportsReply: true, supportsBusiness: false, supportsAccommodation: false, supportsStoryReply: false },
};

const STORY_PREVIEW_URL_MAX_LENGTH = 2048;

// --- The chat hub's side of a send ----------------------------------------------------------
//
// A message is announced to the hub only AFTER the database accepted it and after the HTTP
// response (ctx.waitUntil): the insert asks PostgREST for the row back (return=representation —
// the sender can always read their own row under every SELECT policy), takes the sequence the
// trigger assigned (migration 20261007200000), and publishes a frame built from THAT row, never
// from the client's body. A retried send that meets 23505 reads the existing row back and
// publishes it too: the first attempt may have died after commit without announcing it, and the
// shards dedupe by message id. Nothing about validation, limits, compliance or RLS changes.
function chatHubDeps(env: Env): ChatHubDeps {
  return {
    getBearerToken,
    getUserId: (token) => getUserId(token, env),
    readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
    json,
    allowRateLimit: (userId, bucket, windowSeconds, max) => allowRateLimit(userId, bucket, windowSeconds, max, env),
    isStaff: (token) => isChatStaff(token, env),
  };
}

/**
 * The existing, reviewed helpers handed to video mentoring (worker/mentoring/api.ts). The routes
 * decide nothing about authorization themselves — that is the database's answer, as the caller —
 * and spend nothing before the same compliance veto and Durable Object limiter every other
 * spending route goes through; the on-demand mint, which costs provider calls and a seat that is
 * billed by the minute, also confirms the account with Auth first (getUserIdFresh), like every
 * other route that spends. Recording a join happens after the response (ctx.waitUntil).
 */
function mentoringDeps(env: Env, ctx: ExecutionContext): MentoringDeps {
  return {
    getBearerToken,
    getUserId: (token) => getUserId(token, env),
    getUserIdFresh: (token) => getUserIdFresh(token, env),
    readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
    json,
    allowRateLimit: (subject, bucket, windowSeconds, max, cost) => allowRateLimit(subject, bucket, windowSeconds, max, env, cost),
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
    hasPendingCompliance: (token) => hasPendingCompliance(token, env),
    complianceMessage: COMPLIANCE_LOCK_MESSAGE,
    waitUntil: (promise) => ctx.waitUntil(promise),
  };
}

/**
 * The booking-times route (worker/bookings/api.ts): the session check and the Durable Object
 * limiter every route has, the platform's cache tier, and the one service-role read it may make —
 * booking_slots_shared through the shared-read semaphore. Nothing per viewer reaches Postgres.
 */
function bookingSlotsDeps(env: Env): BookingSlotsDeps {
  return {
    getBearerToken,
    getUserId: (token) => getUserId(token, env),
    json,
    allowRateLimit: (userId, bucket, windowSeconds, max, cost) => allowRateLimit(userId, bucket, windowSeconds, max, env, cost),
    cache: env,
    callSharedServiceRpc: (functionName, body) => callSharedServiceRpc(env, functionName, body),
  };
}

/** Staff for the chat hub: platform admin or the `messages` permission, as the caller. */
async function isChatStaff(token: string, env: Env): Promise<boolean> {
  const admin = await callUserRpc("is_admin", {}, token, env).catch(() => null);
  if (admin?.ok && admin.data === true) return true;
  const worker = await callUserRpc("worker_has_permission", { p_permission: "messages" }, token, env).catch(() => null);
  return Boolean(worker?.ok && worker.data === true);
}

/** The inserted row's frame to the hub, after the response. Never throws into the route. */
async function announceChatRow(env: Env, token: string, table: ChatTable, row: Record<string, unknown>, groupId: string | null): Promise<void> {
  try {
    const anonymous = table === "messages" && row.is_anonymous === true;
    const senderId = typeof row.sender_id === "string" ? row.sender_id : null;
    const senderName = table === "messages" && !anonymous && senderId ? await senderDisplayName(env, token, senderId) : null;
    const event = chatEventFromRow(table, row, { senderName, groupId });
    if (!event) {
      console.log(JSON.stringify({ msg: "chat_hub_no_sequence", table }));
      return;
    }
    const outcome = await publishChatEvent(env, event);
    console.log(JSON.stringify({ msg: "chat_hub_publish", table, ...outcome }));
  } catch (error) {
    console.error(JSON.stringify({ msg: "chat_hub_publish_failed", table, reason: (error as Error)?.name ?? "unknown" }));
  }
}

/**
 * The receiver's cached session pulse goes once a send has committed (worker/events/pulseEvents.ts
 * invalidatePulseAfterSend): the database does not announce message inserts, so this is what lights
 * the receiver's badge. After the response, never on its path; only while the pulse edge is on.
 *
 * Precomputed unread number: enqueue +1 on himmih-unread-counters (Redis/KV). The pulse then READs
 * that counter — it never COUNT(*)s messages for the badge.
 */
function dropReceiverPulse(env: Env, ctx: ExecutionContext, table: "direct_messages" | "admin_user_messages", receiverId: string): void {
  if (sessionPulseEdgeOn(env)) {
    ctx.waitUntil(
      invalidatePulseAfterSend(env, table, receiverId, { now: Date.now, sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)) })
        .then((outcome) => {
          if (outcome && outcome.failed > 0) console.log(JSON.stringify({ msg: "session_pulse_send_drop_failed", table }));
        })
        .catch(() => undefined),
    );
  }
  if (unreadCounterPipelineOn(env) && env.UNREAD_COUNTER_QUEUE) {
    const message = buildUnreadBumpMessage({ userId: receiverId, channel: "messages", delta: 1 });
    ctx.waitUntil(
      env.UNREAD_COUNTER_QUEUE.send(message, { contentType: "json" }).catch((error) => {
        console.error(JSON.stringify({
          msg: "unread_counter_enqueue_failed",
          channel: "messages",
          err: String((error as Error)?.message || error).slice(0, 200),
        }));
      }),
    );
  }
}

/** The row an insert returned (return=representation), or null. */
async function insertedRow(response: Response): Promise<Record<string, unknown> | null> {
  const body = await response.json().catch(() => null) as unknown;
  const row = Array.isArray(body) ? body[0] : body;
  return row && typeof row === "object" ? (row as Record<string, unknown>) : null;
}

/** The existing row of a retried send (23505), read as the user — the sender always sees it. */
async function existingRow(table: ChatTable, id: string, token: string, env: Env): Promise<Record<string, unknown> | null> {
  const result = await callUserSelect(`${table}?id=eq.${id}&select=*&limit=1`, token, env).catch(() => null);
  const row = Array.isArray(result?.data) ? result!.data[0] : null;
  return row && typeof row === "object" ? (row as Record<string, unknown>) : null;
}

async function handleMessageCreate(request: Request, env: Env, kind: "direct" | "admin", ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, MESSAGE_MAX_LENGTH + MESSAGE_IMAGE_URL_MAX_LENGTH + 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const cfg = MESSAGE_TABLES[kind];
  const receiverId = body.receiverId;
  const text = typeof body.text === "string" ? body.text : "";
  const imageUrl = cfg.supportsImage && typeof body.imageUrl === "string" ? body.imageUrl : undefined;
  const replyToId = cfg.supportsReply && typeof body.replyToId === "string" ? body.replyToId : undefined;
  const businessId = cfg.supportsBusiness && typeof body.businessId === "string" ? body.businessId : undefined;
  const accommodationId = cfg.supportsAccommodation && typeof body.accommodationId === "string" ? body.accommodationId : undefined;
  const storyId = cfg.supportsStoryReply && typeof body.storyId === "string" ? body.storyId : undefined;
  // A denormalized copy of the story's media_url, not a live join — see the migration
  // that added this column. Display-only, so it gets the same light validation as
  // imageUrl above (length cap), not a check that it resolves to a real story.
  const storyPreviewUrl = cfg.supportsStoryReply && typeof body.storyPreviewUrl === "string" ? body.storyPreviewUrl : undefined;

  if (typeof receiverId !== "string" || !UUID_RE.test(receiverId)) {
    return json({ error: "Invalid receiverId.", code: "INVALID_INPUT" }, 400);
  }
  // A message needs text or an image — an empty bubble with neither is not a real send.
  if ((!text.trim() && !imageUrl) || text.length > MESSAGE_MAX_LENGTH) {
    return json({ error: `Message must be non-empty and at most ${MESSAGE_MAX_LENGTH} characters.`, code: "INVALID_INPUT" }, 400);
  }
  if (imageUrl !== undefined && imageUrl.length > MESSAGE_IMAGE_URL_MAX_LENGTH) {
    return json({ error: "Invalid imageUrl.", code: "INVALID_INPUT" }, 400);
  }
  if (replyToId !== undefined && !UUID_RE.test(replyToId)) {
    return json({ error: "Invalid replyToId.", code: "INVALID_INPUT" }, 400);
  }
  if (businessId !== undefined && !UUID_RE.test(businessId)) {
    return json({ error: "Invalid businessId.", code: "INVALID_INPUT" }, 400);
  }
  if (accommodationId !== undefined && !UUID_RE.test(accommodationId)) {
    return json({ error: "Invalid accommodationId.", code: "INVALID_INPUT" }, 400);
  }
  if (storyId !== undefined && !UUID_RE.test(storyId)) {
    return json({ error: "Invalid storyId.", code: "INVALID_INPUT" }, 400);
  }
  if (storyPreviewUrl !== undefined && storyPreviewUrl.length > STORY_PREVIEW_URL_MAX_LENGTH) {
    return json({ error: "Invalid storyPreviewUrl.", code: "INVALID_INPUT" }, 400);
  }
  const messageId = typeof body.id === "string" && UUID_RE.test(body.id) ? body.id : crypto.randomUUID();

  const gate = await allowMessageCreate(userId, token, env);
  if (!gate.allowed) {
    if (gate.code === "TRUST_RESTRICTED") {
      return json(
        { error: "Messaging is restricted on this account.", code: "TRUST_RESTRICTED" },
        403,
      );
    }
    const retryAfterSeconds = gate.retryAfterSeconds || 60;
    return json(
      {
        error: gate.code === "TRUST_DM_CAP"
          ? "Message limit reached for your account level."
          : "Too many messages. Please slow down.",
        code: gate.code || "RATE_LIMITED",
        retryAfterSeconds,
      },
      429,
      { "Retry-After": String(retryAfterSeconds) },
    );
  }

  if (cfg.gateCompliance && (await hasPendingCompliance(token, env))) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE, code: "FORBIDDEN" }, 423);
  }

  if (kind === "direct" && gate.level < 1 && /https?:\/\/|www\.|(?:^|[^a-z0-9])(?:wa\.me|t\.me)\//i.test(text)) {
    return json({ error: "New accounts cannot send links.", code: "TRUST_L0_DM_LINK" }, 403);
  }

  if (kind === "direct") {
    const dating = await callUserRpc("dating_dm_open", { p_receiver: receiverId }, token, env).catch(() => null);
    // Missing function (migration not applied yet) must not take messaging down.
    if (dating?.ok && dating.data === false) {
      return json({ error: "Messaging opens after a mutual match.", code: "DATING_MATCH_REQUIRED" }, 403);
    }
  }

  const payload: Record<string, unknown> = {
    id: messageId,
    sender_id: userId,
    receiver_id: receiverId,
    [cfg.textField]: text,
  };
  if (imageUrl !== undefined) payload.image_url = imageUrl;
  if (replyToId !== undefined) payload.reply_to_id = replyToId;
  if (businessId !== undefined) payload.business_id = businessId;
  if (accommodationId !== undefined) payload.accommodation_id = accommodationId;
  if (storyId !== undefined) payload.story_id = storyId;
  if (storyPreviewUrl !== undefined) payload.story_preview_url = storyPreviewUrl;

  const hub = chatHubMode(env) !== "off";
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${cfg.table}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
      // The row back, so the trigger-assigned sequence can be returned and announced.
      Prefer: hub ? "return=representation" : "return=minimal",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });

  if (!r.ok) {
    const errBody = (await r.json().catch(() => ({}))) as { code?: string };
    if (errBody?.code === "23505") {
      // Retried send of the same client-generated id — the message already exists. The first
      // attempt may have died after commit without announcing it: announce it now (deduped).
      dropReceiverPulse(env, ctx, cfg.table, receiverId);
      if (hub) {
        const row = await existingRow(cfg.table as ChatTable, messageId, token, env);
        if (row) ctx.waitUntil(announceChatRow(env, token, cfg.table as ChatTable, row, null));
        return json({ success: true, id: messageId, sequence: typeof row?.sequence === "number" ? row.sequence : null });
      }
      return json({ success: true, id: messageId });
    }
    if (errBody?.code === "23503") {
      // story_id's FK can legitimately go stale — the reply's own story can expire and be
      // hard-deleted by delete_expired_turism_post() in the moments between opening the
      // reply box and hitting send. Distinguish it from a bad receiverId so the toast
      // does not blame the wrong thing.
      const detail = typeof (errBody as { details?: unknown }).details === "string" ? (errBody as { details: string }).details : "";
      if (detail.includes("story_id")) {
        return json({ error: "That story is no longer available.", code: "INVALID_INPUT" }, 400);
      }
      return json({ error: "That recipient does not exist.", code: "INVALID_INPUT" }, 400);
    }
    console.error(`${cfg.table} insert failed:`, r.status, errBody);
    const hint = typeof (errBody as { hint?: unknown }).hint === "string" ? (errBody as { hint: string }).hint : "";
    if (hint === "trust_dm_link" || (typeof (errBody as { message?: unknown }).message === "string" && String((errBody as { message: string }).message).includes("trust_dm_link"))) {
      return json({ error: "Wait for a reply before sending another link.", code: "TRUST_DM_LINK" }, 403);
    }
    if (hint === "trust_l0_dm_link" || (typeof (errBody as { message?: unknown }).message === "string" && String((errBody as { message: string }).message).includes("trust_l0_dm_link"))) {
      return json({ error: "New accounts cannot send links.", code: "TRUST_L0_DM_LINK" }, 403);
    }
    const forbidden = r.status === 403 || errBody?.code === "42501";
    return json(
      { error: forbidden ? "You cannot message this recipient." : "Could not send the message.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
      forbidden ? 403 : 502,
    );
  }

  dropReceiverPulse(env, ctx, cfg.table, receiverId);
  // Same level the gate already read. A second snapshot on the response path is wasted work.
  ctx.waitUntil(recordDmSent(env, userId, gate.level));
  if (hub) {
    const row = await insertedRow(r);
    if (row) ctx.waitUntil(announceChatRow(env, token, cfg.table as ChatTable, row, null));
    return json({ success: true, id: messageId, sequence: typeof row?.sequence === "number" ? row.sequence : null });
  }
  await r.body?.cancel().catch(() => undefined);
  return json({ success: true, id: messageId });
}

const handleDirectMessage = (request: Request, env: Env, ctx: ExecutionContext) => handleMessageCreate(request, env, "direct", ctx);
const handleAdminMessage = (request: Request, env: Env, ctx: ExecutionContext) => handleMessageCreate(request, env, "admin", ctx);

// =====================================================================================
// Direct-message reactions — same six emoji + one-per-person as group
// message_reactions. Toggle semantics: tap again to remove; a different emoji
// replaces the viewer's prior reaction. Mutations go through the Worker so the
// browser does not gain a new supabase.from call (no-direct-database).
// =====================================================================================
const DM_REACTION_EMOJIS = new Set(["👍", "❤️", "😂", "🔥", "😮", "🙏"]);
const DM_REACTION_BURST_MAX = 20;
const DM_REACTION_SUSTAINED_MAX = 90;

async function handleDirectMessageReact(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  if (!(await allowRateLimit(userId, "dm-react-burst", 10, DM_REACTION_BURST_MAX, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds: 10 }, 429, { "Retry-After": "10" });
  }
  if (!(await allowRateLimit(userId, "dm-react-sustained", 60, DM_REACTION_SUSTAINED_MAX, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds: 60 }, 429, { "Retry-After": "60" });
  }

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const messageId = body.messageId;
  const emoji = body.emoji;
  if (typeof messageId !== "string" || !UUID_RE.test(messageId) || typeof emoji !== "string" || !DM_REACTION_EMOJIS.has(emoji)) {
    return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
  }

  if (await readTrustFlag(env, cacheKeys.userCanDm(userId), "trust_can_dm") === 0) {
    return json({ error: "Messaging is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const reactTrust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (reactTrust.unavailable || reactTrust.restrictedDm) {
    return json({ error: "Messaging is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }

  const listParams = new URLSearchParams({
    select: "emoji,created_at",
    message_id: `eq.${messageId}`,
    user_id: `eq.${userId}`,
    order: "created_at.asc",
  });
  const listRes = await fetch(`${env.SUPABASE_URL}/rest/v1/direct_message_reactions?${listParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });
  if (!listRes.ok) {
    const status = listRes.status;
    await listRes.body?.cancel().catch(() => undefined);
    // Missing relation (migration not applied) or RLS denial.
    if (status === 404 || status === 403) {
      return json({ error: "Reactions are unavailable.", code: "UNAVAILABLE" }, 404);
    }
    return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
  }
  const mine = (await listRes.json().catch(() => [])) as { emoji?: string; created_at?: string }[];
  if (!Array.isArray(mine)) {
    return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
  }

  const already = mine.some((row) => row.emoji === emoji);
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    apikey: env.SUPABASE_ANON_KEY,
    Prefer: "return=minimal",
  };

  const deleteOne = async (target: string) => {
    const params = new URLSearchParams({
      message_id: `eq.${messageId}`,
      user_id: `eq.${userId}`,
      emoji: `eq.${target}`,
    });
    return fetch(`${env.SUPABASE_URL}/rest/v1/direct_message_reactions?${params.toString()}`, {
      method: "DELETE",
      headers: authHeaders,
      signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
    });
  };

  if (already) {
    const del = await deleteOne(emoji);
    if (!del.ok) {
      console.error("dm react delete failed:", del.status, await del.text().catch(() => ""));
      return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
    }
    return json({ success: true, state: false });
  }

  /* One emoji per person: drop every prior reaction before inserting the new one. */
  for (const row of mine) {
    if (typeof row.emoji !== "string") continue;
    const drop = await deleteOne(row.emoji);
    if (!drop.ok) {
      console.error("dm react replace drop failed:", drop.status, await drop.text().catch(() => ""));
      return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
    }
  }

  const insert = await fetch(`${env.SUPABASE_URL}/rest/v1/direct_message_reactions`, {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message_id: messageId, user_id: userId, emoji }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });
  if (!insert.ok) {
    const errBody = (await insert.json().catch(() => ({}))) as { code?: string; message?: string };
    if (errBody?.code === "23505") {
      return json({ success: true, state: true });
    }
    // Relation missing (PGRST205 / 42P01) until the migration is applied.
    if (insert.status === 404 || errBody?.code === "42P01" || errBody?.code === "PGRST205") {
      return json({ error: "Reactions are unavailable.", code: "UNAVAILABLE" }, 404);
    }
    const forbidden = insert.status === 403 || errBody?.code === "42501";
    console.error("dm react insert failed:", insert.status, errBody);
    return json(
      { error: forbidden ? "You cannot react to this message." : "Could not update the reaction.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
      forbidden ? 403 : 502,
    );
  }
  return json({ success: true, state: true });
}

// =====================================================================================
// Group-message reactions — same six emoji + one-per-person as direct-message
// reactions. Toggle semantics: tap again to remove; a different emoji replaces
// the viewer's prior reaction. Mutations go through the Worker so a restricted
// comment account cannot write, and the browser drops its direct table calls.
// =====================================================================================
const GROUP_REACTION_BURST_MAX = 20;
const GROUP_REACTION_SUSTAINED_MAX = 90;

async function handleGroupMessageReact(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  if (!(await allowRateLimit(userId, "group-react-burst", 10, GROUP_REACTION_BURST_MAX, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds: 10 }, 429, { "Retry-After": "10" });
  }
  if (!(await allowRateLimit(userId, "group-react-sustained", 60, GROUP_REACTION_SUSTAINED_MAX, env))) {
    return json({ error: "Too many requests. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds: 60 }, 429, { "Retry-After": "60" });
  }

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const messageId = body.messageId;
  const emoji = body.emoji;
  if (typeof messageId !== "string" || !UUID_RE.test(messageId) || typeof emoji !== "string" || !DM_REACTION_EMOJIS.has(emoji)) {
    return json({ error: "Invalid request.", code: "INVALID_INPUT" }, 400);
  }

  const refused = await refuseIfCannotComment(userId, token, env);
  if (refused) return refused;

  const listParams = new URLSearchParams({
    select: "emoji,created_at",
    message_id: `eq.${messageId}`,
    user_id: `eq.${userId}`,
    order: "created_at.asc",
  });
  const listRes = await fetch(`${env.SUPABASE_URL}/rest/v1/message_reactions?${listParams.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });
  if (!listRes.ok) {
    const status = listRes.status;
    await listRes.body?.cancel().catch(() => undefined);
    if (status === 404 || status === 403) {
      return json({ error: "Reactions are unavailable.", code: "UNAVAILABLE" }, 404);
    }
    return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
  }
  const mine = (await listRes.json().catch(() => [])) as { emoji?: string; created_at?: string }[];
  if (!Array.isArray(mine)) {
    return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
  }

  const already = mine.some((row) => row.emoji === emoji);
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    apikey: env.SUPABASE_ANON_KEY,
    Prefer: "return=minimal",
  };

  const deleteOne = async (target: string) => {
    const params = new URLSearchParams({
      message_id: `eq.${messageId}`,
      user_id: `eq.${userId}`,
      emoji: `eq.${target}`,
    });
    return fetch(`${env.SUPABASE_URL}/rest/v1/message_reactions?${params.toString()}`, {
      method: "DELETE",
      headers: authHeaders,
      signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
    });
  };

  if (already) {
    const del = await deleteOne(emoji);
    if (!del.ok) {
      console.error("group react delete failed:", del.status, await del.text().catch(() => ""));
      return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
    }
    return json({ success: true, state: false });
  }

  for (const row of mine) {
    if (typeof row.emoji !== "string") continue;
    const drop = await deleteOne(row.emoji);
    if (!drop.ok) {
      console.error("group react replace drop failed:", drop.status, await drop.text().catch(() => ""));
      return json({ error: "Could not update the reaction.", code: "SERVER_ERROR" }, 502);
    }
  }

  const insert = await fetch(`${env.SUPABASE_URL}/rest/v1/message_reactions`, {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message_id: messageId, user_id: userId, emoji }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });
  if (!insert.ok) {
    const errBody = (await insert.json().catch(() => ({}))) as { code?: string; message?: string };
    if (errBody?.code === "23505") {
      return json({ success: true, state: true });
    }
    if (insert.status === 404 || errBody?.code === "42P01" || errBody?.code === "PGRST205") {
      return json({ error: "Reactions are unavailable.", code: "UNAVAILABLE" }, 404);
    }
    const forbidden = insert.status === 403 || errBody?.code === "42501" || errBody?.code === "PGRST";
    console.error("group react insert failed:", insert.status, errBody);
    return json(
      { error: forbidden ? "You cannot react to this message." : "Could not update the reaction.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
      forbidden ? 403 : 502,
    );
  }
  return json({ success: true, state: true });
}

// =====================================================================================
// Production hardening — community/group chat message writes (public.messages).
//
// A genuinely separate table from direct_messages/admin_user_messages above, backing
// ChatGroupPage.tsx's group chat. Same HIGH-risk treatment (public within the group,
// fail-closed rate limit), but its own shape: group_id + optional topic_id instead of a
// receiver, a type enum (text/image/audio), and a real membership check already enforced
// by RLS (messages_insert_authenticated_sender_group — sender must be a group_members row
// for the target group), so this handler does not duplicate that check itself; a
// non-member's insert simply comes back 403 from PostgREST like any other RLS denial.
//
// A DB-side backstop trigger (rate_limit_message_insert, 90/min) already exists on this
// table independently of this endpoint — this Worker route's own limit is deliberately
// set BELOW that ceiling so it is what a legitimate client meets first; the trigger only
// ever catches a caller who bypassed this route entirely.
// =====================================================================================
const GROUP_MESSAGE_MAX_LENGTH = 6000; // matches messages_text_length_check / messages_body_length_check
const GROUP_MESSAGE_MEDIA_URL_MAX_LENGTH = 2048;
const GROUP_MESSAGE_TYPES = new Set(["text", "image", "audio"]);
const GROUP_MESSAGE_BURST_MAX = 15;      // per 10 seconds
const GROUP_MESSAGE_SUSTAINED_MAX = 60;  // per minute — below the 90/min DB backstop

async function allowGroupMessageCreate(userId: string, env: Env): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!(await allowRateLimit(userId, "group-message-burst", 10, GROUP_MESSAGE_BURST_MAX, env))) {
    return { allowed: false, retryAfterSeconds: 10 };
  }
  if (!(await allowRateLimit(userId, "group-message-sustained", 60, GROUP_MESSAGE_SUSTAINED_MAX, env))) {
    return { allowed: false, retryAfterSeconds: 60 };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

async function drainPostLinkModeration(env: Env): Promise<void> {
  if (!env.MODERACAO || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_URL) return;
  try {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/trust_pending_post_links`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      },
      body: JSON.stringify({ p_limit: 10 }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
    });
    if (!response.ok) return;
    const rows = await response.json().catch(() => []);
    if (!Array.isArray(rows)) return;
    for (const row of rows as Array<{ id?: string; author_id?: string; body?: string }>) {
      if (typeof row.id !== "string" || typeof row.author_id !== "string" || typeof row.body !== "string") continue;
      await enqueueModeration(env, row.author_id, "post", row.id, row.body);
    }
  } catch {
    console.error("post_link_moderation_drain_failed");
  }
}

async function handlePostLinkReview(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);
  if (!(await allowRateLimit(userId, "post-link-review", 60, 20, env))) {
    return json({ error: "Too many requests.", code: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }
  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 512);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }
  const postId = body.postId;
  if (typeof postId !== "string" || !UUID_RE.test(postId)) {
    return json({ error: "Invalid post.", code: "INVALID_INPUT" }, 400);
  }
  const row = await callUserSelect(
    `posts?id=eq.${postId}&author_id=eq.${userId}&select=id,author_id,title,content,youtube_url`,
    token,
    env,
  );
  const post = Array.isArray(row.data) ? row.data[0] as { id?: string; title?: string; content?: string; youtube_url?: string } : null;
  if (!row.ok || !post?.id) return json({ error: "No such post.", code: "FORBIDDEN" }, 403);
  const text = `${post.title ?? ""} ${post.content ?? ""} ${post.youtube_url ?? ""}`;
  if (!/(https?:\/\/|www\.)/i.test(text) && !post.youtube_url) {
    return json({ ok: true, queued: false });
  }
  ctx.waitUntil(enqueueModeration(env, userId, "post", postId, text));
  return json({ ok: true, queued: true });
}

async function handleTopicClose(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);
  if (!(await allowRateLimit(userId, "topic-close", 60, 20, env))) {
    return json({ error: "Too many requests.", code: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }
  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 512);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }
  const topicId = body.topicId;
  if (typeof topicId !== "string" || !UUID_RE.test(topicId) || typeof body.closed !== "boolean") {
    return json({ error: "Say whether the topic is closed.", code: "INVALID_INPUT" }, 400);
  }
  const result = await callUserRpc(
    "topic_set_closed",
    { p_topic_id: topicId, p_closed: body.closed },
    token,
    env,
  );
  if (!result.ok) {
    const status = result.status === 401 || result.status === 403 || result.status === 404 ? result.status : 403;
    return json({ error: "You cannot close this topic.", code: "FORBIDDEN" }, status);
  }
  return json({ ok: true, closed: body.closed });
}

async function handleTopicMute(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  if (request.method === "GET") {
    const topicId = new URL(request.url).searchParams.get("topicId") ?? "";
    if (!UUID_RE.test(topicId)) return json({ error: "Invalid topic.", code: "INVALID_INPUT" }, 400);
    const listed = await callUserRpc("topic_muted_members", { p_topic_id: topicId }, token, env);
    if (!listed.ok || !Array.isArray(listed.data)) {
      return json({ error: "Could not read who is muted.", code: "SERVER_ERROR" }, 502);
    }
    return json({ userIds: listed.data });
  }

  if (!(await allowRateLimit(userId, "topic-mute", 60, 20, env))) {
    return json({ error: "Too many requests.", code: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 512);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }
  const topicId = body.topicId;
  const memberId = body.userId;
  if (typeof topicId !== "string" || !UUID_RE.test(topicId) || typeof memberId !== "string" || !UUID_RE.test(memberId)) {
    return json({ error: "Invalid topic or member.", code: "INVALID_INPUT" }, 400);
  }
  if (typeof body.muted !== "boolean") {
    return json({ error: "Say whether the member is muted.", code: "INVALID_INPUT" }, 400);
  }

  const result = await callUserRpc(
    "topic_set_mute",
    { p_topic_id: topicId, p_user_id: memberId, p_muted: body.muted },
    token,
    env,
  );
  if (!result.ok) {
    const status = result.status === 401 || result.status === 403 || result.status === 404 || result.status === 422
      ? result.status
      : 403;
    return json({ error: "You cannot change who is muted in this topic.", code: "FORBIDDEN" }, status);
  }
  return json({ ok: true, muted: body.muted });
}

async function handleTopicExclusion(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);
  if (!(await allowRateLimit(userId, "topic-exclusion", 60, 20, env))) {
    return json({ error: "Too many requests.", code: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, 512);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }
  const topicId = body.topicId;
  const memberId = body.userId;
  if (typeof topicId !== "string" || !UUID_RE.test(topicId) || typeof memberId !== "string" || !UUID_RE.test(memberId)) {
    return json({ error: "Invalid topic or member.", code: "INVALID_INPUT" }, 400);
  }
  if (typeof body.excluded !== "boolean") {
    return json({ error: "Say whether the member is excluded.", code: "INVALID_INPUT" }, 400);
  }

  const result = await callUserRpc(
    "topic_set_exclusion",
    { p_topic_id: topicId, p_user_id: memberId, p_excluded: body.excluded },
    token,
    env,
  );
  if (!result.ok) {
    const status = result.status === 401 || result.status === 403 || result.status === 404 || result.status === 422
      ? result.status
      : 403;
    return json({ error: "You cannot change who is in this topic.", code: "FORBIDDEN" }, status);
  }
  return json({ ok: true, excluded: body.excluded });
}

async function handleGroupMessageCreate(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session.", code: "UNAUTHORIZED" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson<Record<string, unknown>>(request, GROUP_MESSAGE_MAX_LENGTH + GROUP_MESSAGE_MEDIA_URL_MAX_LENGTH + 1024);
  } catch (error) {
    return json(
      { error: error instanceof RangeError ? "Request body too large." : "Invalid request body.", code: "INVALID_INPUT" },
      error instanceof RangeError ? 413 : 400,
    );
  }

  const groupId = body.groupId;
  const topicId = body.topicId;
  const type = typeof body.type === "string" ? body.type : "text";
  const text = typeof body.text === "string" ? body.text : "";
  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl : undefined;
  const replyTo = body.replyTo;
  const isAnonymous = body.isAnonymous === true;

  if (typeof groupId !== "string" || !UUID_RE.test(groupId)) {
    return json({ error: "Invalid groupId.", code: "INVALID_INPUT" }, 400);
  }
  if (topicId !== null && topicId !== undefined && (typeof topicId !== "string" || !UUID_RE.test(topicId))) {
    return json({ error: "Invalid topicId.", code: "INVALID_INPUT" }, 400);
  }
  if (!GROUP_MESSAGE_TYPES.has(type)) {
    return json({ error: "Invalid message type.", code: "INVALID_INPUT" }, 400);
  }
  // Text/image need real body text; audio (and image, matching existing behaviour) may send none.
  if ((type === "text" && !text.trim()) || text.length > GROUP_MESSAGE_MAX_LENGTH) {
    return json({ error: `Message must be non-empty and at most ${GROUP_MESSAGE_MAX_LENGTH} characters.`, code: "INVALID_INPUT" }, 400);
  }
  if (type !== "text" && !mediaUrl) {
    return json({ error: "Media messages require a mediaUrl.", code: "INVALID_INPUT" }, 400);
  }
  if (mediaUrl !== undefined && mediaUrl.length > GROUP_MESSAGE_MEDIA_URL_MAX_LENGTH) {
    return json({ error: "Invalid mediaUrl.", code: "INVALID_INPUT" }, 400);
  }
  if (replyTo !== null && replyTo !== undefined && (typeof replyTo !== "string" || !UUID_RE.test(replyTo))) {
    return json({ error: "Invalid replyTo.", code: "INVALID_INPUT" }, 400);
  }
  const messageId = typeof body.id === "string" && UUID_RE.test(body.id) ? body.id : crypto.randomUUID();

  const { allowed, retryAfterSeconds } = await allowGroupMessageCreate(userId, env);
  if (!allowed) {
    return json(
      { error: "Too many messages. Please slow down.", code: "RATE_LIMITED", retryAfterSeconds },
      429,
      { "Retry-After": String(retryAfterSeconds) },
    );
  }

  if (await hasPendingCompliance(token, env)) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE, code: "FORBIDDEN" }, 423);
  }

  if (await readTrustFlag(env, cacheKeys.userCanComment(userId), "trust_can_comment") === 0) {
    return json({ error: "Comments are restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const groupTrust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (groupTrust.unavailable || groupTrust.restrictedComment) {
    return json({ error: "Comments are restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }

  if (typeof topicId === "string") {
    const frozen = await callUserRpc("topic_is_frozen", { p_topic_id: topicId }, token, env).catch(() => null);
    if (frozen?.ok && frozen.data === true) {
      return json({ error: "This topic is frozen for review.", code: "TOPIC_FROZEN" }, 423);
    }
    const excluded = await callUserRpc(
      "topic_member_excluded",
      { p_topic_id: topicId, p_user_id: userId },
      token,
      env,
    ).catch(() => null);
    if (excluded?.ok && excluded.data === true) {
      return json({ error: "You were removed from this topic.", code: "TOPIC_EXCLUDED" }, 403);
    }
    const muted = await callUserRpc(
      "topic_member_muted",
      { p_topic_id: topicId, p_user_id: userId },
      token,
      env,
    ).catch(() => null);
    if (muted?.ok && muted.data === true) {
      return json({ error: "You are muted in this topic.", code: "TOPIC_MUTED" }, 403);
    }
    const closed = await callUserRpc("topic_is_closed", { p_topic_id: topicId }, token, env).catch(() => null);
    if (closed?.ok && closed.data === true) {
      return json({ error: "This topic is closed.", code: "TOPIC_CLOSED" }, 423);
    }
  }

  const payload: Record<string, unknown> = {
    id: messageId,
    group_id: groupId,
    sender_id: userId,
    text,
    type,
    is_anonymous: isAnonymous,
    topic_id: typeof topicId === "string" ? topicId : null,
  };
  if (mediaUrl !== undefined) payload.media_url = mediaUrl;
  if (typeof replyTo === "string") payload.reply_to = replyTo;

  const hub = chatHubMode(env) !== "off";
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
      Prefer: hub ? "return=representation" : "return=minimal",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });

  if (!r.ok) {
    const errBody = (await r.json().catch(() => ({}))) as { code?: string };
    if (errBody?.code === "23505") {
      if (hub) {
        const row = await existingRow("messages", messageId, token, env);
        if (row) ctx.waitUntil(announceChatRow(env, token, "messages", row, groupId));
        return json({ success: true, id: messageId, sequence: typeof row?.sequence === "number" ? row.sequence : null });
      }
      return json({ success: true, id: messageId });
    }
    console.error("group message insert failed:", r.status, errBody);
    const hint = typeof (errBody as { hint?: string }).hint === "string" ? (errBody as { hint?: string }).hint : "";
    const errMessage = typeof (errBody as { message?: unknown }).message === "string" ? String((errBody as { message: string }).message) : "";
    if (hint === "topic_excluded" || errMessage.includes("topic_excluded")) {
      return json({ error: "You were removed from this topic.", code: "TOPIC_EXCLUDED" }, 403);
    }
    if (hint === "topic_muted" || errMessage.includes("topic_muted")) {
      return json({ error: "You are muted in this topic.", code: "TOPIC_MUTED" }, 403);
    }
    if (hint === "topic_closed" || errMessage.includes("topic_closed")) {
      return json({ error: "This topic is closed.", code: "TOPIC_CLOSED" }, 423);
    }
    // 403/42501 also covers "not a member of this group" — messages_insert_authenticated_sender_group's own check.
    const forbidden = r.status === 403 || errBody?.code === "42501";
    return json(
      { error: forbidden ? "You cannot post in this group." : "Could not send the message.", code: forbidden ? "FORBIDDEN" : "SERVER_ERROR" },
      forbidden ? 403 : 502,
    );
  }

  if (hub) {
    const row = await insertedRow(r);
    if (row) ctx.waitUntil(announceChatRow(env, token, "messages", row, groupId));
    return json({ success: true, id: messageId, sequence: typeof row?.sequence === "number" ? row.sequence : null });
  }
  await r.body?.cancel().catch(() => undefined);
  return json({ success: true, id: messageId });
}

// --- AI usage gating: the allowance layer — plan session/week allowances that fall through to the
// pay-as-you-go credit wallet when exhausted (see supabase/migrations/20260814120000_* and
// 20260814130000_*). consume_ai_usage() is self-scoped via auth.uid() in Postgres — we just
// forward the caller's own bearer token, the same technique getUserId() already uses against
// Supabase Auth. The ledger's `feature` values are AI_FEATURE (worker/ai/usage.ts). ---

type AiLimitType = "session" | "week" | "advanced" | "credits";

interface UsageOk {
  ok: true;
  source: "plan" | "credits";
  usageEventId: string;
  creditTransactionId: string | null;
  balance: number;
  status: unknown; // ai_usage_state() snapshot — forwarded to the client for the usage banner
}
interface UsageLimitErr {
  ok: false;
  status: 429;
  error: string;
  limit: {
    type: AiLimitType;
    resetsAt: string | null;
    planCode: string | null;
    planName: string | null;
    sessionLimit: number;
    weeklyLimit: number;
    weeklyAdvancedLimit: number;
    cost: number;
    balance: number;
  };
}
interface UsageAuthErr {
  ok: false;
  status: number;
  error: string;
}
type UsageResult = UsageOk | UsageLimitErr | UsageAuthErr;


// --- Forced compliance lock (see supabase/migrations/20260726000002_forced_compliance.sql) ---
// RESTRICTIVE RLS already blocks a locked user's database writes, but these API routes spend
// real money (AI inference) or R2 storage, so they get the same veto server-side. Only an
// explicit `false` permits the operation; unavailable or malformed decisions fail closed.
export async function hasPendingCompliance(token: string, env: Env): Promise<boolean> {
  // An unavailable or malformed authorization result must never unlock an account.
  const { ok, data } = await callUserRpc("has_pending_compliance", {}, token, env);
  if (!ok || typeof data !== "boolean") throw new Error("Compliance verification unavailable.");
  return data;
}

const COMPLIANCE_LOCK_MESSAGE =
  "Conta bloqueada: conclui a verificação exigida pela administração (foto ou localização) para continuar.";

const LIMIT_MESSAGES: Record<AiLimitType, string> = {
  session: "Atingiste o limite de uso de IA da tua sessão atual (repõe daqui a algumas horas).",
  week: "Atingiste o limite semanal de uso de IA do teu plano.",
  advanced:
    "Atingiste o limite semanal de funcionalidades avançadas de IA (análise de documentos/fotos) do teu plano.",
  credits: "Atingiste o limite do teu plano e não tens créditos de IA suficientes para continuar.",
};

// Debits usage BEFORE the AI call, in this order: (1) the active plan's session/week/advanced
// allowance — free at point of use; (2) purchased ai_credit_wallets balance, the "extra usage"
// path; (3) refusal, carrying WHICH allowance was hit and WHEN it resets so the client can render
// the usage countdown ("limit reached · resets at 14:32").
async function consumeUsage(token: string, feature: AIFeature, env: Env): Promise<UsageResult> {
  const { ok, data } = await callUserRpc("consume_ai_usage", { p_feature: feature }, token, env);
  if (ok && data?.success) {
    return {
      ok: true,
      source: data.source,
      usageEventId: data.usage_event_id,
      creditTransactionId: data.credit_transaction_id ?? null,
      balance: data.balance,
      status: data.status,
    };
  }
  if (data?.code === "D0005") {
    let detail: Record<string, unknown> = {};
    try {
      detail = JSON.parse(data.details ?? "{}");
    } catch {
      // Malformed DETAIL is unexpected but not fatal — fall through with an empty detail object
      // rather than losing the whole response to a parse error.
    }
    const limitType = ((detail.limit_type as string) || "credits") as AiLimitType;
    return {
      ok: false,
      status: 429,
      error: `${LIMIT_MESSAGES[limitType] ?? LIMIT_MESSAGES.credits} Compra créditos extra ou faz upgrade do teu plano em "Créditos de IA" para continuares.`,
      limit: {
        type: limitType,
        resetsAt: (detail.resets_at as string) ?? null,
        planCode: (detail.plan_code as string) ?? null,
        planName: (detail.plan_name as string) ?? null,
        sessionLimit: Number(detail.session_limit ?? 0),
        weeklyLimit: Number(detail.weekly_limit ?? 0),
        weeklyAdvancedLimit: Number(detail.weekly_advanced_limit ?? 0),
        cost: Number(detail.cost ?? 0),
        balance: Number(detail.balance ?? 0),
      },
    };
  }
  if (data?.code === "42501") {
    return { ok: false, status: 401, error: "Sessão inválida ou expirada." };
  }
  console.error("consume_ai_usage failed:", data);
  return { ok: false, status: 500, error: "Não foi possível processar o uso de IA." };
}

// Reverses a SPECIFIC prior usage event by id (never a fresh lookup by feature name — same
// refund-oracle concern the underlying refund_ai_credits already guards against). Best-effort: a
// refund failure must never mask the original AI-call error from the user.
//
// Only the Worker may refund: the member's token names the event's owner, and the HMAC over the
// event id and the time (worker/ai/refundSignature.ts) proves the Worker asked — a member holding
// only their token cannot hand their own usage back. Without the signing key there is no refund:
// the member keeps paying for a call that failed, the platform never pays for one that succeeded.
async function refundUsage(token: string, usageEventId: string, reason: string, env: Env): Promise<void> {
  if (!env.AI_REVIEW_SIGNING_KEY || env.AI_REVIEW_SIGNING_KEY.length < 32) {
    console.error("refund_ai_usage_signed skipped: AI_REVIEW_SIGNING_KEY is not configured");
    return;
  }
  try {
    const issuedAtMs = Date.now();
    const signature = await signRefund(env.AI_REVIEW_SIGNING_KEY, { usageEventId, issuedAtMs });
    const { ok, data } = await callUserRpc(
      "refund_ai_usage_signed",
      { p_usage_event_id: usageEventId, p_reason: reason, p_issued_at_ms: issuedAtMs, p_signature: signature },
      token,
      env
    );
    if (!ok) console.error("refund_ai_usage_signed failed:", data);
  } catch (error) {
    console.error("refund_ai_usage_signed threw:", error);
  }
}

function usageErrorResponse(err: UsageLimitErr | UsageAuthErr): Response {
  // "limit" in err (rather than err.status === 429) narrows the union properly — UsageAuthErr's
  // status is a plain `number`, so a literal-429 comparison alone wouldn't exclude it.
  if ("limit" in err) {
    const headers: Record<string, string> = {};
    if (err.limit.resetsAt) {
      const retryAfter = Math.max(1, Math.ceil((new Date(err.limit.resetsAt).getTime() - Date.now()) / 1000));
      headers["Retry-After"] = String(retryAfter);
    }
    return json({ error: err.error, limit: err.limit }, 429, headers);
  }
  return json({ error: err.error }, err.status);
}

// Small, header-safe encoding of the post-call usage snapshot so streaming SSE responses (which
// can't carry a JSON body) can still hand the client fresh session/week/credit numbers for the
// usage banner, without touching the chat-completions stream shape itself.
function encodeUsageStatusHeader(status: unknown): string {
  try {
    return btoa(encodeURIComponent(JSON.stringify(status)));
  } catch {
    return "";
  }
}

// --- GLM-4.7-Flash (Cloudflare Workers AI, chat-completions endpoint) ---
interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export function sanitizeChatMessages(messages: unknown): ChatTurn[] {
  if (!Array.isArray(messages)) return [];
  const bounded = messages
    .filter(
      (m): m is ChatTurn =>
        !!m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .map((m) => ({ role: m.role, content: normalizeUserText(m.content, CHAT_MAX_CHARS) }))
    .slice(-CHAT_MAX_MESSAGES);

  // Preserve the most recent context when the aggregate budget is reached. This keeps
  // latency and spend bounded even when every individual turn is at its own maximum.
  let remaining = CHAT_MAX_TOTAL_CHARS;
  const newestFirst: ChatTurn[] = [];
  for (let index = bounded.length - 1; index >= 0 && remaining > 0; index -= 1) {
    const message = bounded[index];
    const content = normalizeUserText(message.content, Math.min(CHAT_MAX_CHARS, remaining));
    if (!content.trim()) continue;
    newestFirst.push({ role: message.role, content });
    remaining -= content.length;
  }
  return newestFirst.reverse();
}

interface ChatCallOptions {
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
  sessionAffinity?: string;
  /** Overrides FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS — later fallback hops use a shorter
   *  budget so a chain of providers can't compound into a worse worst-case latency
   *  than a single attempt would have been. */
  timeoutMs?: number;
  /** Ask for the token usage in the final stream chunk (stream_options.include_usage).
   *  Only sent to the GLM models, whose documented schemas accept it; the v2 turn settles
   *  money from it. */
  includeUsage?: boolean;
  /** GLM-4.7-Flash only: no hidden reasoning at all (chat_template_kwargs.enable_thinking).
   *  Its reasoning_effort is ignored — measured: "low" still reasoned ~1,000 tokens. */
  disableThinking?: boolean;
  /** The turn's own cancellation (the member left, or its deadline passed): stops the call and the chain. */
  signal?: AbortSignal;
  /**
   * Workers AI straight from its own endpoint, not through AI Gateway, and willing to wait in the
   * model's capacity queue: the chain's last resort, when the gateway itself is what failed.
   */
  direct?: boolean;
}

/**
 * Workers AI answers a busy model with an immediate 429 (code 3040) instead of holding the
 * request in its capacity queue — where a busy GLM-5.3 used to cost the turn its whole 12 s
 * first-byte timeout before the next provider was even asked. The breaker then skips it.
 */
const WORKERS_AI_FAIL_FAST = { options: { rejectIfBusy: true } } as const;

/**
 * A signal that fires after `timeoutMs`, or at once when `cancelled` (the turn's own
 * cancellation: the member left, or the turn's deadline passed) fires. `clear()` stops
 * the timer; the cancellation still reaches the call afterwards.
 */
function deadlineSignal(timeoutMs: number, cancelled?: AbortSignal | null): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (cancelled) {
    if (cancelled.aborted) controller.abort();
    else cancelled.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * Wait only until a streaming provider produces its first byte. Once streaming
 * begins the timer is cleared, so a valid long answer is never cut off by a fixed
 * wall-clock timeout. Only one upstream chunk is buffered. `init.signal` (the turn's
 * own cancellation) stops the call at any point, the stream included.
 */
async function fetchStreamingWithFirstByteTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS
): Promise<Response> {
  return streamWithFirstByteTimeout((signal) => fetch(url, { ...init, signal }), timeoutMs, init.signal);
}

/** The same first-byte guard for any streaming call that takes an AbortSignal (e.g. the premium chat model's SDK). */
async function streamWithFirstByteTimeout(
  open: (signal: AbortSignal) => Promise<Response>,
  timeoutMs: number,
  cancelled?: AbortSignal | null,
): Promise<Response> {
  const deadline = deadlineSignal(timeoutMs, cancelled);
  try {
    const upstream = await open(deadline.signal);
    if (!upstream.ok) return upstream;
    if (!upstream.body) throw new Error("CHAT_EMPTY_STREAM");

    const reader = upstream.body.getReader();
    let first = await reader.read();
    while (!first.done && first.value.byteLength === 0) first = await reader.read();
    if (first.done) throw new Error("CHAT_EMPTY_STREAM");

    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(first.value);
        void (async () => {
          try {
            while (true) {
              const next = await reader.read();
              if (next.done) {
                streamController.close();
                return;
              }
              if (next.value.byteLength > 0) streamController.enqueue(next.value);
            }
          } catch (error) {
            streamController.error(error);
          }
        })();
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });

    return new Response(stream, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
    });
  } finally {
    deadline.clear();
  }
}

async function callWorkersAIModel(
  modelId: string,
  conversation: Array<{ role: string; content: string }>,
  env: Env,
  opts: ChatCallOptions = {}
): Promise<Response> {
  // The primary model is Cloudflare-hosted Workers AI. The separately authorized
  // second-tier fallback below still passes through the same authenticated AI Gateway.
  const useGateway = !opts.direct && !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
  const url = useGateway
    ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`
    : `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`;
  const model = useGateway ? `workers-ai/${modelId}` : modelId;
  const maxTokens = opts.maxTokens ?? MAX_CHAT_TOKENS;

  return fetchStreamingWithFirstByteTimeout(url, {
    method: "POST",
    signal: opts.signal,
    headers: {
      Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
      "Content-Type": "application/json",
      ...(useGateway
        ? {
            "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
            // Keep useful cost/latency metadata, but never persist prompts or answers.
            "cf-aig-collect-log-payload": "false",
            // Chat is personalized; never serve or store it as a shared gateway cache entry.
            "cf-aig-skip-cache": "true",
          }
        : {}),
      ...(opts.sessionAffinity ? { "x-session-affinity": opts.sessionAffinity.slice(0, 128) } : {}),
    },
    body: JSON.stringify({
      model,
      messages: conversation,
      stream: true,
      temperature: opts.temperature ?? 0.7,
      // The last resort waits in the queue; every other call fails fast so the chain moves on.
      ...(opts.direct ? {} : WORKERS_AI_FAIL_FAST),
      ...(modelId === GLM_MODEL
        ? {
            max_completion_tokens: maxTokens,
            ...(opts.disableThinking
              ? { chat_template_kwargs: { enable_thinking: false } }
              : { reasoning_effort: opts.reasoningEffort ?? "low" }),
            ...(opts.includeUsage ? { stream_options: { include_usage: true } } : {}),
          }
        : modelId === JOURNEY_CHAT_MODEL
          ? {
              max_completion_tokens: maxTokens,
              // GLM-5.3 cannot switch reasoning off; "low" keeps it to a few dozen tokens.
              reasoning_effort: "low",
              ...(opts.includeUsage ? { stream_options: { include_usage: true } } : {}),
            }
          : { max_tokens: maxTokens }),
    }),
  }, opts.timeoutMs);
}

const callWorkersAIFallback = (
  conversation: Array<{ role: string; content: string }>,
  env: Env,
  opts: ChatCallOptions = {}
) => {
  if (!env.AI_GATEWAY_ID || !env.CF_AI_GATEWAY_TOKEN) {
    throw new Error("CHAT_FALLBACK_NOT_CONFIGURED");
  }
  const url =
    `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`;
  return fetchStreamingWithFirstByteTimeout(url, {
    method: "POST",
    signal: opts.signal,
    headers: {
      "Content-Type": "application/json",
      // The Google provider key stays in AI Gateway's managed Provider Keys store.
      // Do not send the Workers AI credential as a provider Authorization header.
      "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
      "cf-aig-collect-log-payload": "false",
      "cf-aig-skip-cache": "true",
      ...(opts.sessionAffinity ? { "x-session-affinity": opts.sessionAffinity.slice(0, 128) } : {}),
    },
    body: JSON.stringify({
      model: CHAT_FALLBACK_MODEL,
      messages: conversation,
      stream: true,
      max_tokens: opts.maxTokens ?? MAX_CHAT_TOKENS,
      temperature: opts.temperature ?? 0.7,
    }),
  }, opts.timeoutMs);
};

// Third-tier fallback — through the same AI Gateway as the second tier, using the
// gateway's key-passthrough mode (OPENAI_API_KEY travels as this request's own
// Authorization header; the gateway forwards it, it is never stored as a managed
// Provider Key). Inert until OPENAI_API_KEY is configured — see chatAttempts().
const callThirdTierFallback = (
  conversation: Array<{ role: string; content: string }>,
  env: Env,
  opts: ChatCallOptions = {}
) => {
  if (!env.OPENAI_API_KEY || !env.AI_GATEWAY_ID || !env.CF_AI_GATEWAY_TOKEN) {
    throw new Error("THIRD_TIER_FALLBACK_NOT_CONFIGURED");
  }
  const url = `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/openai/chat/completions`;
  return fetchStreamingWithFirstByteTimeout(url, {
    method: "POST",
    signal: opts.signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
      "cf-aig-collect-log-payload": "false",
      "cf-aig-skip-cache": "true",
      ...(opts.sessionAffinity ? { "x-session-affinity": opts.sessionAffinity.slice(0, 128) } : {}),
    },
    body: JSON.stringify({
      model: THIRD_TIER_FALLBACK_MODEL,
      messages: conversation,
      stream: true,
      max_tokens: opts.maxTokens ?? MAX_CHAT_TOKENS,
      temperature: opts.temperature ?? 0.7,
    }),
  }, opts.timeoutMs);
};

// Declarative attempt chain: each stage is tried in order, skipped if its provider isn't
// configured, and the next stage runs whenever the previous one gave no usable answer — none in
// time, a network error, or ANY status that is not a success: a model removed (404), a credential
// refused (401/403) or a request one model will not take may still be answered by the next one.
// The providers a failure just cooled down (worker/ai/providerHealth.ts) are tried last, so a
// provider that is down costs its timeout once per isolate, not once per turn. Centralizing this
// means adding/removing/reordering a provider is a one-line change, not a copy-pasted try/catch.
interface ChatAttempt {
  stage: string;
  /** The model the stage calls — its key in providerHealth. */
  provider: string;
  configured: boolean;
  call: () => Promise<Response>;
}

async function runChatAttempts(attempts: ChatAttempt[], signal?: AbortSignal): Promise<{ upstream: Response | null; stage: string }> {
  let lastStage = "none";
  for (const attempt of providersInOrder(attempts.filter((stage) => stage.configured), providerHealth)) {
    // The turn was cancelled (the member left, or its deadline passed): no further provider.
    if (signal?.aborted) break;
    lastStage = attempt.stage;
    let upstream: Response;
    try {
      upstream = await attempt.call();
    } catch {
      if (signal?.aborted) break;
      providerHealth.failed(attempt.provider);
      console.warn("chat_upstream_retry", { stage: attempt.stage, reason: "first_byte_or_network" });
      continue;
    }
    if (!upstream.ok) {
      if (isProviderFault(upstream.status)) providerHealth.failed(attempt.provider, retryAfterMs(upstream.headers.get("Retry-After")));
      console.warn("chat_upstream_retry", { stage: attempt.stage, status: upstream.status });
      await discardUpstream(upstream);
      continue;
    }
    providerHealth.succeeded(attempt.provider);
    return { upstream, stage: attempt.stage };
  }
  return { upstream: null, stage: lastStage };
}

async function discardUpstream(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Best effort only; never read or log a provider error body.
  }
}

function chatProviderConfigured(env: Env): boolean {
  return !!(
    env.CLOUDFLARE_ACCOUNT_ID &&
    env.CLOUDFLARE_API_TOKEN &&
    env.SIGNING_SECRET &&
    (!env.AI_GATEWAY_ID || env.CF_AI_GATEWAY_TOKEN)
  );
}

async function chatSessionAffinity(userId: string, env: Env): Promise<string> {
  const pseudonym = await hmacHex(`chat-affinity:${userId}`, env.SIGNING_SECRET);
  return `himmih-${pseudonym.slice(0, 32)}`;
}

// The one chat chain, for /api/ai/turn and for /api/chat. Haiku is first when its key is set.
// Then GLM-5.3-Flash, then GLM-4.7-Flash with its thinking switched off, then the shared
// external fallbacks, then — only when AI Gateway is in the path, and everything through it
// failed — GLM-4.7 straight from Workers AI.
async function runJourneyModelChain(
  conversation: Array<{ role: string; content: string }>,
  env: Env,
  primaryOptions: ChatCallOptions,
): Promise<TurnModelCall> {
  const fallbackOptions: ChatCallOptions = { ...primaryOptions, timeoutMs: 8_000, includeUsage: false };
  const { upstream, stage } = await runChatAttempts([
    {
      stage: "primary:premium",
      provider: PREMIUM_CHAT_MODEL,
      configured: !!env.ANTHROPIC_API_KEY,
      call: () => streamWithFirstByteTimeout(
        (signal) => streamPremiumChat({ conversation, maxTokens: primaryOptions.maxTokens ?? MAX_CHAT_TOKENS, signal }, { apiKey: env.ANTHROPIC_API_KEY! }),
        primaryOptions.timeoutMs ?? FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS,
        primaryOptions.signal,
      ),
    },
    {
      stage: "primary:journey",
      provider: JOURNEY_CHAT_MODEL,
      configured: true,
      call: () => callWorkersAIModel(JOURNEY_CHAT_MODEL, conversation, env, primaryOptions),
    },
    {
      stage: "fallback:glm-4.7",
      provider: GLM_MODEL,
      configured: true,
      call: () => callWorkersAIModel(GLM_MODEL, conversation, env, { ...primaryOptions, disableThinking: true, timeoutMs: 10_000 }),
    },
    {
      stage: "fallback:second-tier",
      provider: CHAT_FALLBACK_MODEL,
      configured: !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN),
      call: () => callWorkersAIFallback(conversation, env, fallbackOptions),
    },
    {
      stage: "fallback:third-tier",
      provider: THIRD_TIER_FALLBACK_MODEL,
      configured: !!(env.OPENAI_API_KEY && env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN),
      call: () => callThirdTierFallback(conversation, env, fallbackOptions),
    },
    {
      stage: "fallback:direct",
      provider: `${GLM_MODEL}@direct`,
      configured: !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN),
      call: () => callWorkersAIModel(GLM_MODEL, conversation, env, { ...primaryOptions, disableThinking: true, direct: true }),
    },
  ], primaryOptions.signal);
  const modelId = stage === "primary:premium" ? PREMIUM_CHAT_MODEL
    : stage === "fallback:glm-4.7" || stage === "fallback:direct" ? GLM_MODEL
    : stage === "fallback:second-tier" ? CHAT_FALLBACK_MODEL
    : stage === "fallback:third-tier" ? THIRD_TIER_FALLBACK_MODEL
    : JOURNEY_CHAT_MODEL;
  return { upstream, stage, modelId };
}

// Chat history capture is a best-effort side channel: it must never affect what the user
// receives. Bounded independently of CHAT_MAX_CHARS so a future change to the request-side
// limit can't silently change how much of the answer gets persisted.
const MAX_HISTORY_CAPTURE_CHARS = 4000;

// Consumes a tee'd branch of the chat-completions SSE stream and returns
// the concatenated assistant text. A network chunk boundary can land mid-line, so partial
// lines are buffered across reads rather than assumed to be complete `data:` events.
export async function captureAssistantText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]" || text.length >= MAX_HISTORY_CAPTURE_CHARS) continue;
        try {
          const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content;
          if (typeof delta === "string") text += delta;
        } catch {
          // Malformed/partial SSE event — skip it, never abort the capture over one bad chunk.
        }
      }
    }
  } catch {
    // A read error on this tee'd branch must never surface anywhere user-facing — the
    // client's own branch already delivered (or failed to deliver) independently.
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
  return text.length > MAX_HISTORY_CAPTURE_CHARS ? text.slice(0, MAX_HISTORY_CAPTURE_CHARS) : text;
}

// Fire-and-forget by design: called from ctx.waitUntil after the response has already been
// sent. A missing binding (e.g. local `wrangler dev`) or a transient Queues error must not
// throw — history is a nice-to-have, not part of the chat contract.
export async function publishChatHistory(env: Env, userId: string, question: string, answer: string): Promise<void> {
  if (!env.CHATBOT_HISTORICO || !answer.trim()) return;
  try {
    await env.CHATBOT_HISTORICO.send({
      version: 1,
      eventId: crypto.randomUUID(),
      userId,
      question,
      answer,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Sanitized, payload-free: never log the question/answer content.
    console.error("chat_history_enqueue_failed");
  }
}

async function handleChat(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  if (!chatProviderConfigured(env)) {
    console.error("chat_provider_configuration_missing");
    return json({ error: "O assistente de IA está temporariamente indisponível." }, 503);
  }

  let body: {
    messages?: unknown;
    system?: unknown;
    temperature?: unknown;
    max_tokens?: unknown;
    reasoning_effort?: unknown;
    clientDateTime?: unknown;
    clientTimeZone?: unknown;
  };
  try {
    body = await readBoundedJson<typeof body>(request);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }

  if (await hasPendingCompliance(token, env)) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE }, 423);
  }

  if (!(await allowChatRequest(userId, env))) {
    return json(
      { error: "Chegaste ao limite de mensagens de IA por hora. Tenta novamente daqui a pouco.", retry_after: 3600 },
      429,
      { "Retry-After": "3600" }
    );
  }

  const messages = sanitizeChatMessages(body.messages);
  if (messages.length === 0) return json({ error: "No messages provided." }, 400);

  const clientSystem = typeof body.system === "string" && body.system.trim() ? body.system : null;
  const baseSystem = clientSystem ? normalizeUserText(clientSystem, TEXT_LIMITS.aiSystem) : DEFAULT_CHAT_SYSTEM_PROMPT;
  // The model's training data has no notion of "today" — without this, it can (and does) answer
  // relative-date questions ("what's the deadline in 3 weeks?", "is that visa still valid?") from
  // whatever date happened to be salient in training, not the real one. clientDateTime/clientTimeZone
  // come from the browser (Date/Intl on the caller's machine), so "now" matches the user's own
  // clock, not the server's; falls back to the server's own clock if the client didn't send one.
  const clientDateTime = typeof body.clientDateTime === "string" ? normalizeUserText(body.clientDateTime, 100) : null;
  const clientTimeZone = typeof body.clientTimeZone === "string" ? normalizeUserText(body.clientTimeZone, 100) : null;
  const dateContext = `\n\n[Current date and time (user's local time): ${clientDateTime ?? new Date().toISOString()}${
    clientTimeZone ? ` (timezone: ${clientTimeZone})` : ""
  }. Treat this as "now" and calculate relative dates from it.]`;
  // Keep the system prefix stable so Workers AI can reuse its prompt cache. A timestamp in
  // the first message invalidated the entire prefix on every turn and increased TTFT.
  const datedMessages = messages.map((message, index) =>
    index === messages.length - 1 && message.role === "user"
      ? { ...message, content: message.content + dateContext }
      : message
  );
  // The server's own rules go first, so no caller-supplied system prompt can remove them.
  const conversation = [{ role: "system", content: withServerSafetyRules(baseSystem) }, ...datedMessages];
  const temperature = typeof body.temperature === "number" && Number.isFinite(body.temperature)
    ? Math.min(2, Math.max(0, body.temperature)) : undefined;
  const maxTokens = typeof body.max_tokens === "number" && Number.isFinite(body.max_tokens)
    ? Math.min(MAX_CHAT_TOKENS, Math.max(1, Math.trunc(body.max_tokens))) : undefined;
  // Reserve before the model runs, at the first model's rate (the long rate when the prompt
  // is already near that threshold). The charge is what the answer used; nothing answered, nothing kept.
  const sizedChars = conversation.reduce((sum, message) => sum + message.content.length, 0);
  const opened = await beginAiTurn(token, {
    feature: AI_FEATURE.chat,
    modelId: env.ANTHROPIC_API_KEY ? PREMIUM_CHAT_MODEL : JOURNEY_CHAT_MODEL,
    estimatedInputTokens: Math.ceil(sizedChars / 3),
    maxOutputTokens: maxTokens ?? MAX_CHAT_TOKENS,
  }, env);
  if (!opened.ok) {
    if (opened.kind === "limit") return aiLimitResponse(opened.limit);
    if (opened.kind === "compliance") return json({ error: COMPLIANCE_LOCK_MESSAGE }, 423);
    return json({ error: "O assistente de IA está temporariamente indisponível." }, opened.status === 400 ? 400 : 503);
  }

  try {
    const sessionAffinity = await chatSessionAffinity(userId, env);
    // Same chain as the journey chats. The date, the caller's system prompt, the safety
    // rules, the usage header and the history capture stay on this route; only the old
    // Llama-or-GLM chain is gone.
    const { upstream, stage: finalStage, modelId } = await runJourneyModelChain(conversation, env, {
      temperature, maxTokens, sessionAffinity, includeUsage: true,
      timeoutMs: FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS,
    });

    if (!upstream || !upstream.ok || !upstream.body) {
      const status = upstream?.status ?? 0;
      if (upstream) await discardUpstream(upstream);
      console.error("chat_upstream_unavailable", { stage: finalStage, status });
      await releaseAiTurn(token, opened.reservationId, "Chat upstream unavailable", env);
      return json(
        { error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." },
        502
      );
    }
    // Sanitized: which stage answered, and whether the caller replaced the default system
    // prompt (and had it cut at the limit) — never prompt/response content.
    console.log("chat_upstream_served", {
      stage: finalStage,
      system: clientSystem ? "client" : "default",
      systemTruncated: !!clientSystem && clientSystem.length > TEXT_LIMITS.aiSystem,
    });

    // The stream stays in the chat-completions shape. The hold rides in the header; the
    // charge is settled before the stream closes, from the provider's token count when it
    // sent one and from the text when it did not. History uses the same read.
    const lastUserTurn = messages[messages.length - 1];
    const question = lastUserTurn?.role === "user" ? lastUserTurn.content : "";
    const responseBody = meterChatBody(upstream.body, async (found) => {
      const counted = found.usage ?? {
        inputTokens: Math.ceil(sizedChars / 4),
        outputTokens: Math.max(1, Math.ceil(found.answer.length / 4)),
      };
      await settleAiTurn(token, {
        reservationId: opened.reservationId,
        inputTokens: counted.inputTokens,
        outputTokens: counted.outputTokens,
        modelId,
        tokensEstimated: !found.usage,
        promptVersion: "chat@1",
      }, env);
      if (env.CHATBOT_HISTORICO) ctx.waitUntil(publishChatHistory(env, userId, question, found.answer));
    });

    return new Response(responseBody, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-AI-Usage-Status": encodeUsageStatusHeader(opened.usage),
        ...SECURITY_HEADERS,
      },
    });
  } catch {
    // Do not log exception messages: fetch errors may contain provider URLs or response detail.
    console.error("chat_handler_exception");
    await releaseAiTurn(token, opened.reservationId, "Chat handler exception", env);
    return json(
      { error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." },
      502
    );
  }
}

// =====================================================================================
// AI assistant v2 — conversation history and the user's data rights.
//
// Conversations live in a per-user Durable Object (worker/ai/assistant.ts) addressed by the
// user id verified from the JWT, in the EU jurisdiction — so no request can name another
// user's data. The routes stay dark unless AI_ASSISTANT_V2 is "staff" (AI staff only) or
// "on"; while off they answer 404 before any auth work, exactly as if they did not exist.
// =====================================================================================
const AI_DATA_DELETE_CONFIRMATION = "delete-all-ai-data";

async function aiAssistantAccess(request: Request, env: Env): Promise<{ userId: string; token: string } | Response> {
  const mode = (env.AI_ASSISTANT_V2 ?? "off").trim().toLowerCase();
  // `code` tells the page that v2 is off for this member — the only 404 that means "use the old path".
  if (mode !== "on" && mode !== "staff") return json({ error: "Not found.", code: "assistant_off" }, 404);

  const token = getBearerToken(request);
  // The assistant spends AI credits: the signature alone is never enough here.
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  if (!env.AI_ASSISTANT || !isUuid(userId)) {
    console.error("ai_assistant_unavailable");
    return json({ error: "O assistente de IA está temporariamente indisponível." }, 503);
  }
  if (mode === "staff") {
    const { ok, data } = await callUserRpc("ai_can_manage", {}, token, env);
    if (!ok || data !== true) return json({ error: "Not found.", code: "assistant_off" }, 404);
  }
  return { userId, token };
}

async function handleAiSourceRefresh(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const outcome = await sourceRefreshForStaff(request.method === "POST" ? "POST" : "GET", (fn, args) => callUserRpc(fn, args, token, env));
  return json(outcome.body, outcome.status);
}

async function handleAiSourceFacts(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const userRpc = (fn: string, args: Record<string, unknown>) => callUserRpc(fn, args, token, env);
  if (request.method === "GET") {
    const outcome = await sourceFactsForStaff(userRpc);
    return json(outcome.body, outcome.status);
  }
  if (request.method === "PUT") {
    let body: { source_key?: unknown; scope?: unknown; body?: unknown };
    try {
      body = await readBoundedJson<typeof body>(request, 4096);
    } catch {
      return json({ error: "Invalid JSON." }, 400);
    }
    const outcome = await sourceFactUpsertForStaff(body, userRpc);
    return json(outcome.body, outcome.status);
  }
  return json({ error: "Method not allowed." }, 405);
}

async function handlePanfiloRuntimeStatus(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const outcome = await panfiloRuntimeStatusForStaff(env, (fn, args) => callUserRpc(fn, args ?? {}, token, env));
  return json(outcome.body, outcome.status);
}

async function handleFinanceAdsRevenue(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const parsed = parseAdsRevenueQuery(new URL(request.url));
  if ("error" in parsed) return json({ error: parsed.error }, 400);
  const outcome = await adsRevenueForStaff(parsed, (fn, args) => callUserRpc(fn, args, token, env));
  return json(outcome.body, outcome.status);
}

function aiTooManyRequests(retryAfterSeconds: number): Response {
  return json(
    { error: "Demasiados pedidos. Tenta novamente daqui a pouco.", retry_after: retryAfterSeconds },
    429,
    { "Retry-After": String(retryAfterSeconds) },
  );
}

/**
 * Calls the caller's own Durable Object. `userId` is always the id verified from the JWT, and
 * `body` is always built here — a client body is never passed through.
 */
async function callAssistant(
  env: Env,
  userId: string,
  op: string,
  params: Record<string, string> = {},
  method: "GET" | "POST" = "GET",
  body?: unknown,
  objectName: string = userId,
): Promise<Response> {
  const namespace = env.AI_ASSISTANT!.jurisdiction("eu");
  const stub = namespace.get(namespace.idFromName(objectName));
  const query = new URLSearchParams(params).toString();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<Response>((resolve) => {
    timer = setTimeout(() => resolve(json({ error: "The assistant's storage did not answer in time." }, 503)), FETCH_TIMEOUT.ASSISTANT_OBJECT_MS);
  });
  try {
    return await Promise.race([
      stub.fetch(`https://ai-assistant${op}${query ? `?${query}` : ""}`, {
        method,
        headers: { [AI_USER_HEADER]: userId, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      timedOut,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function assistantObjectCall(env: Env, userId: string): AssistantObjectCall {
  return (op, init = {}) => callAssistant(env, userId, op, init.params ?? {}, init.method ?? "GET", init.body);
}

/**
 * The object holding a member's Panfilo.ai for business conversations (one per organization): the
 * member's own, as their journey chats are, but apart from them — a business turn never takes a
 * journey turn's lock, and a hold a dead turn left is always given back to the ledger it came from
 * (the organization's, worker/business/panfilo/usage.ts). Same owner pinning, same EU jurisdiction;
 * the member's export and erasure (/api/ai/export, /api/ai/data/delete) cover it too.
 */
function businessAssistantName(userId: string): string {
  return `business:${userId}`;
}

function businessAssistantCall(env: Env, userId: string): AssistantObjectCall {
  return (op, init = {}) => callAssistant(env, userId, op, init.params ?? {}, init.method ?? "GET", init.body, businessAssistantName(userId));
}

async function relayAssistant(response: Response, extra: Record<string, string> = {}): Promise<Response> {
  const payload = await response.json().catch(() => ({ error: "O assistente de IA está temporariamente indisponível." }));
  return json(payload, response.ok ? 200 : response.status, extra);
}

async function handleAiConversations(request: Request, url: URL, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-read", 60, 120, env))) return aiTooManyRequests(60);

  const params: Record<string, string> = {};
  const limit = url.searchParams.get("limit");
  const before = url.searchParams.get("before");
  const kind = url.searchParams.get("kind");
  if (limit) params.limit = limit.slice(0, 4);
  if (before) params.before = before.slice(0, 16);
  if (kind) params.kind = kind.slice(0, 32);
  return relayAssistant(await callAssistant(env, access.userId, "/conversations", params));
}

async function handleAiConversation(request: Request, url: URL, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-read", 60, 120, env))) return aiTooManyRequests(60);

  const params: Record<string, string> = {};
  const limit = url.searchParams.get("limit");
  if (limit) params.limit = limit.slice(0, 4);

  // ?kind=discovery|interview — a journey chat's single conversation, with its pre-v2 history
  // copied in from Postgres on the first read (once; see AiAssistant.importLegacy).
  const kind = url.searchParams.get("kind");
  if (kind !== null) {
    if (!isTurnAssistant(kind) && kind !== "dashboard") return json({ error: "Invalid conversation kind." }, 400);
    const byKind = { ...params, kind, legacy: "1" };
    let response = await callAssistant(env, access.userId, "/conversation/by-kind", byKind);
    const first = response.ok ? await response.clone().json().catch(() => null) as { status?: string } | null : null;
    if (first?.status === "needs_import") {
      const imported = await ensureLegacyImported(
        kind,
        legacyLoaderFor(kind, access.token, access.userId, env),
        assistantObjectCall(env, access.userId),
      );
      if (!imported) return json({ error: "O assistente de IA está temporariamente indisponível." }, 503);
      response = await callAssistant(env, access.userId, "/conversation/by-kind", byKind);
    }
    return relayAssistant(response);
  }

  const id = url.searchParams.get("id");
  if (!isUuid(id)) return json({ error: "Invalid conversation id." }, 400);
  params.id = id;
  return relayAssistant(await callAssistant(env, access.userId, "/conversation", params));
}

async function handleAiConversationDelete(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-delete", 3600, 120, env))) return aiTooManyRequests(3600);

  let body: { id?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isUuid(body?.id)) return json({ error: "Invalid conversation id." }, 400);
  return relayAssistant(await callAssistant(env, access.userId, "/conversation/delete", { id: body.id }, "POST"));
}

async function handleAiConversationArchive(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-delete", 3600, 120, env))) return aiTooManyRequests(3600);

  let body: { id?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isUuid(body?.id)) return json({ error: "Invalid conversation id." }, 400);
  return relayAssistant(await callAssistant(env, access.userId, "/conversation/archive", {}, "POST", { id: body.id }));
}

async function handleAiConversationNew(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-delete", 3600, 60, env))) return aiTooManyRequests(3600);

  let body: { kind?: unknown; opening?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 8_192);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  if (typeof body?.kind !== "string" || !/^[a-z0-9_]{1,32}$/.test(body.kind)) {
    return json({ error: "Invalid conversation kind." }, 400);
  }
  const opening = typeof body.opening === "string" ? body.opening.slice(0, 4_000) : undefined;
  return relayAssistant(await callAssistant(env, access.userId, "/conversation/new", {}, "POST", {
    kind: body.kind,
    ...(opening !== undefined ? { opening } : {}),
  }));
}

async function handleAiConversationActivate(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-delete", 3600, 120, env))) return aiTooManyRequests(3600);

  let body: { id?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isUuid(body?.id)) return json({ error: "Invalid conversation id." }, 400);
  return relayAssistant(await callAssistant(env, access.userId, "/conversation/activate", {}, "POST", { id: body.id }));
}

/** The user's copy of their conversations and of their Modo PANFILO.ai requests (GDPR art. 20), as a file download. */
async function handleAiExport(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-export", 3600, 10, env))) return aiTooManyRequests(3600);

  // The conversations from the user's object; the requests for quotes from Postgres, as the user
  // (panfilo_requests_export_mine). One file. A request read that fails never fails the export:
  // the file says that part was unavailable, so the user can ask again.
  const [conversations, requests, business] = await Promise.all([
    callAssistant(env, access.userId, "/export"),
    callUserRpc("panfilo_requests_export_mine", {}, access.token, env).catch(() => null),
    // Their Panfilo.ai for business conversations (HIMMIH Business), kept in an object of their own.
    callAssistant(env, access.userId, "/export", {}, "GET", undefined, businessAssistantName(access.userId)).catch(() => null),
  ]);
  if (!conversations.ok) return relayAssistant(conversations);
  const exported = await conversations.json().catch(() => null);
  if (!exported || typeof exported !== "object") return json({ error: "O assistente de IA está temporariamente indisponível." }, 503);
  const businessExport = business?.ok ? await business.json().catch(() => null) : null;
  const date = new Date().toISOString().slice(0, 10);
  return json({
    ...(exported as Record<string, unknown>),
    panfilo_requests: requests?.ok ? requests.data : { unavailable: true },
    business_conversations: businessExport && typeof businessExport === "object" ? businessExport : { unavailable: true },
  }, 200, {
    "Content-Disposition": `attachment; filename="panfilo-conversas-${date}.json"`,
  });
}

/** Deletes every AI conversation the user has (GDPR art. 17). Usage/billing records stay in Postgres. */
async function handleAiDataDelete(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-erase", 3600, 5, env))) return aiTooManyRequests(3600);

  let body: { confirm?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  // An explicit confirmation string, so no accidental or replayed empty request erases data.
  if (body?.confirm !== AI_DATA_DELETE_CONFIRMATION) {
    return json({ error: "Missing deletion confirmation." }, 400);
  }
  // The object first: it keeps the journey kinds marked as imported, so the old Postgres
  // copies can never be copied back in. Then those copies themselves; if that part fails the
  // user is told and can simply repeat the (idempotent) request.
  const erased = await callAssistant(env, access.userId, "/erase", { legacy: "discovery,interview" }, "POST");
  if (!erased.ok) return relayAssistant(erased);
  // Their Panfilo.ai for business conversations too (HIMMIH Business keeps them in an object of their own).
  const erasedBusiness = await callAssistant(env, access.userId, "/erase", {}, "POST", undefined, businessAssistantName(access.userId)).catch(() => null);
  if (!erasedBusiness?.ok) {
    console.error("ai_business_erase_failed");
    return json({ error: "Não foi possível apagar as conversas do Panfilo.ai para negócio. Tenta novamente." }, 503);
  }
  if (!(await eraseLegacyConversations(access.token, access.userId, env))) {
    console.error("ai_legacy_erase_failed");
    return json({ error: "Não foi possível apagar todo o histórico antigo do assistente. Tenta novamente." }, 503);
  }
  // The requests for quotes Panfilo made for the user (panfilo_requests_erase_mine, as the user):
  // open ones withdrawn, unbooked ones deleted, booked ones redacted. Idempotent, so when it fails
  // the user is told and simply repeats the request.
  const erasedRequests = await callUserRpc("panfilo_requests_erase_mine", {}, access.token, env).catch(() => null);
  if (!erasedRequests?.ok) {
    console.error("panfilo_requests_erase_failed");
    return json({ error: "Não foi possível apagar todos os pedidos a especialistas. Tenta novamente." }, 503);
  }
  return relayAssistant(erased);
}

// The journey's vision model (document review, the interview officer looking at a document).
// Chosen 2026-10-05 in the owner-requested evaluation (production review prompt, three specimen
// documents with a defect each): gemini-3.5-flash took 25–93 s through the gateway — past the
// 25 s timeout, so every review failed — and once returned invalid JSON; Gemma 4 (Workers AI)
// caught the expired passport but took 30–45 s and returned invalid JSON on the bank statement;
// Llama 4 Scout approved both defective documents. gemini-3.1-flash-lite answered in 3–6 s with
// the right verdict every time. Swapping it is these two lines plus a price row.
const REVIEW_MODEL = "gemini-3.1-flash-lite";
const REVIEW_MODEL_ID = "google-ai-studio/gemini-3.1-flash-lite";
const USER_SINGULAR: Record<string, string> = { pt: "Utilizador", en: "User", es: "Usuario", fr: "Utilisateur", sw: "Mtumiaji" };

function legacyLoaderFor(kind: "discovery" | "interview" | "dashboard", token: string, userId: string, env: Env) {
  // The dashboard chat was born on v2: it has no pre-v2 history to copy in.
  if (kind === "dashboard") return async () => [];
  return kind === "interview"
    ? () => loadLegacyInterviewMessages(token, userId, env)
    : () => loadLegacyDiscoveryMessages(token, userId, env);
}

// ---------------------------------------------------------------------------------------
// Panfilo.ai's typed tools (worker/ai/tools): one executor for the model and for the dashboard.
// ---------------------------------------------------------------------------------------

/**
 * The member's upcoming HIMMIH video sessions for the tools — the same read, the same row check
 * and the same pilot filter as GET /api/mentoring/upcoming, as the member.
 */
async function mentoringUpcomingFor(token: string, env: Env): Promise<MentoringUpcoming> {
  if (!mentoringEnabled(env)) return { enabled: false, available: true, sessions: [] };
  const result = await callUserRpc('mentoring_upcoming', {}, token, env).catch(() => null);
  if (!result?.ok || !Array.isArray(result.data)) return { enabled: true, available: false, sessions: [] };
  const sessions: MentoringUpcoming['sessions'] = [];
  for (const raw of result.data.slice(0, UPCOMING_MAX_ROWS)) {
    const row = readUpcomingRow(raw);
    if (!row || !businessServed(env, row.businessId)) continue;
    sessions.push({
      booking_id: row.session.bookingId,
      role: row.session.role,
      starts_at: row.session.startsAt,
      ends_at: row.session.endsAt,
      join_opens_at: row.session.joinOpensAt,
      status: row.session.status,
      counterpart: row.session.counterpartName,
    });
  }
  return { enabled: true, available: true, sessions };
}

/** Every tool reads and writes AS THE MEMBER: the deps carry their own JWT, never a service key. */
function toolDepsFor(userId: string, token: string, language: string, env: Env, timeZone: string | null = null): ToolDeps {
  const sources = platformSources(token, env);
  return {
    userId,
    language,
    now: () => Date.now(),
    select: (query) => callUserSelect(query, token, env),
    rpc: (fn, args) => callUserRpc(fn, args, token, env),
    openJobs: (country) => sources.openJobs(country),
    list: (name) => sources.list(name),
    travelProviders: () => configuredTravelProviders(env),
    mentoringVideoOpen: () => mentoringEnabled(env),
    mentoringUpcoming: () => mentoringUpcomingFor(token, env),
    timeZone,
    // The same shared weeks the booking-times route serves: nothing per member reaches Postgres.
    bookingSlots: (serviceId, from, to) => readServiceSlots(
      { cache: env, callSharedServiceRpc: (functionName, body) => callSharedServiceRpc(env, functionName, body) },
      serviceId,
      from,
      to,
    ),
    // Modo PANFILO.ai: a request's text in its specialists' languages, by the journey model (worker/ai/panfiloTranslate.ts).
    translate: async (text, from, to) => {
      const affinity = await chatSessionAffinity(userId, env);
      return translateRequestText(text, from, to, async (messages) => {
        const call = await callJourneyModelText(messages, env, affinity, 1500);
        return call.ok ? call.text : null;
      });
    },
  };
}

const TOOL_RATE_LIMITS: Record<ToolKind, { kind: string; windowSeconds: number; max: number }> = {
  read: { kind: "ai-tools-read", windowSeconds: 60, max: 120 },
  write: { kind: "ai-tools-write", windowSeconds: 3600, max: 60 },
};

function toolExecutorDeps(userId: string, token: string, language: string, env: Env, timeZone: string | null = null): ExecutorDeps {
  return {
    tools: toolDepsFor(userId, token, language, env, timeZone),
    secret: env.SIGNING_SECRET,
    now: () => Date.now(),
    allowRate: (kind) => {
      const limit = TOOL_RATE_LIMITS[kind];
      return allowRateLimit(userId, limit.kind, limit.windowSeconds, limit.max, env);
    },
    entitlements: async () => {
      const result = await callUserRpc("immitrip_entitlements", {}, token, env);
      return result.ok && result.data && typeof result.data === "object" ? result.data : null;
    },
  };
}

/**
 * One non-streaming call to a Workers AI tool model (TOOL_ROUND_MODELS) WITH the tool list. Only
 * Workers AI models: a fallback provider may not honour the tool schema, and the final answer still
 * goes through the whole chain. A model cooling down after a failure is not asked.
 */
async function callModelWithToolsOnce(
  input: { conversation: Array<{ role: string; content: string }>; tools: unknown[]; maxTokens: number; signal?: AbortSignal },
  env: Env,
  sessionAffinity: string,
  model: string,
  firstByteMs: number,
): Promise<ToolRound> {
  const unavailable: ToolRound = { ok: false, calls: [], text: null, usage: null };
  if (!providerHealth.isAvailable(model) || input.signal?.aborted) return unavailable;
  const useGateway = !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
  const url = useGateway
    ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`
    : `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`;
  const deadline = deadlineSignal(firstByteMs, input.signal);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json",
        ...(useGateway
          ? { "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`, "cf-aig-collect-log-payload": "false", "cf-aig-skip-cache": "true" }
          : {}),
        "x-session-affinity": sessionAffinity.slice(0, 128),
      },
      body: JSON.stringify({
        model: useGateway ? `workers-ai/${model}` : model,
        messages: input.conversation,
        tools: input.tools,
        tool_choice: "auto",
        ...WORKERS_AI_FAIL_FAST,
        stream: false,
        temperature: 0.2,
        max_completion_tokens: input.maxTokens,
        ...toolModelThinking(model),
      }),
      signal: deadline.signal,
    });
  } catch {
    deadline.clear();
    if (!input.signal?.aborted) providerHealth.failed(model);
    return unavailable;
  }
  if (!response.ok) {
    deadline.clear();
    await discardUpstream(response);
    console.warn(JSON.stringify({ event: "ai_tool_round_failed", model, status: response.status }));
    if (isProviderFault(response.status)) providerHealth.failed(model, retryAfterMs(response.headers.get("Retry-After")));
    return unavailable;
  }
  const data = (await response.json().catch(() => null)) as any;
  deadline.clear();
  const message = data?.choices?.[0]?.message;
  if (!message || typeof message !== "object") {
    if (!input.signal?.aborted) providerHealth.failed(model);
    return unavailable;
  }
  providerHealth.succeeded(model);
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const calls = rawCalls.flatMap((call: any) => {
    const name = call?.function?.name;
    if (typeof name !== "string") return [];
    const args = call?.function?.arguments;
    return [{ id: typeof call?.id === "string" ? call.id : crypto.randomUUID(), name, arguments: typeof args === "string" ? args : JSON.stringify(args ?? {}) }];
  });
  const usageRaw = data?.usage;
  const prompt = Number(usageRaw?.prompt_tokens);
  const completion = Number(usageRaw?.completion_tokens);
  const usage = Number.isFinite(prompt) && Number.isFinite(completion) ? { inputTokens: Math.max(0, Math.trunc(prompt)), outputTokens: Math.max(0, Math.trunc(completion)) } : null;
  return { ok: true, calls, text: typeof message.content === "string" ? message.content : null, usage };
}

/**
 * A round of the panel chat on one tool model, STREAMED. worker/ai/toolStream.ts reads the start of
 * the stream to see what the model chose: if it answers, the stream goes on to the member untouched
 * (one call, token by token); if it asks for tools, they are returned for the executor. A refusal
 * (tools or streaming not supported) is "refused" and the rounds run as plain calls; a model that
 * did not start in `firstByteMs`, or went silent, is an "outage" (streamJourneyModelWithTools then
 * asks the next tool model).
 */
async function streamModelWithToolsOnce(
  input: { conversation: Array<{ role: string; content: string }>; tools: unknown[]; maxTokens?: number; signal?: AbortSignal; continueAfter?: ContinueAfter },
  env: Env,
  sessionAffinity: string,
  model: string,
  firstByteMs: number,
): Promise<StreamedRound> {
  const outage: StreamedRound = { kind: "unavailable", reason: "outage" };
  if (!providerHealth.isAvailable(model) || input.signal?.aborted) return outage;
  const useGateway = !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
  const url = useGateway
    ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`
    : `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`;
  let upstream: Response;
  try {
    upstream = model === PREMIUM_CHAT_MODEL ? await streamWithFirstByteTimeout(
      (signal) => streamPremiumChat({ conversation: input.conversation, tools: input.tools, maxTokens: input.maxTokens ?? TURN_MAX_OUTPUT_TOKENS, signal }, { apiKey: env.ANTHROPIC_API_KEY ?? "" }),
      firstByteMs,
      input.signal,
    ) : await fetchStreamingWithFirstByteTimeout(url, {
      method: "POST",
      signal: input.signal,
      headers: {
        Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json",
        ...(useGateway
          ? { "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`, "cf-aig-collect-log-payload": "false", "cf-aig-skip-cache": "true" }
          : {}),
        "x-session-affinity": sessionAffinity.slice(0, 128),
      },
      body: JSON.stringify({
        model: useGateway ? `workers-ai/${model}` : model,
        messages: input.conversation,
        tools: input.tools,
        tool_choice: "auto",
        ...WORKERS_AI_FAIL_FAST,
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0.5,
        // The room the turn's hold has left for this round (worker/ai/toolTurn.ts); never more than the hold covers.
        max_completion_tokens: input.maxTokens ?? TURN_MAX_OUTPUT_TOKENS,
        ...toolModelThinking(model),
      }),
    }, firstByteMs);
  } catch {
    // No answer in time, or none at all: the provider is down (unless the turn itself was cancelled).
    if (!input.signal?.aborted) {
      console.warn(JSON.stringify({ event: "ai_tool_stream_no_first_byte", model }));
      providerHealth.failed(model);
    }
    return outage;
  }
  if (!upstream.ok) {
    await discardUpstream(upstream);
    console.warn(JSON.stringify({ event: "ai_tool_stream_failed", model, status: upstream.status }));
    if (isProviderFault(upstream.status)) providerHealth.failed(model, retryAfterMs(upstream.headers.get("Retry-After")));
    // A refusal (the request, the tools, streaming) may still work as a plain call; an overloaded or failing provider will not.
    return isProviderFault(upstream.status) ? outage : { kind: "unavailable", reason: "refused" };
  }
  const round = await readToolStream(upstream, { continueAfter: input.continueAfter });
  // A stream that went silent is the provider's failure too; anything it did say proves it is up.
  if (round.kind === "unavailable") {
    if (round.reason === "outage" && !input.signal?.aborted) providerHealth.failed(model);
  } else {
    providerHealth.succeeded(model);
  }
  return round;
}

/**
 * The models a tool round may use, in order, each with how long it may take to start. The premium
 * chat model first when its key is set (worker/ai/premiumChat.ts). GLM-5.3 is a paid Workers AI model capped at
 * 20 requests a minute for the whole account; under load it starts in 12–30 s or not at all. GLM-4.7
 * does tool calling too (300 a minute). A model that does not start in time hands the round to the
 * next WITH the tools, instead of handing the answer to a model that has none — the member who asked
 * to book is then told the free times, not "I can't book" (2026-10-24).
 */
const TOOL_ROUND_MODELS: ReadonlyArray<{ model: string; firstByteMs: number }> = [
  { model: PREMIUM_CHAT_MODEL, firstByteMs: FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS },
  { model: JOURNEY_CHAT_MODEL, firstByteMs: FETCH_TIMEOUT.JOURNEY_TOOL_FIRST_BYTE_MS },
  { model: GLM_MODEL, firstByteMs: FETCH_TIMEOUT.TOOL_ROUND_FIRST_BYTE_MS },
];
/**
 * How a Workers AI tool model is asked to reason. GLM-5.3 honours "low" (a few dozen hidden tokens).
 * GLM-4.7 ignores it and reasons ~1,000 hidden tokens (10–25 s) before its first word (measured
 * 2026-10-05), so its rounds switch thinking off — the member is waiting on that first word.
 */
function toolModelThinking(model: string): Record<string, unknown> {
  return model === GLM_MODEL ? { chat_template_kwargs: { enable_thinking: false } } : { reasoning_effort: "low" };
}

/** The tool models to ask now: those configured and not cooling down after a failure (worker/ai/providerHealth.ts). */
function toolRoundModels(env: Env): Array<{ model: string; firstByteMs: number }> {
  return TOOL_ROUND_MODELS.filter((entry) => (entry.model !== PREMIUM_CHAT_MODEL || !!env.ANTHROPIC_API_KEY) && providerHealth.isAvailable(entry.model));
}

/** One plain tool round (worker/ai/toolTurn.ts): the first Workers AI tool model that answers (the premium chat model always streams). */
async function callJourneyModelWithTools(
  input: { conversation: Array<{ role: string; content: string }>; tools: unknown[]; maxTokens: number; signal?: AbortSignal },
  env: Env,
  sessionAffinity: string,
): Promise<ToolRound> {
  let round: ToolRound = { ok: false, calls: [], text: null, usage: null };
  for (const { model, firstByteMs } of toolRoundModels(env).filter((entry) => entry.model !== PREMIUM_CHAT_MODEL)) {
    if (input.signal?.aborted) break;
    round = await callModelWithToolsOnce(input, env, sessionAffinity, model, firstByteMs);
    if (round.ok) return round;
  }
  return round;
}

/**
 * One streamed tool round of the panel chat: the first tool model that starts. A refusal (streaming
 * with tools not supported) is returned as it is — the rounds then run as plain calls; only a model
 * that did not start, or went silent, hands the round to the next.
 */
async function streamJourneyModelWithTools(
  input: { conversation: Array<{ role: string; content: string }>; tools: unknown[]; maxTokens?: number; signal?: AbortSignal; continueAfter?: ContinueAfter },
  env: Env,
  sessionAffinity: string,
): Promise<StreamedRound> {
  for (const { model, firstByteMs } of toolRoundModels(env)) {
    if (input.signal?.aborted) break;
    const round = await streamModelWithToolsOnce(input, env, sessionAffinity, model, firstByteMs);
    if (round.kind === "answer") return { ...round, model };
    // A refusal by the premium chat model is not a reason to drop the tools: the next model gets the round.
    if (round.kind === "round" || (round.reason === "refused" && model !== PREMIUM_CHAT_MODEL)) return round;
  }
  return { kind: "unavailable", reason: "outage" };
}

/** GET /api/ai/tools — what Panfilo.ai may do here, for the dashboard's quick actions. */
async function handleAiToolsList(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!(await allowRateLimit(access.userId, "ai-read", 60, 120, env))) return aiTooManyRequests(60);
  return json({ status: "ok", tools: describeTools(TOOL_DEFINITIONS) });
}

/**
 * POST /api/ai/tools/run { tool, args, confirmToken?, preview?, language? } — one tool call from the
 * dashboard's own buttons, through the same executor the model uses: validated, entitlement- and
 * rate-checked, and a consequential tool runs only with the confirmation the member gave. `preview`
 * is the card the member confirmed, sent back with the token: the executor checks it against the
 * token's signature before reading back a confirm already carried out, and trusts it for nothing else.
 */
async function handleAiToolsRun(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  const { userId, token } = access;
  if (!(await allowRateLimit(userId, "ai-tools-burst", 60, 60, env))) return aiTooManyRequests(60);

  let body: { tool?: unknown; args?: unknown; confirmToken?: unknown; preview?: unknown; language?: unknown; timeZone?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 32 * 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  const language = isPanfiloLanguage(body?.language) ? body.language : "pt";
  const timeZone = typeof body?.timeZone === "string" ? normalizeUserText(body.timeZone, 64) : null;
  const outcome: ToolRunOutcome = await runTool(
    { name: body?.tool, args: body?.args ?? {}, confirmToken: body?.confirmToken, preview: body?.preview },
    toolExecutorDeps(userId, token, language, env, timeZone),
  );
  const status = outcome.status === "ok" || outcome.status === "confirmation_required" ? 200
    : outcome.status === "refused" ? (outcome.code === "rate_limited" ? 429 : outcome.code === "unknown_tool" ? 404 : outcome.code === "entitlement" ? 403 : 400)
    : outcome.code === "not_found" ? 404 : outcome.code === "invalid" ? 400 : 503;
  return json(outcome, status);
}

/**
 * One complete (non-streamed) answer from the journey model chain, for the assessment's JSON:
 * the same providers and fallbacks as a chat turn, read to the end here.
 */
async function callJourneyModelText(
  conversation: Array<{ role: string; content: string }>,
  env: Env,
  sessionAffinity: string,
  maxTokens: number,
): Promise<AssessmentModelCall> {
  const call = await runJourneyModelChain(conversation, env, {
    maxTokens,
    temperature: 0.2,
    sessionAffinity,
    timeoutMs: FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS,
    includeUsage: true,
  });
  if (!call.upstream || !call.upstream.ok || !call.upstream.body) {
    if (call.upstream) await discardUpstream(call.upstream);
    return { ok: false, text: "", usage: null, modelId: call.modelId };
  }
  const result = await readUpstream(call.upstream.body.getReader(), async () => {}, () => false);
  return { ok: result.ended && result.text.length > 0, text: result.text, usage: result.usage, modelId: call.modelId };
}

/**
 * POST /api/ai/assessment { destination?, origin?, purpose?, notes?, language } — the AI
 * immigration assessment (worker/ai/assessment.ts): entitlement, official sources, model, the
 * validated answer recorded with the Worker's signature.
 */
async function handleAiAssessment(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  const { userId, token } = access;
  if (!chatProviderConfigured(env) || !env.AI_REVIEW_SIGNING_KEY || env.AI_REVIEW_SIGNING_KEY.length < 32) {
    console.error("ai_assessment_configuration_missing");
    return json({ error: "A avaliação de imigração está temporariamente indisponível." }, 503);
  }
  if (!(await allowRateLimit(userId, "ai-assessment-burst", 60, 3, env))) return aiTooManyRequests(60);
  if (!(await allowRateLimit(userId, "ai-assessment", 3600, 12, env))) return aiTooManyRequests(3600);

  let body: { destination?: unknown; origin?: unknown; purpose?: unknown; notes?: unknown; language?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 8 * 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  const language = isPanfiloLanguage(body?.language) ? body.language : "pt";
  const sessionAffinity = await chatSessionAffinity(userId, env);
  const str = (value: unknown) => (typeof value === "string" ? value : null);

  return runAssessment({ language, destination: str(body?.destination), origin: str(body?.origin), purpose: str(body?.purpose), notes: str(body?.notes) }, {
    userId,
    now: () => Date.now(),
    loadProfile: async () => {
      const result = await callUserSelect(
        `journey_profiles?select=nationality,origin_country,destination_country,current_country,purpose,goal_type,visa_type,timeline,travel_date,initial_budget,budget_currency,education_level,field_of_study,professional_field,current_job_title,years_of_experience,marital_status,number_of_dependents,legal_status,has_job_offer_in_destination,has_sponsor,has_valid_visa,previous_visa_refusal,monthly_income_range,savings_range&id=eq.${encodeURIComponent(userId)}&limit=1`,
        token,
        env,
      );
      if (!result.ok) return "error";
      return Array.isArray(result.data) && result.data[0] && typeof result.data[0] === "object" ? result.data[0] : null;
    },
    loadSources: async (code) => {
      const result = await callUserSelect(`official_sources?select=id,country_code,topic,authority,title,source_url&is_active=eq.true&country_code=in.(XX,${code})&order=country_code.desc,topic.asc&limit=40`, token, env);
      if (!result.ok || !Array.isArray(result.data)) return null;
      return result.data.filter((row: any) => row && typeof row.id === "string" && typeof row.source_url === "string");
    },
    loadBrain: () => loadBrain(token, env),
    logBrainUsage: (included) => logBrainUsage(token, included, "situation_analysis", env),
    entitlements: async () => {
      const result = await callUserRpc("immitrip_entitlements", {}, token, env);
      return result.ok && result.data && typeof result.data === "object" ? result.data : null;
    },
    usage: {
      begin: (input) => beginAiTurn(token, input, env),
      settle: (input) => settleAiTurn(token, input, env),
      release: (reservationId, reason) => releaseAiTurn(token, reservationId, reason, env),
    },
    modelId: JOURNEY_CHAT_MODEL,
    callModel: ({ conversation, maxTokens }) => callJourneyModelText(conversation, env, sessionAffinity, maxTokens),
    signingKey: env.AI_REVIEW_SIGNING_KEY,
    record: async ({ issuedAtMs, assessment, signature }) => {
      const { ok, status, data } = await callUserRpc("immigration_assessment_record", { p_issued_at_ms: issuedAtMs, p_assessment: assessment, p_signature: signature }, token, env);
      return { ok: ok && data?.success === true, status, id: typeof data?.id === "string" ? data.id : null, code: typeof data?.code === "string" ? data.code : null };
    },
    load: async (id) => {
      const result = await callUserRpc("immigration_assessment_get", { p_id: id }, token, env);
      return result.ok ? result.data : null;
    },
    limitResponse: aiLimitResponse,
    error: (status, message, extra = {}) => json({ error: message, ...extra }, status),
    json: (data) => json(data),
    complianceMessage: COMPLIANCE_LOCK_MESSAGE,
  });
}

/** GET /api/ai/assessment[?id=] — the member's latest stored assessment (or one by id), with its sources. */
async function handleAiAssessmentGet(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  if (!(await allowRateLimit(userId, "relocation-read", 60, 60, env))) return aiTooManyRequests(60);
  const id = url.searchParams.get("id");
  if (id !== null && !isUuid(id)) return json({ error: "Invalid assessment id." }, 400);
  const result = await callUserRpc("immigration_assessment_get", { p_id: id ?? null }, token, env);
  if (!result.ok) return json({ error: "A avaliação está temporariamente indisponível." }, 503);
  return json({ status: "ok", assessment: result.data ?? null });
}

/**
 * GET /api/relocation/dashboard — the Intelligent Immigration Dashboard and the member's
 * entitlements, read as the member in two database calls (relocation_dashboard_v1,
 * immitrip_entitlements). No AI, no cache: it is the member's own state and must be current.
 */
async function handleRelocationDashboard(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  if (!(await allowRateLimit(userId, "relocation-read", 60, 60, env))) return aiTooManyRequests(60);
  const [dashboard, entitlements, invitations, planTasks] = await Promise.all([
    callUserRpc("relocation_dashboard_v1", {}, token, env),
    callUserRpc("immitrip_entitlements", {}, token, env),
    // Organizations (HIMMIH Business, Relocation product) that asked to follow this member's progress; the
    // product may not be deployed yet, so a failure here is an empty list, never a broken page.
    callUserRpc("relocation_case_invitations", {}, token, env),
    // The whole action plan, done tasks included: the dashboard's own list is the next eight, and the plan
    // is the one place the member's tasks live. As the member; a failure leaves the next eight.
    callUserSelect(`journey_tasks?select=${PLAN_TASK_COLUMNS}&user_id=eq.${encodeURIComponent(userId)}&order=created_at.asc&limit=${PLAN_TASK_LIMIT}`, token, env).catch(() => null),
  ]);
  if (!dashboard.ok) {
    console.error(JSON.stringify({ event: "relocation_dashboard_failed", status: dashboard.status }));
    return json({ error: "O painel está temporariamente indisponível." }, 503);
  }
  return json({
    status: "ok",
    dashboard: dashboard.data,
    entitlements: entitlements.ok ? entitlements.data : null,
    employer_invitations: invitations.ok && Array.isArray(invitations.data) ? invitations.data : [],
    tasks_all: planTasks?.ok ? orderedPlanTasks(planTasks.data) : null,
  });
}

/**
 * POST /api/relocation/employer-invitation — the member accepts an organization's invitation
 * to follow the progress of their plan (stage and task counts), or ends the sharing. Their own
 * decision, every time: the database checks the invitation is theirs (relocation_case_respond).
 */
async function handleRelocationEmployerInvitation(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  if (!(await allowRateLimit(userId, "relocation-invitation", 3600, 30, env))) return aiTooManyRequests(3600);
  let body: { case_id?: unknown; accept?: unknown };
  try {
    body = await readBoundedJson<{ case_id?: unknown; accept?: unknown }>(request, 2048);
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." }, error instanceof RangeError ? 413 : 400);
  }
  const caseId = typeof body.case_id === "string" ? body.case_id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(caseId) || typeof body.accept !== "boolean") {
    return json({ error: "Invalid request." }, 400);
  }
  const result = await callUserRpc("relocation_case_respond", { p_case_id: caseId, p_accept: body.accept }, token, env);
  if (!result.ok) {
    const code = String((result.data as { code?: unknown } | null)?.code ?? "");
    const message = String((result.data as { message?: unknown } | null)?.message ?? "");
    if (code === "P0002") return json({ error: "Convite não encontrado." }, 404);
    if (code === "P0003" || /already_sharing/i.test(message)) {
      return json({
        error: "Já partilhas o Painel com outra organização. Termina essa partilha antes de aceitar um novo convite.",
        code: "ALREADY_SHARING",
      }, 409);
    }
    if (code === "22023") return json({ error: "Este convite já não está aberto." }, 409);
    console.error(JSON.stringify({ event: "relocation_invitation_failed", status: result.status, code, message: message.slice(0, 240) }));
    return json({ error: "Não foi possível responder ao convite. Tenta novamente." }, 503);
  }
  return json({ status: "ok", result: result.data });
}

/** A journey file from private storage, refused (unread) above the review size limit. */
async function readJourneyFile(key: string, env: Env): Promise<Uint8Array | null | "too_large"> {
  const object = await env.MEDIA.get(key);
  if (!object) return null;
  if (object.size > REVIEW_MAX_FILE_BYTES) {
    await object.body.cancel();
    return "too_large";
  }
  return new Uint8Array(await object.arrayBuffer());
}

function visionParts(body: unknown): { system: string; prompt: string; mimeType: string; data: string; maxTokens: number; json: boolean } | null {
  if (!body || typeof body !== "object") return null;
  const record = body as {
    systemInstruction?: { parts?: Array<{ text?: unknown }> };
    contents?: Array<{ parts?: Array<{ text?: unknown; inlineData?: { mimeType?: unknown; data?: unknown } }> }>;
    generationConfig?: { maxOutputTokens?: unknown; responseMimeType?: unknown };
  };
  const system = record.systemInstruction?.parts?.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n") ?? "";
  const parts = record.contents?.[0]?.parts ?? [];
  const prompt = parts.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n");
  const file = parts.find((part) => typeof part?.inlineData?.data === "string" && typeof part.inlineData.mimeType === "string");
  if (!prompt.trim() || !file?.inlineData) return null;
  const maxTokens = typeof record.generationConfig?.maxOutputTokens === "number" ? record.generationConfig.maxOutputTokens : REVIEW_MAX_OUTPUT_TOKENS;
  return {
    system,
    prompt,
    mimeType: file.inlineData.mimeType as string,
    data: file.inlineData.data as string,
    maxTokens,
    json: record.generationConfig?.responseMimeType === "application/json",
  };
}

/**
 * One vision call. The premium reader goes first when its key is set and the type is one it accepts.
 * A verdict the review cannot parse, or no answer at all, falls through to the document model.
 * A transient failure of that model is retried once.
 */
async function callJourneyVision(body: unknown, env: Env): Promise<VisionCall> {
  const parts = visionParts(body);
  if (parts && env.ANTHROPIC_API_KEY) {
    try {
      const premium = await askPremiumVision(
        { system: parts.system, prompt: parts.prompt, mimeType: parts.mimeType, data: parts.data, maxTokens: parts.maxTokens },
        { apiKey: env.ANTHROPIC_API_KEY },
      );
      if (premium && (!parts.json || parseDocumentReview(premium.text))) {
        return { ok: true, status: 200, text: premium.text, usage: premium.usage, modelId: PREMIUM_CHAT_MODEL };
      }
    } catch {
      console.warn(JSON.stringify({ event: "ai_review_premium_unavailable" }));
    }
  }

  let lastStatus = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await callGenerationModel(REVIEW_MODEL, body, env);
      const content = data?.candidates?.[0]?.content?.parts ?? [];
      const text = content.filter((p: any) => !p?.thought).map((p: any) => p?.text ?? "").join("");
      const meta = data?.usageMetadata;
      const input = Number(meta?.promptTokenCount);
      const output = Number(meta?.candidatesTokenCount ?? 0) + Number(meta?.thoughtsTokenCount ?? 0);
      const usage = Number.isFinite(input) && Number.isFinite(output) ? { inputTokens: input, outputTokens: output } : null;
      return { ok: true, status: 200, text, usage, modelId: REVIEW_MODEL_ID };
    } catch (error) {
      lastStatus = Number((error as any)?.status) || 0;
      if (!isTransientGenerationFailure(lastStatus)) break;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }
  return { ok: false, status: lastStatus, text: "", usage: null };
}

function aiLimitResponse(limit: TurnLimit): Response {
  return usageErrorResponse({
    ok: false,
    status: 429,
    error: `${LIMIT_MESSAGES[limit.type] ?? LIMIT_MESSAGES.credits} Compra créditos extra ou faz upgrade do teu plano em "Créditos de IA" para continuares.`,
    limit,
  });
}

/**
 * POST /api/ai/turn — one v2 turn of a journey Panfilo.ai chat (worker/ai/turn.ts):
 *   { assistant: "discovery", message, language, clientDateTime, clientTimeZone }
 *     the Painel de Viagem chat — the discovery conversation with the plan's typed tools
 *     (worker/ai/panelTurn.ts)
 *   { assistant: "interview", role, mode, message, documentId?, language, … }
 *   { assistant: "dashboard", … } — the Relocação tab's former chat, kept only so a browser that
 *     still sends it is answered; the panel has the two chats above and no third.
 * The browser sends the new message only: the server owns the prompt, the history and the money.
 */
async function handleAiTurn(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  if (!chatProviderConfigured(env)) {
    console.error("chat_provider_configuration_missing");
    return json({ error: "O assistente de IA está temporariamente indisponível." }, 503);
  }
  const { userId, token } = access;
  if (!(await allowRateLimit(userId, "ai-turn-burst", 60, 30, env))) return aiTooManyRequests(60);
  // The same hourly budget as /api/chat: one user, one allowance, whichever path they use.
  if (!(await allowChatRequest(userId, env))) {
    return json(
      { error: "Chegaste ao limite de mensagens de IA por hora. Tenta novamente daqui a pouco.", retry_after: 3600 },
      429,
      { "Retry-After": "3600" }
    );
  }

  let body: {
    assistant?: unknown; message?: unknown; language?: unknown; clientDateTime?: unknown; clientTimeZone?: unknown;
    role?: unknown; mode?: unknown; documentId?: unknown; clientMessageId?: unknown; event?: unknown; jobId?: unknown;
  };
  try {
    body = await readBoundedJson<typeof body>(request, 256 * 1024);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isTurnAssistant(body?.assistant) && body?.assistant !== "dashboard") return json({ error: "Unknown assistant." }, 400);
  // Modo PANFILO.ai: a specialist answered and the panel asks Panfilo to say so (worker/ai/panfiloUpdate.ts).
  // Only the panel's chat takes it, and only a well-formed event: the question is the server's, never the page's.
  const panfiloEvent = body.event === undefined ? null : readPanfiloEvent(body.event);
  if (body.event !== undefined && (!panfiloEvent || body.assistant !== "discovery")) return json({ error: "Invalid event." }, 400);
  const message = panfiloEvent ? "" : normalizeUserText(typeof body.message === "string" ? body.message : "", AI_LIMITS.messageMaxChars);
  if (!panfiloEvent && !message.trim()) return json({ error: "No message provided." }, 400);
  // The marker says "the platform wrote this": a member's own message never starts with it.
  if (isPanfiloUpdateMessage(message.trimStart())) return json({ error: "Invalid message." }, 400);
  // CV-for-job: browser sends title-only message + jobId; Worker attaches `/jobs/{uuid}` for tools
  // and stores the clean bubble so the vacancy UUID never appears in the member-facing chat.
  const jobId = isUuid(body.jobId) ? body.jobId.toLowerCase() : null;
  const modelMessage = jobId ? withTalentJobPathForModel(message, jobId) : message;
  // CV asks need save_talent_profile on the Worker tool path. The trip agent has no form tools
  // and invents blank Europass skeletons — keep PANFILO_RUNTIME on for everything else.
  if (body.assistant === "discovery" && !panfiloEvent && runtimeOwnsTurn(env) && !isPanfiloCvAsk(modelMessage)) {
    return delegateAgentTurn({
      env,
      token,
      userId,
      message: modelMessage,
      agent: "trip_agent",
      conversationId: tripConversationId(userId),
      clientMessageId: typeof body.clientMessageId === "string" ? body.clientMessageId : null,
    });
  }
  const language = isPanfiloLanguage(body.language) ? body.language : "pt";
  // The user's "now", in their time zone and language, for the system prompt's state section.
  // (It used to be appended to the user's message, and models echoed it back as a visible line.)
  const clientDateTime = typeof body.clientDateTime === "string" ? normalizeUserText(body.clientDateTime, 100) : null;
  const clientTimeZone = typeof body.clientTimeZone === "string" ? normalizeUserText(body.clientTimeZone, 100) : null;
  const now = formatPromptNow(clientDateTime, clientTimeZone, language);

  // The browser's id for this question, reused on every retry of it (worker/ai/turn.ts): a uuid or nothing.
  // An event turn's question and id are the server's (set in the panel's branch below).
  let turnMessage = modelMessage;
  let turnStoreMessage = jobId ? message : null;
  let turnQuestionId = typeof body.clientMessageId === "string" ? body.clientMessageId : null;

  const sessionAffinity = await chatSessionAffinity(userId, env);
  const error = (status: number, text: string, headers: Record<string, string> = {}, code?: string) =>
    json(code ? { error: text, code } : { error: text }, status, headers);
  const text: TextModelDeps = {
    modelId: JOURNEY_CHAT_MODEL,
    callModel: ({ conversation, maxTokens, temperature, signal }) => runJourneyModelChain(conversation, env, {
      maxTokens,
      temperature,
      sessionAffinity,
      timeoutMs: FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS,
      includeUsage: true,
      signal,
    }),
    boundHistory: (messages) => sanitizeChatMessages(messages),
    error,
  };
  // What the platform has for what the user said (worker/ai/platformContext.ts), read as the user.
  const findPlatform = (userMessages: string[]) =>
    findPlatformItemsWithin(readPlatformQuery(userMessages), platformSources(token, env));

  let plan: TurnPlan;
  if (body.assistant === "interview") {
    if (!isInterviewRole(body.role) || !isInterviewMode(body.mode)) return json({ error: "Invalid interview role or mode." }, 400);
    if (body.documentId !== undefined && body.documentId !== null && !isUuid(body.documentId)) {
      return json({ error: "Invalid document id." }, 400);
    }
    const documentId = isUuid(body.documentId) ? body.documentId.toLowerCase() : null;
    if (documentId && (!env.AI_GATEWAY_ID || !env.CF_AI_GATEWAY_TOKEN)) {
      return json({ error: "A análise de documentos está temporariamente indisponível." }, 503);
    }
    plan = interviewPlan({ language, now, role: body.role, mode: body.mode, documentId }, {
      ...text,
      userId,
      loadProfile: () => loadInterviewProfile(token, userId, env),
      loadBrain: () => loadBrain(token, env),
      logBrainUsage: (included) => logBrainUsage(token, included, "interview_chat", env),
      waitUntil: (promise) => ctx.waitUntil(promise),
      loadLegacy: legacyLoaderFor("interview", token, userId, env),
      loadDocument: (id) => loadReviewDocument(token, id, env),
      readFile: (key) => readJourneyFile(key, env),
      visionModelId: env.ANTHROPIC_API_KEY ? PREMIUM_CHAT_MODEL : REVIEW_MODEL_ID,
      callVision: (visionBody) => callJourneyVision(visionBody, env),
      findPlatform,
    });
  } else if (body.assistant === "dashboard") {
    // DEPRECATED — the Relocação tab's former chat: the same money, lock and stream, plus the typed
    // tools (worker/ai/toolTurn.ts). The panel's own chat (assistant "discovery") does all this and
    // more; remove this branch once no browser still sends "dashboard".
    const executor = toolExecutorDeps(userId, token, language, env);
    plan = dashboardPlan({ language, now }, {
      ...text,
      loadDashboard: async () => {
        const result = await callUserRpc("relocation_dashboard_v1", {}, token, env);
        return result.ok ? result.data : null;
      },
      loadBrain: () => loadBrain(token, env),
      logBrainUsage: (included) => logBrainUsage(token, included, "discovery_chat", env),
      waitUntil: (promise) => ctx.waitUntil(promise),
      callModelWithTools: (input) => callJourneyModelWithTools(input, env, sessionAffinity),
      runTool: (name, args) => runTool({ name, args }, executor),
    });
  } else {
    // The Painel de Viagem chat: the discovery conversation with the plan's typed tools — the one
    // general Panfilo.ai of the panel (worker/ai/panelTurn.ts). The member's time zone is what the
    // times it offers (a booking's free slots) are read in.
    const executor = toolExecutorDeps(userId, token, language, env, clientTimeZone);
    if (panfiloEvent) {
      const quotesTool = TOOL_DEFINITIONS.find((tool) => tool.name === "get_quote_requests");
      const update = await panfiloUpdateTurn(userId, panfiloEvent.recipientId, {
        readRequests: async () => {
          const result = await callUserRpc("panfilo_requests_mine", { p_request_id: null, p_limit: 20 }, token, env);
          return result.ok ? result.data : null;
        },
        readForModel: async (requestId) => {
          const outcome = await runTool({ name: "get_quote_requests", args: { request_id: requestId } }, executor);
          return outcome.status === "ok" && quotesTool?.forModel ? quotesTool.forModel(outcome.result) : null;
        },
      });
      // Nothing (any more) to explain: no turn, nothing reserved, nothing stored.
      if (!update) return new Response(null, { status: 204, headers: SECURITY_HEADERS });
      turnMessage = update.message;
      turnStoreMessage = null;
      turnQuestionId = update.questionId;
    }
    // Additive specialists (R0/R1): PANFILO_SPECIALISTS=all enables packs; "off" → specialist null
    // → withSpecialistFocusPrompt is identity. Product agent stays trip/business.
    const specialist = resolvePanfiloSpecialist({
      message: turnMessage,
      productAgent: "trip_agent",
      enabled: parseSpecialistFlags(env.PANFILO_SPECIALISTS),
    });
    plan = await panelPlan({ language, now, specialist }, {
      ...text,
      loadState: () => loadDiscoveryState(token, userId, env),
      findPlatform,
      loadLegacy: legacyLoaderFor("discovery", token, userId, env),
      logBrainUsage: (included) => logBrainUsage(token, included, "discovery_chat", env),
      waitUntil: (promise) => ctx.waitUntil(promise),
      loadDashboard: async () => {
        const result = await callUserRpc("relocation_dashboard_v1", {}, token, env);
        return result.ok ? result.data : null;
      },
      callModelWithTools: (input) => callJourneyModelWithTools(input, env, sessionAffinity),
      streamRound: (input) => streamJourneyModelWithTools(input, env, sessionAffinity),
      runTool: (name, args) => runTool({ name, args }, executor),
    });
  }

  return runAssistantTurn(turnMessage, plan, {
    assistant: assistantObjectCall(env, userId),
    usage: {
      begin: (input) => beginAiTurn(token, input, env),
      settle: (input) => settleAiTurn(token, input, env),
      release: (reservationId, reason) => releaseAiTurn(token, reservationId, reason, env),
    },
    limitResponse: aiLimitResponse,
    error,
    sseHeaders: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", ...SECURITY_HEADERS },
    complianceMessage: COMPLIANCE_LOCK_MESSAGE,
    waitUntil: (promise) => ctx.waitUntil(promise),
  }, turnQuestionId, turnStoreMessage ? { storeMessage: turnStoreMessage } : undefined);
}

/**
 * POST /api/ai/document-review { documentId, language } — the Documents tab's AI analysis, run
 * by the server from the stored file, recorded as a signed verdict. See worker/ai/documentReview.ts.
 */
async function handleAiDocumentReview(request: Request, env: Env): Promise<Response> {
  const access = await aiAssistantAccess(request, env);
  if (access instanceof Response) return access;
  const { userId, token } = access;
  if (!env.AI_REVIEW_SIGNING_KEY || env.AI_REVIEW_SIGNING_KEY.length < 32 || !env.AI_GATEWAY_ID || !env.CF_AI_GATEWAY_TOKEN) {
    console.error("ai_review_configuration_missing");
    return json({ error: "A análise de documentos está temporariamente indisponível." }, 503);
  }
  if (!(await allowRateLimit(userId, "ai-review-burst", 60, 6, env))) return aiTooManyRequests(60);
  if (!(await allowRateLimit(userId, "ai-review", 3600, 40, env))) return aiTooManyRequests(3600);

  let body: { documentId?: unknown; language?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 2048);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isUuid(body?.documentId)) return json({ error: "Invalid document id." }, 400);
  const language = isPanfiloLanguage(body.language) ? body.language : "pt";

  return runDocumentReview({ documentId: body.documentId.toLowerCase(), language }, {
    userId,
    loadDocument: (documentId) => loadReviewDocument(token, documentId, env),
    loadContext: () => loadReviewContext(token, userId, env),
    readFile: (key) => readJourneyFile(key, env),
    logBrainUsage: (brain) => logBrainUsage(token, brain, "document_analysis", env),
    usage: {
      begin: (input) => beginAiTurn(token, input, env),
      settle: (input) => settleAiTurn(token, input, env),
      release: (reservationId, reason) => releaseAiTurn(token, reservationId, reason, env),
    },
    modelId: env.ANTHROPIC_API_KEY ? PREMIUM_CHAT_MODEL : REVIEW_MODEL_ID,
    callVision: (visionBody) => callJourneyVision(visionBody, env),
    signingKey: env.AI_REVIEW_SIGNING_KEY,
    record: async ({ documentId, storageKey, issuedAtMs, review, signature }) => {
      const { ok, status, data } = await callUserRpc("journey_record_ai_review", {
        p_document_id: documentId,
        p_storage_key: storageKey,
        p_issued_at_ms: issuedAtMs,
        p_review: review,
        p_signature: signature,
      }, token, env);
      return { ok: ok && data?.success === true, status, code: typeof data?.code === "string" ? data.code : null };
    },
    limitResponse: aiLimitResponse,
    error: (status, message) => json({ error: message }, status),
    json: (data) => json(data),
    complianceMessage: COMPLIANCE_LOCK_MESSAGE,
    fallbackUserName: (lang) => USER_SINGULAR[lang] ?? USER_SINGULAR.pt,
    now: () => Date.now(),
  });
}

// --- Generation request payload translation (SDK-shaped request → REST v1beta) ---
export function normalizeContents(contents: any): any[] {
  return sanitizeAiContents(contents);
}
export function buildRestBody(contents: any, config: any): any {
  const body: any = { contents: normalizeContents(contents) };
  const gc: any = { maxOutputTokens: MAX_GENERATION_TOKENS };
  if (typeof config?.temperature === "number" && Number.isFinite(config.temperature)) gc.temperature = Math.min(2, Math.max(0, config.temperature));
  if (typeof config?.topP === "number" && Number.isFinite(config.topP)) gc.topP = Math.min(1, Math.max(0, config.topP));
  if (typeof config?.maxOutputTokens === "number" && Number.isFinite(config.maxOutputTokens)) {
    gc.maxOutputTokens = Math.min(MAX_GENERATION_TOKENS, Math.max(1, Math.trunc(config.maxOutputTokens)));
  }
  if (config?.responseMimeType === "application/json" || config?.responseMimeType === "text/plain") gc.responseMimeType = config.responseMimeType;
  if (Object.keys(gc).length) body.generationConfig = gc;
  const systemInstruction = sanitizeAiSystemInstruction(config?.systemInstruction);
  if (systemInstruction) body.systemInstruction = { parts: [{ text: systemInstruction }] };
  return body;
}

/** A failed generation call worth trying again: a timeout or network error (no status), 429 or 5xx. */
export function isTransientGenerationFailure(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/**
 * Where a generation call goes and with which headers. Prefer routing through the AI Gateway, which holds the provider
 * key as a managed Provider Key (Secrets Store) — the raw key never has to live in this Worker's own secrets. Falls
 * back to calling the provider directly with GEMINI_API_KEY only if the gateway isn't configured.
 */
function generationRequest(model: string, method: "generateContent" | "streamGenerateContent", body: unknown, env: Env): { url: string; init: RequestInit } {
  const useGateway = !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
  const query = method === "streamGenerateContent" ? "?alt=sse" : "";
  const url = useGateway
    ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/google-ai-studio/v1beta/models/${model}:${method}${query}`
    : `https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}${query ? `${query}&` : "?"}key=${env.GEMINI_API_KEY}`;
  return {
    url,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(useGateway
          ? {
              "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
              "cf-aig-collect-log-payload": "false",
              "cf-aig-skip-cache": "true",
            }
          : {}),
      },
      body: JSON.stringify(body),
    },
  };
}

/** The whole generateContent response (text AND usageMetadata, which the v2 review settles from). */
async function callGenerationModel(model: string, body: any, env: Env): Promise<any> {
  const { url, init } = generationRequest(model, "generateContent", body, env);
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT.REVIEW_MS) });
  if (!r.ok) {
    await discardUpstream(r);
    const err = new Error("GENERATION_UPSTREAM_ERROR");
    (err as any).status = r.status;
    throw err;
  }
  return (await r.json()) as any;
}

// A request counts as "vision" if any part carries inline/file image data — charged the same
// as gemini_generate today (see ai_credit_costs seed data) but tracked separately in the
// ledger's `feature` column for reporting.
function isVisionRequest(contents: any[]): boolean {
  try {
    return contents.some(
      (c) =>
        Array.isArray(c?.parts) &&
        c.parts.some((p: any) => p?.inlineData || p?.inline_data || p?.fileData || p?.file_data)
    );
  } catch {
    return false;
  }
}

async function handleGenerate(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  if (await hasPendingCompliance(token, env)) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE }, 423);
  }

  if (!(await allowRequest(userId, env))) {
    return json({ error: "Too many AI requests. Please wait a moment.", retry_after: 60 }, 429, {
      "Retry-After": "60",
    });
  }

  let requestBody: { model?: string; contents?: any; config?: any };
  try {
    requestBody = await readBoundedJson<typeof requestBody>(request);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "Request body too large." }, 413);
    return json({ error: "Invalid request body." }, 400);
  }
  const { model, contents, config } = requestBody;
  if (model !== undefined && (typeof model !== "string" || !ALLOWED_GENERATION_MODELS.has(model))) {
    return json({ error: "Unsupported AI model." }, 400);
  }
  // An attachment the sanitizer had to drop (too large, unreadable type, malformed) used to
  // vanish silently: the request went on with the prompt text alone and the model "analysed"
  // a document it never received. Refuse instead — before any usage is consumed.
  const { droppedAttachments } = sanitizeAiContentsWithReport(contents);
  if (droppedAttachments > 0) {
    console.warn("generate_attachment_rejected", { dropped: droppedAttachments });
    return json({ error: ATTACHMENT_REJECTED_MESSAGE, code: "attachment_rejected" }, 422);
  }
  const body = buildRestBody(contents, config);
  // The server's own rules go first, ahead of any instruction the caller supplied.
  body.systemInstruction = { parts: [{ text: withServerSafetyRules(body.systemInstruction?.parts?.[0]?.text) }] };
  const feature: AIFeature = isVisionRequest(body.contents) ? AI_FEATURE.vision : AI_FEATURE.generate;
  const promptText = JSON.stringify(body.contents ?? "").replace(/"data"\s*:\s*"[^"]*"/g, "");
  const opened = await beginAiTurn(token, {
    feature,
    // The hold uses the dearer model the cascade may fall through to. The charge uses the one that answered.
    modelId: CHAT_FALLBACK_MODEL,
    estimatedInputTokens: Math.ceil(promptText.length / 3) + (feature === AI_FEATURE.vision ? 4000 : 0),
    maxOutputTokens: 4096,
  }, env);
  if (!opened.ok) {
    if (opened.kind === "limit") return aiLimitResponse(opened.limit);
    if (opened.kind === "compliance") return json({ error: COMPLIANCE_LOCK_MESSAGE }, 423);
    return json({ error: "O assistente de IA está temporariamente indisponível." }, opened.status === 400 ? 400 : 503);
  }

  // Model cascade to survive timeouts and 429/5xx. Flash-Lite goes first: measured 2026-10-05,
  // gemini-3.5-flash took 25–93 s through the gateway (past the 25 s timeout, so every
  // generation failed) while 3.1 Flash-Lite answered in 3–6 s. The requested model stays as the
  // fallback. (2.5 and 1.5 are retired — Google answers 404 for them.)
  const cascade = Array.from(new Set(["gemini-3.1-flash-lite", model || "gemini-3.5-flash"])).slice(0, MAX_GENERATION_CASCADE_ATTEMPTS);
  // The answer is read as it is written: a long one (the interview preparation) is waited for while the model
  // writes, within one deadline for the whole cascade (worker/ai/generationStream.ts).
  const deadline = Date.now() + FETCH_TIMEOUT.GENERATE_DEADLINE_MS;

  let lastError: any = null;
  for (let attempt = 0; attempt < cascade.length && Date.now() < deadline; attempt++) {
    const chosen = cascade[attempt];
    try {
      const { url, init } = generationRequest(chosen, "streamGenerateContent", body, env);
      const generated = await callGenerationStreamed(url, init, { firstByteMs: FETCH_TIMEOUT.GENERATE_FIRST_BYTE_MS, idleMs: FETCH_TIMEOUT.GENERATE_IDLE_MS, deadline });
      const counted = generated.usage ?? {
        inputTokens: Math.ceil(promptText.length / 4) + (feature === AI_FEATURE.vision ? 1000 : 0),
        outputTokens: Math.max(1, Math.ceil(generated.text.length / 4)),
      };
      const settled = await settleAiTurn(token, {
        reservationId: opened.reservationId,
        inputTokens: counted.inputTokens,
        outputTokens: counted.outputTokens,
        modelId: chosen === "gemini-3.5-flash" ? CHAT_FALLBACK_MODEL : REVIEW_MODEL_ID,
        tokensEstimated: !generated.usage,
        promptVersion: "generate@1",
      }, env);
      // The settled snapshot rides in the JSON body — the client updates its session/week banner from it.
      return json({ text: generated.text, usage: settled.ok ? settled.usage : opened.usage });
    } catch (error: any) {
      lastError = error;
      // A timeout or network failure is as transient as a 503: the next model may answer.
      if (!isTransientGenerationFailure(Number(error?.status) || 0)) break; // bad request etc.
      await new Promise((res) => setTimeout(res, Math.min(2 ** attempt * 500, 4000)));
    }
  }
  // Every cascade attempt failed — no content was ever delivered, so the hold goes back.
  await releaseAiTurn(token, opened.reservationId, "Generation failed", env);
  // Preserve operational status without persisting prompts, document payloads, provider
  // response bodies, credential-bearing URLs, or exception messages.
  console.error("generation_cascade_exhausted", { status: Number(lastError?.status ?? 0) });
  return json({ error: "Não foi possível gerar o conteúdo. Tenta novamente em instantes." }, 500);
}

export function extFromName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "bin";
}

// --- HMAC-signed, time-limited URLs for PRIVATE objects (e.g. documents) ---
async function hmacHex(data: string, secret: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function encodeKeyPath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

export async function makeSignedUrl(origin: string, key: string, env: Env, ttl = SIGNED_URL_TTL): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const sig = await hmacHex(`${key}:${exp}`, env.SIGNING_SECRET);
  return `${origin}/private/${encodeKeyPath(key)}?exp=${exp}&sig=${sig}`;
}

// Constant-time string compare, so the private-URL signature check below leaks no timing
// information about a partial match.
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySignature(key: string, exp: string | null, sig: string | null, env: Env): Promise<boolean> {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacHex(`${key}:${exp}`, env.SIGNING_SECRET);
  return timingSafeEqual(expected, sig);
}

// --- Service-role RPC call — ONLY used by the push cleanup (`push_forget_token`, in the database-event route below).
// Never call this with anything other than SUPABASE_SERVICE_ROLE_KEY, and never from any user-facing path. ---
// (The card payments, HIMMIH Ads and video mentoring each have their own separately allowlisted service-role helper —
// paymentsServiceRpc in worker/billing/payments/service.ts, adsServiceRpc in worker/ads/api.ts, mentoringServiceRpc in
// worker/mentoring/api.ts — and this one is deliberately not shared with them.)
async function callServiceRoleRpc(
  fn: string,
  args: Record<string, unknown>,
  env: Env
): Promise<{ ok: boolean; status: number; data: any }> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY as string,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) console.error(`${fn} (service_role) failed:`, r.status, data);
  return { ok: r.ok, status: r.status, data };
}

/**
 * Uploads: bytes → R2 → { key, url }.
 *
 * Two wire shapes (same measurement rules either way):
 *   1. RAW body (preferred): `Content-Type` is the media type, `X-Upload-Bucket` names the
 *      prefix, optional `X-Upload-Visibility` / `X-Upload-Filename`. Same security as multipart
 *      — signature check, image profile (`measureImage` / `judgeImage` / re-encode), rate
 *      limits, compliance lock, R2 put. Raw avoids edge HTML challenges that never reached
 *      this Worker for multipart story photos (measured: zero `/api/upload` hits for days
 *      while story-video raw parts still succeeded).
 *   2. multipart/form-data `{ file, bucket, visibility? }` — kept for older clients and tests.
 *
 * Failures always return JSON. An uncaught throw becomes Cloudflare's HTML 500 / challenge
 * page, which the tray surfaces as the opaque English "Upload failed."
 */
async function handleUpload(request: Request, env: Env, origin: string): Promise<Response> {
  try {
    return await handleUploadInner(request, env, origin);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Upload route failed:", message);
    if (/10042|enable R2|NotEntitled/i.test(message)) {
      return json({ error: "Media storage is temporarily unavailable.", code: "storage_unavailable" }, 503);
    }
    return json({ error: "Upload could not be stored.", code: "upload_failed" }, 500);
  }
}

async function handleUploadInner(request: Request, env: Env, origin: string): Promise<Response> {
  const token = getBearerToken(request);
  // Storage is spent here: confirmed with Auth whatever AUTH_REMOTE_CHECK says.
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  // Multipart overhead is small, but allow it in addition to the exact file cap.
  if (contentLengthExceeds(request, MAX_UPLOAD_BYTES + 1024 * 1024)) {
    return json({ error: "Upload too large." }, 413);
  }

  const declaredType = request.headers.get("Content-Type") || "";
  const isMultipart = /multipart\/form-data/i.test(declaredType);

  let file: File;
  let bucket: string;
  let isPrivate: boolean;

  try {
    const raw = await readBoundedBody(request, MAX_UPLOAD_BYTES + 1024 * 1024);
    if (isMultipart) {
      const form = await new Response(raw, {
        headers: { "Content-Type": declaredType },
      }).formData();
      const part = form.get("file");
      if (!(part instanceof File)) return json({ error: "Missing file." }, 400);
      file = part;
      bucket = String(form.get("bucket") || "");
      isPrivate = String(form.get("visibility") || "public") === "private";
    } else {
      // Raw body: bucket/visibility travel as headers so WAF never parses multipart.
      const url = new URL(request.url);
      bucket = (request.headers.get("X-Upload-Bucket") || url.searchParams.get("bucket") || "").trim();
      isPrivate = (request.headers.get("X-Upload-Visibility") || "public").toLowerCase() === "private";
      const filename = (request.headers.get("X-Upload-Filename") || "upload").slice(0, 180);
      const mediaType = normalizeUploadType(declaredType);
      file = new File([raw], filename, { type: mediaType || "application/octet-stream" });
    }
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Upload too large." : "Invalid upload body." }, error instanceof RangeError ? 413 : 400);
  }

  // A locked account may upload exactly one thing: the public avatar copy of the
  // forced camera capture. Everything else would be free R2 storage for a user
  // who is supposed to be unable to act on the platform.
  if ((bucket !== "avatars" || isPrivate) && (await hasPendingCompliance(token, env))) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE }, 423);
  }

  if (!ALLOWED_UPLOAD_BUCKETS.has(bucket)) return json({ error: "Unsupported upload bucket." }, 400);
  // A story image, publicity media, and a business profile image are publishes.
  // Avatars and journey files stay available.
  if (bucket === "stories" || bucket === "publicity-screens" || bucket === "publicity" || bucket === "business_profile_images") {
    const refused = await refuseIfCannotPublish(userId, token, env);
    if (refused) return refused;
  }
  if (bucket === "accommodation-photos") {
    const refused = await refuseIfCannotCreateListing(userId, token, env);
    if (refused) return refused;
  }
  if (bucket === "chat_images") {
    const refused = await refuseIfCannotMessage(userId, token, env);
    if (refused) return refused;
  }
  if (bucket === "group-images" || bucket === "message-images" || bucket === "audios") {
    const refused = await refuseIfCannotComment(userId, token, env);
    if (refused) return refused;
  }
  if (file.size > MAX_UPLOAD_BYTES) return json({ error: "File too large (max 25MB)." }, 413);
  // The declared type is matched WITHOUT its parameters: a browser's MediaRecorder reports
  // `audio/mp4` on iOS and `audio/webm;codecs=opus` on Chrome, and the allow-list names
  // media types, not codec strings. What is stored is the bare type; the bytes are still
  // measured against it below (hasExpectedFileSignature), so the parameter carries no trust.
  const contentType = normalizeUploadType(file.type);
  if (!ALLOWED_UPLOAD_TYPES.includes(contentType)) {
    return json({ error: `Unsupported file type: ${contentType}` }, 415);
  }
  // Voice notes (group chat, audio posts, audio comments) are the only audio the platform
  // accepts. The shared recorder caps them at two minutes near 32 kbps (src/lib/voiceNote.ts),
  // so anything larger is not a voice note. Keeps feeds and chats from carrying heavy audio.
  if (contentType.startsWith("audio/") && file.size > AUDIO_UPLOAD_MAX_BYTES) {
    return json({ error: "Voice notes must be 2 MB or less." }, 413);
  }
  if (bucket === TALENT_CV_BUCKET && (!isPrivate || contentType !== "application/pdf" || file.size > TALENT_CV_MAX_BYTES)) {
    return json({ error: "CVs must be private PDF files of 5 MB or less." }, 415);
  }
  if (bucket === TALENT_PHOTO_BUCKET && (isPrivate || !TALENT_PHOTO_TYPES[contentType] || file.size > TALENT_CV_MAX_BYTES)) {
    return json({ error: "Profile photos must be JPEG, PNG or WebP images of 5 MB or less." }, 415);
  }
  if (bucket === SPECIALIST_DOCS_BUCKET && (!isPrivate || !contentType.startsWith("image/") || file.size > TALENT_CV_MAX_BYTES)) {
    return json({ error: "Verification documents must be private images of 5 MB or less." }, 415);
  }
  if (!(await hasExpectedFileSignature(file, contentType))) {
    return json({ error: "File content does not match its declared type." }, 415);
  }
  if (!(await allowRateLimit(userId, "upload-count", 3600, UPLOAD_RATE_LIMIT_MAX, env))) {
    return json({ error: "Too many uploads. Please try again later.", retry_after: 3600 }, 429, { "Retry-After": "3600" });
  }
  if (!(await allowRateLimit(userId, "upload-bytes", 86400, UPLOAD_DAILY_BYTES_MAX, env, file.size))) {
    return json({ error: "Daily upload quota exceeded. Please try again tomorrow.", retry_after: 86400 }, 429, { "Retry-After": "86400" });
  }

  // IMAGES. What is stored is decided by what the file MEASURES, never by what the request
  // says about it: the format and pixel dimensions are read out of the bytes, an image
  // inside the profile is kept as sent, one outside it is re-encoded here on the server,
  // and one that cannot be read or re-encoded is refused. See worker/imageProfile.ts.
  let body: ReadableStream | Uint8Array = file.stream();
  let storedType = contentType;
  let extension = bucket === TALENT_CV_BUCKET ? "pdf" : extFromName(file.name);
  if (contentType.startsWith("image/")) {
    if (file.size > IMAGE_HARD_LIMITS.MAX_INPUT_BYTES) {
      return json({ error: "Imagem demasiado grande (máx. 15 MB).", code: "image_too_large" }, 413);
    }
    const profile = isPrivate ? IMAGE_PROFILES.document : IMAGE_PROFILES.standard;
    let bytes = new Uint8Array(await file.arrayBuffer());
    let measured = measureImage(bytes);
    const verdict = judgeImage(measured, bytes.byteLength, profile);
    if (verdict.action === "reject") {
      return json({ error: imageUploadMessage(verdict.reason), code: verdict.reason }, 415);
    }
    if (verdict.action === "normalize") {
      const normalized = await normalizeImage(env.IMAGES, bytes, profile);
      if (!normalized) {
        return json({ error: imageUploadMessage("image_not_optimized"), code: "image_not_optimized" }, 415);
      }
      bytes = normalized;
      measured = measureImage(bytes);
    }
    const stored = measured ? storedImageType(measured.format) : null;
    if (!stored) return json({ error: imageUploadMessage("image_unreadable"), code: "image_unreadable" }, 415);
    body = bytes;
    storedType = stored.contentType;
    extension = stored.extension;
  } else if (contentType === "video/webm") {
    // A container this Worker cannot parse is a video it cannot measure, and an unmeasured
    // video is exactly what the delivery profile exists to keep out.
    return json({ error: shortsProbeMessage("delivery_codec"), code: "delivery_codec" }, 415);
  }

  // Keys are namespaced by user so deletes/ownership are enforceable.
  const name = `${crypto.randomUUID()}.${extension}`;
  const key = isPrivate ? `${PRIVATE_PREFIX}${bucket}/${userId}/${name}` : `${bucket}/${userId}/${name}`;

  try {
    await env.MEDIA.put(key, body, { httpMetadata: { contentType: storedType } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    // Cloudflare R2 10042: the account has no R2 entitlement (dashboard must enable the product).
    console.error("R2 put failed for upload:", message);
    if (/10042|enable R2|NotEntitled/i.test(message)) {
      return json({ error: "Media storage is temporarily unavailable.", code: "storage_unavailable" }, 503);
    }
    return json({ error: "Media storage is temporarily unavailable.", code: "storage_unavailable" }, 503);
  }

  // Chat / group photos: store a tiny LQIP sibling so every viewer can paint a
  // blurred placeholder WITHOUT fetching the full object. Clients derive the
  // path (`uuid.jpg` → `uuid.lqip.webp`). Failure is non-fatal — upload still
  // succeeds; the client falls back to a solid scrim.
  if (
    !isPrivate
    && body instanceof Uint8Array
    && (bucket === "chat_images" || bucket === "group-images")
  ) {
    await storeChatMediaLqip(env, key, body).catch((error: unknown) => {
      console.error("chat LQIP store failed:", error instanceof Error ? error.message : error);
    });
  }

  // Feed / avatar delivery siblings: BlurHash text + w150 / w400 / w800 / w1080 AVIF (WebP fallback).
  // Same best-effort contract as chat LQIP — never fails the canonical put.
  if (!isPrivate && body instanceof Uint8Array && VARIANT_BUCKETS.has(bucket)) {
    const blurhash = sanitizeBlurhashHeader(request.headers.get("X-Upload-Blurhash"));
    await storePublicImageDerivatives(env, key, body, blurhash).catch((error: unknown) => {
      console.error("image variants store failed:", error instanceof Error ? error.message : error);
    });
  }

  // VIDEO through this route gets the same delivery profile as a Short or a story — it used
  // to be a way around it. Measured on the object that actually landed, and removed again
  // if it does not pass, so nothing unverified is ever left addressable.
  if (contentType === "video/mp4" || contentType === "video/quicktime") {
    const probe = await probeMp4(env, key, file.size);
    const rejection = probe.ok ? checkDeliveryProfile(probe.media, file.size) : probe.reason;
    if (rejection) {
      await env.MEDIA.delete(key).catch(() => {});
      return json({ error: shortsProbeMessage(rejection), code: rejection }, 415);
    }
  }

  if (isPrivate) {
    return json({ key, url: await makeSignedUrl(origin, key, env) });
  }
  return json({ key, url: `/media/${encodeKeyPath(key)}` });
}

/**
 * Tiny blurred sibling for chat photos (`uuid.ext` → `uuid.lqip.webp`). Viewers paint
 * this (~1 KB) until they tap download; the full object stays unfetched. Best-effort:
 * missing IMAGES binding or a transform failure must never fail the main upload.
 */
async function storeChatMediaLqip(env: Env, fullKey: string, bytes: Uint8Array): Promise<void> {
  if (!env.IMAGES || !env.MEDIA) return;
  const lqipKey = fullKey.replace(/\.[a-z0-9]+$/i, ".lqip.webp");
  if (lqipKey === fullKey) return;
  const source = new Blob([bytes]).stream() as ReadableStream<Uint8Array>;
  const result = await env.IMAGES
    .input(source)
    .transform({ width: 32, height: 32, fit: "scale-down" })
    .output({ format: "image/webp", quality: 20 });
  const out = new Uint8Array(await result.response().arrayBuffer());
  if (out.byteLength < 16 || out.byteLength > 32 * 1024) return;
  await env.MEDIA.put(lqipKey, out, { httpMetadata: { contentType: "image/webp" } });
}

function imageUploadMessage(reason: string): string {
  switch (reason) {
    case "image_too_large":
      return "Imagem demasiado grande (máx. 15 MB).";
    case "image_dimensions":
      return "As dimensões desta imagem excedem o máximo permitido.";
    case "image_not_optimized":
      return "Não foi possível otimizar esta imagem. Atualiza a página e envia de novo, ou usa uma imagem JPEG ou PNG mais pequena.";
    default:
      return "Não foi possível ler esta imagem. Usa um ficheiro JPEG, PNG ou WebP válido.";
  }
}

// --- Mint a fresh signed URL for an own private object ---
async function handleSign(request: Request, env: Env, origin: string): Promise<Response> {
  const userId = await getUserId(getBearerToken(request), env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);
  let key: string | undefined;
  try {
    ({ key } = await readBoundedJson<{ key?: string }>(request, 4096));
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." }, error instanceof RangeError ? 413 : 400);
  }
  if (!key) return json({ error: "Missing key." }, 400);
  if (!key.startsWith(PRIVATE_PREFIX) || !key.includes(`/${userId}/`)) {
    return json({ error: "Forbidden." }, 403);
  }
  return json({ url: await makeSignedUrl(origin, key, env) });
}

const SPECIALIST_DOC_KEY = /^private\/specialist-docs\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i;

async function handleSpecialistDocSign(request: Request, env: Env, origin: string): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  let key: string | undefined;
  try {
    ({ key } = await readBoundedJson<{ key?: string }>(request, 4096));
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." }, error instanceof RangeError ? 413 : 400);
  }
  if (!key || !SPECIALIST_DOC_KEY.test(key)) return json({ error: "Missing key." }, 400);
  const staff = await callUserRpc("specialist_verification_is_staff", {}, token, env).catch(() => null);
  // The owner is the folder after the bucket. A file name that repeats another
  // account id must not open that account's document.
  const owns = key.toLowerCase().startsWith(`private/specialist-docs/${userId.toLowerCase()}/`);
  if (!(staff?.ok && staff.data === true) && !owns) {
    return json({ error: "Forbidden." }, 403);
  }
  return json({ url: await makeSignedUrl(origin, key, env) });
}

async function handleDelete(request: Request, env: Env): Promise<Response> {
  const userId = await getUserId(getBearerToken(request), env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);
  let key: string | undefined;
  try {
    ({ key } = await readBoundedJson<{ key?: string }>(request, 4096));
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." }, error instanceof RangeError ? 413 : 400);
  }
  if (!key) return json({ error: "Missing key." }, 400);
  // Only allow deleting objects the user owns (key contains /<userId>/).
  if (!key.includes(`/${userId}/`)) return json({ error: "Forbidden." }, 403);
  // Carrying the member's id is not the same as being the member's to delete. A bank-transfer
  // selfie (private/transfer-evidence/<member>/…) is evidence staff keep until the retention
  // task removes it; only staff may delete one early, through /api/transfer-evidence/photo/delete,
  // which also records the deletion.
  if (key.startsWith(TRANSFER_EVIDENCE_KEY_PREFIX)) return json({ error: "Forbidden." }, 403);
  await env.MEDIA.delete(key);
  // Delivery siblings (LQIP / BlurHash / w150 / w400 / w800 / w1080) — best-effort with the full object.
  await deleteImageDerivatives(env, key).catch(() => {});

  // Also drop the edge copy serveMedia keeps, so a deleted image stops being served from this
  // edge location at once instead of at the end of its day. (Other locations age it out.)
  if (typeof caches !== "undefined" && !key.startsWith(PRIVATE_PREFIX)) {
    await caches.default.delete(new Request(`${new URL(request.url).origin}/media/${encodeKeyPath(key)}`)).catch(() => false);
  }
  if (!key.startsWith(PRIVATE_PREFIX)) await purgeMediaFromCdn(key, env);
  return json({ ok: true });
}

// --- Bank-transfer evidence (worker/transferEvidence.ts) -----------------------------------
/** Per member per hour: a few requests' evidence, with room for a retry; the database caps it at 20 too. */
const TRANSFER_EVIDENCE_RATE_MAX = 30;

function evidenceJson(outcome: EvidenceOutcome): Response {
  return json(outcome.body, outcome.status);
}

/**
 * immitrip.com's evidence routes, Bearer like every route here (a token is not ambient, so no CSRF is needed):
 *   POST /api/transfer-evidence               the member's location and selfie before an HP/HK/HT request (multipart)
 *   POST /api/transfer-evidence/staff         { references } — what a staff queue shows, or { user_id } — the admin's
 *                                             user page (the database decides who)
 *   GET  /api/transfer-evidence/photo?id=…     one selfie, streamed to staff (fetched with the token, shown as a blob)
 *   POST /api/transfer-evidence/photo/delete  { id } — staff delete a selfie
 *   POST /api/transfer-evidence/product-queues     the Business (plans, Panfilo.ai credits) and Ads (deposits) transfer queues
 *   POST /api/transfer-evidence/product-decide     { kind, id, approve, note } — approve/refuse one of them (the product's own
 *                                                  staff function decides who may, and what the request's state allows)
 */
async function handleTransferEvidence(request: Request, url: URL, env: Env): Promise<Response | null> {
  const { pathname } = url;
  const token = getBearerToken(request);
  if (pathname === "/api/transfer-evidence" && request.method === "POST") {
    // Storage is spent here: confirmed with Auth whatever AUTH_REMOTE_CHECK says.
    const userId = await getUserIdFresh(token, env);
    if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
    if (contentLengthExceeds(request, TRANSFER_EVIDENCE_BODY_MAX_BYTES)) return json({ error: "Upload too large." }, 413);
    if (!(await allowRateLimit(userId, "transfer-evidence", 3600, TRANSFER_EVIDENCE_RATE_MAX, env))) {
      return json({ error: "Too many requests. Please wait a moment and try again.", retry_after: 3600 }, 429, { "Retry-After": "3600" });
    }
    let form: FormData;
    try {
      const body = await readBoundedBody(request, TRANSFER_EVIDENCE_BODY_MAX_BYTES);
      form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData();
    } catch (error) {
      return json({ error: error instanceof RangeError ? "Upload too large." : "Invalid upload body." }, error instanceof RangeError ? 413 : 400);
    }
    return evidenceJson(await recordTransferEvidence({
      env, userId, form, allowed: TRANSFER_EVIDENCE_PURPOSES.social,
      networkCountry: edgeCountry(request), userAgent: request.headers.get("User-Agent"),
    }));
  }
  const staffRoute = (pathname === "/api/transfer-evidence/staff" && request.method === "POST")
    || (pathname === "/api/transfer-evidence/photo" && request.method === "GET")
    || (pathname === "/api/transfer-evidence/photo/delete" && request.method === "POST")
    || (pathname === "/api/transfer-evidence/product-queues" && request.method === "POST")
    || (pathname === "/api/transfer-evidence/product-decide" && request.method === "POST");
  if (!staffRoute) return null;
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  if (!(await allowRateLimit(userId, "transfer-evidence-staff", 60, 120, env))) {
    return json({ error: "Too many requests. Please wait a moment and try again.", retry_after: 60 }, 429, { "Retry-After": "60" });
  }
  const rpc = (fn: string, args: Record<string, unknown>) => callUserRpc(fn, args, token, env);
  if (request.method === "GET") {
    const result = await streamTransferEvidencePhoto(env, rpc, url.searchParams.get("id") || "", SECURITY_HEADERS);
    return result instanceof Response ? result : evidenceJson(result);
  }
  let body: { references?: unknown; user_id?: unknown; id?: unknown; kind?: unknown; approve?: unknown; note?: unknown };
  try {
    // A staff batch: up to 200 references of up to 140 characters (a complete name and the stamp) is under 32 KB.
    body = await readBoundedJson<{ references?: unknown; user_id?: unknown; id?: unknown; kind?: unknown; approve?: unknown; note?: unknown }>(request, 32 * 1024);
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." }, error instanceof RangeError ? 413 : 400);
  }
  if (pathname === "/api/transfer-evidence/product-queues") return evidenceJson(await listProductTransfers(rpc));
  if (pathname === "/api/transfer-evidence/product-decide") return evidenceJson(await decideProductTransfer(rpc, body ?? {}));
  if (pathname === "/api/transfer-evidence/staff" && body?.user_id !== undefined) {
    return evidenceJson(await listMemberTransferEvidence(rpc, body.user_id));
  }
  return evidenceJson(pathname === "/api/transfer-evidence/staff"
    ? await listTransferEvidence(rpc, body?.references)
    : await deleteTransferEvidencePhoto(env, rpc, body?.id));
}

// --- Reference data: cached geography lookup ---------------------------------------------
/**
 * GET /api/reference/geo → { continents, countries }
 *
 * The platform's first Redis-backed read. Before 20260827104755 revoked anon access this
 * data was fetched straight from the browser, once per continent, on eight different pages
 * (auth, complete-profile, settings, profile, register-business, specialist settings,
 * create-event, business page) — a Postgres round trip every time a country dropdown opened.
 *
 * Authorization is re-checked here on every request and is never cached: no valid session,
 * no data. What the cache holds is only the answer, which the RLS policies on both tables
 * make identical for every authenticated caller (see worker/cache/referenceGeo.ts for the
 * policy text this relies on).
 */
async function handleReferenceGeo(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const geo = await loadReferenceGeo(env, token);
  // A private cache directive, not a public one: the response is only served to an
  // authenticated caller, so a shared proxy must never keep a copy of it.
  return json(geo, 200, { "Cache-Control": "private, max-age=300", "Vary": "Authorization" });
}

/**
 * Home feed sidebar (jobs/accommodations/businesses/blog preview) — see
 * worker/cache/homeSidebar.ts for why this is safe to serve from one shared cache entry. The
 * personalized feed itself never goes through this route or through Redis at all; it stays a
 * direct, per-caller Supabase read from the client (src/components/Feed.tsx).
 */
async function handleHomeSidebar(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const sidebar = await loadHomeSidebar(env, token);
  // Private, not public: gated behind a verified session on every request, so a shared proxy
  // must never keep a copy of it even though the payload itself carries no per-caller data.
  return json(sidebar, 200, { "Cache-Control": "private, max-age=60", "Vary": "Authorization" });
}

const FEED_MAX_PAGE = 500; // generous ceiling against a malformed/abusive page param, not a real limit

/**
 * Per-account ceilings on the shared, cached read routes below (feed page, story comments,
 * profile view, business suggestions). Every cache miss of these routes waits on the ONE
 * shared-read Durable Object — 3 in flight, 24 queued, 503 when full (worker/cache/rpc.ts) —
 * and the cache key is the caller's choice (a page, a cursor, an id), so a single account asking
 * for keys nobody else wants could keep that queue full and every other member's feed answering
 * 503. The ceilings sit far above any human pace (a fast scroll, a tray of stories swiped
 * through) and bound what one account can make the queue do.
 */
const SHARED_READ_LIMITS = {
  feedPage: { bucket: "feed-page", burst: 60, hourly: 1200 },
  storyComments: { bucket: "story-comments", burst: 120, hourly: 1800 },
  profileView: { bucket: "profile-view", burst: 60, hourly: 900 },
  businessSuggestions: { bucket: "business-suggestions", burst: 60, hourly: 900 },
} as const;

/** Both windows at once — each is its own Durable Object (see handlePathsShortHub). Fails closed. */
async function allowSharedRead(
  userId: string, limit: { bucket: string; burst: number; hourly: number }, env: Env,
): Promise<boolean> {
  const [burstAllowed, hourAllowed] = await Promise.all([
    allowRateLimit(userId, `${limit.bucket}-burst`, 60, limit.burst, env),
    allowRateLimit(userId, limit.bucket, 3600, limit.hourly, env),
  ]);
  return burstAllowed && hourAllowed;
}

function sharedReadTooMany(): Response {
  return json({ error: "Too many requests." }, 429, { "Retry-After": "60" });
}

/**
 * The stories list's keyset cursor: the created_at of the oldest story the previous page
 * returned, exactly as PostgREST wrote it (ISO 8601, with microseconds and an offset). It is
 * part of the shared cache key, so anything else is refused before the cache is read — it
 * could only ever be a miss the database then fails to cast.
 */
const FEED_CURSOR_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})?$/;

function isFeedCursor(value: string): boolean {
  return FEED_CURSOR_RE.test(value) && Number.isFinite(Date.parse(value));
}

/**
 * One page of the Feed's shared content — see worker/cache/feed.ts for why this is safe to
 * serve from one shared cache entry per (page, turismoCursor). Viewer interaction state and
 * feed ads never go through this route or through Redis at all; they stay direct, per-caller
 * Supabase reads from the client (src/components/Feed.tsx).
 */
async function handleFeedPage(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const rawPage = Number(url.searchParams.get("page") ?? "0");
  const page = Number.isInteger(rawPage) && rawPage >= 0 && rawPage <= FEED_MAX_PAGE ? rawPage : 0;
  const turismoCursor = url.searchParams.get("turismoCursor") || null;
  if (turismoCursor !== null && !isFeedCursor(turismoCursor)) {
    return json({ error: "Invalid turismoCursor." }, 400);
  }
  if (!(await allowSharedRead(userId, SHARED_READ_LIMITS.feedPage, env))) return sharedReadTooMany();

  const payload = await loadFeedPage(env, token, page, turismoCursor);
  const filtered = await stripBlockedFromFeedPage(payload, token, env);
  if (!filtered) return blockCheckUnavailable();
  filtered.posts = await dropLimitedReach(
    filtered.posts,
    userId,
    (post) => typeof (post as { author_id?: unknown }).author_id === "string" ? (post as { author_id: string }).author_id : null,
    env,
  );
  filtered.turismo = await dropLimitedReach(
    filtered.turismo,
    userId,
    (story) => typeof (story as { user_id?: unknown }).user_id === "string" ? (story as { user_id: string }).user_id : null,
    env,
  );
  if (page === 0) {
    const own = await loadOwnShadowbannedStories(userId, token, env);
    filtered.turismo = mergeOwnShadowbannedStories(filtered.turismo, own);
  }
  // Private, not public: gated behind a verified session on every request, so a shared proxy
  // must never keep a copy of it even though the payload itself carries no per-caller data.
  return json(filtered, 200, { "Cache-Control": "private, max-age=30", "Vary": "Authorization" });
}

/**
 * The viewer's blocks (either direction) among `ids`, or null when the check gave no usable
 * answer — an error, a non-2xx (callUserRpc resolves on those), or anything but a list of ids.
 * Null is "undecided", and every caller withholds on it: a blocked author's content is never
 * served because the check happened to fail.
 */
async function blockedAmong(ids: string[], token: string, env: Env): Promise<Set<string> | null> {
  const check = await callUserRpc("rec_blocked_among", { p_ids: ids }, token, env)
    .catch(() => ({ ok: false, status: 0, data: null }));
  if (!check.ok || !Array.isArray(check.data) || !check.data.every((id) => typeof id === "string")) return null;
  return new Set(check.data as string[]);
}

/** What a route answers when its block check is undecided: the client's own fallback takes over. */
function blockCheckUnavailable(): Response {
  return json({ error: "Temporarily unavailable.", code: "BLOCK_CHECK_UNAVAILABLE" }, 503, { "Retry-After": "5" });
}

/**
 * Removes a blocked author's posts/stories from an already-loaded (and possibly
 * cache-shared) feed page, per request. Null when the block check is undecided.
 *
 * loadFeedPage()'s payload is cached under a key with no viewer in it — the underlying
 * query is deliberately `status = 'approved'` only, never auth.uid()-dependent, so one
 * cache entry is safe to serve to every viewer (see worker/cache/feed.ts and the RPC's own
 * header comment). Blocking is exactly the kind of viewer-specific decision that must
 * never be folded into that shared payload, so it is applied here instead, on the read
 * side, after the cache has already answered — the same pattern handleProfileView() uses
 * for the same reason.
 */
async function stripBlockedFromFeedPage(
  payload: FeedPagePayload,
  token: string,
  env: Env,
): Promise<FeedPagePayload | null> {
  const candidateIds = new Set<string>();
  for (const post of payload.posts) {
    const id = (post as { author_id?: unknown }).author_id;
    if (typeof id === "string") candidateIds.add(id);
  }
  for (const story of payload.turismo) {
    const id = (story as { user_id?: unknown }).user_id;
    if (typeof id === "string") candidateIds.add(id);
  }
  if (candidateIds.size === 0) return payload;

  const blocked = await blockedAmong(Array.from(candidateIds), token, env);
  if (!blocked) return null;
  if (blocked.size === 0) return payload;
  return {
    ...payload,
    posts: payload.posts.filter((post) => {
      const id = (post as { author_id?: unknown }).author_id;
      return typeof id !== "string" || !blocked.has(id);
    }),
    turismo: payload.turismo.filter((story) => {
      const id = (story as { user_id?: unknown }).user_id;
      return typeof id !== "string" || !blocked.has(id);
    }),
  };
}

/**
 * A story's public comment thread — see worker/cache/storyComments.ts. Comments are
 * genuinely public to every viewer who can see the story (unlike posts/shorts, a story has
 * no author/moderator visibility carve-out), which is exactly what makes this cacheable
 * behind one shared key. Requires a session anyway: stories themselves hold no anonymous
 * grant (public browsing was fully revoked — see the anon-hardening migration), so an
 * unauthenticated caller could never reach a real story id here regardless.
 */
async function handleStoryComments(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const rawStoryId = url.searchParams.get("storyId");
  if (!rawStoryId || !UUID_RE.test(rawStoryId)) return json({ error: "Missing or invalid storyId." }, 400);
  // One spelling per story: the id is the cache key, and its letters' case would multiply it.
  const storyId = rawStoryId.toLowerCase();
  if (!(await allowSharedRead(userId, SHARED_READ_LIMITS.storyComments, env))) return sharedReadTooMany();

  const comments = await loadStoryComments(env, token, storyId);
  const visible = comments.length > 0
    ? comments
    : await loadOwnShadowbannedStoryComments(storyId, userId, token, env);
  const shared = await dropLimitedReach(
    visible,
    userId,
    (comment) => comment.author_id,
    env,
  );
  const withOwn = await appendOwnShadowbannedStoryComments(shared, storyId, userId, token, env);
  const filtered = await stripBlockedFromComments(withOwn, token, env);
  if (!filtered) return blockCheckUnavailable();
  // Private, not public: gated behind a verified session on every request, same reasoning
  // as handleFeedPage — the payload itself carries no per-caller data, but a shared proxy
  // must still never hold a copy of a response that required a session to obtain.
  return json({ comments: filtered }, 200, { "Cache-Control": "private, max-age=30", "Vary": "Authorization" });
}

/**
 * Removes a blocked author's comments from an already-loaded (and possibly cache-shared)
 * story comment thread, per request — the same place (after the cache, never baked into
 * the cached payload) stripBlockedFromFeedPage applies the same rule for feed posts/stories.
 * Null when the block check is undecided.
 */
/** A shadowbanned story is absent from the shared thread. Its author still reads the comments. */
async function loadOwnShadowbannedStoryComments(
  storyId: string,
  userId: string,
  token: string,
  env: Env,
) {
  const story = await callUserSelect(
    `turismo_posts?id=eq.${storyId}&user_id=eq.${userId}&status=eq.shadowbanned&select=id`,
    token,
    env,
  ).catch(() => null);
  if (!story?.ok || !Array.isArray(story.data) || story.data.length === 0) return [];
  const own = await callUserSelect(
    `comments?story_id=eq.${storyId}&select=id,parent_id,author_id,content,media_url,created_at,likes_count&order=created_at.asc`,
    token,
    env,
  ).catch(() => null);
  if (!own?.ok || !Array.isArray(own.data)) return [];
  const rows = [];
  for (const row of own.data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.author_id !== "string" || typeof item.content !== "string" || typeof item.created_at !== "string") continue;
    rows.push({
      id: item.id,
      parent_id: typeof item.parent_id === "string" ? item.parent_id : null,
      author_id: item.author_id,
      content: item.content,
      media_url: typeof item.media_url === "string" ? item.media_url : null,
      created_at: item.created_at,
      likes_count: typeof item.likes_count === "number" ? item.likes_count : 0,
      full_name: null,
      avatar_url: null,
    });
  }
  return rows;
}

/** The shared story thread omits shadowbanned comments. The author still sees their own. */
async function appendOwnShadowbannedStoryComments(
  comments: Array<{ id: string; parent_id: string | null; author_id: string; content: string; media_url?: string | null; created_at: string; likes_count: number; full_name: string | null; avatar_url: string | null }>,
  storyId: string,
  userId: string,
  token: string,
  env: Env,
) {
  const own = await callUserSelect(
    `comments?story_id=eq.${storyId}&author_id=eq.${userId}&reach=lt.1&select=id,parent_id,author_id,content,media_url,created_at,likes_count&order=created_at.asc`,
    token,
    env,
  ).catch(() => null);
  if (!own?.ok || !Array.isArray(own.data)) return comments;
  const seen = new Set(comments.map((row) => row.id));
  const extra = [];
  for (const row of own.data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || seen.has(item.id) || typeof item.content !== "string" || typeof item.created_at !== "string") continue;
    extra.push({
      id: item.id,
      parent_id: typeof item.parent_id === "string" ? item.parent_id : null,
      author_id: userId,
      content: item.content,
      media_url: typeof item.media_url === "string" ? item.media_url : null,
      created_at: item.created_at,
      likes_count: typeof item.likes_count === "number" ? item.likes_count : 0,
      full_name: null,
      avatar_url: null,
    });
  }
  return extra.length === 0 ? comments : [...comments, ...extra];
}

async function stripBlockedFromComments<T extends { author_id: string }>(
  comments: T[],
  token: string,
  env: Env,
): Promise<T[] | null> {
  const authorIds = Array.from(new Set(comments.map((c) => c.author_id)));
  if (authorIds.length === 0) return comments;

  const blocked = await blockedAmong(authorIds, token, env);
  if (!blocked) return null;
  return comments.filter((c) => !blocked.has(c.author_id));
}

/**
 * The "someone else is viewing this profile" payload — see worker/cache/profileView.ts. The
 * OWNER's own view of their own profile never goes through this route; ProfilePage.tsx keeps
 * that on the existing direct Supabase path (private tabs have no public-safe projection).
 */
async function handleProfileView(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const rawProfileId = url.searchParams.get("id");
  if (!rawProfileId || !UUID_RE.test(rawProfileId)) return json({ error: "Missing or invalid id." }, 400);
  // One spelling per profile: the id is the cache key, and its letters' case would multiply it.
  const profileId = rawProfileId.toLowerCase();
  if (!(await allowSharedRead(userId, SHARED_READ_LIMITS.profileView, env))) return sharedReadTooMany();

  // A block hides the profile in EITHER direction, checked uncached on every request,
  // BEFORE the shared cache below. loadProfileView()'s payload is cached under a key keyed
  // only by profileId — that projection is identical for every non-blocked viewer, which is
  // exactly what makes it safe to share — so a viewer-specific decision like this one must
  // never be folded into it. It has to gate access to the cache instead of living inside it,
  // or a viewer with no block would warm the cache and a blocked viewer would then read it
  // straight through.
  if (userId !== profileId) {
    // Undecided is not "not blocked": an error or anything but a boolean answers 503, and the
    // client falls back to its own block-aware read (get_profile_by_id).
    const blockCheck = await callUserRpc(
      "users_are_blocked",
      { p_a: userId, p_b: profileId },
      token,
      env,
      { get: true },
    ).catch(() => ({ ok: false, status: 0, data: null }));
    if (!blockCheck.ok || typeof blockCheck.data !== "boolean") return blockCheckUnavailable();
    if (blockCheck.data) {
      return json(
        { profile: null, posts: [], reposts: [], businessProfile: null },
        200,
        { "Cache-Control": "private, max-age=60", "Vary": "Authorization" },
      );
    }
    // Specialist Creator metrics: count a real page open (not the owner's own).
    void callUserRpc(
      "increment_specialist_profile_view",
      { p_profile_id: profileId },
      token,
      env,
    ).catch(() => null);
  }

  const payload = await loadProfileView(env, token, profileId);
  // The shared profile entry lives for five minutes. A post limited after that entry was stored
  // drops here, except for its author. The cached entry itself stays viewer-independent.
  const posts = await dropLimitedReach(
    payload.posts,
    userId,
    (post) => typeof post.author_id === "string" ? post.author_id : null,
    env,
  );
  const reposts = [];
  for (const repost of payload.reposts) {
    const post = repost.post;
    if (!post || typeof post !== "object") {
      reposts.push(repost);
      continue;
    }
    const kept = await dropLimitedReach(
      [post as Record<string, unknown>],
      userId,
      (row) => typeof row.author_id === "string" ? row.author_id : null,
      env,
    );
    if (kept.length > 0) reposts.push(repost);
  }
  // Private, not public: gated behind a verified session on every request, so a shared proxy
  // must never keep a copy of it even though the payload itself carries no per-caller data.
  return json({ ...payload, posts, reposts }, 200, { "Cache-Control": "private, max-age=60", "Vary": "Authorization" });
}

/**
 * The suggestions rail on a business/specialist page — see worker/cache/businessSuggestions.ts
 * for the RLS proof and for what is deliberately NOT cached here (reviews, owner-edited
 * services and menus, and everything per-viewer, all of which stay direct client reads).
 */
async function handleBusinessSuggestions(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const rawBusinessId = url.searchParams.get("id");
  if (!rawBusinessId || !UUID_RE.test(rawBusinessId)) return json({ error: "Missing or invalid id." }, 400);
  // One spelling per business: the id is the cache key, and its letters' case would multiply it.
  const businessId = rawBusinessId.toLowerCase();
  if (!(await allowSharedRead(userId, SHARED_READ_LIMITS.businessSuggestions, env))) return sharedReadTooMany();

  const payload = await loadBusinessSuggestions(env, token, businessId);
  // Private, not public: gated behind a verified session on every request, so a shared proxy
  // must never keep a copy of it even though the payload itself carries no per-caller data.
  return json(payload, 200, { "Cache-Control": "private, max-age=120", "Vary": "Authorization" });
}

/** Opening the Paths panel is a deliberate gesture; this is far above any human pace. */
const PATHS_SHORT_HUB_BURST_MAX = 60;
const PATHS_SHORT_HUB_HOURLY_MAX = 600;

/**
 * The Paths hub of one Short — see worker/cache/shortHub.ts for why one shared entry per
 * Short is safe and what is cached for how long. Per request: session, a valid id, the
 * per-user rate limit, then the (usually cached) payload, then the viewer's blocks.
 */
async function handlePathsShortHub(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  const shortId = url.searchParams.get("id");
  if (!shortId || !UUID_RE.test(shortId)) return json({ error: "Missing or invalid id." }, 400);

  // Both windows at once: each is its own Durable Object, and waking two idle objects one
  // after the other cost up to 1.9 s before the cache was even read (measured 2026-10-17).
  // Both still have to allow; a refused burst now also counts toward the hour, which only
  // makes the limit stricter.
  const [burstAllowed, hourAllowed] = await Promise.all([
    allowRateLimit(userId, "paths-short-hub-burst", 60, PATHS_SHORT_HUB_BURST_MAX, env),
    allowRateLimit(userId, "paths-short-hub", 3600, PATHS_SHORT_HUB_HOURLY_MAX, env),
  ]);
  if (!burstAllowed || !hourAllowed) {
    return json({ error: "Too many requests." }, 429, { "Retry-After": "60" });
  }

  let payload;
  try {
    payload = await loadShortHub(env, token, shortId.toLowerCase(), (work) => ctx.waitUntil(work));
  } catch {
    return json({ error: "Paths are temporarily unavailable." }, 503, { "Retry-After": "10" });
  }

  let blocked = new Set<string>();
  const ownerIds = shortHubOwnerIds(payload);
  if (ownerIds.length > 0) {
    const answer = await blockedAmong(ownerIds, token, env);
    if (!answer) return blockCheckUnavailable();
    blocked = answer;
  }

  // Private, not public: gated behind a verified session on every request. The browser keeps
  // it fifteen minutes — reopening a panel costs nothing — and no longer, because the block
  // check above is per request and a fresh block must take effect within minutes.
  return json(shortHubForViewer(payload, blocked), 200, {
    "Cache-Control": "private, max-age=900",
    "Vary": "Authorization",
  });
}

// =====================================================================================
// Unified search.
//
// Two rate-limit buckets, deliberately separate and deliberately different sizes:
// a person types many more keystrokes than they press Enter, so autocomplete needs a
// larger allowance than full search, and full search needs the tighter one because it is
// the expensive path. Sharing one bucket would mean typing a query exhausts the budget to
// run it.
//
// Both key the Durable Object by USER id (`idFromName("search:<uid>")`), so each user gets
// their own limiter object. There is no global limiter instance anywhere on this path —
// that would be a single-object bottleneck for the whole platform's search traffic.
// Per-IP flooding is separately capped at the Pages edge (functions/api/[[path]].ts).
//
// FAIL-OPEN, unlike the AI limits: search spends no money and writes nothing, so a
// Durable Object outage must not take search down for everyone. The per-IP edge cap and
// Cloudflare's own DDoS protection remain in front either way.
// =====================================================================================
const SEARCH_RATE_LIMIT_MAX = 60;      // full searches per user per minute
const SUGGEST_RATE_LIMIT_MAX = 180;    // autocomplete calls per user per minute

async function allowSearchRequest(userId: string, kind: "search" | "suggest", env: Env): Promise<boolean> {
  const max = kind === "search" ? SEARCH_RATE_LIMIT_MAX : SUGGEST_RATE_LIMIT_MAX;
  try {
    const id = env.RATE_LIMITER.idFromName(`${kind}:${userId}`);
    const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limit/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ windowSeconds: 60, max }),
    });
    if (!response.ok) return true;
    return (await response.json() as { allowed?: boolean }).allowed !== false;
  } catch (error) {
    console.error("Search rate limiter unavailable:", kind, error);
    return true; // fail open — see the header above
  }
}

async function handleSearch(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowSearchRequest(userId, "search", env))) {
    return json({ error: "Too many searches. Please slow down." }, 429, { "Retry-After": "60" });
  }

  const params = parseSearchParams(url);
  if (isValidationError(params)) return json({ error: params.error }, params.status);

  // Location personalization, at zero cost: `request.cf` is Cloudflare's own edge
  // geolocation, present on every request the network already terminated — reading it is
  // not a database call, not a second round trip, not even a network hop. This is
  // deliberately the ONLY personalization signal wired into the hot path.
  //
  // The platform's full behavioural profile (rec_viewer_profile — affinity scores across
  // topics/countries/cities, follows, joined groups, negative feedback) is NOT joined into
  // this request. That function is built for a page-level personalization read (a feed
  // load), not a per-keystroke one: it does a windowed aggregate over
  // user_affinity_scores plus several more joins, and the spec this feature was built
  // against is explicit that personalization must not add expensive per-search database
  // work. Wiring it in would trade the "1 round trip, cheap" guarantee for a marginal
  // reranking benefit on top of relevance ordering that is already the dominant signal.
  // If deeper history-based reranking is wanted despite that cost, it belongs behind its
  // own decision, not folded in silently here.
  const edgeLocation = (request as { cf?: { country?: string; city?: string } }).cf;
  const personalization = edgeLocation?.country || edgeLocation?.city
    ? { country: edgeLocation.country ?? null, city: edgeLocation.city ?? null }
    : null;

  const startedAt = Date.now();
  try {
    const deps: SearchDeps = {
      // The ONE database entry point for a search request. Everything else in this
      // feature is pure computation. Algolia never replaces this for private types.
      callRpc: (fn, args) => callUserRpc(fn, args, token, env),
    };
    const plan = planQuery(params.q, {
      aiSearchAvailable: aiSearchAvailable(env),
      requestedTypes: params.types,
    });
    const page = await searchWithFallback(
      { params, plan },
      {
        algolia: createAlgoliaSearchProvider(env, {
          readQuota: () => readAlgoliaQuota(env.CACHE_KV),
          onSearchCounted: (by) => bumpAlgoliaSearchCount(env.CACHE_KV, by).then(() => undefined),
          resultCacheKv: env.CACHE_KV,
        }),
        postgres: createPostgresSearchProvider(env, deps, personalization),
      },
    );

    // Re-group from the page the orchestrator returned (Algolia or Postgres).
    const groups = groupResults(page.results, plan);

    // Server-side observability. The raw query string is NEVER logged — a search term can
    // contain a name, an address or a health condition, and this platform's logging policy
    // keeps them out of the pipeline. Only its LENGTH and the derived intent are recorded.
    console.log(JSON.stringify({
      msg: "search",
      intent: plan.intent,
      source: page.source,
      fallback_reason: page.fallbackReason,
      tried_algolia: page.triedAlgolia,
      degraded: page.source !== 'algolia' && page.source !== 'cache' && page.fallbackReason !== null,
      query_length: params.q.length,
      results: page.results.length,
      latency_ms: Date.now() - startedAt,
      provider_took_ms: page.tookMs,
      // Free-plan cost unit: 1 only when an Algolia HTTP search completed (not edge-cache hits).
      cost_units: page.source === 'algolia' ? 1 : 0,
    }));

    return json({
      results: page.results.map(toPayload),
      groups: groups.map((section) => ({
        group: section.group,
        ids: section.results.map((result) => `${result.type}:${result.id}`),
      })),
      intent: plan.intent,
      primaryTypes: plan.primaryTypes,
      nextCursor: page.nextCursor,
      source: page.source,
      // Surfaced so the UI can say "showing keyword results" during a semantic outage
      // rather than silently returning different-looking results.
      degraded: page.fallbackReason !== null && page.source !== 'algolia' && page.source !== 'cache',
    }, 200, {
      // private, never public: the result set has this caller's blocks and mutes applied,
      // so a shared proxy must never keep a copy of it.
      "Cache-Control": "private, max-age=30",
      Vary: "Authorization",
    });
  } catch (error) {
    console.error("Search failed:", (error as Error)?.message);
    return json({ error: "Search is temporarily unavailable." }, 503);
  }
}

/**
 * Autocomplete. ONE index scan over the projection — no hydration, no source-table joins,
 * no author or engagement reads. See search_suggest_v1 for why that is safe and why the
 * result is deliberately not placed in a shared cache.
 */
async function handleSearchSuggestions(request: Request, url: URL, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowSearchRequest(userId, "suggest", env))) {
    return json({ error: "Too many requests. Please slow down." }, 429, { "Retry-After": "60" });
  }

  const params = parseSuggestParams(url);
  if (isValidationError(params)) return json({ error: params.error }, params.status);

  const result = await callUserRpc("search_suggest_v1", {
    p_prefix: params.q,
    p_types: params.types ?? null,
    p_limit: params.limit,
  }, token, env);

  if (!result.ok) return json({ suggestions: [] }, 200, { "Cache-Control": "no-store" });
  return json(
    { suggestions: Array.isArray(result.data) ? result.data : [] },
    200,
    { "Cache-Control": "private, max-age=60", Vary: "Authorization" },
  );
}

// --- Paths: external video metadata enrichment ---------------------------------------------
/**
 * The video id inside a stored `posts.youtube_url`.
 *
 * That column does not hold a URL on this platform — it holds a full <iframe> snippet the
 * author pasted. The pattern therefore has to match an embed URL sitting inside markup,
 * and it mirrors src/lib/utils.ts getExternalVideoId() so both ends agree on what an id is.
 */
const EXTERNAL_VIDEO_ID_PATTERN =
  /(?:youtu\.be\/|\/v\/|\/embed\/|watch\?v=|&v=|\/shorts\/)([A-Za-z0-9_-]{11})/;

function extractExternalVideoId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const match = EXTERNAL_VIDEO_ID_PATTERN.exec(raw);
  return match ? match[1] : null;
}

/**
 * One video's public metadata from the video host's oEmbed endpoint.
 *
 * oEmbed is a documented, key-less, read-only endpoint that returns the title and channel
 * for a public video. Nothing is downloaded, rehosted, proxied or scraped, and playback is
 * untouched — this asks the video host for the same title it already shows on the embed.
 *
 * Never throws: a deleted, private or region-locked video is a normal outcome, recorded as
 * a failed attempt so it stops being retried rather than failing the whole run.
 */
async function fetchExternalVideoOEmbed(
  videoId: string
): Promise<{ ok: boolean; title?: string; author?: string }> {
  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`
      )}&format=json`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!response.ok) return { ok: false };
    const data = (await response.json()) as { title?: string; author_name?: string };
    if (typeof data?.title !== "string" || !data.title.trim()) return { ok: false };
    return { ok: true, title: data.title, author: data.author_name };
  } catch {
    return { ok: false };
  }
}

/**
 * POST /api/paths/enrich — fill in titles for video posts that have no text of their own.
 *
 * Why this route exists: most external video posts here carry no title and no body, so the Paths
 * classifier has nothing to read, the content graph stays empty and no intent can ever
 * accumulate. Fetching the video's own title is what gives the engine its input.
 *
 * Authorization is enforced TWICE and neither layer is decorative: the RPCs are
 * admin-gated in their own bodies (this Worker holds no service-role key and cannot
 * bypass them), and the rate limiter caps how often any one admin can trigger outbound
 * requests. The result is written to a Paths-owned sidecar, never to posts.title.
 */
async function handlePathsEnrich(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowRateLimit(userId, "paths-enrich", 3600, PATHS_ENRICH_RATE_LIMIT_MAX, env))) {
    return json({ error: "Too many enrichment runs. Try again later." }, 429, {
      "Retry-After": "3600",
    });
  }

  let limit = PATHS_ENRICH_MAX_BATCH;
  try {
    const body = await readBoundedJson<{ limit?: number }>(request, 1024);
    if (typeof body?.limit === "number" && Number.isFinite(body.limit)) {
      limit = Math.max(1, Math.min(PATHS_ENRICH_MAX_BATCH, Math.floor(body.limit)));
    }
  } catch {
    // An absent or malformed body is fine — the default batch size applies.
  }

  // callUserRpc, not callJsonRpc: the latter funnels through the shared-read Durable
  // Object semaphore, which exists to bound concurrency on three hot cached reads. An
  // admin maintenance action has no business queueing behind those.
  //
  // The admin check happens inside paths_admin_pending_enrichment itself. This Worker
  // holds no service-role key, so a non-admin caller is refused by the database and never
  // reaches the fetch loop below.
  const pendingResult = await callUserRpc(
    "paths_admin_pending_enrichment",
    { p_limit: limit },
    token,
    env
  );
  if (!pendingResult.ok) {
    return json(
      { error: "Administrator access required." },
      pendingResult.status === 403 ? 403 : 500
    );
  }

  const pending = pendingResult.data as Array<{ post_id: string; youtube_url: string | null }>;
  if (!Array.isArray(pending) || pending.length === 0) {
    return json({ pending: 0, stored: 0, failed: 0 });
  }

  // Sequential on purpose. This is an admin-triggered maintenance action against a
  // third-party endpoint, not a hot path, and a burst of parallel requests to the video host
  // from one Worker IP is exactly what gets an IP throttled.
  const items: Array<{ postId: string; ok: boolean; title?: string; author?: string }> = [];
  for (const row of pending) {
    const videoId = extractExternalVideoId(row.youtube_url);
    if (!videoId) {
      items.push({ postId: row.post_id, ok: false });
      continue;
    }
    const meta = await fetchExternalVideoOEmbed(videoId);
    items.push({ postId: row.post_id, ...meta });
  }

  const storeResult = await callUserRpc(
    "paths_admin_store_enrichment",
    { p_items: items },
    token,
    env
  );
  if (!storeResult.ok) {
    console.error("paths enrich: store failed", storeResult.status);
    return json({ error: "Could not store enrichment results." }, 500);
  }

  const stored = storeResult.data as { stored?: number; failed?: number };
  return json({
    pending: pending.length,
    stored: stored?.stored ?? 0,
    failed: stored?.failed ?? 0,
  });
}

// --- Public surface: routes that intentionally serve unauthenticated callers ---------------
/**
 * Both handlers below are in PUBLIC_API_PATHS and deliberately have no getUserId() call.
 *
 * Their safety does not rest on this file. The data comes from SECURITY DEFINER RPCs whose
 * column lists are fixed in the database (migration 20260827130000), reached with the anon key
 * and no user token — so the widest possible result is already the intended public one, and
 * neither handler can broaden it. See worker/cache/publicSurface.ts.
 *
 * `public` (not `private`) caching is correct here precisely because the payloads carry no
 * per-caller component: every visitor, signed in or not, gets the same bytes. That also gives
 * the endpoints free abuse resistance — a crawler or a signup burst is absorbed at the edge
 * before it reaches the Worker, let alone Postgres.
 */
/**
 * Edge tier in front of Redis, using the Workers Cache API.
 *
 *   Visitor / Google → edge cache → Redis → Postgres (only on a miss of both)
 *
 * `Cache-Control` alone was not enough: Cloudflare does not cache Pages Function responses
 * without an explicit Cache Rule, so the previous deploy's correct headers still came back
 * cf-cache-status: DYNAMIC and every crawler hit reached Redis. Reading and writing
 * `caches.default` here puts the tier in place from code, with no dashboard configuration to
 * drift.
 *
 * ONLY the /api/public/ namespace may use this. A shared cache holds one copy for every
 * visitor, so anything user-specific stored here would be served to the wrong person. The
 * responses that reach it carry no per-caller component by construction — that requirement is
 * the entry condition for PUBLIC_API_PATHS, and every authenticated route stays on the
 * `no-store` default that `json()` applies.
 */
async function withEdgeCache(
  request: Request,
  ctx: ExecutionContext,
  produce: () => Promise<Response>,
): Promise<Response> {
  // `caches` is absent under plain vitest/node; the cache tier is an optimization, so degrade
  // to calling straight through rather than making it a hard runtime dependency.
  const edge = (globalThis as any).caches?.default as Cache | undefined;
  if (!edge) return produce();

  try {
    const hit = await edge.match(request);
    if (hit) {
      const response = new Response(hit.body, hit);
      response.headers.set("X-Edge-Cache", "HIT");
      return response;
    }
  } catch {
    // A cache read failure is never a request failure.
  }

  const fresh = await produce();
  if (fresh.ok) {
    try {
      // put() consumes the body, so cache a clone and return the original. `.catch()` rather
      // than relying on the surrounding try/catch: edge.put() is async, so a rejection surfaces
      // on the returned promise, not synchronously — an uncaught one here would otherwise
      // become an unhandled rejection in the waitUntil task, logged as an error for a write
      // failure that must not affect the response at all.
      ctx.waitUntil(edge.put(request, fresh.clone()).catch(() => {}));
    } catch {
      // Ignored on purpose: a failed cache write must not affect the response.
    }
  }
  const response = new Response(fresh.body, fresh);
  response.headers.set("X-Edge-Cache", "MISS");
  return response;
}

async function handlePublicReferenceGeo(env: Env): Promise<Response> {
  const geo = await loadPublicReferenceGeo(env);
  // s-maxage lets the shared cache hold it far longer than any browser does;
  // stale-while-revalidate means a TTL expiry is served instantly while the refresh happens
  // behind it, so signup never waits on a cold cache.
  return json(geo, 200, {
    "Cache-Control": "public, max-age=300, s-maxage=1800, stale-while-revalidate=86400",
  });
}

async function handlePublicSitemapData(env: Env): Promise<Response> {
  const data = await loadPublicSitemapData(env);
  return json(data, 200, {
    "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=3600",
  });
}

/**
 * Delivery v1's feed-ad list, retired. It answers an empty list on purpose rather than 404: a
 * browser still running a cached v1 bundle then simply shows no ads, instead of showing them with
 * v1's broken targeting (a multi-country ad set served worldwide) or logging errors. Nothing is
 * read to produce it.
 */
function handlePublicFeedAds(): Response {
  return json([], 200, { "Cache-Control": "public, max-age=300, s-maxage=3600" });
}

/**
 * HIMMIH Ads delivery v2 inventory: every ad that may be shown right now, on every placement that
 * is switched on, with its targeting — and no reader in it. One copy for everyone, so it can sit in
 * Redis and at the edge; the client matches it against its own reader (see src/lib/ads/), and
 * ingestion re-checks what the server can know for itself.
 *
 * Public-shaped for the same reason as the routes above, and safe to be: approved ads, their
 * advertiser's name and their main targeting parameters are exactly what the DSA requires to be
 * disclosed to the people who see them.
 *
 * Kept short at every tier (Redis 2 min + edge 2 min + browser 30 s) so a paused, exhausted or
 * removed ad leaves the screen within about five minutes. Billing never waits for that: ingestion
 * re-checks the campaign, the budget and the placement switch on every event.
 */
async function handlePublicAdInventory(env: Env): Promise<Response> {
  const inventory = await loadPublicAdInventory(env);
  // A payload the validator refuses is never written to Redis; it must not reach the edge either.
  if (!isAdInventory(inventory)) {
    console.error("public_ad_inventory returned an unexpected shape");
    return json({ error: "Ads are unavailable right now.", code: "SERVER_ERROR" }, 502);
  }
  return json(inventory, 200, { "Cache-Control": "public, max-age=30, s-maxage=120" });
}

/**
 * One public SEO entity: specialist, blog article, job, accommodation or event.
 *
 * `entity` comes from this Worker's own route table, never from the request, so a caller
 * cannot reach an RPC that is not one of the five. The identifier is length-capped before it
 * is used — it becomes part of a Redis key and an upstream RPC argument, and an unbounded
 * string there is a way to write junk keys into a 256 MB cache.
 *
 * A row the database does not consider public (draft, suspended, deactivated, deleted) and an
 * id that never existed both produce the same 404 with the same short cache lifetime, so this
 * cannot be used to tell hidden content apart from absent content.
 */
async function handlePublicSeoDetail(entity: SeoEntity, url: URL, env: Env): Promise<Response> {
  const id = (entity === 'blog' ? url.searchParams.get('slug') : url.searchParams.get('id')) ?? '';
  if (!id || id.length > 200) {
    return json({ error: "Not found." }, 404, { "Cache-Control": "public, max-age=30" });
  }
  // Every entity but `blog` keys on a uuid (p_id). A malformed id would reach the RPC and fail
  // the uuid cast in Postgres (22P02) — surfacing as a 500 that, being non-ok, is never cached,
  // so a flood of unique junk ids bypasses the edge tier entirely and hits the database on every
  // request. Reject non-uuids here as an ordinary, cacheable 404: a malformed id could never
  // match a real row anyway, so this narrows nothing a valid caller could reach.
  if (entity !== 'blog' && !UUID_RE.test(id)) {
    return json({ error: "Not found." }, 404, { "Cache-Control": "public, max-age=30" });
  }

  const envelope = await loadPublicSeoDetail(env, entity, id);
  const maxAge = seoDetailTtl(envelope);

  if (!envelope.found) {
    return json({ error: "Not found." }, 404, {
      "Cache-Control": `public, max-age=${maxAge}`,
    });
  }
  return json(envelope.data, 200, {
    "Cache-Control": `public, max-age=60, s-maxage=${maxAge}, stale-while-revalidate=3600`,
  });
}

// =====================================================================================
// Shorts — resumable R2 upload, zero-trust validation, tokenized playback.
//
// The database owns every authorization decision (shorts_begin_upload and friends re-check
// ownership, page status, feature flags and quotas in their own bodies). This layer owns
// the bytes: it moves them in and out of R2, measures what actually arrived, and never
// lets an object become reachable before the database says it may be.
// =====================================================================================

/** PostgREST table read with the caller's own token, so RLS still applies. */
async function callUserRest<T>(path: string, token: string, env: Env): Promise<T | null> {
  try {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(FETCH_TIMEOUT.RPC_MS),
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

interface ShortUploadRow {
  id: string;
  short_id: string;
  business_page_id: string;
  r2_temp_key: string;
  r2_multipart_id: string | null;
  status: string;
  part_size_bytes: number | null;
  parts_total: number | null;
  parts: Array<{ partNumber: number; etag: string }>;
  upload_expires_at: string;
}

/** Loads an upload session the CALLER owns. RLS on short_uploads does the ownership check. */
async function loadUploadSession(uploadId: string, token: string, env: Env): Promise<ShortUploadRow | null> {
  if (!isShortId(uploadId)) return null;
  const rows = await callUserRest<ShortUploadRow[]>(
    `short_uploads?id=eq.${encodeURIComponent(uploadId)}&select=id,short_id,business_page_id,r2_temp_key,r2_multipart_id,status,part_size_bytes,parts_total,parts,upload_expires_at`,
    token,
    env
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function handleShortsUploadInit(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowRateLimit(userId, "shorts-init", 3600, SHORTS_INIT_RATE_LIMIT_MAX, env))) {
    return json({ error: "Too many upload attempts. Try again later." }, 429, { "Retry-After": "3600" });
  }

  if (await readTrustFlag(env, cacheKeys.userCanPost(userId), "trust_can_post") === 0) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const shortTrust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (shortTrust.unavailable || shortTrust.restrictedPost) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  if (shortTrust.level < 1) {
    return json({ error: "New accounts cannot publish yet.", code: "TRUST_L0_PUBLISH" }, 403);
  }

  let body: { business_page_id?: string; size_bytes?: number; idempotency_key?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 4096);
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." },
      error instanceof RangeError ? 413 : 400);
  }

  if (!isShortId(body.business_page_id)) return json({ error: "Invalid business page." }, 400);
  const size = Number(body.size_bytes);
  if (!Number.isSafeInteger(size) || size <= 0 || size > SHORTS_HARD_LIMITS.MAX_SOURCE_BYTES) {
    return json({ error: "Video exceeds the maximum allowed size." }, 413);
  }
  const idempotencyKey = typeof body.idempotency_key === "string"
    ? body.idempotency_key.slice(0, 100).replace(/[^\w.:-]/g, "") : null;

  // The database decides whether this account may publish for this page AT ALL, and
  // whether the page still has quota. Nothing below runs if it says no.
  const begun = await callUserRpc("shorts_begin_upload", {
    p_business_page_id: body.business_page_id,
    p_declared_size_bytes: size,
    p_part_size_bytes: SHORTS_HARD_LIMITS.DEFAULT_PART_BYTES,
    p_idempotency_key: idempotencyKey,
  }, token, env);

  if (!begun.ok || !begun.data?.success) {
    return shortsRpcError(begun);
  }

  const tempKey: string = begun.data.temp_key;
  let multipartId: string | null = begun.data.multipart_id ?? null;

  // A resumed session already has its R2 multipart upload; only a fresh one opens a new
  // one, so a retry can never orphan a second multipart upload holding storage.
  if (!multipartId) {
    const mpu = await env.MEDIA.createMultipartUpload(tempKey, {
      httpMetadata: { contentType: "video/mp4" },
    });
    multipartId = mpu.uploadId;
    const recorded = await callUserRpc("shorts_record_upload_progress", {
      p_upload_id: begun.data.upload_id,
      p_multipart_id: multipartId,
    }, token, env);
    if (!recorded.ok) {
      // Could not persist the id — abort immediately rather than leaving an unreferenced
      // multipart upload accruing storage no cleanup job could ever find.
      await mpu.abort().catch(() => {});
      return json({ error: "Could not start the upload. Please try again." }, 500);
    }
  }

  return json({
    upload_id: begun.data.upload_id,
    short_id: begun.data.short_id,
    resumed: begun.data.resumed === true,
    part_size_bytes: begun.data.part_size_bytes,
    parts_total: begun.data.parts_total,
    parts: begun.data.parts ?? [],
    expires_at: begun.data.expires_at,
  });
}

/** Maps a database RPC failure onto a response, without leaking internals to the client. */
function shortsRpcError(result: { ok: boolean; status: number; data: any }): Response {
  const code = result.data?.code;
  const map: Record<string, [number, string]> = {
    "42501": [403, "Não tens permissão para publicar por esta página."],
    S0001: [403, "A publicação de Shorts está desativada de momento."],
    S0002: [423, COMPLIANCE_LOCK_MESSAGE],
    S0003: [403, "A publicação de Shorts está suspensa para esta página."],
    S0004: [429, "Demasiados pedidos. Tenta novamente mais tarde."],
    S0005: [413, "O vídeo excede o tamanho máximo permitido."],
    S0006: [409, "Este upload já foi finalizado."],
    S0007: [429, "Já tens uploads a decorrer para esta página."],
    S0008: [429, "Limite diário de Shorts atingido para esta página."],
    S0009: [429, "Limite mensal de Shorts atingido para esta página."],
    S0010: [429, "Limite mensal de volume de upload atingido para esta página."],
    S0011: [429, "Limite de armazenamento atingido para esta página."],
    S0012: [409, "Este Short não está num estado que permita esta ação."],
    S0013: [410, "A sessão de upload expirou. Começa de novo."],
    S0014: [400, "Parte de upload inválida."],
    S0015: [400, "Caminho de media inválido."],
    S0016: [409, "Este Short ainda não tem vídeo."],
    S0017: [400, "Pedido inválido."],
    "22001": [400, "O texto excede o limite permitido."],
  };
  const hit = code && map[code];
  if (hit) return json({ error: hit[1], code }, hit[0]);
  console.error("Shorts RPC failed:", result.status, result.data);
  return json({ error: "Não foi possível processar o pedido." }, 500);
}

async function handleShortsUploadPart(request: Request, env: Env, url: URL): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;

  const uploadId = url.searchParams.get("upload_id") || "";
  const partNumber = Number(url.searchParams.get("part"));
  if (!isShortId(uploadId) || !Number.isInteger(partNumber) || partNumber < 1
      || partNumber > SHORTS_HARD_LIMITS.MAX_PARTS) {
    return json({ error: "Invalid upload part." }, 400);
  }
  if (contentLengthExceeds(request, SHORTS_HARD_LIMITS.MAX_PART_BYTES)) {
    return json({ error: "Upload part too large." }, 413);
  }
  if (!(await allowRateLimit(userId, "shorts-part", 3600, SHORTS_PART_RATE_LIMIT_MAX, env))) {
    return json({ error: "Too many upload requests." }, 429, { "Retry-After": "3600" });
  }

  const session = await loadUploadSession(uploadId, token, env);
  // RLS already restricted the row to sessions this caller owns, so a miss here is either
  // a bad id or someone else's upload — both answer the same way.
  if (!session || !session.r2_multipart_id) return json({ error: "Upload not found." }, 404);
  if (session.status !== "initialized" && session.status !== "uploading") {
    return json({ error: "Upload is no longer accepting parts." }, 409);
  }
  if (new Date(session.upload_expires_at).getTime() <= Date.now()) {
    return json({ error: "Upload session expired." }, 410);
  }
  if (session.parts_total && partNumber > session.parts_total) {
    return json({ error: "Invalid upload part." }, 400);
  }

  // Buffered rather than streamed: R2 needs a known part length. The read itself stops at the
  // ceiling, which keeps this well inside the isolate's memory budget whatever the client declared.
  const bytes = await readMediaBody(request, SHORTS_HARD_LIMITS.MAX_PART_BYTES);
  if (bytes === "empty") return json({ error: "Empty upload part." }, 400);
  if (bytes === "too_large") return json({ error: "Upload part too large." }, 413);

  try {
    const mpu = env.MEDIA.resumeMultipartUpload(session.r2_temp_key, session.r2_multipart_id);
    const uploaded = await mpu.uploadPart(partNumber, bytes);
    const recorded = await callUserRpc("shorts_record_upload_progress", {
      p_upload_id: uploadId,
      p_part_number: partNumber,
      p_etag: uploaded.etag,
    }, token, env);
    if (!recorded.ok || !recorded.data?.success) return shortsRpcError(recorded);
    return json({
      success: true,
      part: partNumber,
      parts_completed: recorded.data.parts_completed,
      parts_total: recorded.data.parts_total,
    });
  } catch (error) {
    console.error("Shorts part upload failed:", uploadId, partNumber, error);
    return json({ error: "Falha ao enviar esta parte do vídeo. Tenta novamente." }, 502);
  }
}

async function refuseIfCannotPublish(userId: string, token: string, env: Env): Promise<Response | null> {
  if (await readTrustFlag(env, cacheKeys.userCanPost(userId), "trust_can_post") === 0) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const trust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (trust.unavailable || trust.restrictedPost) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  if (trust.level < 1) {
    return json({ error: "New accounts cannot publish yet.", code: "TRUST_L0_PUBLISH" }, 403);
  }
  return null;
}

async function refuseIfCannotCreateListing(userId: string, token: string, env: Env): Promise<Response | null> {
  const trust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (trust.unavailable) {
    return json({ error: "This account cannot create that listing yet.", code: "TRUST_L2_CREATE" }, 403);
  }
  if (trust.level < 2) {
    return json({ error: "This account cannot create that listing yet.", code: "TRUST_L2_CREATE" }, 403);
  }
  return null;
}

async function refuseIfCannotMessage(userId: string, token: string, env: Env): Promise<Response | null> {
  if (await readTrustFlag(env, cacheKeys.userCanDm(userId), "trust_can_dm") === 0) {
    return json({ error: "Messaging is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const trust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (trust.unavailable || trust.restrictedDm) {
    return json({ error: "Messaging is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  return null;
}

async function refuseIfCannotComment(userId: string, token: string, env: Env): Promise<Response | null> {
  if (await readTrustFlag(env, cacheKeys.userCanComment(userId), "trust_can_comment") === 0) {
    return json({ error: "Comments are restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const trust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (trust.unavailable || trust.restrictedComment) {
    return json({ error: "Comments are restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  return null;
}

async function handleShortsUploadComplete(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;

  let body: { upload_id?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 2048);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  const uploadId = body.upload_id || "";
  const session = await loadUploadSession(uploadId, token, env);
  if (!session || !session.r2_multipart_id) return json({ error: "Upload not found." }, 404);

  // Idempotent: a mobile client that retries after a dropped response must not try to
  // complete an already-completed multipart upload.
  if (session.status === "uploaded") {
    return json({ success: true, duplicate: true, short_id: session.short_id });
  }

  const parts = Array.isArray(session.parts) ? session.parts : [];
  if (parts.length === 0) return json({ error: "No uploaded parts to finalize." }, 400);

  let assembledSize = 0;
  try {
    const mpu = env.MEDIA.resumeMultipartUpload(session.r2_temp_key, session.r2_multipart_id);
    await mpu.complete(
      parts
        .slice()
        .sort((a, b) => a.partNumber - b.partNumber)
        .map((p) => ({ partNumber: p.partNumber, etag: p.etag }))
    );
    const head = await env.MEDIA.head(session.r2_temp_key);
    assembledSize = head?.size ?? 0;
  } catch (error) {
    console.error("Shorts multipart completion failed:", uploadId, error);
    await callUserRpc("shorts_abort_upload", { p_upload_id: uploadId, p_reason: "assembly_failed" }, token, env);
    return json({ error: "Não foi possível finalizar o envio do vídeo." }, 502);
  }

  if (assembledSize <= 0 || assembledSize > SHORTS_HARD_LIMITS.MAX_SOURCE_BYTES) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("shorts_abort_upload", { p_upload_id: uploadId, p_reason: "size_out_of_range" }, token, env);
    return json({ error: "O vídeo excede o tamanho máximo permitido." }, 413);
  }

  // ZERO TRUST: measure the bytes that actually landed. Everything the browser claimed
  // about this file — its MIME type, its name, its duration — is ignored.
  const probe = await probeMp4(env, session.r2_temp_key, assembledSize);
  if (!probe.ok) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("shorts_abort_upload", { p_upload_id: uploadId, p_reason: probe.reason }, token, env);
    return json({ error: shortsProbeMessage(probe.reason), code: probe.reason }, 415);
  }

  // The delivery profile, applied to the MEASURED object and never to anything the client
  // said about it. The browser is expected to have compressed the video already, but that
  // is its courtesy, not a guarantee: this is the one place a heavy, fragmented or
  // non-H.264 file is stopped, and it is stopped before any row can point at it.
  const rejection = checkDeliveryProfile(probe.media, assembledSize);
  if (rejection) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("shorts_abort_upload", { p_upload_id: uploadId, p_reason: rejection }, token, env);
    return json({ error: shortsProbeMessage(rejection), code: rejection }, 415);
  }

  // The database applies the configured limits to the MEASURED facts and moves the short
  // into quarantine. It can still reject here (e.g. an admin tightened max duration).
  const completed = await callUserRpc("shorts_complete_upload", {
    p_upload_id: uploadId,
    p_source_size_bytes: assembledSize,
    p_media: {
      duration_seconds: probe.media.durationSeconds,
      width: probe.media.width,
      height: probe.media.height,
      frame_rate: probe.media.frameRate,
      video_codec: probe.media.videoCodec,
      audio_codec: probe.media.audioCodec,
    },
  }, token, env);

  if (!completed.ok) return shortsRpcError(completed);
  if (!completed.data?.success) {
    if (completed.data?.purge_key) {
      ctx.waitUntil(env.MEDIA.delete(completed.data.purge_key).catch(() => {}));
    }
    return json({ error: shortsProbeMessage(completed.data?.error), code: completed.data?.error }, 415);
  }

  // Promote out of the quarantine prefix into the short's own immutable namespace.
  const shortId: string = completed.data.short_id;
  const finalKey = finalKeyFor(shortId);
  try {
    const source = await env.MEDIA.get(session.r2_temp_key);
    if (!source) throw new Error("source object vanished");
    await env.MEDIA.put(finalKey, source.body, {
      httpMetadata: { contentType: "video/mp4", cacheControl: "public, max-age=31536000, immutable" },
    });
  } catch (error) {
    console.error("Shorts promotion failed:", shortId, error);
    return json({ error: "Não foi possível preparar o vídeo. Tenta novamente." }, 502);
  }

  const attached = await callUserRpc("shorts_attach_media", {
    p_short_id: shortId,
    p_video_path: finalKey,
    p_processed_size_bytes: assembledSize,
  }, token, env);
  if (!attached.ok || !attached.data?.success) {
    // The final object exists but the row does not point at it. Remove it rather than
    // leaving storage nothing will ever reference or bill anyone for.
    ctx.waitUntil(env.MEDIA.delete(finalKey).catch(() => {}));
    return shortsRpcError(attached);
  }

  // The quarantine copy is redundant once the final object is referenced. Deleting it in
  // the background keeps the response fast and is safe to retry: R2 deletes are idempotent.
  ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));

  return json({
    success: true,
    short_id: shortId,
    status: "ready",
    media: {
      duration_seconds: probe.media.durationSeconds,
      width: probe.media.width,
      height: probe.media.height,
      frame_rate: probe.media.frameRate,
    },
  });
}

function shortsProbeMessage(reason: string | undefined): string {
  switch (reason) {
    case "not_an_mp4":
      return "Formato não suportado. Envia um vídeo MP4 (H.264).";
    case "no_video_track":
      return "O ficheiro não contém uma faixa de vídeo válida.";
    case "unreadable_metadata":
      return "Não foi possível ler o vídeo. O ficheiro pode estar corrompido.";
    case "duration_out_of_range":
      return "O vídeo é demasiado longo para um Short.";
    case "dimensions_out_of_range":
      return "A resolução do vídeo excede o máximo permitido.";
    // The delivery profile. Every one of these is something the app's own compression step
    // fixes before upload, so the remedy offered is the same: let the current app do it.
    case "delivery_fragmented":
    case "delivery_not_faststart":
    case "delivery_codec":
      return "Este vídeo não está num formato otimizado para reprodução. Atualiza a página e envia de novo para o comprimirmos automaticamente.";
    case "delivery_dimensions":
    case "delivery_frame_rate":
    case "delivery_bitrate":
      return "Este vídeo é demasiado pesado para um Short. Atualiza a página e envia de novo para o comprimirmos automaticamente (máx. 720p).";
    case "dimensions_unreadable":
      return "Não foi possível determinar a resolução do vídeo.";
    case "frame_rate_out_of_range":
      return "A taxa de fotogramas do vídeo excede o máximo permitido.";
    case "size_out_of_range":
      return "O vídeo excede o tamanho máximo permitido.";
    default:
      return "O vídeo não passou a validação.";
  }
}

async function handleShortsUploadAbort(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  let body: { upload_id?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 2048);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isShortId(body.upload_id)) return json({ error: "Invalid upload." }, 400);

  const aborted = await callUserRpc(
    "shorts_abort_upload", { p_upload_id: body.upload_id, p_reason: "cancelled" }, token, env
  );
  if (!aborted.ok) return shortsRpcError(aborted);

  const key: string | undefined = aborted.data?.purge_key;
  const multipartId: string | undefined = aborted.data?.multipart_id;
  if (key && multipartId) {
    ctx.waitUntil(
      env.MEDIA.resumeMultipartUpload(key, multipartId).abort().catch(() => {})
    );
  }
  if (key) ctx.waitUntil(env.MEDIA.delete(key).catch(() => {}));
  return json({ success: true });
}

/** Removes every object under a prefix, following the listing's own pagination. */
async function purgePrefix(prefix: string, env: Env): Promise<void> {
  let cursor: string | undefined;
  do {
    const listed = await env.MEDIA.list({ prefix, cursor, limit: 1000 });
    const keys = listed.objects.map((object) => object.key);
    if (keys.length) await env.MEDIA.delete(keys);
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}

/**
 * Deleting a Short. The RPC soft-deletes the row — the moderation trail is kept on
 * purpose — and answers with the storage it has just orphaned; this route is what acts
 * on that answer, because Postgres cannot reach the bucket and the client has no R2
 * binding. Until it existed, `deleteShort` called the RPC directly and dropped the
 * purge list on the floor, so a deleted Short kept its video (tens of MB) for good.
 *
 * Prefixes rather than keys: how many renditions a Short has, and what the poster's
 * extension is, is the pipeline's business, not the caller's.
 */
async function handleShortsDelete(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  let body: { short_id?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 2048);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isShortId(body.short_id)) return json({ error: "Invalid short." }, 400);

  // Authorization is the RPC's (page manager or moderator). Nothing is purged unless it passed.
  const deleted = await callUserRpc("shorts_delete", { p_short_id: body.short_id }, token, env);
  if (!deleted.ok) return shortsRpcError(deleted);

  // Confined to the Shorts prefix: this list decides what gets deleted, so it is checked
  // here rather than trusted for being the same database that just authorized the call.
  const underShorts = (value: unknown): value is string =>
    typeof value === "string" && value.startsWith("shorts/");
  const prefixes: string[] = (deleted.data?.purge_prefixes ?? []).filter(underShorts);
  const keys: string[] = (deleted.data?.purge_keys ?? []).filter(underShorts);

  // The row is already gone from every feed, so the caller waits on none of this.
  ctx.waitUntil(
    Promise.all([
      ...prefixes.map((prefix) => purgePrefix(prefix, env).catch(() => {})),
      keys.length ? env.MEDIA.delete(keys).catch(() => {}) : Promise.resolve(),
    ]).then(() => undefined)
  );
  return json({ success: true });
}

/**
 * Poster frame. The client sends PIXELS it captured from the <video> element, never a URL
 * or a storage path — the server picks the key. The bytes are re-checked here because this
 * object is later served as an image.
 */
async function handleShortsPoster(request: Request, env: Env, url: URL): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;

  const shortId = url.searchParams.get("short_id") || "";
  if (!isShortId(shortId)) return json({ error: "Invalid short." }, 400);
  if (contentLengthExceeds(request, SHORTS_HARD_LIMITS.MAX_POSTER_BYTES)) {
    return json({ error: "Poster too large." }, 413);
  }

  // Ownership is decided by the database, from the short's own page — never from anything
  // in the request.
  const rows = await callUserRest<Array<{ business_page_id: string }>>(
    `shorts?id=eq.${encodeURIComponent(shortId)}&select=business_page_id`, token, env
  );
  const pageId = Array.isArray(rows) && rows[0] ? rows[0].business_page_id : null;
  if (!pageId) return json({ error: "Short not found." }, 404);

  // The page's own team, or a moderator — matching what shorts_set_poster itself enforces.
  // Checked BEFORE any bytes are written so an unauthorized caller can never spend R2
  // storage, even though the RPC below would refuse to reference the object afterwards.
  const allowed = await callUserRpc("shorts_can_manage_page", { p_business_page_id: pageId }, token, env);
  if (!allowed.ok || allowed.data !== true) {
    const moderator = await callUserRpc("shorts_can_moderate", {}, token, env);
    if (!moderator.ok || moderator.data !== true) return json({ error: "Forbidden." }, 403);
  }

  const bytes = await readMediaBody(request, SHORTS_HARD_LIMITS.MAX_POSTER_BYTES);
  if (bytes === "empty") return json({ error: "Empty poster." }, 400);
  if (bytes === "too_large") return json({ error: "Poster too large." }, 413);

  // WebP, JPEG or PNG — whichever the browser could actually encode. Insisting on WebP meant
  // no Short posted from an iPhone ever got a poster (Safari ignores a WebP request from
  // canvas.toBlob and returns PNG), which then stranded it in the discovery row. The bytes
  // are measured like any image upload (judgePosterImage), and the stored Content-Type is the
  // measured format's, never the request header's.
  const poster = judgePosterImage(bytes);
  if (!poster.ok) {
    return poster.reason === "poster_format"
      ? json({ error: "Poster must be a WebP, JPEG or PNG image.", code: poster.reason }, 415)
      : json({ error: imageUploadMessage(poster.reason), code: poster.reason }, 415);
  }
  const contentType = poster.contentType;

  const key = posterKeyFor(shortId, posterExtensionFor(contentType));
  await env.MEDIA.put(key, bytes, {
    httpMetadata: { contentType, cacheControl: "public, max-age=31536000, immutable" },
  });

  // `shorts_set_poster`, not `shorts_attach_media`. The latter guards on the Short's
  // lifecycle state and refuses once it is 'published', which made a poster that failed the
  // first time permanently unrepairable — the Short kept a blank tile forever. Posters carry
  // no lifecycle meaning, so they now have a function that writes ONLY poster_path and
  // thumbnail_path and works in any live state. Nothing is lost in the normal upload flow:
  // handleShortsUploadComplete has already attached the video and set status='ready' by the
  // time this runs.
  const attached = await callUserRpc("shorts_set_poster", {
    p_short_id: shortId,
    p_poster_path: key,
    p_thumbnail_path: key,
  }, token, env);
  if (!attached.ok || !attached.data?.success) return shortsRpcError(attached);

  return json({ success: true, poster_path: key });
}

/**
 * Mints short-lived playback tokens for a batch of shorts — one call per feed page, not
 * one per media request. Visibility is checked HERE, against the database through the
 * caller's own token, so an id the caller may not watch simply gets no token back.
 */
async function handleShortsPlaybackToken(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  // Every caller must be signed in. This used to fall back to the anon key for anonymous
  // viewers, which was correct while published shorts were anon-readable — but the
  // 2026-08-27 lockdown revoked anon's EXECUTE on shorts_get_one (and USAGE on the whole
  // public schema), so that fallback now always gets a 401 from PostgREST and returns an
  // empty token map. An empty map is indistinguishable from "not allowed", so the viewer
  // got a silently black video instead of an error anything could react to. Failing here,
  // honestly, is what lets the client refresh its session and retry.
  if (!token) return json({ error: "Authentication required." }, 401);

  const userId = await getUserId(token, env);
  // Also honest: a token Supabase Auth will not vouch for (expired, or an auth lookup that
  // timed out) must not be quietly downgraded to an anonymous request.
  if (!userId) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowRateLimit(userId, "shorts-token", 3600, SHORTS_TOKEN_RATE_LIMIT_MAX, env))) {
    return json({ error: "Too many requests." }, 429, { "Retry-After": "3600" });
  }

  let body: { short_ids?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 8192);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  // Each id once: a repeated id gets one token in the answer, so it must not cost a second
  // lookup below, nor take the place of another id in the batch.
  const ids = Array.isArray(body.short_ids)
    ? Array.from(new Set(body.short_ids.filter(isShortId))).slice(0, SHORTS_MAX_TOKEN_IDS)
    : [];
  if (ids.length === 0) return json({ tokens: {} });

  // FAST PATH — the shared, cached half. Whether a Short is published and public is the
  // same answer for every viewer, so it is read once and remembered for a minute
  // (worker/cache/playback.ts) instead of being queried per Short, per viewer. The part
  // that IS about this viewer — blocking — is then checked in one call for the whole batch.
  //
  // Anything this path cannot say yes to is left "undecided" and goes to the per-viewer
  // check below, which is the authority it always was: a followers-only Short, a draft the
  // author is previewing, a moderator's view, a blocked author, or any failure here at all.
  // The cache can only ever shorten the route to a yes the slow path would also have given.
  const allowed = new Set<string>();
  let undecided = ids;
  try {
    const facts = await loadPlaybackFacts(env, ids, {
      resource: 'short_playback',
      keyFor: cacheKeys.shortPlayback,
      loadMissing: async (missing) => {
        const result = await callUserRpc('shorts_playback_facts', { p_ids: missing }, token, env, { get: true });
        if (!result.ok || !Array.isArray(result.data)) throw new Error('shorts_playback_facts');
        const loaded = new Map<string, PlaybackFact>();
        for (const row of result.data as Array<{ id?: unknown; author_user_id?: unknown }>) {
          if (typeof row.id === 'string' && typeof row.author_user_id === 'string') {
            loaded.set(row.id, { playable: true, author: row.author_user_id });
          }
        }
        return loaded;
      },
    });
    const authors = Array.from(new Set(
      Array.from(facts.values()).filter((fact) => fact.playable && fact.author).map((fact) => fact.author as string),
    ));
    // No authors means nothing is playable on the fast path, and nothing to block-check.
    // A block check that did not answer decides nothing: every id goes to the slow path.
    const blocked = authors.length > 0 ? await blockedAmong(authors, token, env) : new Set<string>();
    if (blocked) {
      undecided = [];
      for (const id of ids) {
        const fact = facts.get(id);
        if (fact?.playable && fact.author && !blocked.has(fact.author)) allowed.add(id);
        else undecided.push(id);
      }
    }
  } catch {
    // The cache, the facts RPC or the block check failed. Nothing was decided.
    undecided = ids;
  }

  // SLOW PATH — `shorts_get_one`, the database-owned visibility boundary used by deep links,
  // for whatever the fast path left undecided. A direct table read is not suitable here:
  // a followers-only Short is decided against `business_followers`, which the database keeps
  // as a mirror of the viewer's Acompanhar relation (user_follows) — nothing in this Worker
  // writes it — and that predicate stays the database's to evaluate, never re-stated here.
  //
  // Bounded per viewer. The shared facts cannot tell a Short that does not exist from one that
  // is only not public, so every unknown id lands here, and a client sending random ids would
  // otherwise buy SHORTS_MAX_TOKEN_IDS database calls with every request. Each lookup is charged
  // to the viewer's own hourly budget, sized far above what scrolling a followers-only feed or
  // opening a page's unpublished Shorts needs. Once it is spent, an undecided id gets no token —
  // the answer it gets when it is not visible — and nothing more reaches the database.
  const lookups = undecided.length > 0
    && (await allowRateLimit(userId, "shorts-token-lookup", 3600, SHORTS_TOKEN_LOOKUP_MAX, env, undecided.length))
    ? undecided
    : [];
  const checks = await Promise.all(lookups.map(async (id) => {
    try {
      const result = await callUserRpc('shorts_get_one', { p_short_id: id }, token, env, { get: true });
      return result.ok
        && Array.isArray(result.data)
        && result.data.some((row: { id?: unknown }) => row.id === id)
        ? id
        : null;
    } catch {
      return null;
    }
  }));
  for (const id of checks) if (id !== null) allowed.add(id);

  const tokens: Record<string, { exp: number; sig: string }> = {};
  for (const id of ids) {
    if (!allowed.has(id)) continue;
    tokens[id] = await mintPlaybackToken(id, env);
  }
  return json({ tokens, ttl: SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL });
}

/**
 * Serves a Shorts media object. No database call happens here — that is the point: an HMAC
 * proves the caller was handed this short by an authorized feed, and the edge cache is
 * keyed on the path WITHOUT the token so a per-viewer token does not fragment the cache
 * into one entry per viewer.
 */
async function serveShortsMedia(
  request: Request, url: URL, env: Env, ctx: ExecutionContext
): Promise<Response> {
  const rest = url.pathname.slice("/shorts-media/".length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return new Response("Not found", { status: 404 });
  const shortId = rest.slice(0, slash);
  const file = rest.slice(slash + 1);

  const key = resolvePlaybackKey(shortId, file);
  if (!key) return new Response("Not found", { status: 404 });

  const ok = await verifyPlaybackToken(
    shortId, url.searchParams.get("exp"), url.searchParams.get("sig"), env
  );
  if (!ok) return new Response("Forbidden or link expired", { status: 403 });

  const range = request.headers.get("Range");
  const cache = caches.default;
  // Normalized cache identity: the path only. `exp`/`sig` are authorization, not identity —
  // including them would give every viewer (and every token refresh) its own copy of the
  // same bytes. Authorization has already happened above, so a cache hit here can only be
  // reached by a caller who just proved a valid signature for this exact short.
  const cacheUrl = `${url.origin}${url.pathname}`;

  // The Range header IS part of the lookup, because the Cache API answers a ranged request
  // against a cached full response by slicing it — that is what lets one cached object
  // serve every seek. Previously ranged requests skipped the cache entirely and went to R2
  // every time; since browsers request video almost exclusively with Range, the cache was
  // effectively dead for video and every playback re-read the whole object from R2.
  const cacheKey = new Request(cacheUrl, range ? { headers: { Range: range } } : undefined);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  // Forward the original Headers object as recommended by the R2 Workers API. Besides
  // avoiding a second Range parser, this preserves suffix/open ranges and lets R2
  // produce the exact object.range metadata used for the 206 response below.
  const object = range
    ? await env.MEDIA.get(key, { range: request.headers })
    : await env.MEDIA.get(key);

  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers(SECURITY_HEADERS);
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", `public, max-age=${SHORTS_HARD_LIMITS.MEDIA_CACHE_SECONDS}`);
  // Same reasoning as /media/*: uploads made from one of this project's several hostnames
  // must still load on the others.
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");

  // The cache is always populated with the FULL object under the bare, Range-free key.
  // That single entry is what every later ranged request slices against; storing a 206
  // instead would pin one byte window and serve the wrong bytes to the next seek.
  const fullObjectCacheKey = new Request(cacheUrl);

  if (object.range && "offset" in object.range) {
    const start = object.range.offset ?? 0;
    const length = object.range.length ?? object.size - start;
    headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${object.size}`);
    headers.set("Content-Length", String(length));

    // Warm the cache behind this miss so the NEXT viewer of this Short is served from the
    // edge instead of R2. Only from a range that starts at byte 0 — that is the request a
    // player makes once when playback begins, so the warm happens about once per object
    // rather than once per seek, which would stampede R2 with full reads.
    if (start === 0) {
      ctx.waitUntil((async () => {
        try {
          // `cache.match` is re-checked inside the background task because several viewers
          // can miss simultaneously before the first warm finishes.
          if (await cache.match(fullObjectCacheKey)) return;
          const full = await env.MEDIA.get(key);
          if (!full) return;
          const warmHeaders = new Headers(SECURITY_HEADERS);
          full.writeHttpMetadata(warmHeaders);
          warmHeaders.set("etag", full.httpEtag);
          warmHeaders.set("Accept-Ranges", "bytes");
          warmHeaders.set("Cache-Control", `public, max-age=${SHORTS_HARD_LIMITS.MEDIA_CACHE_SECONDS}`);
          warmHeaders.set("Cross-Origin-Resource-Policy", "cross-origin");
          warmHeaders.set("Content-Length", String(full.size));
          await cache.put(fullObjectCacheKey, new Response(full.body, { headers: warmHeaders }));
        } catch {
          // A failed warm only costs the next viewer a cache miss. Never surfaced: this
          // runs after the real response has already been returned to this viewer.
        }
      })());
    }

    return new Response(object.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(object.size));
  const response = new Response(object.body, { headers });
  ctx.waitUntil(cache.put(fullObjectCacheKey, response.clone()));
  return response;
}

// --- Story video ------------------------------------------------------------------------
/**
 * Video stories. The pipeline is the Shorts pipeline — resumable multipart into R2, then
 * probeMp4() on the bytes that actually landed — pointed at user-owned `story_video_*`
 * database functions instead of the page-scoped `shorts_*` ones, with a 30-second ceiling.
 *
 * Publishing is two steps on purpose. `complete` validates and promotes the VIDEO; the
 * story stays in 'draft' and invisible until `publish` confirms a poster exists and hands
 * over the caption. That ordering is what guarantees a story can never appear in the strip
 * without something to render as its thumbnail.
 */

interface StoryUploadRow {
  id: string;
  story_id: string;
  user_id: string;
  r2_temp_key: string;
  r2_multipart_id: string | null;
  status: string;
  part_size_bytes: number | null;
  parts_total: number | null;
  parts: Array<{ partNumber: number; etag: string }>;
  upload_expires_at: string;
}

/** Loads an upload session the CALLER owns — RLS on turismo_story_uploads decides that. */
async function loadStoryUploadSession(uploadId: string, token: string, env: Env): Promise<StoryUploadRow | null> {
  if (!isStoryId(uploadId)) return null;
  const rows = await callUserRest<StoryUploadRow[]>(
    `turismo_story_uploads?id=eq.${encodeURIComponent(uploadId)}&select=id,story_id,user_id,r2_temp_key,r2_multipart_id,status,part_size_bytes,parts_total,parts,upload_expires_at`,
    token,
    env
  );
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

/** Maps a story RPC failure onto a response. Same S00xx vocabulary, story wording. */
function storyRpcError(result: { ok: boolean; status: number; data: any }): Response {
  const code: string | undefined = result.data?.error;
  const map: Record<string, [number, string]> = {
    S0001: [401, "Inicia sessão para publicar um story."],
    S0002: [413, `O vídeo excede o tamanho máximo permitido (${Math.round(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES / 1024 / 1024)} MB).`],
    S0006: [404, "Story não encontrado."],
    S0007: [429, "Já tens envios em curso. Espera que terminem."],
    S0008: [429, "Limite diário de stories em vídeo atingido."],
    S0012: [409, "Este story não está num estado que permita esta ação."],
    S0013: [410, "A sessão de envio expirou. Começa de novo."],
    S0014: [400, "Parte de envio inválida."],
    S0015: [400, "Caminho de media inválido."],
    S0017: [400, "Pedido inválido."],
    duration_out_of_range: [415, "O vídeo é demasiado longo. Um story pode ter até 30 segundos."],
    dimensions_out_of_range: [415, "A resolução do vídeo excede o máximo permitido."],
    size_out_of_range: [413, `O vídeo excede o tamanho máximo permitido (${Math.round(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES / 1024 / 1024)} MB).`],
  };
  const hit = code && map[code];
  if (hit) return json({ error: hit[1], code }, hit[0]);
  console.error("Story RPC failed:", result.status, result.data);
  return json({ error: "Não foi possível processar o pedido." }, 500);
}

async function handleStoryUploadInit(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowRateLimit(userId, "story-init", 3600, STORY_INIT_RATE_LIMIT_MAX, env))) {
    return json({ error: "Demasiados envios. Tenta mais tarde." }, 429, { "Retry-After": "3600" });
  }

  // A locked account may not spend R2 storage, same rule the /api/upload path applies.
  if (await hasPendingCompliance(token, env)) {
    return json({ error: COMPLIANCE_LOCK_MESSAGE }, 423);
  }

  if (await readTrustFlag(env, cacheKeys.userCanPost(userId), "trust_can_post") === 0) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const storyTrust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (storyTrust.unavailable || storyTrust.restrictedPost) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  if (storyTrust.level < 1) {
    return json({ error: "New accounts cannot publish yet.", code: "TRUST_L0_PUBLISH" }, 403);
  }

  let body: { size_bytes?: number; idempotency_key?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 4096);
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." },
      error instanceof RangeError ? 413 : 400);
  }

  const size = Number(body.size_bytes);
  if (!Number.isSafeInteger(size) || size <= 0 || size > STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES) {
    return json({ error: `O vídeo excede o tamanho máximo permitido (${Math.round(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES / 1024 / 1024)} MB).` }, 413);
  }
  const idempotencyKey = typeof body.idempotency_key === "string"
    ? body.idempotency_key.slice(0, 100).replace(/[^\w.:-]/g, "") : null;

  // The database allocates the story row and the session, and applies the per-user quotas.
  const begun = await callUserRpc("story_video_begin_upload", {
    p_declared_size_bytes: size,
    p_part_size_bytes: STORY_VIDEO_LIMITS.DEFAULT_PART_BYTES,
    p_idempotency_key: idempotencyKey,
  }, token, env);

  if (!begun.ok || !begun.data?.success) return storyRpcError(begun);

  const tempKey: string = begun.data.temp_key;
  let multipartId: string | null = begun.data.multipart_id ?? null;

  // A resumed session already owns its multipart upload; only a fresh one opens a new one,
  // so a retry can never orphan a second one holding storage.
  if (!multipartId) {
    const mpu = await env.MEDIA.createMultipartUpload(tempKey, {
      httpMetadata: { contentType: "video/mp4" },
    });
    multipartId = mpu.uploadId;
    const recorded = await callUserRpc("story_video_record_upload_progress", {
      p_upload_id: begun.data.upload_id,
      p_multipart_id: multipartId,
    }, token, env);
    if (!recorded.ok) {
      await mpu.abort().catch(() => {});
      return json({ error: "Não foi possível iniciar o envio. Tenta novamente." }, 500);
    }
  }

  return json({
    upload_id: begun.data.upload_id,
    story_id: begun.data.story_id,
    resumed: begun.data.resumed === true,
    part_size_bytes: begun.data.part_size_bytes,
    parts_total: begun.data.parts_total,
    parts: begun.data.parts ?? [],
    expires_at: begun.data.expires_at,
  });
}

async function handleStoryUploadPart(request: Request, env: Env, url: URL): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;

  const uploadId = url.searchParams.get("upload_id") || "";
  const partNumber = Number(url.searchParams.get("part"));
  if (!isStoryId(uploadId) || !Number.isInteger(partNumber) || partNumber < 1
      || partNumber > STORY_VIDEO_LIMITS.MAX_PARTS) {
    return json({ error: "Parte de envio inválida." }, 400);
  }
  if (contentLengthExceeds(request, STORY_VIDEO_LIMITS.MAX_PART_BYTES)) {
    return json({ error: "Parte demasiado grande." }, 413);
  }
  if (!(await allowRateLimit(userId, "story-part", 3600, STORY_PART_RATE_LIMIT_MAX, env))) {
    return json({ error: "Demasiados pedidos de envio." }, 429, { "Retry-After": "3600" });
  }

  const session = await loadStoryUploadSession(uploadId, token, env);
  // RLS already narrowed this to sessions the caller owns, so a miss is either a bad id or
  // somebody else's upload — both answer the same way.
  if (!session || !session.r2_multipart_id) return json({ error: "Envio não encontrado." }, 404);
  if (session.status !== "initialized" && session.status !== "uploading") {
    return json({ error: "Este envio já não aceita partes." }, 409);
  }
  if (new Date(session.upload_expires_at).getTime() <= Date.now()) {
    return json({ error: "A sessão de envio expirou." }, 410);
  }
  if (session.parts_total && partNumber > session.parts_total) {
    return json({ error: "Parte de envio inválida." }, 400);
  }

  // Buffered for R2's known part length; the read stops at the ceiling (see readMediaBody).
  const bytes = await readMediaBody(request, STORY_VIDEO_LIMITS.MAX_PART_BYTES);
  if (bytes === "empty") return json({ error: "Parte vazia." }, 400);
  if (bytes === "too_large") return json({ error: "Parte demasiado grande." }, 413);

  try {
    const mpu = env.MEDIA.resumeMultipartUpload(session.r2_temp_key, session.r2_multipart_id);
    const uploaded = await mpu.uploadPart(partNumber, bytes);
    const recorded = await callUserRpc("story_video_record_upload_progress", {
      p_upload_id: uploadId,
      p_part_number: partNumber,
      p_etag: uploaded.etag,
    }, token, env);
    if (!recorded.ok || !recorded.data?.success) return storyRpcError(recorded);
    return json({
      success: true,
      part: partNumber,
      parts_completed: recorded.data.parts_completed,
      parts_total: recorded.data.parts_total,
    });
  } catch (error) {
    console.error("Story part upload failed:", uploadId, partNumber, error);
    return json({ error: "Falha ao enviar esta parte do vídeo. Tenta novamente." }, 502);
  }
}

async function handleStoryUploadComplete(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserIdFresh(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;

  let body: { upload_id?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 2048);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  const uploadId = body.upload_id || "";
  const session = await loadStoryUploadSession(uploadId, token, env);
  if (!session || !session.r2_multipart_id) return json({ error: "Envio não encontrado." }, 404);

  if (session.status === "uploaded") {
    return json({ success: true, duplicate: true, story_id: session.story_id });
  }

  const parts = Array.isArray(session.parts) ? session.parts : [];
  if (parts.length === 0) return json({ error: "Nenhuma parte enviada." }, 400);

  let assembledSize = 0;
  try {
    const mpu = env.MEDIA.resumeMultipartUpload(session.r2_temp_key, session.r2_multipart_id);
    await mpu.complete(
      parts
        .slice()
        .sort((a, b) => a.partNumber - b.partNumber)
        .map((p) => ({ partNumber: p.partNumber, etag: p.etag }))
    );
    const head = await env.MEDIA.head(session.r2_temp_key);
    assembledSize = head?.size ?? 0;
  } catch (error) {
    console.error("Story multipart completion failed:", uploadId, error);
    await callUserRpc("story_video_abort_upload", { p_upload_id: uploadId, p_reason: "assembly_failed" }, token, env);
    return json({ error: "Não foi possível finalizar o envio do vídeo." }, 502);
  }

  if (assembledSize <= 0 || assembledSize > STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("story_video_abort_upload", { p_upload_id: uploadId, p_reason: "size_out_of_range" }, token, env);
    return json({ error: `O vídeo excede o tamanho máximo permitido (${Math.round(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES / 1024 / 1024)} MB).` }, 413);
  }

  // ZERO TRUST, exactly as Shorts do it: the file's declared type, name and the duration the
  // browser read off a <video> element are all ignored in favour of the real bytes.
  const probe = await probeMp4(env, session.r2_temp_key, assembledSize, STORY_VIDEO_LIMITS.MAX_DURATION_SECONDS);
  if (!probe.ok) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("story_video_abort_upload", { p_upload_id: uploadId, p_reason: probe.reason }, token, env);
    return json({ error: shortsProbeMessage(probe.reason), code: probe.reason }, 415);
  }

  // The delivery profile, on the measured object — the same control a Short gets, and for
  // the same reason: the browser compresses first, and nothing here assumes that it did.
  const storyRejection = checkDeliveryProfile(probe.media, assembledSize);
  if (storyRejection) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("story_video_abort_upload", { p_upload_id: uploadId, p_reason: storyRejection }, token, env);
    return json({ error: shortsProbeMessage(storyRejection), code: storyRejection }, 415);
  }

  // probeMp4 enforces the SHORTS ceiling (15 minutes) because that is the pipeline it was
  // written for. A story's own limit is applied here so an over-long clip is rejected and
  // its bytes purged immediately, rather than travelling on to the database to be refused.
  if (probe.media.durationSeconds > STORY_VIDEO_LIMITS.MAX_DURATION_SECONDS) {
    ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));
    await callUserRpc("story_video_abort_upload", { p_upload_id: uploadId, p_reason: "duration_out_of_range" }, token, env);
    return json({
      error: `O vídeo é demasiado longo. Um story pode ter até ${Math.round(STORY_VIDEO_LIMITS.MAX_DURATION_SECONDS / 60)} minutos.`,
      code: "duration_out_of_range",
    }, 415);
  }

  const completed = await callUserRpc("story_video_complete_upload", {
    p_upload_id: uploadId,
    p_source_size_bytes: assembledSize,
    p_media: {
      duration_seconds: probe.media.durationSeconds,
      width: probe.media.width,
      height: probe.media.height,
    },
  }, token, env);

  if (!completed.ok) return storyRpcError(completed);
  if (!completed.data?.success) {
    if (completed.data?.purge_key) {
      ctx.waitUntil(env.MEDIA.delete(completed.data.purge_key).catch(() => {}));
    }
    return storyRpcError(completed);
  }

  // Promote out of quarantine into the story's own namespace. Still not visible: the row is
  // 'draft' until /api/stories/publish.
  const storyId: string = completed.data.story_id;
  const finalKey = storyVideoKeyFor(storyId);
  try {
    const source = await env.MEDIA.get(session.r2_temp_key);
    if (!source) throw new Error("source object vanished");
    await env.MEDIA.put(finalKey, source.body, {
      // NOT immutable-for-a-year like a Short: this object is removed by the `stories/`
      // lifecycle rule within days, and a cached copy outliving it would keep serving a
      // story that no longer exists.
      httpMetadata: { contentType: "video/mp4", cacheControl: `public, max-age=${STORY_VIDEO_LIMITS.MEDIA_CACHE_SECONDS}` },
    });
  } catch (error) {
    console.error("Story promotion failed:", storyId, error);
    return json({ error: "Não foi possível preparar o vídeo. Tenta novamente." }, 502);
  }

  ctx.waitUntil(env.MEDIA.delete(session.r2_temp_key).catch(() => {}));

  return json({
    success: true,
    story_id: storyId,
    media: {
      duration_seconds: probe.media.durationSeconds,
      width: probe.media.width,
      height: probe.media.height,
    },
  });
}

async function handleStoryUploadAbort(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  let body: { upload_id?: string };
  try {
    body = await readBoundedJson<typeof body>(request, 2048);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  if (!isStoryId(body.upload_id)) return json({ error: "Envio inválido." }, 400);

  const aborted = await callUserRpc(
    "story_video_abort_upload", { p_upload_id: body.upload_id, p_reason: "cancelled" }, token, env
  );
  if (!aborted.ok) return storyRpcError(aborted);

  const key: string | undefined = aborted.data?.purge_key;
  const multipartId: string | undefined = aborted.data?.multipart_id;
  if (key && multipartId) {
    ctx.waitUntil(env.MEDIA.resumeMultipartUpload(key, multipartId).abort().catch(() => {}));
  }
  if (key) ctx.waitUntil(env.MEDIA.delete(key).catch(() => {}));
  return json({ success: true });
}

/**
 * The poster frame. The client sends PIXELS captured from its own <video> element, never a
 * URL or a path — the server picks the key, and re-checks the bytes because this object is
 * served as an image on the public /media route.
 */
async function handleStoryPoster(request: Request, env: Env, url: URL): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);
  const refused = await refuseIfCannotPublish(userId, token, env);
  if (refused) return refused;

  const storyId = url.searchParams.get("story_id") || "";
  if (!isStoryId(storyId)) return json({ error: "Story inválido." }, 400);
  if (contentLengthExceeds(request, STORY_VIDEO_LIMITS.MAX_POSTER_BYTES)) {
    return json({ error: "Pré-visualização demasiado grande." }, 413);
  }

  // Ownership comes from the database, never from the request. A draft row is the only
  // thing a poster may be attached to, which also makes this safe to retry.
  const rows = await callUserRest<Array<{ user_id: string; media_type: string; status: string }>>(
    `turismo_posts?id=eq.${encodeURIComponent(storyId)}&select=user_id,media_type,status`, token, env
  );
  const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
  if (!row) return json({ error: "Story não encontrado." }, 404);
  if (row.user_id !== userId) return json({ error: "Forbidden." }, 403);
  if (row.media_type !== "video") return json({ error: "Este story não é um vídeo." }, 409);

  const bytes = await readMediaBody(request, STORY_VIDEO_LIMITS.MAX_POSTER_BYTES);
  if (bytes === "empty") return json({ error: "Pré-visualização vazia." }, 400);
  if (bytes === "too_large") return json({ error: "Pré-visualização demasiado grande." }, 413);

  // WebP, JPEG or PNG — whichever the browser could actually encode. Safari ignores a
  // request for WebP from canvas.toBlob and returns PNG, so insisting on WebP here made
  // video stories impossible to publish from an iPhone. This object is served on the public
  // /media route, so its bytes are measured like any image upload (judgePosterImage), and the
  // stored Content-Type is the measured format's, never the request header's.
  const poster = judgePosterImage(bytes);
  if (!poster.ok) {
    return poster.reason === "poster_format"
      ? json({ error: "A pré-visualização tem de ser uma imagem WebP, JPEG ou PNG.", code: poster.reason }, 415)
      : json({ error: imageUploadMessage(poster.reason), code: poster.reason }, 415);
  }
  const contentType = poster.contentType;

  const key = storyPosterKeyFor(userId, storyId, posterExtensionFor(contentType));
  await env.MEDIA.put(key, bytes, {
    httpMetadata: {
      contentType,
      cacheControl: `public, max-age=${STORY_VIDEO_LIMITS.MEDIA_CACHE_SECONDS}`,
    },
  });

  return json({ success: true, poster_path: key });
}

/**
 * Publishes the story: the single moment it becomes visible. Split from the poster upload
 * so the caption travels as JSON rather than as a query string, and so this can verify the
 * poster object actually exists before flipping the row to 'ready' — a story in the strip
 * with nothing to draw is worse than a failed publish.
 */
async function handleStoryPublish(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  const userId = await getUserId(token, env);
  if (!userId || !token) return json({ error: "Invalid or expired session." }, 401);

  let body: { story_id?: string; description?: string; latitude?: number; longitude?: number };
  try {
    // Generous: the caption alone is allowed 2000 chars, which the database also truncates.
    body = await readBoundedJson<typeof body>(request, 16384);
  } catch (error) {
    return json({ error: error instanceof RangeError ? "Request body too large." : "Invalid request body." },
      error instanceof RangeError ? 413 : 400);
  }

  const storyId = body.story_id || "";
  if (!isStoryId(storyId)) return json({ error: "Story inválido." }, 400);

  if (await readTrustFlag(env, cacheKeys.userCanPost(userId), "trust_can_post") === 0) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  const trust = await trustGateSnapshotCached(env, {
    userId,
    token,
    call: (name, args, tok) => callUserRpc(name, args, tok, env),
  });
  if (trust.unavailable || trust.restrictedPost) {
    return json({ error: "Publishing is restricted on this account.", code: "TRUST_RESTRICTED" }, 403);
  }
  if (trust.level < 1) {
    return json({ error: "New accounts cannot publish yet.", code: "TRUST_L0_PUBLISH" }, 403);
  }

  const videoKey = storyVideoKeyFor(storyId);

  // Both objects must be in place. Checked here rather than trusted, because the client
  // could have had either request fail and still reached this one. The poster's extension
  // depends on what the browser could encode (Safari cannot make WebP), so all three
  // candidates are probed rather than assuming one.
  const [video, ...posters] = await Promise.all([
    env.MEDIA.head(videoKey).catch(() => null),
    ...storyPosterCandidateKeys(userId, storyId).map((key) =>
      env.MEDIA.head(key).then((head) => (head ? key : null)).catch(() => null)
    ),
  ]);
  if (!video) return json({ error: "O vídeo ainda não está pronto." }, 409);

  const posterKey = posters.find((key): key is string => typeof key === "string");
  if (!posterKey) return json({ error: "Falta a pré-visualização do vídeo." }, 409);

  const origin = new URL(request.url).origin;
  const attached = await callUserRpc("story_video_attach_media", {
    p_story_id: storyId,
    p_video_path: videoKey,
    p_poster_url: `${origin}/media/${posterKey}`,
    p_poster_path: posterKey,
    // 2000 to match the `left(..., 2000)` in story_video_attach_media — normalizing to a
    // different ceiling here would just move where the truncation happens.
    p_description: normalizeUserText(body.description, 2000),
    p_latitude: Number.isFinite(body.latitude) ? body.latitude : null,
    p_longitude: Number.isFinite(body.longitude) ? body.longitude : null,
  }, token, env);

  if (!attached.ok || !attached.data?.success) return storyRpcError(attached);
  return json({ success: true, story_id: storyId });
}

/**
 * Mints playback tokens for a batch of stories — one call per strip, not one per media
 * request. Visibility is decided HERE, against the database through the caller's own token:
 * an id that is expired, still a draft, or not a video simply gets no token back, which is
 * also what makes a deleted story stop playing immediately.
 */
async function handleStoryPlaybackToken(request: Request, env: Env): Promise<Response> {
  const token = getBearerToken(request);
  if (!token) return json({ error: "Authentication required." }, 401);
  const userId = await getUserId(token, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowRateLimit(userId, "story-token", 3600, STORY_TOKEN_RATE_LIMIT_MAX, env))) {
    return json({ error: "Demasiados pedidos." }, 429, { "Retry-After": "3600" });
  }

  let body: { story_ids?: unknown };
  try {
    body = await readBoundedJson<typeof body>(request, 8192);
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  const ids = Array.isArray(body.story_ids)
    ? body.story_ids.filter(isStoryId).slice(0, STORY_MAX_TOKEN_IDS)
    : [];
  if (ids.length === 0) return json({ tokens: {} });

  // One request for the whole batch. The `status`/`expires_at` predicates are repeated here
  // even though RLS already applies its own, because RLS only checks expiry — it does not
  // know about drafts.
  //
  // The answer is the same for every viewer (the table's RLS checks expiry and nothing
  // about who is asking), so it is cached for a minute per story — a strip of stories
  // everybody opens is read from the database once a minute, not once per viewer. Blocking,
  // the per-viewer part, is applied below and never stored.
  let rows: Array<{ id: string; user_id: string }> | null = null;
  try {
    const facts = await loadPlaybackFacts(env, ids, {
      resource: 'story_playback',
      keyFor: cacheKeys.storyPlayback,
      loadMissing: async (missing) => {
        const found = await callUserRest<Array<{ id: string; user_id: string }>>(
          `turismo_posts?id=in.(${missing.join(",")})&status=eq.ready&media_type=eq.video` +
            `&expires_at=gt.${new Date().toISOString()}&select=id,user_id`,
          token, env
        );
        if (!Array.isArray(found)) throw new Error('story_playback_facts');
        const loaded = new Map<string, PlaybackFact>();
        for (const row of found) {
          if (typeof row.id === 'string' && typeof row.user_id === 'string') {
            loaded.set(row.id, { playable: true, author: row.user_id });
          }
        }
        return loaded;
      },
    });
    rows = [];
    for (const id of ids) {
      const fact = facts.get(id);
      if (fact?.playable && fact.author) rows.push({ id, user_id: fact.author });
    }
    // Shared facts stay ready-only. The author of a shadowbanned video still gets a token,
    // and that decision is never written into the shared cache.
    const missing = ids.filter((id) => !rows!.some((row) => row.id === id));
    if (missing.length > 0) {
      const own = await callUserRest<Array<{ id: string; user_id: string }>>(
        `turismo_posts?id=in.(${missing.join(",")})&user_id=eq.${userId}&status=eq.shadowbanned&media_type=eq.video` +
          `&expires_at=gt.${new Date().toISOString()}&select=id,user_id`,
        token, env
      ).catch(() => null);
      if (Array.isArray(own)) {
        for (const row of own) {
          if (typeof row.id === "string" && row.user_id === userId) rows.push({ id: row.id, user_id: row.user_id });
        }
      }
    }
  } catch {
    // Undecided means not allowed: there is no slower authority to fall back to here.
    rows = null;
  }
  const allowed = new Set(Array.isArray(rows) ? rows.map((r) => r.id) : []);

  // A blocked author's video story must not be mintable either — turismo_posts' own RLS
  // has no block awareness (see 20260911090000_block_hides_content.sql), so this is
  // checked here, the same way handleShortsPlaybackToken leans on shorts_get_one.
  // An undecided check mints nothing; the next request asks again.
  if (Array.isArray(rows) && rows.length > 0) {
    const authorIds = Array.from(new Set(rows.map((r) => r.user_id).filter(Boolean)));
    const blockedAuthors = await blockedAmong(authorIds, token, env);
    if (!blockedAuthors) allowed.clear();
    else for (const row of rows) if (blockedAuthors.has(row.user_id)) allowed.delete(row.id);
  }

  const tokens: Record<string, { exp: number; sig: string }> = {};
  for (const id of ids) {
    if (!allowed.has(id)) continue;
    tokens[id] = await mintStoryPlaybackToken(id, env);
  }
  return json({ tokens, ttl: STORY_VIDEO_LIMITS.PLAYBACK_TOKEN_TTL });
}

/**
 * Serves a story video. Mirrors serveShortsMedia — an HMAC proves the caller was handed
 * this story by an authorized read, the edge cache is keyed on the path WITHOUT the token
 * so one viewer's token does not fragment the cache, and ranged requests are answered from
 * the one cached full object.
 */
async function serveStoryMedia(
  request: Request, url: URL, env: Env, ctx: ExecutionContext
): Promise<Response> {
  const rest = url.pathname.slice("/story-media/".length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return new Response("Not found", { status: 404 });
  const storyId = rest.slice(0, slash);
  const file = rest.slice(slash + 1);

  const key = resolveStoryPlaybackKey(storyId, file);
  if (!key) return new Response("Not found", { status: 404 });

  const ok = await verifyStoryPlaybackToken(
    storyId, url.searchParams.get("exp"), url.searchParams.get("sig"), env
  );
  if (!ok) return new Response("Forbidden or link expired", { status: 403 });

  const range = request.headers.get("Range");
  const cache = caches.default;
  const cacheUrl = `${url.origin}${url.pathname}`;
  const cacheKey = new Request(cacheUrl, range ? { headers: { Range: range } } : undefined);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const object = range
    ? await env.MEDIA.get(key, { range: request.headers })
    : await env.MEDIA.get(key);
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers(SECURITY_HEADERS);
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", `public, max-age=${STORY_VIDEO_LIMITS.MEDIA_CACHE_SECONDS}`);
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");

  const fullObjectCacheKey = new Request(cacheUrl);

  if (object.range && "offset" in object.range) {
    const start = object.range.offset ?? 0;
    const length = object.range.length ?? object.size - start;
    headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${object.size}`);
    headers.set("Content-Length", String(length));

    // Warm the edge with the FULL object behind this miss, but only from the byte-0 request
    // a player makes once when playback begins — warming on every seek would stampede R2.
    if (start === 0) {
      ctx.waitUntil((async () => {
        try {
          if (await cache.match(fullObjectCacheKey)) return;
          const full = await env.MEDIA.get(key);
          if (!full) return;
          const warmHeaders = new Headers(SECURITY_HEADERS);
          full.writeHttpMetadata(warmHeaders);
          warmHeaders.set("etag", full.httpEtag);
          warmHeaders.set("Accept-Ranges", "bytes");
          warmHeaders.set("Cache-Control", `public, max-age=${STORY_VIDEO_LIMITS.MEDIA_CACHE_SECONDS}`);
          warmHeaders.set("Cross-Origin-Resource-Policy", "cross-origin");
          warmHeaders.set("Content-Length", String(full.size));
          await cache.put(fullObjectCacheKey, new Response(full.body, { headers: warmHeaders }));
        } catch {
          // A failed warm only costs the next viewer a miss; the real response already went out.
        }
      })());
    }

    return new Response(object.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(object.size));
  const response = new Response(object.body, { headers });
  ctx.waitUntil(cache.put(fullObjectCacheKey, response.clone()));
  return response;
}

/** How long the edge keeps a public media object. See serveMedia. */
const MEDIA_EDGE_CACHE_SECONDS = 86400;
/** The same bound, as Cloudflare's CDN reads it — the longest a deleted image can linger. */
const MEDIA_CDN_CACHE_CONTROL = `public, max-age=${MEDIA_EDGE_CACHE_SECONDS}`;
/** Every hostname the media route is served on; a purge has to name each one. */
const MEDIA_PUBLIC_HOSTS = ["immitrip.com", "www.immitrip.com", "ads.immitrip.com", "business.immitrip.com"];

/**
 * Removes a deleted object from Cloudflare's CDN immediately, on every hostname.
 *
 * Best-effort and bounded: it needs a token this deployment may not have, and a failure or
 * a slow answer must never fail (or stall) the delete the user asked for — the CDN copy
 * expires on its own within MEDIA_EDGE_CACHE_SECONDS regardless.
 */
async function purgeMediaFromCdn(key: string, env: Env): Promise<void> {
  if (!env.CF_PURGE_TOKEN || !env.CF_ZONE_ID) return;
  const path = `/media/${encodeKeyPath(key)}`;
  try {
    await fetch(`https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}/purge_cache`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_PURGE_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ files: MEDIA_PUBLIC_HOSTS.map((host) => `https://${host}${path}`) }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Aged out by the CDN's own one-day limit instead.
  }
}
/** Objects above this are served straight from R2: they are rare here, and video ranges are not worth a full-object warm. */
const MEDIA_EDGE_CACHE_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Key prefixes the public /media route never serves. Each one has its own gate, and /media
 * would bypass it:
 *
 *   private/        signed documents, served only by /private/ with a valid signature.
 *   shorts/         every Short object — the video and its renditions (final/), the poster
 *                   and thumbnails (thumbnails/) and the upload quarantine (temp/). Watching
 *                   a Short is authorized once, when its playback token is minted against the
 *                   database (visibility, blocks, takedowns), and /shorts-media/ checks that
 *                   token on every request. Served here, the same bytes would skip all of it.
 *   stories/video/  a video story's bytes, token-gated through /story-media/ for the same reason.
 *   stories/temp/   a story upload's quarantine: unmeasured, and never addressable.
 *
 * An image story and a video story's poster (stories/<userId>/…) stay public on purpose: they
 * are what the strip, the feed card and the map pin draw (docs/story-media-lifecycle.md).
 * Keys are matched exactly as R2 stores them; a differently spelled path names another object.
 */
const MEDIA_ROUTE_REFUSED_PREFIXES = [PRIVATE_PREFIX, "shorts/", "stories/video/", "stories/temp/"] as const;

function isPublicMediaKey(key: string): boolean {
  return key.length > 0 && !MEDIA_ROUTE_REFUSED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

async function serveMedia(key: string, env: Env, request?: Request, ctx?: ExecutionContext): Promise<Response> {
  // Checked before the edge cache as well as R2, so nothing cached under a refused key can be served.
  if (!isPublicMediaKey(key)) return new Response("Not found", { status: 404 });

  // EDGE CACHE. Every avatar, post image, story photo and poster used to be read out of R2
  // on every request — the response said "immutable for a year", but that only helps the
  // one browser that already has it. Keeping the object at the edge means the second viewer
  // of a picture is served without touching R2 at all, which is what lets the same images
  // be shown to a very large audience without the storage read rate growing with it.
  //
  // Keyed on origin + path, never on the query string. Held for a day rather than the
  // year the browser is told: an object its owner deletes must stop being served from the
  // edge within a bounded time, and a day is that bound (the delete route also evicts it
  // from the local edge at once). A ranged request is answered by slicing the cached copy.
  const edge = typeof caches !== "undefined" && request && ctx ? caches.default : null;
  const cacheUrl = request ? (() => { const u = new URL(request.url); return `${u.origin}${u.pathname}`; })() : "";
  const rangeHeader = request?.headers.get("Range") ?? null;
  if (edge) {
    const hit = await edge.match(new Request(cacheUrl, rangeHeader ? { headers: { Range: rangeHeader } } : undefined));
    if (hit) {
      const headers = new Headers(hit.headers);
      // The browser still gets the long, immutable lifetime; only the edge copy is short.
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      headers.set("Cloudflare-CDN-Cache-Control", MEDIA_CDN_CACHE_CONTROL);
      return new Response(hit.body, { status: hit.status, headers });
    }
  }
  // Byte ranges. Safari will not play a video from a server that ignores Range — it asks
  // for the first two bytes and gives up when the whole file comes back — so every video
  // served from this route was unplayable on an iPhone.
  const wantsRange = Boolean(request?.headers.get("Range"));
  const obj = wantsRange
    ? await env.MEDIA.get(key, { range: request!.headers })
    : await env.MEDIA.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers(SECURITY_HEADERS);
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  // THE CDN IN FRONT OF THIS WORKER. immitrip.com's zone caches any /media URL with an image
  // extension and, with nothing else to go on, kept it for the full year this response
  // grants the browser — so an image its owner had deleted went on being served from the
  // CDN long after the object was gone from R2 (found 2026-10-05: a copy 15 days old, still
  // a HIT). This header is read by Cloudflare's CDN and stripped before the browser sees
  // it: the browser keeps its year, the CDN keeps a day.
  headers.set("Cloudflare-CDN-Cache-Control", MEDIA_CDN_CACHE_CONTROL);
  if (wantsRange && obj.range && "offset" in obj.range) {
    const start = obj.range.offset ?? 0;
    const length = obj.range.length ?? obj.size - start;
    headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set("Content-Length", String(length));
    headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    return new Response(obj.body, { status: 206, headers });
  }
  // Override the default same-site CORP: historical uploads have their public URL
  // permanently baked in as an absolute https://immi7.pages.dev/media/... link (a
  // different registrable domain from immitrip.com), so same-site would block
  // loading them cross-domain. This is the one route that genuinely needs it —
  // /private, API JSON, and the SPA shell all keep the same-site default.
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  headers.set("Content-Length", String(obj.size));
  const response = new Response(obj.body, { headers });
  if (edge && ctx && obj.size <= MEDIA_EDGE_CACHE_MAX_BYTES) {
    const stored = new Headers(headers);
    stored.set("Cache-Control", `public, max-age=${MEDIA_EDGE_CACHE_SECONDS}`);
    const copy = response.clone();
    ctx.waitUntil(edge.put(new Request(cacheUrl), new Response(copy.body, { headers: stored })).catch(() => {}));
  }
  return response;
}

async function servePrivate(key: string, url: URL, env: Env): Promise<Response> {
  if (!key.startsWith(PRIVATE_PREFIX)) return new Response("Not found", { status: 404 });
  const ok = await verifySignature(key, url.searchParams.get("exp"), url.searchParams.get("sig"), env);
  if (!ok) return new Response("Forbidden or link expired", { status: 403 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers(SECURITY_HEADERS);
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("Cache-Control", "private, no-store");
  return new Response(obj.body, { headers });
}

/** The existing, reviewed helpers handed to the Ads module (nothing is re-implemented there). */
function adsDeps(env: Env, ctx: ExecutionContext): AdsDeps {
  return {
    securityHeaders: SECURITY_HEADERS,
    getUserId: (token) => getUserId(token, env),
    getBearerToken,
    allowRateLimit: (key, kind, windowSeconds, max, cost) => allowRateLimit(key, kind, windowSeconds, max, env, cost),
    readBoundedJson: (request, maxBytes) => readBoundedJson(request, maxBytes),
    readBoundedBody,
    // The Ads card deposit and the Business plans and credits run on the same payments modules as the main app.
    payments: paymentsDeps(env, ctx),
  };
}

/** The existing, reviewed helpers handed to the card payments (worker/billing/payments/); nothing is re-implemented there. */
function paymentsDeps(env: Env, ctx: ExecutionContext): PaymentsDeps {
  return {
    getUserIdFresh: (token) => getUserIdFresh(token, env),
    getBearerToken,
    allowRateLimit: (key, kind, windowSeconds, max, cost) => allowRateLimit(key, kind, windowSeconds, max, env, cost),
    readBoundedJson: (request, maxBytes) => readBoundedJson<unknown>(request, maxBytes),
    readBoundedBody,
    json,
    clientIp: (request) => request.headers.get("CF-Connecting-IP") || "unknown",
    waitUntil: (promise) => ctx.waitUntil(promise),
    now: () => Date.now(),
  };
}

/** What the payment sweep needs from a cron tick: the rate limiter (the HandyPay budget) and the tick's own clock. */
function paymentsSweepDeps(env: Env, scheduledTime: number): SweepDeps {
  return {
    allowRateLimit: (key, kind, windowSeconds, max, cost) => allowRateLimit(key, kind, windowSeconds, max, env, cost),
    now: () => Date.now(),
    scheduledTime,
  };
}

/**
 * The Business gateway's helpers: the same reviewed set as Ads, plus what Panfilo.ai for business
 * borrows from the journey chats — the model chain with its fallbacks and tool rounds, the member's
 * object for business conversations, the chat's history budget and this request's waitUntil.
 */
function businessDeps(env: Env, ctx: ExecutionContext): BusinessDeps {
  return {
    ...adsDeps(env, ctx),
    panfilo: {
      configured: () => chatProviderConfigured(env) && !!env.AI_ASSISTANT,
      assistant: (userId) => businessAssistantCall(env, userId),
      models: async (userId) => {
        const sessionAffinity = await chatSessionAffinity(userId, env);
        return {
          modelId: JOURNEY_CHAT_MODEL,
          callModel: ({ conversation, maxTokens, temperature, signal }) => runJourneyModelChain(conversation, env, {
            maxTokens,
            temperature,
            sessionAffinity,
            timeoutMs: FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS,
            includeUsage: true,
            signal,
          }),
          // Plain tool rounds only: a streamed "answer" without tool_calls was claiming cards in prose
          // (Business Panfilo, 2026-11-10) and never minted a ProposalCard. Social panel keeps streamRound.
          callModelWithTools: (input) => callJourneyModelWithTools(input, env, sessionAffinity),
        };
      },
      boundHistory: (messages) => sanitizeChatMessages(messages),
      waitUntil: (promise) => ctx.waitUntil(promise),
    },
  };
}

/** Calls one step of worker/auth/guard.ts on the Durable Object for `key`. Throws when unreachable. */
async function authGuard(env: Env, key: string, op: AuthGuardOp): Promise<AuthGuardResult> {
  const response = await env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName(key)).fetch("https://rate-limit/auth-guard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(op),
  });
  if (!response.ok) throw new Error(`auth guard ${response.status}`);
  return await response.json() as AuthGuardResult;
}

function authGatewayDeps(env: Env): AuthGatewayDeps {
  return {
    securityHeaders: SECURITY_HEADERS,
    readBoundedJson: (request, maxBytes) => readBoundedJson(request, maxBytes),
    guard: (key, op) => authGuard(env, key, op),
    quota: (key, kind, windowSeconds, max) => allowRateLimit(key, kind, windowSeconds, max, env),
    loadGeo: () => loadPublicReferenceGeo(env),
    fetch: (input, init) => fetch(input, init),
    log: (event, data) => console.log(JSON.stringify({ msg: event, ...data })),
  };
}

const handlers = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, origin } = url;

    try {
      // --- Bot defense ----------------------------------------------------------
      // First thing in the request lifecycle: self-declared scrapers, AI harvesters and
      // vulnerability scanners are turned away before any parsing, auth or database work.
      // Search engines and the payment webhook are exempt by construction — see botDefense.ts.
      const botBlock = botDefenseResponse(request, pathname);
      if (botBlock) return botBlock;

      // --- HIMMIH Ads (ads.immitrip.com) ----------------------------------------
      // Host isolation runs before every other route: on the Ads host only the Ads API, public
      // GET data and /media reach the backend; on other hosts /api/ads/* is limited to the SSO
      // handoff start. See worker/ads/hosts.ts for why the host comes only from request.url.
      const adsResponse = await handleAdsRequest(request, url, env, adsDeps(env, ctx));
      if (adsResponse) return adsResponse;

      // --- HIMMIH Business (business.immitrip.com) ------------------------------
      // Same host isolation, right after Ads: on the Business host only /api/biz/*, public GET
      // data and /media reach the backend; elsewhere /api/biz/* is limited to the SSO handoff
      // start. (/api/business/suggestions is an unrelated, older HIMMIH route and stays social.)
      // Same reviewed helpers as Ads (see worker/business/api.ts).
      const businessResponse = await handleBusinessRequest(request, url, env, businessDeps(env, ctx));
      if (businessResponse) return businessResponse;

      // --- Password sign-in, registration and recovery -------------------------------
      // After the Ads/Business host isolation on purpose: those hosts never reach these routes.
      const authResponse = await handleAuthRequest(request, url, env, authGatewayDeps(env));
      if (authResponse) return authResponse;

      // The seller named on the Terms. Public read; only an admin can write. Card payments stay closed.
      if (pathname === LEGAL_SELLER_ROUTE && (request.method === 'GET' || request.method === 'PUT')) {
        return await handleLegalSeller(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
          allowRateLimit: (subject, bucket, windowSeconds, max) => allowRateLimit(subject, bucket, windowSeconds, max, env),
          json,
        });
      }

      // --- Shorts ---------------------------------------------------------------
      if (pathname === "/api/shorts/upload/init" && request.method === "POST") {
        return await handleShortsUploadInit(request, env);
      }
      if (pathname === "/api/shorts/upload/part" && request.method === "PUT") {
        return await handleShortsUploadPart(request, env, url);
      }
      if (pathname === "/api/shorts/upload/complete" && request.method === "POST") {
        return await handleShortsUploadComplete(request, env, ctx);
      }
      if (pathname === "/api/shorts/upload/abort" && request.method === "POST") {
        return await handleShortsUploadAbort(request, env, ctx);
      }
      if (pathname === "/api/shorts/delete" && request.method === "POST") {
        return await handleShortsDelete(request, env, ctx);
      }
      if (pathname === "/api/shorts/poster" && request.method === "POST") {
        return await handleShortsPoster(request, env, url);
      }
      // The Shorts viral feed, ranked at the edge from the shared pool the cron already keeps
      // (worker/shortsFeed.ts). 404 SHORTS_EDGE_OFF while the switch excludes the caller, so the
      // client falls straight back to its direct RPC.
      if (pathname === SHORTS_VIRAL_ROUTE && request.method === "GET") {
        return await handleShortsViral(request, env, { getBearerToken, getUserId: (t) => getUserId(t, env), json });
      }
      // The app's configuration, only the parts asked for (worker/configBundle.ts). 404
      // CONFIG_BUNDLE_OFF while the switch excludes the caller; the client then keeps its direct RPCs.
      if (pathname === CONFIG_BUNDLE_ROUTE && request.method === "GET") {
        return await handleConfigBundle(request, env, { getBearerToken, getUserId: (t) => getUserId(t, env), json });
      }
      // The oldest native app still served (worker/appVersion.ts): public, the same for everyone.
      if (isAppVersionRequest(pathname, request.method)) {
        return handleAppVersion(env, json);
      }
      // The native app's push registrations (worker/push/routes.ts): as the member, bounded, capped.
      if ((pathname === PUSH_REGISTER_ROUTE || pathname === PUSH_FORGET_ROUTE) && request.method === "POST") {
        const pushDeps = {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          readBoundedJson: (req: Request, maxBytes: number) => readBoundedJson<unknown>(req, maxBytes),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          json,
        };
        return pathname === PUSH_REGISTER_ROUTE ? await handlePushRegister(request, pushDeps) : await handlePushForget(request, pushDeps);
      }
      // The member deletes their own account (worker/account/delete.ts): the session confirmed with
      // Supabase Auth, the database function as the member, then the member's files out of R2.
      if (pathname === ACCOUNT_DELETE_ROUTE && request.method === "POST") {
        return await handleAccountDelete(request, {
          getBearerToken,
          getUserIdFresh: (t: string) => getUserIdFresh(t, env),
          readBoundedJson: (req: Request, maxBytes: number) => readBoundedJson<unknown>(req, maxBytes),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          // The member's bank-transfer selfies go with the rest (private/transfer-evidence/<member>/).
          purgeObjects: (userId: string) => purgePrefixes(env.MEDIA, userObjectPrefixes(userId, [...ALLOWED_UPLOAD_BUCKETS, TRANSFER_EVIDENCE_FOLDER])),
          denyAuthUser: async (userId: string) => { await denyAuthUser(env, userId, 'delete'); },
          json,
        });
      }
      // What holds the member's account (worker/account/exitHold.ts): the confirmed services a specialist still has to perform.
      // Asked in advance by the Settings screens; the database refuses the deletion itself all the same.
      if (pathname === ACCOUNT_EXIT_HOLD_ROUTE && request.method === "GET") {
        return await handleAccountExitHold(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      // The member's notification preferences (worker/account/notifications.ts): what is pushed to
      // the phone and sent by e-mail, read and written as the member; never cached.
      if (pathname === NOTIFICATION_PREFERENCES_ROUTE && (request.method === "GET" || request.method === "PUT")) {
        return await handleNotificationPreferences(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          readBoundedJson: (req: Request, maxBytes: number) => readBoundedJson<unknown>(req, maxBytes),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      // Where the member is in the first-visit guide (worker/account/guide.ts): read and written as
      // the member; a finished chapter never reopens; never cached.
      if (pathname === GUIDE_ROUTE && (request.method === "GET" || request.method === "PUT")) {
        return await handleGuide(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          readBoundedJson: (req: Request, maxBytes: number) => readBoundedJson<unknown>(req, maxBytes),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      // What the platform holds against the member's account (worker/account/standing.ts): read as
      // the member, never cached.
      if (pathname === LISTING_REPORT_ROUTE && request.method === "POST") {
        return await handleListingReport(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      if (pathname === TRUST_BOARD_ROUTE && request.method === "GET") {
        return await handleTrustBoard(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      if (pathname === TRUST_STRIKE_ROUTE && request.method === "POST") {
        return await handleTrustStrike(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
          forgetStanding: (userId: string) => forgetTrustStanding(env, userId),
        });
      }
      if (pathname === TRUST_SHADOWBAN_ROUTE && request.method === "POST") {
        return await handleTrustShadowban(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
          mirrorReach: (contentId: string, reach: number) => setContentReach(env, contentId, reach).then(() => undefined),
        });
      }
      if (pathname === TRUST_UNFREEZE_ROUTE && request.method === "POST") {
        return await handleTrustUnfreeze(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      if (pathname === TRUST_APPEAL_DECIDE_ROUTE && request.method === "POST") {
        return await handleTrustAppealDecide(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
          forgetStanding: (userId: string) => forgetTrustStanding(env, userId),
        });
      }
      if (pathname === ACCOUNT_APPEAL_ROUTE && request.method === "POST") {
        return await handleAccountAppeal(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      if (pathname === ACCOUNT_STANDING_ROUTE && request.method === "GET") {
        return await handleAccountStanding(request, {
          getBearerToken,
          getUserId: (t: string) => getUserId(t, env),
          allowRateLimit: (key: string, kind: string, windowSeconds: number, max: number) => allowRateLimit(key, kind, windowSeconds, max, env),
          callUserSelect: (query: string, token: string) => callUserSelect(query, token, env),
          callUserRpc: (fn: string, args: Record<string, unknown>, token: string) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      if (pathname === "/api/shorts/playback-token" && request.method === "POST") {
        return await handleShortsPlaybackToken(request, env);
      }
      if (pathname.startsWith("/shorts-media/") && request.method === "GET") {
        return await serveShortsMedia(request, url, env, ctx);
      }
      // Shorts engagement through the queue (worker/events/). 404 PIPELINE_OFF while the
      // ENGAGEMENT_PIPELINE switch excludes the caller — the player then uses the direct RPC.
      if (pathname === ENGAGEMENT_ROUTE && request.method === "POST") {
        return await handleShortsEngagementIngest(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
          json,
        });
      }
      // The database's own change events (worker/events/dbEvents.ts): no user session — the
      // trigger's HMAC signature is verified before anything else. 404 while DB_EVENT_SECRET
      // is not configured, so the route does not exist until the owner turns it on.
      if (pathname === DB_EVENT_ROUTE && request.method === "POST") {
        return await handleDbEvent(request, env, {
          readBoundedBody,
          json,
          waitUntil: (promise) => ctx.waitUntil(promise),
          // Push notifications to the native app (worker/events/pushEvents.ts): Firebase, and the one
          // service-role function that forgets a device Firebase reports gone.
          push: {
            fetch: (input, init) => fetch(input, init),
            forgetToken: (token) => callServiceRoleRpc("push_forget_token", { p_token: token }, env).then(() => undefined),
          },
        });
      }
      // The session pulse (worker/session/pulse.ts): the caller's own unread/compliance flags from a
      // per-account cache the database invalidates. 404 PULSE_EDGE_OFF while the switch excludes the
      // caller, 503 whenever the answer cannot be trusted — the browser then asks the RPC directly.
      if (pathname === SESSION_PULSE_ROUTE && request.method === "GET") {
        return await handleSessionPulse(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          getUserIdLocal: (token) => getUserIdSignatureOnly(token, env),
          json,
        });
      }
      if (pathname === SESSION_UNREAD_COUNT_ROUTE && request.method === "GET") {
        return await handleSessionUnreadCountGet(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
          json,
        });
      }
      if (pathname === SESSION_UNREAD_COUNT_ROUTE && request.method === "POST") {
        return await handleSessionUnreadCountPost(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
          json,
        });
      }

      // --- Story video ----------------------------------------------------------
      if (pathname === "/api/stories/upload/init" && request.method === "POST") {
        return await handleStoryUploadInit(request, env);
      }
      if (pathname === "/api/stories/upload/part" && request.method === "PUT") {
        return await handleStoryUploadPart(request, env, url);
      }
      if (pathname === "/api/stories/upload/complete" && request.method === "POST") {
        return await handleStoryUploadComplete(request, env, ctx);
      }
      if (pathname === "/api/stories/upload/abort" && request.method === "POST") {
        return await handleStoryUploadAbort(request, env, ctx);
      }
      if (pathname === "/api/stories/poster" && request.method === "POST") {
        return await handleStoryPoster(request, env, url);
      }
      if (pathname === "/api/stories/publish" && request.method === "POST") {
        return await handleStoryPublish(request, env);
      }
      if (pathname === "/api/stories/playback-token" && request.method === "POST") {
        return await handleStoryPlaybackToken(request, env);
      }
      if (pathname.startsWith("/story-media/") && request.method === "GET") {
        return await serveStoryMedia(request, url, env, ctx);
      }

      if (pathname === "/api/generate" && request.method === "POST") {
        return await handleGenerate(request, env);
      }
      if (pathname === "/api/chat" && request.method === "POST") {
        return await handleChat(request, env, ctx);
      }
      if (pathname === "/api/ai/conversations" && request.method === "GET") {
        return await handleAiConversations(request, url, env);
      }
      if (pathname === "/api/ai/conversation" && request.method === "GET") {
        return await handleAiConversation(request, url, env);
      }
      if (pathname === "/api/ai/conversation/delete" && request.method === "POST") {
        return await handleAiConversationDelete(request, env);
      }
      if (pathname === "/api/ai/conversation/archive" && request.method === "POST") {
        return await handleAiConversationArchive(request, env);
      }
      if (pathname === "/api/ai/conversation/new" && request.method === "POST") {
        return await handleAiConversationNew(request, env);
      }
      if (pathname === "/api/ai/conversation/activate" && request.method === "POST") {
        return await handleAiConversationActivate(request, env);
      }
      if (pathname === "/api/ai/export" && request.method === "GET") {
        return await handleAiExport(request, env);
      }
      if (pathname === "/api/ai/data/delete" && request.method === "POST") {
        return await handleAiDataDelete(request, env);
      }
      if (pathname === "/api/ai/turn" && request.method === "POST") {
        return await handleAiTurn(request, env, ctx);
      }
      if (pathname === "/api/panfilo/case/message" && request.method === "POST") {
        return await handlePanfiloCaseMessage(request, env, {
          getUserId: (token) => getUserId(token, env),
          getBearerToken,
        });
      }
      if (pathname === "/api/panfilo/case/stream" && request.method === "GET") {
        return await handlePanfiloCaseStream(request, env, {
          getUserId: (token) => getUserId(token, env),
          getBearerToken,
        });
      }
      if (pathname === "/api/ai/document-review" && request.method === "POST") {
        return await handleAiDocumentReview(request, env);
      }
      if (pathname === "/api/ai/tools" && request.method === "GET") {
        return await handleAiToolsList(request, env);
      }
      if (pathname === "/api/ai/tools/run" && request.method === "POST") {
        return await handleAiToolsRun(request, env);
      }
      if (pathname === "/api/relocation/dashboard" && request.method === "GET") {
        return await handleRelocationDashboard(request, env);
      }
      if (pathname === "/api/relocation/employer-invitation" && request.method === "POST") {
        return await handleRelocationEmployerInvitation(request, env);
      }
      if (pathname === "/api/ai/assessment" && request.method === "POST") {
        return await handleAiAssessment(request, env);
      }
      if (pathname === "/api/admin/ai-source-refresh" && (request.method === "GET" || request.method === "POST")) {
        return await handleAiSourceRefresh(request, env);
      }
      if (pathname === "/api/admin/ai-source-facts" && (request.method === "GET" || request.method === "PUT")) {
        return await handleAiSourceFacts(request, env);
      }
      if (pathname === "/api/admin/panfilo-runtime" && request.method === "GET") {
        return await handlePanfiloRuntimeStatus(request, env);
      }
      if (pathname === "/api/admin/finance/ads-revenue" && request.method === "GET") {
        return await handleFinanceAdsRevenue(request, env);
      }
      if (pathname === "/api/internal/panfilo/tools" && request.method === "POST") {
        return await handleRuntimeMemberTool(request, env, async (name, args, memberToken, memberId, ctx) => {
          const business = await runRuntimeBusinessRead({
            env,
            name,
            args,
            memberToken,
            userId: memberId,
            orgId: ctx.orgId,
            allowRate: (kind) => allowRateLimit(memberId, `business-panfilo-tool-${kind}`, 60, kind === "read" ? 60 : 10, env),
          });
          if (business !== null) return business;
          return runTool({ name, args }, toolExecutorDeps(memberId, memberToken, "pt", env));
        });
      }
      if (pathname === "/api/internal/panfilo/assistant-chat" && request.method === "POST") {
        // Same model stack as /api/ai/turn (premium → GLM-5.3 → GLM-4.7 → second → third → GLM direct).
        return await handleAssistantModelProxy(request, env, {
          runJourneyChain: (conversation, opts) => runJourneyModelChain(conversation, env, {
            maxTokens: opts.maxTokens,
            temperature: opts.temperature,
            signal: opts.signal,
            timeoutMs: FETCH_TIMEOUT.CHAT_FIRST_BYTE_MS,
          }),
        });
      }
      if (pathname === "/api/ai/assessment" && request.method === "GET") {
        return await handleAiAssessmentGet(request, url, env);
      }
      const payments = await handlePaymentsRequest(request, url, env, paymentsDeps(env, ctx));
      if (payments) return payments;
      if (pathname === "/api/upload" && request.method === "POST") {
        return await handleUpload(request, env, origin);
      }
      if (pathname === "/api/specialist-docs/sign" && request.method === "POST") {
        return await handleSpecialistDocSign(request, env, origin);
      }
      if (pathname === "/api/sign" && request.method === "POST") {
        return await handleSign(request, env, origin);
      }
      if (pathname === "/api/delete" && request.method === "POST") {
        return await handleDelete(request, env);
      }
      if (pathname.startsWith("/api/transfer-evidence")) {
        const evidence = await handleTransferEvidence(request, url, env);
        if (evidence) return evidence;
      }
      if (pathname === "/api/social/ad-events" && request.method === "POST") {
        return await handleAdsEvents(request, env);
      }
      if (pathname === "/api/social/ad-report" && request.method === "POST") {
        return await handleAdReport(request, env);
      }
      if (pathname === "/api/social/ad-context" && request.method === "GET") {
        return await handleAdContext(request, env);
      }
      if (pathname === "/api/social/ad-inventory-preview" && request.method === "GET") {
        return await handleAdInventoryPreview(request, env);
      }
      if (pathname === "/api/articles/recommend" && request.method === "GET") {
        return await handleArticleRecommendGet(request, env, (token) => getUserId(token, env));
      }
      if (pathname === "/api/articles/recommend" && request.method === "POST") {
        return await handleArticleRecommendPost(request, env, (token) => getUserId(token, env), readBoundedJson);
      }
      if (pathname === "/api/social/stamp" && request.method === "POST") {
        return await handleSocialStamp(request, env);
      }
      if (pathname === "/api/social/repost" && request.method === "POST") {
        return await handleSocialRepost(request, env);
      }
      if (pathname === "/api/social/save" && request.method === "POST") {
        return await handleSocialSave(request, env);
      }
      if (pathname === "/api/social/short-like" && request.method === "POST") {
        return await handleSocialShortLike(request, env);
      }
      if (pathname === "/api/social/short-save" && request.method === "POST") {
        return await handleSocialShortSave(request, env);
      }
      if (pathname === "/api/social/short-repost" && request.method === "POST") {
        return await handleSocialShortRepost(request, env);
      }
      if (pathname === "/api/social/comment-like" && request.method === "POST") {
        return await handleSocialCommentLike(request, env);
      }
      if (pathname === "/api/social/comment-dislike" && request.method === "POST") {
        return await handleSocialCommentDislike(request, env);
      }
      if (pathname === "/api/social/comment" && request.method === "POST") {
        return await handleComment(request, env, ctx);
      }
      if (pathname === EXTERNAL_VIDEO_CHECK_ROUTE && request.method === "POST") {
        return await handleExternalVideoCheck(request, env);
      }
      if (pathname === "/api/social/comment-delete" && request.method === "POST") {
        return await handleCommentDeleteRoute(request, env, ctx);
      }
      if (pathname === "/api/social/audio-post" && request.method === "POST") {
        return await handleAudioPostCreate(request, env, ctx);
      }
      if (pathname === "/api/social/message" && request.method === "POST") {
        return await handleDirectMessage(request, env, ctx);
      }
      if (pathname === "/api/social/admin-message" && request.method === "POST") {
        return await handleAdminMessage(request, env, ctx);
      }
      if (pathname === "/api/social/direct-message-react" && request.method === "POST") {
        return await handleDirectMessageReact(request, env);
      }
      if (pathname === "/api/social/group-message-react" && request.method === "POST") {
        return await handleGroupMessageReact(request, env);
      }
      if (pathname === "/api/social/topic-exclusion" && request.method === "POST") {
        return await handleTopicExclusion(request, env);
      }
      if (pathname === "/api/social/topic-mute" && (request.method === "POST" || request.method === "GET")) {
        return await handleTopicMute(request, env);
      }
      if (pathname === "/api/social/topic-close" && request.method === "POST") {
        return await handleTopicClose(request, env);
      }
      if (pathname === "/api/social/post-link-review" && request.method === "POST") {
        return await handlePostLinkReview(request, env, ctx);
      }
      if (pathname === "/api/social/group-message" && request.method === "POST") {
        return await handleGroupMessageCreate(request, env, ctx);
      }
      if (pathname === "/api/search" && request.method === "GET") {
        return await handleSearch(request, url, env);
      }
      if (pathname === "/api/search/suggestions" && request.method === "GET") {
        return await handleSearchSuggestions(request, url, env);
      }
      if (pathname === SIMILAR_TO_ROUTE && request.method === "GET") {
        return await handleSimilarTo(request, url, similarToDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === STORIES_ACTIVE_AUTHORS_ROUTE && request.method === "GET") {
        return await handleStoriesActiveAuthors(request, storiesActiveAuthorsDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === REC_SUGGEST_ROUTE && request.method === "GET") {
        return await handleRecSuggest(request, url, recSuggestDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === GROUP_TOPICS_FEED_ROUTE && request.method === "GET") {
        return await handleGroupTopicsFeed(request, url, groupTopicsFeedDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === PLACES_TO_VISIT_FEED_ROUTE && request.method === "GET") {
        return await handlePlacesToVisitFeed(request, url, placesToVisitFeedDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === VIRAL_EXPLORERS_FEED_ROUTE && request.method === "GET") {
        return await handleViralExplorersFeed(request, url, viralExplorersFeedDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === CREATOR_EXPLORER_ROUTE && request.method === "GET") {
        return await handleCreatorExplorer(request, url, creatorExplorerDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        }));
      }
      if (pathname === COUNTRY_VISITORS_ROUTE && request.method === "GET") {
        return await handleCountryVisitors(request, url, countryVisitorsDeps(env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          clientIp: (req) => req.headers.get("CF-Connecting-IP") ?? "anon",
        }));
      }
      if (pathname === "/api/reference/geo" && request.method === "GET") {
        return await handleReferenceGeo(request, env);
      }
      if (pathname === "/api/home/sidebar" && request.method === "GET") {
        return await handleHomeSidebar(request, env);
      }
      // Event meetup group chat (topics shell): confirmed participants + organizer.
      if (pathname === EVENT_MY_CHATS_ROUTE && request.method === "GET") {
        return await handleEventMyChats(request, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
          json,
        });
      }
      {
        const eventChatId = parseEventIdFromPath(pathname);
        if (eventChatId && request.method === "GET") {
          return await handleEventGroupChat(request, eventChatId, {
            getBearerToken,
            getUserId: (token) => getUserId(token, env),
            allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
            callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
            json,
          });
        }
      }
      // The Home aggregator (worker/feed/): one request for the whole Home page, ranked at the
      // edge. 404 AGGREGATOR_OFF while the HOME_AGGREGATOR switch excludes the caller.
      if (pathname === HOME_PAGE_ROUTE && request.method === "GET") {
        return await handleHomePage(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          json,
          waitUntil: (promise) => ctx.waitUntil(promise),
        });
      }
      // The chat hub (worker/realtime/): who may listen is decided here and signed into a ticket;
      // the socket itself is opened on the realtime Worker. 404 HUB_OFF keeps today's channel.
      if (pathname === CHAT_TICKET_ROUTE && request.method === "POST") {
        return await handleChatTicket(request, env, chatHubDeps(env));
      }
      if (pathname === CHAT_HISTORY_ROUTE && request.method === "GET") {
        return await handleChatHistory(request, env, chatHubDeps(env));
      }
      if (pathname === CHAT_REVOKE_ROUTE && request.method === "POST") {
        return await handleChatRevoke(request, env, chatHubDeps(env));
      }
      // Video mentoring (worker/mentoring/): the database decides who may join, on every request;
      // a ready session costs no provider call. 404 MENTORING_OFF while the flag excludes the caller.
      if (pathname === MENTORING_JOIN_ROUTE && request.method === "POST") {
        return await handleMentoringJoin(request, env, mentoringDeps(env, ctx));
      }
      if (pathname === PROFILE_VISITS_CHECK_IN_ROUTE && request.method === "POST") {
        return await handleProfileVisitsCheckIn(request, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
        });
      }
      if (pathname === PROFILE_LOCATION_RESOLVE_ROUTE && request.method === "POST") {
        return await handleProfileLocationResolve(request, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
        });
      }
      if (pathname === MENTORING_UPCOMING_ROUTE && request.method === "GET") {
        return await handleMentoringUpcoming(request, env, mentoringDeps(env, ctx));
      }
      // Booking times (worker/bookings/): a shared week per service from the cache, on a miss the
      // service-role generator behind the shared-read semaphore — never a read per viewer.
      if (pathname === BOOKING_SLOTS_ROUTE && request.method === "GET") {
        return await handleBookingSlots(request, bookingSlotsDeps(env));
      }
      if (pathname === "/api/feed/page" && request.method === "GET") {
        return await handleFeedPage(request, url, env);
      }
      if (pathname === POST_VIEWS_ROUTE && request.method === "POST") {
        return await handlePostViews(request, {
          getBearerToken,
          getUserId: (tok) => getUserId(tok, env),
          allowRateLimit: (uid, kind, windowSeconds, max) => allowRateLimit(uid, kind, windowSeconds, max, env),
          callUserRpc: (fn, args, tok) => callUserRpc(fn, args, tok, env),
          json,
          readBoundedJson,
        });
      }
      if (pathname === POST_AUDIO_LISTEN_ROUTE && request.method === "POST") {
        return await handlePostAudioListen(request, {
          getBearerToken,
          getUserId: (tok) => getUserId(tok, env),
          allowRateLimit: (uid, kind, windowSeconds, max) => allowRateLimit(uid, kind, windowSeconds, max, env),
          callUserRpc: (fn, args, tok) => callUserRpc(fn, args, tok, env),
          json,
          readBoundedJson,
        });
      }
      if (pathname === "/api/profile/view" && request.method === "GET") {
        return await handleProfileView(request, url, env);
      }
      if (pathname === PROFILE_STORIES_ROUTE && request.method === "GET") {
        return await handleProfileStories(request, url, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        });
      }
      if (pathname === PROFILE_VISITS_ROUTE && request.method === "GET") {
        return await handleProfileVisitsList(request, url, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          clientIp: (req) => req.headers.get("CF-Connecting-IP") ?? "anon",
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
        });
      }
      if (pathname === PROFILE_VISITS_COUNT_ROUTE && request.method === "GET") {
        return await handleProfileVisitsCount(request, url, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          clientIp: (req) => req.headers.get("CF-Connecting-IP") ?? "anon",
          readBoundedJson: (req, maxBytes) => readBoundedJson(req, maxBytes),
        });
      }
      if (pathname === PROFILE_VISITS_PROOF_ROUTE && request.method === "GET") {
        return await handleProfileVisitsProof(request, url, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          clientIp: (req) => req.headers.get("CF-Connecting-IP") ?? "anon",
        });
      }
      if (pathname === "/api/social/story-comments" && request.method === "GET") {
        return await handleStoryComments(request, url, env);
      }
      if (pathname === ORG_PAGE_ROUTE && request.method === "GET") {
        return await handleOrgPage(request, url, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
        });
      }
      if (pathname === GROUP_STORIES_ROUTE && request.method === "GET") {
        return await handleGroupStories(request, url, env, {
          getBearerToken,
          getUserId: (token) => getUserId(token, env),
          allowRateLimit: (userId, kind, windowSeconds, max) => allowRateLimit(userId, kind, windowSeconds, max, env),
          json,
          clientIp: (req) => req.headers.get("CF-Connecting-IP") ?? "anon",
        });
      }
      if (pathname === "/api/business/suggestions" && request.method === "GET") {
        return await handleBusinessSuggestions(request, url, env);
      }
      if (pathname === "/api/paths/short-hub" && request.method === "GET") {
        return await handlePathsShortHub(request, url, env, ctx);
      }
      if (pathname === "/api/paths/enrich" && request.method === "POST") {
        return await handlePathsEnrich(request, env);
      }
      if (pathname === "/api/public/reference/geo" && request.method === "GET") {
        return await withEdgeCache(request, ctx, () => handlePublicReferenceGeo(env));
      }
      if (pathname === "/api/public/sitemap-data" && request.method === "GET") {
        return await withEdgeCache(request, ctx, () => handlePublicSitemapData(env));
      }
      if (pathname === "/api/public/ads/pixel" && request.method === "GET") {
        return await handleAdsPixel(request, env);
      }
      if (pathname === "/api/public/ads" && request.method === "GET") {
        return handlePublicFeedAds();
      }
      if (pathname === "/api/public/ad-inventory" && request.method === "GET") {
        return await withEdgeCache(request, ctx, () => handlePublicAdInventory(env));
      }
      if (pathname.startsWith("/api/public/") && request.method === "GET") {
        const entity = pathname.slice("/api/public/".length);
        if (isSeoEntity(entity)) {
          return await withEdgeCache(request, ctx, () => handlePublicSeoDetail(entity, url, env));
        }
      }
      if (pathname.startsWith("/media/") && request.method === "GET") {
        return await serveMedia(decodeURIComponent(pathname.slice("/media/".length)), env, request, ctx);
      }
      if (pathname.startsWith("/private/") && request.method === "GET") {
        return await servePrivate(decodeURIComponent(pathname.slice("/private/".length)), url, env);
      }
      if (pathname.startsWith("/api/")) {
        if (POST_API_PATHS.has(pathname)) {
          return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        if (GET_API_PATHS.has(pathname)) {
          return json({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        // The Shorts part endpoint is the one PUT route, so a POST to it is a wrong-method
        // mistake rather than a missing endpoint — say so instead of a misleading 404.
        if (pathname === "/api/shorts/upload/part") {
          return json({ error: "Method not allowed." }, 405, { Allow: "PUT" });
        }
        return json({ error: "API endpoint not found." }, 404);
      }
    } catch (error: any) {
      // error.message can carry raw upstream response bodies, stack-adjacent detail,
      // or (for a timed-out fetch) an AbortError message — none of that belongs in a
      // response to the client. Log the real one server-side (Worker logs,
      // `observability: enabled` in wrangler.worker.jsonc), return a generic message.
      console.error("Unhandled request error:", pathname, error?.message || error);
      return json({ error: "Server error." }, 500);
    }

    // Fallback: static SPA assets (with SPA not-found handling from wrangler).
    // Re-emit with baseline security headers (clickjacking/MIME/referrer/HSTS) —
    // ASSETS responses don't carry them otherwise.
    const assetRes = await env.ASSETS.fetch(request);
    const res = new Response(assetRes.body, assetRes);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
    // The fixed public libraries (covers, canvas, geo, icons, …) are embedded by the native app
    // from its own origin (worker/appCors.ts): readable cross-origin, as /media already is.
    // Nothing personal is served under those paths; everything else keeps same-site.
    if (assetRes.ok && isPublicLibraryPath(pathname)) res.headers.set("Cross-Origin-Resource-Policy", "cross-origin");
    // Vite content-hashes everything under /assets/, so those files never change in
    // place — let browsers keep them for a year instead of revalidating each load.
    // Everything else (index.html, manifest) gets no-cache so deploys —
    // including security fixes and bug fixes — reach users on the next navigation.
    if (assetRes.ok && pathname.startsWith("/assets/")) {
      res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    } else if (assetRes.ok) {
      // HTML, manifest, etc: validate before serving any cached copy
      res.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
      res.headers.set("Expires", new Date(0).toUTCString()); // Force immediate expiry
      res.headers.set("Pragma", "no-cache");
    }
    return res;
  },

  /**
   * Cron Trigger: drain the search-index outbox.
   *
   * This is the ONLY scheduled entry point in this Worker and it does exactly one thing.
   * It is a no-op — returning `enabled: false` — until the owner provisions the AI Search
   * instance, its R2 bucket and the service-role secret, so deploying it before that
   * configuration exists is safe and changes nothing.
   *
   * `drainSearchIndex` is bounded (INDEX_BATCH_SIZE documents per tick) and idempotent, so
   * a slow tick overlapping the next one converges rather than corrupts.
   */
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(drainPostLinkModeration(env));
    // Fast feed-only tick (*/2): flush counters + classify batch + FYP/story prune — no fold, no
    // payment sweep, no DB_JOBS. Used to drain classify:pending without doubling side-effect crons.
    if (event.cron === "*/2 * * * *") {
      if ((env.HOME_AGGREGATOR ?? "off").trim().toLowerCase() !== "off") {
        ctx.waitUntil(
          import("./feed/feedJobs").then(async ({ runFeedRedisJobs }) => {
            const { FEED_FLUSH_RPC } = await import("./feed/flushCounters");
            const applyFlushRows = env.SUPABASE_SERVICE_ROLE_KEY
              ? async (rows: Array<{ kind: string; id: string; value: number }>) => {
                  const answer = await callServiceRoleRpc(FEED_FLUSH_RPC, { p_rows: rows }, env);
                  if (!answer.ok) {
                    console.error(JSON.stringify({
                      msg: "feed_flush_rpc_error",
                      status: answer.status,
                      body: answer.data,
                      rows: rows.length,
                      sample: rows.slice(0, 3).map((r) => ({ kind: r.kind, id: r.id, value: r.value })),
                    }));
                    return 0;
                  }
                  const applied = typeof answer.data === "number" ? answer.data : 0;
                  if (applied === 0 && rows.length > 0) {
                    console.error(JSON.stringify({
                      msg: "feed_flush_applied_zero",
                      rows: rows.length,
                      sample: rows.slice(0, 5).map((r) => ({ kind: r.kind, id: r.id, value: r.value })),
                    }));
                  } else if (applied > 0) {
                    console.log(JSON.stringify({
                      msg: "feed_flush_ok",
                      applied,
                      rows: rows.length,
                      sample: rows.slice(0, 3).map((r) => ({ kind: r.kind, id: r.id, value: r.value })),
                    }));
                  }
                  return applied;
                }
              : undefined;
            const runClassifyPrompt =
              env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN
                ? async (prompt: string): Promise<string | null> => {
                    try {
                      const useGateway = !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
                      const url = useGateway
                        ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`
                        : `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`;
                      const model = useGateway ? `workers-ai/${GLM_MODEL}` : GLM_MODEL;
                      const response = await fetch(url, {
                        method: "POST",
                        headers: {
                          Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
                          "Content-Type": "application/json",
                          ...(useGateway
                            ? {
                                "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
                                "cf-aig-collect-log-payload": "false",
                                "cf-aig-skip-cache": "true",
                              }
                            : {}),
                        },
                        body: JSON.stringify({
                          model,
                          messages: [{ role: "user", content: prompt }],
                          stream: false,
                          temperature: 0,
                          max_completion_tokens: 4096,
                          chat_template_kwargs: { enable_thinking: false },
                        }),
                        signal: AbortSignal.timeout(45_000),
                      });
                      if (!response.ok) {
                        console.error(JSON.stringify({
                          msg: "classify_prompt_http_error",
                          status: response.status,
                          path: "fast",
                        }));
                        return null;
                      }
                      const body = (await response.json().catch(() => null)) as
                        | { choices?: Array<{ message?: { content?: string } }> }
                        | null;
                      const text = body?.choices?.[0]?.message?.content;
                      return typeof text === "string" && text.trim() ? text : null;
                    } catch {
                      return null;
                    }
                  }
                : undefined;
            return runFeedRedisJobs(env, { applyFlushRows, runClassifyPrompt });
          }).then(
            (outcome) => console.log(JSON.stringify({ msg: "feed_redis_jobs_fast", ...outcome })),
            (error) => console.error("Feed Redis fast jobs failed:", (error as Error)?.message),
          ),
        );
      }
      return;
    }
    // The engagement maintenance (fold → rescore → prune, in bounded loops) has its own schedule
    // (minutes 3, 8, 13 …), away from the database's own pg_cron minutes and from the search
    // drain below — see worker/events/fold.ts. One payload-free line per tick, always.
    if (event.cron === FOLD_CRON) {
      ctx.waitUntil(
        foldEngagementCounters(env).then((outcome) => {
          console.log(JSON.stringify({ msg: "engagement_maintenance", ...outcome }));
        }),
      );
      // The card payments' safety net (worker/billing/payments/sweeper.ts) rides the same tick: it settles what a
      // missed webhook or a closed browser tab left open. A no-op without the webhook secret; counts only, no payload.
      ctx.waitUntil(
        runPaymentSweep(env, paymentsSweepDeps(env, event.scheduledTime)).then(
          (outcome) => {
            if (outcome.enabled) console.log(JSON.stringify({ msg: "payment_sweep", ...outcome.counts }));
          },
          (error) => console.error("Payment sweep failed:", (error as Error)?.name),
        ),
      );
      // Bank-transfer selfies whose time is up (worker/transferEvidence.ts), once an hour on this tick: 90 days after the
      // request was resolved, or 24 hours when no request used them. A no-op without the service key; counts only.
      if (new Date(event.scheduledTime).getUTCMinutes() < 5) {
        ctx.waitUntil(
          purgeTransferEvidence(env).then(
            (outcome) => {
              if (outcome.enabled && outcome.due) console.log(JSON.stringify({ msg: "transfer_evidence_purge", ...outcome }));
            },
            (error) => console.error("Transfer evidence purge failed:", (error as Error)?.name),
          ),
        );
      }
      return;
    }
    // The Home aggregator's shared pools (worker/feed/leaves.ts): rebuilt in the background so a
    // request almost never has to. A no-op while HOME_AGGREGATOR is "off".
    if ((env.HOME_AGGREGATOR ?? "off").trim().toLowerCase() !== "off") {
      ctx.waitUntil(
        refreshFeedPools(env).then(
          (outcome) => console.log(JSON.stringify({ msg: "feed_pools_refresh", ...outcome })),
          (error) => console.error("Feed pools refresh failed:", (error as Error)?.message),
        ),
      );
      // Redis FYP / counter-flush / Level-3 classify hooks (worker/feed/feedJobs.ts).
      // Service-role flush + glm prompt stay here so feedJobs is not a SERVICE_KEY_READER.
      ctx.waitUntil(
        import("./feed/feedJobs").then(async ({ runFeedRedisJobs }) => {
          const { FEED_FLUSH_RPC } = await import("./feed/flushCounters");
          const applyFlushRows = env.SUPABASE_SERVICE_ROLE_KEY
            ? async (rows: Array<{ kind: string; id: string; value: number }>) => {
                const answer = await callServiceRoleRpc(FEED_FLUSH_RPC, { p_rows: rows }, env);
                if (!answer.ok) {
                  console.error(JSON.stringify({
                    msg: "feed_flush_rpc_error",
                    status: answer.status,
                    body: answer.data,
                    rows: rows.length,
                    sample: rows.slice(0, 3).map((r) => ({ kind: r.kind, id: r.id, value: r.value })),
                  }));
                  return 0;
                }
                const applied = typeof answer.data === "number" ? answer.data : 0;
                if (applied === 0 && rows.length > 0) {
                  // UPDATE matched no posts row — usually a fake/expired id, or views kind with no column.
                  console.error(JSON.stringify({
                    msg: "feed_flush_applied_zero",
                    rows: rows.length,
                    sample: rows.slice(0, 5).map((r) => ({ kind: r.kind, id: r.id, value: r.value })),
                  }));
                } else if (applied > 0) {
                  console.log(JSON.stringify({
                    msg: "feed_flush_ok",
                    applied,
                    rows: rows.length,
                    sample: rows.slice(0, 3).map((r) => ({ kind: r.kind, id: r.id, value: r.value })),
                  }));
                }
                return applied;
              }
            : undefined;
          const runClassifyPrompt =
            env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN
              ? async (prompt: string): Promise<string | null> => {
                  try {
                    const useGateway = !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
                    const url = useGateway
                      ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`
                      : `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`;
                    const model = useGateway ? `workers-ai/${GLM_MODEL}` : GLM_MODEL;
                    const response = await fetch(url, {
                      method: "POST",
                      headers: {
                        Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
                        "Content-Type": "application/json",
                        ...(useGateway
                          ? {
                              "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
                              "cf-aig-collect-log-payload": "false",
                              "cf-aig-skip-cache": "true",
                            }
                          : {}),
                      },
                      body: JSON.stringify({
                        model,
                        messages: [{ role: "user", content: prompt }],
                        stream: false,
                        temperature: 0,
                        max_completion_tokens: 4096,
                        chat_template_kwargs: { enable_thinking: false },
                      }),
                      signal: AbortSignal.timeout(45_000),
                    });
                    if (!response.ok) {
                      console.error(JSON.stringify({
                        msg: "classify_prompt_http_error",
                        status: response.status,
                        path: "main",
                      }));
                      return null;
                    }
                    const body = (await response.json().catch(() => null)) as
                      | { choices?: Array<{ message?: { content?: string } }> }
                      | null;
                    const text = body?.choices?.[0]?.message?.content;
                    return typeof text === "string" && text.trim() ? text : null;
                  } catch {
                    return null;
                  }
                }
              : undefined;
          return runFeedRedisJobs(env, { applyFlushRows, runClassifyPrompt });
        }).then(
          (outcome) => {
            if (outcome.fyp !== "skipped" || outcome.flush !== "skipped" || outcome.classify !== "skipped") {
              console.log(JSON.stringify({ msg: "feed_redis_jobs", ...outcome }));
            }
          },
          (error) => console.error("Feed Redis jobs failed:", (error as Error)?.message),
        ),
      );
    }
    // The database's own recurring jobs, moved off pg_cron (worker/jobs/dbJobs.ts). A no-op while
    // DB_JOBS is "off", which is where it stays until the pg_cron jobs are unscheduled: two of the
    // three it took over have outward side effects and running both schedulers would fire them twice.
    ctx.waitUntil(
      runDatabaseJobs(env).then(
        (outcome) => {
          if (outcome.enabled) console.log(JSON.stringify({ msg: "db_jobs", ran: outcome.ran.length, failed: outcome.failed.length }));
        },
        (error) => console.error("Database jobs failed:", (error as Error)?.message),
      ),
    );
    // Suggestion notices (people + communities). Born off until 20261205080000 is applied
    // and SUGGESTION_NOTIFY is set on (worker/jobs/suggestionNotify.ts). At most once an hour.
    ctx.waitUntil(
      runSuggestionNotify(env, event.scheduledTime).then(
        (outcome) => {
          if (outcome.enabled && outcome.status && outcome.status >= 400) {
            console.log(JSON.stringify({ msg: "suggestion_notify", status: outcome.status }));
          }
        },
        (error) => console.error("Suggestion notify failed:", (error as Error)?.name),
      ),
    );
    // Trust maintenance (expire locks, strike decay, level-up). Born off until
    // 20261215200000_trust_jobs_tick.sql is applied and TRUST_JOBS is set on.
    ctx.waitUntil(
      runTrustJobs(env, event.scheduledTime).then(
        (outcome) => {
          if (outcome.enabled && outcome.status && outcome.status >= 400) {
            console.log(JSON.stringify({ msg: "trust_jobs", status: outcome.status }));
          }
        },
        (error) => console.error("Trust jobs failed:", (error as Error)?.name),
      ),
    );
    // Video mentoring's sessions (worker/mentoring/provision.ts): materialized, given their meeting
    // and two sealed tokens ahead of time within the provider budget, and closed when over. A no-op
    // while MENTORING_VIDEO is "off" or the RealtimeKit secrets are absent. One line of counts.
    ctx.waitUntil(
      runMentoringProvisioning(env, {
        allowRateLimit: (subject, bucket, windowSeconds, max, cost) => allowRateLimit(subject, bucket, windowSeconds, max, env, cost),
      }).then(
        (outcome) => {
          if (outcome.enabled) console.log(JSON.stringify({ msg: "mentoring_provision", ...outcome }));
        },
        (error) => console.error("Mentoring provisioning failed:", (error as Error)?.name),
      ),
    );
    ctx.waitUntil(
      advanceSourceRefresh(env).then(
        (outcome) => {
          if (outcome.ran) console.log(JSON.stringify({ msg: "source_refresh", ran: true }));
        },
        (error) => console.error("Source refresh failed:", (error as Error)?.name),
      ),
    );
    ctx.waitUntil(
      drainSearchIndex(env as SearchIndexerEnv).then(
        (result) => {
          if (!result.enabled) {
            console.log(JSON.stringify({ msg: "search_index_skipped", reason: result.reason }));
          }
        },
        (error) => {
          // A failed drain must never throw out of the scheduled handler: the next tick
          // retries the same unacknowledged documents, and the version pin makes that safe.
          console.error("Search index drain failed:", (error as Error)?.message);
        },
      ),
    );
  },

  /**
   * Queue consumer. Four queues: `himmih-engagement` (Shorts engagement),
   * `himmih-feed-events` (fan-out on write), `himmih-social-toggles` (async likes/saves),
   * `himmih-unread-counters` (precomputed badge numbers).
   * A delivery from any other queue means a configuration mistake; it is retried with a delay
   * rather than acknowledged, so after max_retries it lands in that queue's DLQ.
   */
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    if (batch.queue === ENGAGEMENT_QUEUE_NAME) {
      await consumeEngagementBatch(batch, env);
      return;
    }
    if (batch.queue === FEED_QUEUE_NAME) {
      await consumeFeedEventBatch(batch, env);
      return;
    }
    if (batch.queue === SOCIAL_QUEUE_NAME) {
      await consumeSocialToggleBatch(batch, env);
      return;
    }
    if (batch.queue === UNREAD_COUNTER_QUEUE_NAME) {
      await consumeUnreadCounterBatch(batch, env);
      return;
    }
    console.error(JSON.stringify({ msg: "queue_unknown", queue: batch.queue, size: batch.messages.length }));
    batch.retryAll({ delaySeconds: 300 });
  },
};

/** Must match the consumer entry in wrangler.worker.jsonc. */
const ENGAGEMENT_QUEUE_NAME = "himmih-engagement";

export default {
  ...handlers,
  /**
   * Every request passes through here once. It is given an id — returned in X-Request-Id on
   * API responses, so an error report can name the request it came from — and API requests
   * and server errors leave one payload-free log line. requestLog.ts says exactly what that
   * line may contain, and why it is never the URL.
   */
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // The native app's preflight (worker/appCors.ts): answered here, with no body and before any
    // route runs; for every other caller no such answer exists. The same module then marks the
    // real answer readable by the app's origin alone — every other response leaves untouched.
    const preflight = appCorsPreflight(request);
    if (preflight) return Promise.resolve(preflight);
    // Outside the request log, so the log keeps its narrow, gated contract: the metrics module
    // (worker/platform/metrics.ts) writes one Analytics Engine data point per /api request.
    return withRequestMetrics(env, request, () => observeRequest(request, () => handlers.fetch(request, env, ctx)))
      .then((response) => withAppCors(request, response));
  },
};
