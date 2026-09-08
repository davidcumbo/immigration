/**
 * immigration-chatbot — Cloudflare Queues consumer Worker.
 *
 * Deployed separately from the main `immigration` Worker (see wrangler.chatbot.jsonc).
 * This file did not previously exist in source control: the Worker was created directly
 * in the Cloudflare dashboard on 2026-08-28 and its code lived only there. It was pulled
 * via the Cloudflare API and checked in here so the consumer has a real source of truth
 * and can be code-reviewed and deployed like everything else.
 *
 * Only the `chatbot-historico` branch is implemented for real in this change. It used to
 * be `console.log(userId)` and nothing else — no row was ever written anywhere. The other
 * two branches (`chatbot-ia`, `chatbot-traducao`) are reproduced byte-for-byte from the
 * deployed version and intentionally left alone: nothing in the account ever publishes to
 * either of them (no producer exists), so they are dead code today. Activating them would
 * mean routing real chat traffic through a second, disconnected LLM pipeline
 * (llama-3.1-8b-instruct via a raw Workers AI binding) — a product decision, not something
 * to fold into "add persistence."
 */

interface Env {
  AI: Ai;
  CHATBOT_IA: Queue;
  CHATBOT_HISTORICO: Queue;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

// Mirrors ChatHistoryJobV1 in worker/index.ts. Duplicated rather than shared because the two
// Workers deploy independently (separate wrangler configs, separate release cadence) — a
// breaking change to this shape must be a deliberate edit in both places, not an accidental
// one from a shared import.
interface ChatHistoryJobV1 {
  version: 1;
  eventId: string;
  userId: string;
  question: string;
  answer: string;
  createdAt: string;
}

const MAX_QUESTION_CHARS = 2400; // matches CHAT_MAX_CHARS in worker/index.ts
const MAX_ANSWER_CHARS = 4000; // matches MAX_HISTORY_CAPTURE_CHARS in worker/index.ts
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidChatHistoryJob(body: unknown): body is ChatHistoryJobV1 {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (
    b.version === 1 &&
    typeof b.eventId === "string" && UUID_RE.test(b.eventId) &&
    typeof b.userId === "string" && UUID_RE.test(b.userId) &&
    typeof b.question === "string" && b.question.length > 0 && b.question.length <= MAX_QUESTION_CHARS &&
    typeof b.answer === "string" && b.answer.length > 0 && b.answer.length <= MAX_ANSWER_CHARS &&
    typeof b.createdAt === "string"
  );
}

class RetryableError extends Error {}

// Idempotent by construction: event_id has a unique constraint (see the chat_history
// migration) and this upserts on conflict, so redelivering the same message re-writes the
// same row instead of creating a duplicate.
async function persistChatHistory(job: ChatHistoryJobV1, env: Env): Promise<void> {
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/chat_history?on_conflict=event_id`,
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
          user_id: job.userId,
          question: job.question,
          answer: job.answer,
          created_at: job.createdAt,
        },
      ]),
    }
  );
  if (res.ok) return;
  // 429/5xx are transient — Supabase/network hiccups. Everything else (schema mismatch,
  // bad FK, malformed request) will never succeed on retry.
  if (res.status === 429 || res.status >= 500) {
    throw new RetryableError(`supabase_${res.status}`);
  }
  throw new Error(`supabase_${res.status}`);
}

export default {
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    const queueName = batch.queue;
    for (const msg of batch.messages) {
      const startedAt = Date.now();
      try {
        if (queueName === "chatbot-ia") {
          const body = msg.body as any;
          const aiResponse: any = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
            messages: [
              { role: "system", content: "Voce e um assistente de imigracao especializado em vistos, documentacao e processos migratorios." },
              { role: "user", content: body.mensagem },
            ],
          });
          await env.CHATBOT_HISTORICO.send({ userId: body.userId, pergunta: body.mensagem, resposta: aiResponse.response, timestamp: Date.now() });
        } else if (queueName === "chatbot-traducao") {
          const body = msg.body as any;
          const traducao: any = await env.AI.run("@cf/meta/m2m100-1.2b", { text: body.mensagem, source_lang: body.idioma, target_lang: "portuguese" });
          await env.CHATBOT_IA.send({ mensagem: traducao.translated_text, userId: body.userId, idioma: "pt" });
        } else if (queueName === "chatbot-historico") {
          if (!isValidChatHistoryJob(msg.body)) {
            // Permanent failure: a malformed/oversized/legacy-shaped job will never become
            // valid on retry. Ack it so it doesn't occupy the queue until retries exhaust.
            console.error(JSON.stringify({ event: "queue_job_rejected", queue: queueName, reason: "invalid_payload" }));
            msg.ack();
            continue;
          }
          await persistChatHistory(msg.body, env);
          console.log(JSON.stringify({
            event: "queue_job_completed",
            queue: queueName,
            eventId: msg.body.eventId,
            durationMs: Date.now() - startedAt,
          }));
        }
        msg.ack();
      } catch (error) {
        // chatbot-ia/chatbot-traducao keep the original stub's behavior unchanged: any
        // error retries (they were never touched by this change). chatbot-historico is the
        // one branch with a real failure taxonomy — a non-retryable persistence error
        // (e.g. a schema mismatch) will never succeed no matter how many times it's
        // redelivered, so it's ack'd instead of retried forever.
        const permanentHistoricoFailure = queueName === "chatbot-historico" && !(error instanceof RetryableError);
        console.error(JSON.stringify({
          event: "queue_job_failed",
          queue: queueName,
          retryable: !permanentHistoricoFailure,
          error: error instanceof Error ? error.message : "unknown",
        }));
        if (permanentHistoricoFailure) {
          msg.ack();
        } else {
          msg.retry();
        }
      }
    }
  },
};
