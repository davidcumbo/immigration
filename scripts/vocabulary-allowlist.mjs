/**
 * The integration points where another service's name is required, for scripts/vocabulary-audit.mjs.
 *
 * Each entry names the file(s), the exact token(s) and why. A token is matched as an exact,
 * case-sensitive substring of the line and allows only the names inside it; every listed token must
 * still be found in every listed file, or the check fails (so a rename removes its entry).
 *
 * The only reasons an entry may exist:
 *   host      — the URL or API host of the service, or a CSP origin
 *   protocol  — a name a protocol fixes (the `twitter:*` card meta tags read by link previews)
 *   agent     — a crawler or in-app browser user-agent string the bot rules must recognise
 *   vendor    — a model id, price/feature row, SDK package or secret name the vendor's API or the
 *               deployed configuration requires
 *   label     — the words a member sees on a field or button that links to that service (i18n files,
 *               their fallbacks, saved menu keys) and the legal pages' list of third-party providers
 *   database  — a column, RPC, stored value or server message already in production (renaming it needs
 *               a migration; the code wraps it under its own name where it is used)
 *   data      — third-party data (institution names, the words members type in searches)
 *   deploy    — git branch and migration file names quoted in deploy instructions
 *   tool      — a path a development tool reads by its fixed name
 */

const YOUTUBE_URL_COLUMN = [
  'docs/runbooks/paths-admin-overview-rollback.sql',
  'docs/runbooks/services-v2-rollback.sql',
  'docs/runbooks/specialist-profile-rollback.sql',
  'scripts/load/fixtures.mjs',
  'scripts/load/load.test.mjs',
  'src/components/AdminPostApprovals.test.tsx',
  'src/components/AdminPostApprovals.tsx',
  'src/components/CreatePostModal.tsx',
  'src/components/Feed.tsx',
  'src/components/hub/OverviewSection.test.ts',
  'src/components/PostCard.tsx',
  'src/components/paths/RelatedVideos.tsx',
  'src/components/postWatchSecurity.test.ts',
  'src/components/profile/ProfileContentGrid.test.tsx',
  'src/components/profile/ProfileContentGrid.tsx',
  'src/components/videos/ExternalVideoGrid.test.ts',
  'src/components/videos/ExternalVideoGrid.tsx',
  'src/hooks/useHomeFeed.ts',
  'src/lib/database.types.ts',
  'src/lib/paths/externalVideoId.test.ts',
  'src/lib/paths/types.ts',
  'src/lib/hubLatestPostPreview.test.ts',
  'src/lib/hubLatestPostPreview.ts',
  'src/lib/postSlides.test.ts',
  'src/lib/postSlides.ts',
  'src/lib/professionalHub.ts',
  'src/lib/savedItems.test.ts',
  'src/lib/savedItems.ts',
  'src/pages/ChatGroupPage.tsx',
  'src/pages/PathPage.tsx',
  'src/pages/PostPage.tsx',
  'src/pages/ProfilePage.tsx',
  'supabase/tests/paths_authorization.mjs',
  'supabase/tests/post_moderation_privacy.mjs',
  'supabase/tests/post_moderation_privacy.sql',
  'supabase/tests/posts_local_shim.sql',
  'worker/cache/sharedPostProjections.test.ts',
  'worker/index.ts',
];

const SHARE_CARD_TAGS = [
  'index.html',
  'docs/institutional-pages.md',
  'scripts/prerender-static-pages.ts',
  'src/lib/blogPage.test.ts',
  'src/lib/blogPage.ts',
  'src/lib/countryPage.ts',
  'src/lib/creatorEducationSeo.test.ts',
  'src/lib/creatorEducationSeo.ts',
  'src/lib/productEducationSeo.test.ts',
  'src/lib/productEducationSeo.ts',
  'src/lib/pageHead.ts',
  'src/lib/pageSeo.test.ts',
  'src/lib/pageSeo.ts',
  'src/lib/staticPages.test.ts',
  'src/lib/staticPages.ts',
];

