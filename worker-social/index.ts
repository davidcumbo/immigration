/**
 * immigration-social — Cloudflare Queues consumer Worker.
 *
 * Deployed separately from the main `immigration` Worker (see wrangler.social.jsonc). Did
 * not previously exist in source control: created directly in the Cloudflare dashboard on
 * 2026-08-28, code lived only there. Pulled via the Cloudflare API and checked in here.
 *
 * Only the `moderacao` branch is implemented for real in this change. It used to be
 * `console.log(postId, userId)` and nothing else. The other five branches (`notificacoes`,
 * `emails`, `posts`, `shorts`, `story`) are reproduced byte-for-byte from the deployed
 * version and intentionally left alone: nothing in the account ever publishes to any of
 * them (no producer exists anywhere), so they remain dead code today. Building real
 * consumers for those would require a real notification/email provider, a real post/shorts/
 * story processing pipeline, and — for posts specifically — moving post creation into a
 * Worker at all (it is currently written directly from the browser to Supabase with no
 * Worker touchpoint). None of that is invented here.
 */

import { moderationEnforcePlan, moderationEnforceReason } from "./enforce";
import { setContentReach } from "../worker/trust/reach";
import type { RedisEnv } from "../worker/cache/redis";

interface Env extends RedisEnv {
  AI: Ai;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

// Mirrors ModerationContentType/ModerationJobV1 in worker/index.ts. Duplicated rather than
// shared because the two Workers deploy independently.
type ModerationContentType = "comment" | "journey_comment" | "post";

interface ModerationJobV1 {
  version: 1;
  eventId: string;
  targetId: string;
  userId: string;
  contentType: ModerationContentType;
  content: string;
  createdAt: string;
}

type ModerationVerdict = "safe" | "flagged" | "review_required";

const MAX_CONTENT_CHARS = 5000; // matches COMMENT_MAX_LENGTH in worker/index.ts
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_TYPES = new Set(["comment", "journey_comment", "post"]);
const VERDICTS = new Set(["safe", "flagged", "review_required"]);
// A small, current, non-reasoning instruct model — deliberately not GLM-4.7-Flash (used by
// the main chatbot): that model spends its token budget on hidden chain-of-thought even at
// "low" reasoning effort, which left `content: null` on some real classification attempts
// during rollout testing. A constrained yes/no-shaped classification task doesn't need a
// reasoning model, and this one is both cheaper and doesn't have that failure mode.
const MODEL = "@cf/meta/llama-3.2-3b-instruct";

function isValidModerationJob(body: unknown): body is ModerationJobV1 {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (
    b.version === 1 &&
    typeof b.eventId === "string" && UUID_RE.test(b.eventId) &&
    typeof b.targetId === "string" && UUID_RE.test(b.targetId) &&
    typeof b.userId === "string" && UUID_RE.test(b.userId) &&
    typeof b.contentType === "string" && CONTENT_TYPES.has(b.contentType) &&
    typeof b.content === "string" && b.content.length > 0 && b.content.length <= MAX_CONTENT_CHARS &&
    typeof b.createdAt === "string"
  );
}

class RetryableError extends Error {}

interface Classification {
  verdict: ModerationVerdict;
  categories: string[];
}

// Never trusts the model's raw output: a parsing failure or a shape the model didn't follow
// becomes "review_required" (a human decides), never "safe". Only a network/binding failure
// on the AI call itself is retryable — a successfully-returned-but-malformed response is not
// an error, it is evidence the content needs a human look.
async function classify(content: string, env: Env): Promise<Classification> {
  let raw: string;
  try {
    const result: any = await env.AI.run(MODEL, {
      messages: [
        {
          role: "system",
          content:
            "Classifica o texto do utilizador quanto a conteudo abusivo, spam, discurso de odio ou golpes. " +
            "Responde APENAS com um objeto JSON, sem texto adicional, no formato exato: " +
            '{"verdict":"safe"|"flagged","categories":["categoria1","categoria2"]}. ' +
            'Usa "flagged" apenas quando tiveres a certeza; caso contrario usa "safe". ' +
            "categories deve ser uma lista vazia quando verdict for safe.",
        },
        { role: "user", content },
      ],
      max_tokens: 200, // a JSON verdict is tiny; this model has no hidden reasoning tokens
    });
    // Workers AI's .run() returns different shapes per model: some (llama-3.2-3b-instruct
    // included) use the simple { response: string } form; others return a chat-completions
    // { choices: [{ message: { content } }] } completion. Support both rather than assume.
    raw =
      typeof result?.response === "string" ? result.response :
      typeof result?.choices?.[0]?.message?.content === "string" ? result.choices[0].message.content :
      "";
  } catch (error) {
    throw new RetryableError(error instanceof Error ? error.message : "ai_call_failed");
  }

  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) {
    // Observability for classification quality, not an error path: safe to log since this
    // is the model's own output, never the user's content.
    console.error(JSON.stringify({ event: "moderation_classification_fallback", reason: "no_json_found", rawLength: raw.length }));
    return { verdict: "review_required", categories: [] };
  }
  try {
    const parsed = JSON.parse(match[0]);
    const verdict = typeof parsed?.verdict === "string" && VERDICTS.has(parsed.verdict) ? parsed.verdict : null;
    const categories = Array.isArray(parsed?.categories) ? parsed.categories.filter((c: unknown) => typeof c === "string") : [];
    // The model is only ever prompted with safe/flagged as options — review_required is
    // reserved for this consumer's own uncertainty, not something the model should emit.
    if (verdict === "safe" || verdict === "flagged") return { verdict, categories };
    console.error(JSON.stringify({ event: "moderation_classification_fallback", reason: "unexpected_shape" }));
    return { verdict: "review_required", categories: [] };
  } catch {
    console.error(JSON.stringify({ event: "moderation_classification_fallback", reason: "json_parse_failed" }));
    return { verdict: "review_required", categories: [] };
  }
}

