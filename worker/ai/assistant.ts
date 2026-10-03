import { normalizeUserText } from "../../src/lib/textSecurity";
import { AI_LIMITS, clampPageSize, isUuid, normalizeTitle, parseCursor } from "./validation";

/**
 * AiAssistant — one Durable Object per user, holding that user's AI conversations.
 *
 * WHY HERE AND NOT IN POSTGRES
 * ----------------------------
 * The object IS the user: the Worker addresses it with
 *     env.AI_ASSISTANT.jurisdiction("eu").idFromName(<user id verified from the JWT>)
 * so there is no request a client can make that reaches someone else's conversations — no
 * conversation id, no RLS policy, no grant to get wrong. Nothing here is reachable through
 * PostgREST, and none of it costs a connection on the 60-connection Postgres instance. Data is
 * stored only in the EU (the jurisdiction is part of the id and cannot be changed later).
 *
 * Money never lives here: plan allowances, credits and reservations stay in Postgres
 * (ai_begin_turn / ai_settle_turn). This object only stores what was said, and serialises a
 * user's turns so two answers can never be generated for the same user at once.
 *
 * TRUST BOUNDARY
 * --------------
 * Durable Objects are not publicly addressable; only this Worker calls them, after verifying
 * the session. It passes the verified user id in AI_USER_HEADER; the object pins the first id
 * it sees as its owner and refuses any other — defence in depth against a routing bug.
 * Parameters arrive as URL search params built by the Worker, so no request body is parsed.
 */

export const AI_USER_HEADER = "x-ai-user";
export const ASSISTANT_SCHEMA_VERSION = 1;

const SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS meta (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS conversations (
     id TEXT PRIMARY KEY,
     kind TEXT NOT NULL DEFAULT 'general',
     title TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     archived INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE INDEX IF NOT EXISTS conversations_recent_idx ON conversations (archived, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS messages (
     id TEXT PRIMARY KEY,
     conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
     content TEXT NOT NULL,
     attachments_json TEXT,
     model TEXT,
     prompt_version TEXT,
     input_tokens INTEGER,
     output_tokens INTEGER,
     credits INTEGER,
     reservation_id TEXT,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS active_turn (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     turn_id TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
];

export interface ConversationSummary {
  id: string;
  kind: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments: unknown[];
  model: string | null;
  promptVersion: string | null;
  credits: number | null;
  createdAt: number;
}

export interface NewMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: unknown[];
  model?: string | null;
  promptVersion?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  credits?: number | null;
  reservationId?: string | null;
}

type Row = Record<string, unknown>;

function reply(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function toNumberOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function parseAttachments(raw: unknown): unknown[] {
  if (typeof raw !== "string" || raw === "") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export class AiAssistant implements DurableObject {
  private schemaReady = false;

  constructor(
    private readonly state: DurableObjectState,
    _env?: unknown,
    /** Injectable clock — the runtime never passes it; tests do. */
    private readonly now: () => number = Date.now,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const userId = request.headers.get(AI_USER_HEADER);
    if (!isUuid(userId)) return reply({ error: "forbidden" }, 403);

    this.ensureSchema();
    if (!this.claimOwner(userId)) {
      console.error(JSON.stringify({ event: "ai_assistant_owner_mismatch" }));
      return reply({ error: "forbidden" }, 403);
    }

    const url = new URL(request.url);
    const params = url.searchParams;
    const mutating = url.pathname === "/conversation/delete" || url.pathname === "/erase";
    if (mutating && request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

    switch (url.pathname) {
      case "/conversations":
        return reply(this.listConversations(params.get("limit"), params.get("before")));
      case "/conversation": {
        const id = params.get("id");
        if (!isUuid(id)) return reply({ error: "invalid_id" }, 400);
        const conversation = this.getConversation(id, params.get("limit"));
        return conversation ? reply(conversation) : reply({ error: "not_found" }, 404);
      }
      case "/conversation/delete": {
        const id = params.get("id");
        if (!isUuid(id)) return reply({ error: "invalid_id" }, 400);
        return reply({ deleted: this.deleteConversation(id) });
      }
      case "/export":
        return reply(this.exportAll());
      case "/erase":
        await this.eraseAll();
        return reply({ erased: true });
      default:
        return reply({ error: "not_found" }, 404);
    }
  }

  // --------------------------------------------------------------------------------------
  // Storage — public so the turn orchestration (phase 3) and the tests use the same paths.
  // --------------------------------------------------------------------------------------

  createConversation(kind = "general", title = ""): ConversationSummary {
    this.ensureSchema();
    const id = crypto.randomUUID();
    const ts = this.now();
    const safeKind = normalizeUserText(kind, 32).replace(/[^a-z0-9_]/gi, "") || "general";
    const safeTitle = normalizeTitle(title);
    this.sql(
      `INSERT INTO conversations (id, kind, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      id, safeKind, safeTitle, ts, ts,
    );
    return { id, kind: safeKind, title: safeTitle, createdAt: ts, updatedAt: ts, messageCount: 0 };
  }

  /** Appends one message; a conversation without a title takes it from its first user message. */
  appendMessage(conversationId: string, message: NewMessage): StoredMessage | null {
    this.ensureSchema();
    if (!isUuid(conversationId)) return null;
    if (message.role !== "user" && message.role !== "assistant") return null;
    const content = normalizeUserText(message.content, AI_LIMITS.messageMaxChars);
    if (!content.trim()) return null;

    const id = crypto.randomUUID();
    const ts = this.now();
    const attachments = Array.isArray(message.attachments) && message.attachments.length > 0
      ? JSON.stringify(message.attachments).slice(0, 8_000)
      : null;

    const stored = this.state.storage.transactionSync(() => {
      const exists = this.sql(`SELECT title FROM conversations WHERE id = ?`, conversationId)[0];
      if (!exists) return false;
      this.sql(
        `INSERT INTO messages (id, conversation_id, role, content, attachments_json, model, prompt_version,
                               input_tokens, output_tokens, credits, reservation_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, conversationId, message.role, content, attachments,
        message.model ?? null, message.promptVersion ?? null,
        message.inputTokens ?? null, message.outputTokens ?? null, message.credits ?? null,
        message.reservationId ?? null, ts,
      );
      const needsTitle = message.role === "user" && String(exists.title ?? "") === "";
      if (needsTitle) {
        this.sql(`UPDATE conversations SET updated_at = ?, title = ? WHERE id = ?`, ts, normalizeTitle(content.slice(0, 80)), conversationId);
      } else {
        this.sql(`UPDATE conversations SET updated_at = ? WHERE id = ?`, ts, conversationId);
      }
      return true;
    });
    if (!stored) return null;

    return {
      id,
      role: message.role,
      content,
      attachments: attachments ? parseAttachments(attachments) : [],
      model: message.model ?? null,
      promptVersion: message.promptVersion ?? null,
      credits: message.credits ?? null,
      createdAt: ts,
    };
  }

  listConversations(limitRaw?: unknown, beforeRaw?: unknown): { conversations: ConversationSummary[]; nextBefore: number | null } {
    this.ensureSchema();
    const limit = clampPageSize(limitRaw, AI_LIMITS.conversationPageMax, 20);
    const before = parseCursor(beforeRaw);
    const rows = this.sql(
      `SELECT c.id, c.kind, c.title, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
        WHERE c.archived = 0 AND (? IS NULL OR c.updated_at < ?)
        ORDER BY c.updated_at DESC, c.id DESC
        LIMIT ?`,
      before, before, limit,
    );
    const conversations = rows.map((row) => ({
      id: String(row.id),
      kind: String(row.kind),
      title: String(row.title ?? ""),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      messageCount: Number(row.message_count),
    }));
    const nextBefore = conversations.length === limit ? conversations[conversations.length - 1].updatedAt : null;
    return { conversations, nextBefore };
  }

  getConversation(id: string, limitRaw?: unknown): (ConversationSummary & { messages: StoredMessage[]; truncated: boolean }) | null {
    this.ensureSchema();
    if (!isUuid(id)) return null;
    const row = this.sql(
      `SELECT c.id, c.kind, c.title, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c WHERE c.id = ?`,
      id,
    )[0];
    if (!row) return null;

    const limit = clampPageSize(limitRaw, AI_LIMITS.messagePageMax, AI_LIMITS.messagePageMax);
    // Newest first for the LIMIT, then reversed so the client reads them in order.
    const messages = this.sql(
      `SELECT id, role, content, attachments_json, model, prompt_version, credits, created_at
         FROM messages WHERE conversation_id = ?
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?`,
      id, limit,
    ).reverse().map((m) => this.toMessage(m));

    const messageCount = Number(row.message_count);
    return {
      id: String(row.id),
      kind: String(row.kind),
      title: String(row.title ?? ""),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      messageCount,
      messages,
      truncated: messageCount > messages.length,
    };
  }

  deleteConversation(id: string): boolean {
    this.ensureSchema();
    if (!isUuid(id)) return false;
    return this.state.storage.transactionSync(() => {
      const exists = this.sql(`SELECT 1 AS found FROM conversations WHERE id = ?`, id)[0];
      if (!exists) return false;
      // Explicit, rather than relying on ON DELETE CASCADE being enforced.
      this.sql(`DELETE FROM messages WHERE conversation_id = ?`, id);
      this.sql(`DELETE FROM conversations WHERE id = ?`, id);
      return true;
    });
  }

  /** The user's copy of everything stored here (GDPR art. 20). */
  exportAll(): { exportedAt: string; schemaVersion: number; conversations: Array<ConversationSummary & { messages: StoredMessage[] }> } {
    this.ensureSchema();
    const conversations = this.sql(
      `SELECT id, kind, title, created_at, updated_at FROM conversations ORDER BY created_at ASC LIMIT ?`,
      AI_LIMITS.exportConversationsMax,
    ).map((row) => {
      const messages = this.sql(
        `SELECT id, role, content, attachments_json, model, prompt_version, credits, created_at
           FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC`,
        String(row.id),
      ).map((m) => this.toMessage(m));
      return {
        id: String(row.id),
        kind: String(row.kind),
        title: String(row.title ?? ""),
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at),
        messageCount: messages.length,
        messages,
      };
    });
    return { exportedAt: new Date(this.now()).toISOString(), schemaVersion: ASSISTANT_SCHEMA_VERSION, conversations };
  }

  /** Deletes everything this object stores (GDPR art. 17). The next request starts empty. */
  async eraseAll(): Promise<void> {
    this.ensureSchema();
    this.state.storage.transactionSync(() => {
      this.sql(`DELETE FROM messages`);
      this.sql(`DELETE FROM conversations`);
      this.sql(`DELETE FROM active_turn`);
      this.sql(`DELETE FROM meta`);
    });
    await this.state.storage.deleteAll();
    this.schemaReady = false;
  }

  /**
   * One turn at a time per user. A lock older than its expiry is considered abandoned and
   * taken over, so a crashed turn can never block the user for longer than the TTL.
   */
  acquireTurn(turnId: string, ttlMs: number = AI_LIMITS.turnLockMaxMs): { acquired: true } | { acquired: false; retryAfterMs: number } {
    this.ensureSchema();
    const ts = this.now();
    const ttl = Math.min(AI_LIMITS.turnLockMaxMs, Math.max(1_000, Math.trunc(ttlMs)));
    return this.state.storage.transactionSync(() => {
      const current = this.sql(`SELECT turn_id, expires_at FROM active_turn WHERE id = 1`)[0];
      if (current && Number(current.expires_at) > ts && String(current.turn_id) !== turnId) {
        return { acquired: false as const, retryAfterMs: Number(current.expires_at) - ts };
      }
      this.sql(
        `INSERT INTO active_turn (id, turn_id, started_at, expires_at) VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET turn_id = excluded.turn_id, started_at = excluded.started_at, expires_at = excluded.expires_at`,
        turnId, ts, ts + ttl,
      );
      return { acquired: true as const };
    });
  }

  /** Releases the lock only if this turn still holds it. */
  releaseTurn(turnId: string): boolean {
    this.ensureSchema();
    return this.state.storage.transactionSync(() => {
      const current = this.sql(`SELECT turn_id FROM active_turn WHERE id = 1`)[0];
      if (!current || String(current.turn_id) !== turnId) return false;
      this.sql(`DELETE FROM active_turn WHERE id = 1`);
      return true;
    });
  }

  // --------------------------------------------------------------------------------------

  private sql(query: string, ...bindings: unknown[]): Row[] {
    return this.state.storage.sql.exec(query, ...(bindings as SqlStorageValue[])).toArray() as Row[];
  }

  private ensureSchema(): void {
    if (this.schemaReady) return;
    for (const statement of SCHEMA) this.sql(statement);
    this.sql(
      `INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO NOTHING`,
      String(ASSISTANT_SCHEMA_VERSION),
    );
    this.schemaReady = true;
  }

  /** Pins the first verified user id as this object's owner; true when `userId` is the owner. */
  private claimOwner(userId: string): boolean {
    const owner = this.sql(`SELECT value FROM meta WHERE key = 'owner'`)[0];
    if (!owner) {
      this.sql(`INSERT INTO meta (key, value) VALUES ('owner', ?)`, userId);
      return true;
    }
    return String(owner.value) === userId;
  }

  private toMessage(row: Row): StoredMessage {
    return {
      id: String(row.id),
      role: row.role === "assistant" ? "assistant" : "user",
      content: String(row.content ?? ""),
      attachments: parseAttachments(row.attachments_json),
      model: row.model === null || row.model === undefined ? null : String(row.model),
      promptVersion: row.prompt_version === null || row.prompt_version === undefined ? null : String(row.prompt_version),
      credits: toNumberOrNull(row.credits),
      createdAt: Number(row.created_at),
    };
  }
}