const DEPLOY_PROMPTS = [
  'docs/immitrip-platform/00-discovery.md',
  'docs/immitrip-platform/02-deploy-prompt.md',
  'docs/immitrip-platform/03-deploy-prompt-2026-10-30.md',
  'docs/immitrip-platform/04-deploy-prompt-2026-11-05-app-nativa.md',
  'docs/immitrip-platform/05-deploy-prompt-2026-11-06-business-plans.md',
  'docs/immitrip-platform/06-deploy-prompt-2026-11-06-business-panfilo.md',
  'docs/immitrip-platform/08-deploy-prompt-2026-11-06-kiswahili.md',
  'docs/immitrip-platform/09-deploy-prompt-2026-11-06-looks-accessibility.md',
  'docs/immitrip-platform/10-deploy-prompt-2026-11-07-looks-business-ads.md',
  'docs/immitrip-platform/11-deploy-prompt-2026-11-07-looks-audit.md',
  'docs/immitrip-platform/12-deploy-prompt-2026-11-07-first-visit-guide.md',
  'docs/immitrip-platform/13-deploy-prompt-2026-11-07-security-audit.md',
];

const MEMBER_LOCALES = [
  'en', 'es', 'fr', 'pt', 'sw',
  'am', 'ar', 'ha', 'ibinda', 'umb', 'kg', 'ln', 'fon', 'om', 'wo', 'ff', 'so', 'zu', 'zgh',
].map((lang) => `src/lib/i18n/locales/${lang}.ts`);
const BUSINESS_LOCALES = ['en', 'es', 'fr', 'pt', 'sw'].map((lang) => `src/business/i18n/${lang}.ts`);