// Idempotent by construction: event_id has a unique constraint (see the moderation_log
// migration) and this upserts on conflict, so redelivering the same message re-writes the
// same row instead of creating a duplicate.
async function persistVerdict(job: ModerationJobV1, result: Classification, env: Env): Promise<void> {
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/moderation_log?on_conflict=event_id`,
    {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify([
        {
          event_id: job.eventId,
          target_id: job.targetId,
          user_id: job.userId,
          content_type: job.contentType,
          verdict: result.verdict,
          categories: result.categories,
          model: MODEL,
        },
      ]),
    }
  );
  if (res.ok) return;
  if (res.status === 429 || res.status >= 500) {
    throw new RetryableError(`supabase_${res.status}`);
  }
  throw new Error(`supabase_${res.status}`);
}

async function enforceVerdict(job: ModerationJobV1, result: Classification, env: Env): Promise<void> {
  const plan = moderationEnforcePlan(result.verdict);
  if (!plan.queue && !plan.hide) return;
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/moderation_ai_enforce`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_content_type: job.contentType,
      p_content_id: job.targetId,
      p_verdict: result.verdict,
      p_reason: moderationEnforceReason(result.verdict, result.categories),
    }),
  });
  if (res.ok) {
    if (result.verdict === "flagged" && (job.contentType === "comment" || job.contentType === "post")) {
      await setContentReach(env, job.targetId, 0.1).catch(() => false);
    }
    return;
  }
  if (res.status === 429 || res.status >= 500) {
    throw new RetryableError(`enforce_${res.status}`);
  }
  throw new Error(`enforce_${res.status}`);
}

export default {
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    const queueName = batch.queue;
    for (const msg of batch.messages) {
      const startedAt = Date.now();
      try {
        if (queueName === "notificacoes") {
          const body = msg.body as any;
          console.log("[NOTIFICACAO]", body.tipo, "para usuario", body.userId);
        } else if (queueName === "moderacao") {
          if (!isValidModerationJob(msg.body)) {
            console.error(JSON.stringify({ event: "queue_job_rejected", queue: queueName, reason: "invalid_payload" }));
            msg.ack();
            continue;
          }
          const result = await classify(msg.body.content, env);
          await persistVerdict(msg.body, result, env);
          await enforceVerdict(msg.body, result, env);
          console.log(JSON.stringify({
            event: "queue_job_completed",
            queue: queueName,
            eventId: msg.body.eventId,
            verdict: result.verdict,
            durationMs: Date.now() - startedAt,
          }));
        } else if (queueName === "emails") {
          const body = msg.body as any;
          console.log("[EMAIL] Enviando para", body.email, "tipo:", body.tipo);
        } else if (queueName === "posts") {
          const body = msg.body as any;
          console.log("[POST] Processando post", body.postId);
        } else if (queueName === "shorts") {
          const body = msg.body as any;
          console.log("[SHORTS] Processando video", body.videoId);
        } else if (queueName === "story") {
          const body = msg.body as any;
          console.log("[STORY] Processando story", body.storyId);
        }
        msg.ack();
      } catch (error) {
        // notificacoes/emails/posts/shorts/story keep the original stub's behavior
        // unchanged: any error retries. moderacao is the one branch with a real failure
        // taxonomy — a non-retryable error (e.g. a schema mismatch) will never succeed no
        // matter how many times it's redelivered, so it's ack'd instead of retried forever.
        const permanentModerationFailure = queueName === "moderacao" && !(error instanceof RetryableError);
        console.error(JSON.stringify({
          event: "queue_job_failed",
          queue: queueName,
          retryable: !permanentModerationFailure,
          error: error instanceof Error ? error.message : "unknown",
        }));
        if (permanentModerationFailure) {
          msg.ack();
        } else {
          msg.retry();
        }
      }
    }
  },
};