export const ALLOWLIST = [
  // ── database ────────────────────────────────────────────────────────────────────────────────
  { file: YOUTUBE_URL_COLUMN, tokens: ['youtube_url'], why: 'database: posts.youtube_url, the stored external video link (production column)' },
  { file: ['src/lib/database.types.ts', 'supabase/tests/paths_authorization.mjs'], tokens: ['youtube_title', 'youtube_author', 'youtube_fetched_at', 'youtube_fetch_attempts'], why: 'database: path_content_tags enrichment columns (production)' },
  { file: ['src/lib/database.types.ts', 'src/pages/RelationshipsPage.tsx', 'src/pages/RelationshipsPage.test.ts', 'supabase/tests/dating_privacy.sql', 'supabase/tests/platform_local_shim.sql'], tokens: ['whatsapp', 'instagram'], why: 'database: dating_profiles / profiles contact columns (production)' },
  { file: ['src/lib/database.types.ts', 'src/components/talentProfile/sections.tsx', 'src/talentProfile/CvDocument.tsx', 'src/talentProfile/cv.test.ts', 'src/talentProfile/model.ts', 'src/talentProfile/validate.test.ts', 'src/talentProfile/validate.ts', 'supabase/tests/business_talent_profile_authorization.sql', 'worker/ai/tools/talentProfile.ts'], tokens: ['linkedin_url'], why: 'database: talent_profile.linkedin_url field saved by talent_profile_save (production)' },
  { file: BUSINESS_LOCALES, tokens: ['server.the_linkedin_address_must_be_an_https_linkedin_com_link', 'LinkedIn', 'https://linkedin.com'], why: 'database: translation of the message talent_profile_save raises in production; label' },
  { file: 'src/business/i18n/serverErrors.ts', tokens: ['the LinkedIn address must be an https://linkedin.com link'], why: 'database: the exact message talent_profile_save raises in production' },
  { file: 'supabase/tests/business_talent_profile_authorization.sql', tokens: ['https://www.linkedin.com/in/fatima', 'https://evil.example/linkedin.com/x', "'LinkedIn')"], why: 'host + database: fixtures for the professional-profile URL rule and its production message' },
  { file: ['server.ts', 'worker/ai/usage.ts', 'src/lib/creditsClient.ts', 'src/pages/CreditsPage.tsx', 'supabase/tests/business_local_shim.sql', 'docs/immitrip-platform/00-discovery.md'], tokens: ['gemini_generate'], why: 'database: ai_credit_costs feature row (production value)' },
  { file: ['server.ts', 'worker/ai/usage.ts', 'src/lib/creditsClient.ts', 'src/pages/CreditsPage.tsx', 'worker/ai/documentReview.test.ts', 'worker/ai/turn.test.ts', 'docs/immitrip-platform/00-discovery.md'], tokens: ['gemini_vision'], why: 'database: ai_credit_costs feature row (production value)' },
  { file: 'worker/index.ts', tokens: ['gemini_generate'], why: 'database: ai_credit_costs feature row (production value)' },
  { file: ['src/lib/userCache.ts', 'src/lib/sessionIsolation.test.ts', 'scripts/security-gate.mjs'], tokens: ['GEMINI_API_KEY'], why: 'database: the browser-storage key earlier builds wrote, which sign-out still removes' },
  { file: 'src/components/InteractiveMenuEditor.tsx', tokens: ["'linkedinOptimization'", "'whatsappSupport90Days'"], why: 'label: package benefit keys stored in saved menus (production data)' },
  { file: 'docs/runbooks/services-v2-rollback.sql', tokens: ["'video videos youtube'"], why: 'database: verbatim copy of the production search function being rolled back' },

  // ── host ────────────────────────────────────────────────────────────────────────────────────
  { file: ['worker/index.ts', 'worker/sharedWorkerDeps.ts', 'public/_headers', 'audit/2026-09-07-live-checks.json'], tokens: ['www.youtube.com', 'img.youtube.com'], why: 'host: CSP frame-src / img-src origins of the embedded video player and thumbnails' },
  { file: 'worker/console/headers.ts', tokens: ['https://img.youtube.com'], why: 'host: CSP img-src origin of video thumbnails' },
  { file: 'worker/console/index.test.ts', tokens: ['youtube\\.com'], why: 'host: asserts the console CSP leaves the video host out' },
  { file: ['src/lib/externalVideo.ts', 'src/lib/externalVideo.test.ts'], tokens: ['youtube.com', 'youtube-nocookie.com'], why: 'host: the hosts externalVideo accepts and the embed/watch URLs it builds' },
  { file: ['src/lib/utils.test.ts', 'src/lib/postSlides.test.ts', 'src/lib/hubLatestPostPreview.test.ts', 'src/components/postWatchSecurity.test.ts', 'src/components/videos/ExternalVideoGrid.test.ts'], tokens: ['youtube.com'], why: 'host: external video link fixtures' },
  { file: 'src/lib/utils.ts', tokens: ['https://www.youtube.com/embed/', 'youtube\\.com'], why: 'host: the embed URL and the link pattern for external video' },
  { file: 'src/lib/paths/externalVideoId.test.ts', tokens: ['youtube.com', 'title="YouTube video player"', 'https://vimeo.com/'], why: 'host + database: verbatim production iframe values and a refused host' },
  { file: ['src/lib/savedItems.ts', 'src/lib/savedItems.test.ts'], tokens: ['https://img.youtube.com/vi/'], why: 'host: the thumbnail URL for a saved external video' },
  { file: ['scripts/build-ndjili-landing.mjs', 'public/landing-ndjili/SOURCES.md', 'src/lib/landing/sky.ts'], tokens: ['www.youtube.com'], why: 'host: source URL of the N’djili highlight film used to build the landing loop' },
  { file: ['src/lib/safeUrl.ts', 'src/lib/safeUrl.test.ts'], tokens: ['https://www.instagram.com/'], why: 'host: the profile URL socialHandleHref builds from a member handle' },
  { file: 'src/components/talentProfile/sections.tsx', tokens: ['https://www.linkedin.com/in/'], why: 'host: the placeholder address of the professional-profile field' },
  { file: 'src/talentProfile/validate.ts', tokens: ['linkedin\\.com'], why: 'host: the professional-profile URL rule' },
  { file: 'src/talentProfile/cv.test.ts', tokens: ['https://www.linkedin.com/in/fatima'], why: 'host: professional-profile fixture' },
  { file: 'src/talentProfile/validate.test.ts', tokens: ['https://evil.example/linkedin.com', 'https://www.linkedin.com/in/ana'], why: 'host: professional-profile fixtures' },
  { file: 'worker/index.ts', tokens: ['/openai/chat/completions'], why: 'host: the AI gateway path of the third-tier provider' },
  { file: 'worker/index.test.ts', tokens: ['/openai/', 'https://api.anthropic.com/'], why: 'host: the provider API paths the tests intercept' },

  // ── protocol ────────────────────────────────────────────────────────────────────────────────
  { file: SHARE_CARD_TAGS, tokens: ['twitter:'], why: 'protocol: the twitter:* card meta tag names link previews read' },

  // ── agent ───────────────────────────────────────────────────────────────────────────────────
  { file: 'worker/botDefense.ts', tokens: ['GPTBot', 'facebookexternalhit', 'Twitterbot', 'LinkedInBot', 'TelegramBot', 'WhatsApp', 'Pinterest', 'redditbot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-Web', 'Claude-SearchBot', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'FacebookBot'], why: 'agent: link-preview, answer-engine and harvester user-agents the bot rules classify' },
  { file: 'worker/botDefense.test.ts', tokens: ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'WhatsApp/2.23.20.0', 'GPTBot/1.1; +https://openai.com/gptbot', 'PerplexityBot/1.0', 'ChatGPT-User/1.0; +https://openai.com/bot', 'ClaudeBot/1.0', 'claudebot@anthropic.com', 'Claude-User/1.0', 'anthropic-ai'], why: 'agent: real user-agent strings the classifier is tested on' },
  { file: 'scripts/cloudflare-bot-defense.mjs', tokens: ['chatgpt-user', 'claudebot', 'claude-user', 'claude-web', 'claude-searchbot', 'anthropic-ai', 'perplexity-user', 'facebookbot'], why: 'agent: user-agents in the WAF rule, mirrored from worker/botDefense.ts' },
  { file: 'scripts/link-preview-agents.mjs', tokens: ['facebookexternalhit', 'twitterbot', 'linkedinbot', 'redditbot', "'whatsapp'", "'pinterest'"], why: 'agent: link-preview user-agents' },
  { file: 'public/robots.txt', tokens: ['GPTBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-Web', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'FacebookBot'], why: 'agent: robots.txt user-agent names' },
  { file: 'src/lib/mentoring.ts', tokens: ['FBAN|FBAV|FB_IAB|Instagram|Line|Twitter|TikTok|BytedanceWebview|Snapchat|musical_ly|GSA'], why: 'agent: in-app browser user-agent markers (no camera access there)' },
  { file: 'src/lib/mentoring.test.ts', tokens: ['Instagram 300.0.0.0'], why: 'agent: a real in-app browser user-agent' },

  // ── vendor ──────────────────────────────────────────────────────────────────────────────────
  { file: ['worker/index.ts', 'worker/index.test.ts', 'server.ts', 'docs/lembretes-de-carga.md', 'worker/ai/documentReview.test.ts', 'worker/ai/turn.test.ts', 'supabase/tests/journey_document_reviews_authorization.mjs', 'supabase/tests/journey_document_validation_authorization.mjs', 'PLATFORM_VERSION.md'], tokens: ['gemini-'], why: 'vendor: generation model ids the provider API requires' },
  { file: ['src/pages/MyJourneyPage.tsx', 'src/components/journey/JourneyPrepTab.tsx', 'src/components/journey/JourneyProgramsTab.tsx'], tokens: ['gemini-3.5-flash'], why: 'vendor: the model id the generate route is asked for' },
  { file: ['worker/index.ts', 'worker/index.test.ts', 'docs/lembretes-de-carga.md', 'PLATFORM_VERSION.md'], tokens: ['gpt-4.1-mini'], why: 'vendor: third-tier fallback model id' },
  { file: ['worker/ai/premiumChat.ts', 'worker/index.test.ts', 'worker/ai/documentReview.test.ts', 'worker/ai/usage.test.ts', 'worker/panfilo/assistantModelProxy.test.ts', 'worker/panfilo/usage.ts', 'worker-ai/index.ts', 'wrangler.ai.jsonc', 'PLATFORM_VERSION.md'], tokens: ['claude-haiku-5-5'], why: 'vendor: premium chat model id and its price row' },
  { file: ['worker/ai/premiumChat.ts', 'package.json'], tokens: ['@anthropic-ai/sdk'], why: 'vendor: the provider SDK package name' },
  { file: ['worker/index.ts', 'server.ts', 'README.md', '.env.example', '.dev.vars.example', 'wrangler.worker.jsonc', 'docs/load-testing.md', 'docs/immitrip-platform/00-discovery.md'], tokens: ['GEMINI_API_KEY'], why: 'vendor: deployed secret name of the generation provider key' },
  { file: ['worker/index.ts', 'worker/index.test.ts', 'docs/immitrip-platform/00-discovery.md', 'apps/ai/.env.example'], tokens: ['OPENAI_API_KEY'], why: 'vendor: deployed secret name of the third-tier provider key' },
  { file: ['apps/ai/.env.example', 'apps/ai/app/adapters/vector_regulations.py', 'apps/ai/app/core/assistant_model.py', 'apps/ai/app/core/config.py', 'apps/ai/app/core/model_client.py', 'apps/ai/tests/test_vector_regulations.py', 'supabase/pending/backfill-regulatory-embeddings.py'], tokens: ['OpenAI'], why: 'vendor: the Panfilo runtime talks to an OpenAI-compatible embeddings / chat-completions endpoint; the class and comment names name that wire format' },
  { file: ['apps/ai/app/core/history.py', 'apps/ai/app/graphs/agent.py', 'apps/ai/app/graphs/tool_schemas.py'], tokens: ['OpenAI', 'openai'], why: 'vendor: the Panfilo runtime talks to an OpenAI-compatible endpoint; the message-conversion and function-schema helpers name that wire format' },
  { file: ['apps/ai/tests/test_history.py', 'apps/ai/tests/test_tool_schemas.py'], tokens: ['openai'], why: 'vendor: tests the OpenAI-compatible message conversion and function schemas the runtime requires' },
  { file: 'apps/ai/.env.example', tokens: ['openai'], why: 'vendor: the voice-provider name the deployed configuration requires (VOICE_STT_PROVIDER / VOICE_TTS_PROVIDER value)' },
  { file: 'apps/ai/app/voice/models.py', tokens: ['OPENAI', '"openai"'], why: 'vendor: the VoiceProviderName value the deployed configuration requires (VOICE_STT_PROVIDER=openai)' },
  { file: 'apps/ai/app/voice/providers.py', tokens: ['OpenAI'], why: 'vendor: the hosted STT API shape the skeleton mirrors (OpenAI-compatible request/response)' },
  { file: 'docs/fase2-capacidades-muse.md', tokens: ['OpenAI'], why: 'vendor: the voice-provider choice the January decision must name' },
  { file: ['worker/index.ts', 'worker/index.test.ts'], tokens: ['ANTHROPIC_API_KEY'], why: 'vendor: deployed secret name of the premium chat provider key' },
  { file: 'docs/adr/001-panfilo-agent-architecture.md', tokens: ['OpenAI', 'WhatsApp'], why: 'vendor: adapter names the Panfilo architecture ADR must list as integration points' },
  { file: 'worker/feed/whisperTranscript.ts', tokens: ['@cf/openai/whisper'], why: 'vendor: Workers AI Whisper model id required by the Cloudflare AI binding' },
  { file: ['apps/mobile/android/app/build.gradle', 'apps/mobile/android/app/proguard-rules.pro', 'apps/mobile/android/app/src/main/java/com/immitrip/himmih/MainActivity.kt', 'apps/mobile/android/app/src/main/java/com/immitrip/himmih/MainApplication.kt', 'apps/mobile/android/build.gradle', 'apps/mobile/android/settings.gradle'], tokens: ['com.facebook'], why: 'vendor: React Native Android SDK package names (com.facebook.react, com.facebook.fresco, com.facebook.hermes) — the Maven coordinates the Gradle build requires, in Expo prebuild output (regenerated, never hand-edited)' },

  // ── label ───────────────────────────────────────────────────────────────────────────────────
  { file: MEMBER_LOCALES, tokens: ['YouTube', 'youtube.com', 'WhatsApp', 'Instagram', 'LinkedIn', 'https://linkedin.com'], why: 'label: fields and buttons that link to those services' },
  { file: 'src/components/video/ExternalVideoLinkField.tsx', tokens: ['YouTube', 'youtube.com'], why: 'label: fallbacks of the video link field strings' },
  { file: 'src/components/CreatePostModal.tsx', tokens: ['Youtube'], why: 'label: lucide icon for the external video post type on the Notes compose dock' },
  { file: 'src/components/compose/notesCompose.test.ts', tokens: ['Youtube'], why: 'label: contract lock for the compose dock external-video type switch (lucide icon name)' },
  { file: 'src/components/paths/PathsAdminPanel.tsx', tokens: ['YouTube'], why: 'label: fallbacks of the video metadata panel strings' },
  { file: 'src/components/Navigation.tsx', tokens: ['`WhatsApp/Telefone: '], why: 'label: the support contact line' },
  { file: 'src/components/ShareMenu.tsx', tokens: ["import { Facebook, Instagram, MessageCircle, Linkedin, Copy, X, Share2 } from 'lucide-react';", "name: 'WhatsApp'", "name: 'Facebook'", '<Facebook ', 'https://www.facebook.com/sharer/sharer.php', "name: 'Instagram'", '<Instagram ', 'https://www.instagram.com/', "name: 'TikTok'", 'https://www.tiktok.com/', "name: 'LinkedIn'", '<Linkedin ', 'https://www.linkedin.com/sharing/share-offsite/', "link.name === 'Instagram' || link.name === 'TikTok'"], why: 'label + host: external share buttons (their names, icons from the icon package, and share URLs)' },
  { file: 'src/components/InteractiveMenu.test.tsx', tokens: ["'LinkedIn'"], why: 'label: a benefit as a specialist writes it' },
  { file: ['src/content/legal/privacy.ts'], tokens: ['Google (Gemini)', 'OpenAI', 'YouTube'], why: 'label: the privacy policy must name the third-party providers the code uses' },
  { file: ['src/content/legal/cookies.ts', 'src/content/legal/accessibility.ts'], tokens: ['YouTube'], why: 'label: the legal pages name the embedded third-party video provider' },
  { file: 'src/content/creatorEducation/pt.ts', tokens: ['YouTube'], why: 'label: creator education teaches publishing external videos from that host' },
  { file: 'src/content/creatorEducation/en.ts', tokens: ['YouTube'], why: 'label: creator education teaches publishing external videos from that host' },
  { file: 'src/content/creatorEducation/es.ts', tokens: ['YouTube'], why: 'label: creator education teaches publishing external videos from that host' },
  { file: 'src/content/creatorEducation/fr.ts', tokens: ['YouTube'], why: 'label: creator education teaches publishing external videos from that host' },
  { file: 'src/content/creatorEducation/sw.ts', tokens: ['YouTube'], why: 'label: creator education teaches publishing external videos from that host' },
  { file: 'src/content/creatorEducation.test.ts', tokens: ['YouTube', 'youtube'], why: 'label: asserts the guide names that external video host' },
  { file: 'src/content/legal/content.test.ts', tokens: ['/linkedin|indeed|glassdoor|google (?:for )?jobs/i'], why: 'label: the test that keeps outside job boards out of the legal text' },

  // ── data ────────────────────────────────────────────────────────────────────────────────────
  { file: 'src/data/mockEducationData.ts', tokens: ['Université Claude Bernard Lyon 1', 'den@bluesky.com'], why: 'data: an institution name and a school contact address' },
  { file: 'src/lib/ads/contexts.ts', tokens: ["'uber'"], why: 'data: a word members write, matched for ad context' },
  { file: 'worker/search/planner.ts', tokens: ["'youtube'"], why: 'data: a word members type when searching for videos' },
  { file: 'worker/search/planner.test.ts', tokens: ['"Youtube"', "planQuery('Youtube'"], why: 'data: a search as a member types it' },
  { file: 'worker/specialists/caseKinds.ts', tokens: ['"linkedin"'], why: 'data: a word members write when describing their case' },
  { file: 'worker/specialists/caseKinds.test.ts', tokens: ['LinkedIn'], why: 'data: a case description as a member writes it' },

  // ── deploy ──────────────────────────────────────────────────────────────────────────────────
  { file: DEPLOY_PROMPTS, tokens: ['claude/optimistic-faraday-us4nfd'], why: 'deploy: the git branch the deploy instructions check out' },
  { file: 'docs/guia-primeira-vez.md', tokens: ['https://claude.ai/artifact/'], why: 'host: the address of the owner-approved design page the guide chapter was signed off on' },
  { file: 'docs/immitrip-platform/03-deploy-prompt-2026-10-30.md', tokens: ['20261024180000_ai_model_price_claude_haiku.sql'], why: 'deploy: a migration file name, recorded in production' },

  // ── tool ────────────────────────────────────────────────────────────────────────────────────
  { file: '.gitignore', tokens: ['.claude/settings.local.json'], why: 'tool: the editor tool keeps per-machine settings at this fixed path' },
];
