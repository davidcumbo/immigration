import { PROPOSAL_NOTE_MARK } from "../../src/lib/panfiloDashboard";
import { isPanfiloUpdateMessage } from "../../src/lib/panfiloUpdates";
import { parseStoredProposals, serializeStoredProposals, type StoredProposalCard } from "../../src/lib/panfiloProposals";
import { normalizeUserText } from "../../src/lib/textSecurity";
import { AI_LIMITS, clampPageSize, isConversationKind, isUuid, normalizeTitle, parseCursor } from "./validation";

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
 * Parameters are URL search params or JSON bodies the Worker builds itself (a client body is
 * never passed through), and bodies are bounded all the same.
 *
 * Every operation below is synchronous SQL, so no two requests can interleave inside one.
 */

export const AI_USER_HEADER = "x-ai-user";
export const ASSISTANT_SCHEMA_VERSION = 2;

/** meta key marking that a kind's pre-v2 history (Postgres) was already copied in. */
const LEGACY_IMPORT_PREFIX = "legacy_import:";
/** The credit hold of the turn in progress, {turnId, reservationId}: what a turn that died never settled. */
const OPEN_RESERVATION_KEY = "open_reservation";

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
     created_at INTEGER NOT NULL,
     tool_notes TEXT,
     proposals_json TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS active_turn (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     turn_id TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
];

const MUTATING_PATHS = new Set([
  "/conversation/delete",
  "/conversation/archive",
  "/conversation/new",
  "/conversation/activate",
  "/conversation/import",
  "/erase",
  "/turn/begin",
  "/turn/renew",
  "/turn/reserved",
  "/turn/finish",
  "/turn/abort",
]);

export interface ConversationSummary {
  id: string;
  kind: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  /** Soft-hidden from "latest" selection; still listed for Muse history. */
  archived: boolean;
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
  /** Open confirmation cards for this answer (assistant only); the page redraws them after a reload. */
  proposals?: StoredProposalCard[];
}

export interface NewMessage {
  /** Supplied by the Worker for turn messages, so the client learns the ids as it streams. */
  id?: string | null;
  role: "user" | "assistant";
  content: string;
  attachments?: unknown[];
  model?: string | null;
  promptVersion?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  credits?: number | null;
  reservationId?: string | null;
  /** An assistant answer's tool results, in short: what it was based on (see TOOL_NOTES_MAX_CHARS). */
  toolNotes?: string | null;
  /** Confirmation cards minted in this answer — stored so the page can redraw them after a reload or a retry. */
  proposals?: ReadonlyArray<StoredProposalCard> | null;
}

export interface TurnHistoryMessage {
  role: "user" | "assistant";
  content: string;
  /**
   * What the tools answered for this assistant message, kept for the turns that follow: the model sees
   * only text in the history, and without these it doubted — and took back — what it had said from them
   * (2026-10-25). Server-side only: never sent to the browser.
   */
  toolNotes?: string;
  /**
   * Open confirmation cards stored with this answer (proposals_json). Server-side only: used to remint
   * a fresh card when the model describes one in prose instead of calling the write tool again.
   */
  openProposals?: StoredProposalCard[];
}

/** The most an answer's tool notes may hold: enough for a few services, ids and free times. */
export const TOOL_NOTES_MAX_CHARS = 4_000;
/**
 * Whose tool notes a turn reads: the newest two answers' (~6k characters at most), answers the model
 * still has in its history. Notes picked from further back stayed in every prompt for a hundred
 * exchanges after their answer had left the model's view (review, 2026-10-25).
 */
export const TURN_TOOL_NOTES = 2;

/** The lines of an answer's notes that name a change it proposed (worker/ai/toolTurn.ts toolNotesOf), or null. */
function proposalLines(notes: unknown): string | null {
  if (typeof notes !== "string") return null;
  const kept = notes.split("\n").filter((line) => line.startsWith("- ") && line.includes(PROPOSAL_NOTE_MARK));
  return kept.length > 0 ? kept.join("\n") : null;
}

export type TurnStartResult =
  | { status: "needs_import" }
  | { status: "busy"; retryAfterMs: number }
  /** The question was already answered and stored (the browser gave up before the answer reached it). */
  | { status: "answered"; conversationId: string; userMessageId: string; assistantMessageId: string; content: string; proposals?: StoredProposalCard[] }
  | {
      status: "ok";
      conversationId: string;
      created: boolean;
      history: TurnHistoryMessage[];
      /** The conversation's first messages that are not in `history` (empty when it all fits). */
      head?: TurnHistoryMessage[];
      /** The credit hold of an earlier turn that ended without settling it: the Worker gives it back. */
      orphanReservationId?: string | null;
    };

export interface TurnStartInput {
  kind: string;
  turnId: string;
  ttlMs?: number;
  historyLimit?: unknown;
  /**
   * Also read up to this many of the conversation's first messages when they fall outside the
   * newest `historyLimit` — where state the rest relies on lives (discovery's one-time check).
   */
  headLimit?: unknown;
  /** Stored as the assistant's first message when the conversation has to be created. */
  opening?: string | null;
  /** The kind has pre-v2 history in Postgres that must be copied in before the first turn. */
  legacy?: boolean;
  /**
   * The id the question will be stored under (the browser's own, reused on every retry of the
   * same question): when it is already stored with its answer, the turn is not run again.
   */
  userMessageId?: string | null;
}

export interface FinishTurnInput {
  turnId: string;
  conversationId: string;
  user: { id: string; content: string; attachments?: unknown[] };
  assistant: Omit<NewMessage, "role" | "attachments">;
}

type Row = Record<string, unknown>;

interface PreparedMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments: string | null;
  model: string | null;
  promptVersion: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  credits: number | null;
  reservationId: string | null;
  toolNotes: string | null;
  proposalsJson: string | null;
}

function reply(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function toNumberOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function optionalText(value: unknown, max: number): string | null {
  return typeof value === "string" && value !== "" ? value.slice(0, max) : null;
}

function optionalCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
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

/** A legacy row's timestamp (ms or ISO), never in the future; anything else is `now`. */
function importedTimestamp(raw: unknown, now: number): number {
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Date.parse(raw) : NaN;
  return Number.isFinite(value) && value > 0 && value <= now ? Math.trunc(value) : now;
}

async function readObjectBody(request: Request): Promise<Record<string, any> | null> {
  const text = await request.text();
  if (text.length > AI_LIMITS.objectBodyMaxChars) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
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
    if (MUTATING_PATHS.has(url.pathname) && request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

    switch (url.pathname) {
      case "/conversations":
        return reply(this.listConversations(params.get("limit"), params.get("before"), params.get("kind")));
      case "/conversation": {
        const id = params.get("id");
        if (!isUuid(id)) return reply({ error: "invalid_id" }, 400);
        const conversation = this.getConversation(id, params.get("limit"));
        return conversation ? reply(conversation) : reply({ error: "not_found" }, 404);
      }
      case "/conversation/by-kind": {
        const kind = params.get("kind");
        if (!isConversationKind(kind)) return reply({ error: "invalid_kind" }, 400);
        return reply(this.getConversationByKind(kind, params.get("limit"), params.get("legacy") === "1"));
      }
      case "/conversation/delete": {
        const id = params.get("id");
        if (!isUuid(id)) return reply({ error: "invalid_id" }, 400);
        return reply({ deleted: this.deleteConversation(id) });
      }
      case "/conversation/archive": {
        const body = await readObjectBody(request);
        const id = body && typeof body.id === "string" ? body.id : null;
        if (!isUuid(id)) return reply({ error: "invalid_id" }, 400);
        return reply({ archived: this.archiveConversation(id) });
      }
      case "/conversation/new": {
        const body = await readObjectBody(request);
        if (!body || !isConversationKind(body.kind)) return reply({ error: "invalid_body" }, 400);
        const opening = typeof body.opening === "string" ? body.opening : null;
        return reply(this.startNewConversation(body.kind, opening));
      }
      case "/conversation/activate": {
        const body = await readObjectBody(request);
        const id = body && typeof body.id === "string" ? body.id : null;
        if (!isUuid(id)) return reply({ error: "invalid_id" }, 400);
        const activated = this.activateConversation(id);
        return activated ? reply(activated) : reply({ error: "not_found" }, 404);
      }
      case "/conversation/import": {
        const body = await readObjectBody(request);
        if (!body || !isConversationKind(body.kind) || !Array.isArray(body.messages)) return reply({ error: "invalid_body" }, 400);
        return reply(this.importLegacy(body.kind, body.messages));
      }
      case "/turn/begin": {
        const body = await readObjectBody(request);
        if (!body || !isConversationKind(body.kind) || !isUuid(body.turnId)) return reply({ error: "invalid_body" }, 400);
        const result = this.beginTurn({
          kind: body.kind,
          turnId: body.turnId,
          ttlMs: typeof body.ttlMs === "number" ? body.ttlMs : undefined,
          historyLimit: body.historyLimit,
          headLimit: body.headLimit,
          opening: typeof body.opening === "string" ? body.opening : null,
          legacy: body.legacy === true,
          userMessageId: typeof body.userMessageId === "string" ? body.userMessageId : null,
        });
        return reply(result, result.status === "busy" ? 409 : 200);
      }
      case "/turn/reserved": {
        const body = await readObjectBody(request);
        if (!body || !isUuid(body.turnId) || !isUuid(body.reservationId)) return reply({ error: "invalid_body" }, 400);
        // Only the turn holding the lock may record its hold: a turn that already lost the lock must
        // never overwrite the record of the turn that took it.
        return reply({ recorded: this.recordReservation(body.turnId, body.reservationId) });
      }
      case "/turn/renew": {
        const body = await readObjectBody(request);
        if (!body || !isUuid(body.turnId)) return reply({ error: "invalid_body" }, 400);
        return reply({ renewed: this.renewTurn(body.turnId, typeof body.ttlMs === "number" ? body.ttlMs : undefined) });
      }
      case "/turn/finish": {
        const body = await readObjectBody(request);
        if (!body || !isUuid(body.turnId) || !body.user || !body.assistant) return reply({ error: "invalid_body" }, 400);
        return reply(this.finishTurn(body as FinishTurnInput));
      }
      case "/turn/abort": {
        const body = await readObjectBody(request);
        if (!body || !isUuid(body.turnId)) return reply({ error: "invalid_body" }, 400);
        return reply({ released: this.releaseTurn(body.turnId) });
      }
      case "/export":
        return reply(this.exportAll());
      case "/erase": {
        const legacyKinds = (params.get("legacy") ?? "").split(",").filter(isConversationKind);
        await this.eraseAll(legacyKinds);
        return reply({ erased: true });
      }
      default:
        return reply({ error: "not_found" }, 404);
    }
  }

  // --------------------------------------------------------------------------------------
  // Storage — public so the turn routes and the tests use the same paths.
  // --------------------------------------------------------------------------------------

  createConversation(kind = "general", title = ""): ConversationSummary {
    this.ensureSchema();
    const id = crypto.randomUUID();
    const ts = this.now();
    const safeKind = normalizeUserText(kind, 32).replace(/[^a-z0-9_]/gi, "") || "general";
    const safeTitle = normalizeTitle(title);
    this.sql(
      `INSERT INTO conversations (id, kind, title, created_at, updated_at, archived) VALUES (?, ?, ?, ?, ?, 0)`,
      id, safeKind, safeTitle, ts, ts,
    );
    return { id, kind: safeKind, title: safeTitle, createdAt: ts, updatedAt: ts, messageCount: 0, archived: false };
  }

  /** Appends one message; a conversation without a title takes it from its first user message. */
  appendMessage(conversationId: string, message: NewMessage): StoredMessage | null {
    this.ensureSchema();
    if (!isUuid(conversationId)) return null;
    const prepared = this.prepareMessage(message);
    if (!prepared) return null;
    const ts = this.now();
    const stored = this.state.storage.transactionSync(() => this.insertMessageRow(conversationId, prepared, ts));
    if (!stored) return null;
    return {
      id: prepared.id,
      role: prepared.role,
      content: prepared.content,
      attachments: prepared.attachments ? parseAttachments(prepared.attachments) : [],
      model: prepared.model,
      promptVersion: prepared.promptVersion,
      credits: prepared.credits,
      createdAt: ts,
    };
  }

  listConversations(
    limitRaw?: unknown,
    beforeRaw?: unknown,
    kindRaw?: unknown,
  ): { conversations: ConversationSummary[]; nextBefore: number | null } {
    this.ensureSchema();
    const limit = clampPageSize(limitRaw, AI_LIMITS.conversationPageMax, 20);
    const before = parseCursor(beforeRaw);
    const kind = typeof kindRaw === "string" && isConversationKind(kindRaw) ? kindRaw : null;
    // History lists archived rows too — "Nova conversa" archives the previous thread instead of deleting it.
    const rows = this.sql(
      `SELECT c.id, c.kind, c.title, c.created_at, c.updated_at, c.archived,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
        WHERE (? IS NULL OR c.kind = ?)
          AND (? IS NULL OR c.updated_at < ?)
        ORDER BY c.updated_at DESC, c.id DESC
        LIMIT ?`,
      kind, kind, before, before, limit,
    );
    const conversations = rows.map((row) => this.toSummary(row));
    const nextBefore = conversations.length === limit ? conversations[conversations.length - 1].updatedAt : null;
    return { conversations, nextBefore };
  }

  /** Soft-hides a conversation from by-kind / beginTurn "latest" selection. */
  archiveConversation(id: string): boolean {
    this.ensureSchema();
    if (!isUuid(id)) return false;
    const row = this.sql(`SELECT 1 AS found FROM conversations WHERE id = ?`, id)[0];
    if (!row) return false;
    this.sql(`UPDATE conversations SET archived = 1 WHERE id = ?`, id);
    return true;
  }

  /**
   * Muse "Nova conversa": archive the active thread of `kind` (keep history), open a blank one
   * with optional greeting. Does not delete messages.
   */
  startNewConversation(kind: string, opening: string | null = null): ConversationSummary {
    this.ensureSchema();
    const safeKind = isConversationKind(kind) ? kind : "general";
    const latest = this.latestConversationId(safeKind);
    if (latest) this.archiveConversation(latest);
    const created = this.createConversation(safeKind);
    if (opening && opening.trim()) {
      this.appendMessage(created.id, { role: "assistant", content: opening });
    }
    const full = this.getConversation(created.id, 1);
    return full
      ? {
          id: full.id,
          kind: full.kind,
          title: full.title,
          createdAt: full.createdAt,
          updatedAt: full.updatedAt,
          messageCount: full.messageCount,
          archived: false,
        }
      : created;
  }

  /** Makes one conversation the active "latest" of its kind for beginTurn / by-kind. */
  activateConversation(id: string): ConversationSummary | null {
    this.ensureSchema();
    if (!isUuid(id)) return null;
    const row = this.sql(
      `SELECT id, kind, title, created_at, updated_at, archived,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = conversations.id) AS message_count
         FROM conversations WHERE id = ?`,
      id,
    )[0];
    if (!row) return null;
    const kind = String(row.kind);
    const ts = this.now();
    this.state.storage.transactionSync(() => {
      this.sql(`UPDATE conversations SET archived = 1 WHERE kind = ? AND id != ? AND archived = 0`, kind, id);
      this.sql(`UPDATE conversations SET archived = 0, updated_at = ? WHERE id = ?`, ts, id);
    });
    return this.toSummary({ ...row, archived: 0, updated_at: ts });
  }

  getConversation(id: string, limitRaw?: unknown): (ConversationSummary & { messages: StoredMessage[]; truncated: boolean }) | null {
    this.ensureSchema();
    if (!isUuid(id)) return null;
    const row = this.sql(
      `SELECT c.id, c.kind, c.title, c.created_at, c.updated_at, c.archived,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c WHERE c.id = ?`,
      id,
    )[0];
    if (!row) return null;

    const limit = clampPageSize(limitRaw, AI_LIMITS.messagePageMax, AI_LIMITS.messagePageMax);
    // Newest first for the LIMIT, then reversed so the client reads them in order.
    const messages = this.sql(
      `SELECT id, role, content, attachments_json, model, prompt_version, credits, created_at, proposals_json
         FROM messages WHERE conversation_id = ?
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?`,
      id, limit,
    ).reverse().map((m) => this.toMessage(m));

    const summary = this.toSummary(row);
    return {
      ...summary,
      messages,
      truncated: summary.messageCount > messages.length,
    };
  }

  private toSummary(row: Record<string, unknown>): ConversationSummary {
    return {
      id: String(row.id),
      kind: String(row.kind),
      title: String(row.title ?? ""),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      messageCount: Number(row.message_count ?? 0),
      archived: Number(row.archived ?? 0) === 1,
    };
  }

  /**
   * The user's current conversation of one kind (the journey chats keep one each). With
   * `legacy`, answers "needs_import" until that kind's pre-v2 history was copied in, so the
   * caller can never show — or start a turn on — an empty chat that hides the real one.
   */
  getConversationByKind(
    kind: string,
    limitRaw?: unknown,
    legacy = false,
  ): { status: "needs_import" } | { status: "ok"; conversation: (ConversationSummary & { messages: StoredMessage[]; truncated: boolean }) | null } {
    this.ensureSchema();
    if (legacy && this.legacyImportPending(kind)) return { status: "needs_import" };
    const id = this.latestConversationId(kind);
    return { status: "ok", conversation: id ? this.getConversation(id, limitRaw) : null };
  }

  /**
   * Copies a kind's pre-v2 messages in, exactly once. The flag is set even when there was
   * nothing to copy, so a later reset never brings old messages back. The caller must only
   * call this with a COMPLETE read of the old history — a failed read must not set the flag.
   */
  importLegacy(kind: string, messages: unknown[]): { imported: boolean; conversationId: string | null; count: number } {
    this.ensureSchema();
    if (!isConversationKind(kind) || this.metaGet(LEGACY_IMPORT_PREFIX + kind) !== null) {
      return { imported: false, conversationId: null, count: 0 };
    }
    const ts = this.now();
    const prepared = messages
      .slice(-AI_LIMITS.importMessagesMax)
      .map((raw) => {
        const item = (raw ?? {}) as Record<string, unknown>;
        const message = this.prepareMessage({ role: item.role as NewMessage["role"], content: item.content as string });
        return message ? { message, at: importedTimestamp(item.createdAt, ts) } : null;
      })
      .filter((entry): entry is { message: PreparedMessage; at: number } => entry !== null);

    return this.state.storage.transactionSync(() => {
      let conversationId: string | null = null;
      if (prepared.length > 0 && !this.latestConversationId(kind)) {
        conversationId = crypto.randomUUID();
        this.sql(
          `INSERT INTO conversations (id, kind, title, created_at, updated_at) VALUES (?, ?, '', ?, ?)`,
          conversationId, kind, prepared[0].at, prepared[0].at,
        );
        for (const { message, at } of prepared) this.insertMessageRow(conversationId, message, at);
      }
      this.metaSet(LEGACY_IMPORT_PREFIX + kind, String(ts));
      return { imported: true, conversationId, count: conversationId ? prepared.length : 0 };
    });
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
  exportAll(): { exportedAt: string; schemaVersion: number; conversations: Array<ConversationSummary & { messages: Array<StoredMessage & { toolNotes?: string }> }> } {
    this.ensureSchema();
    const conversations = this.sql(
      `SELECT id, kind, title, created_at, updated_at, archived FROM conversations ORDER BY created_at ASC LIMIT ?`,
      AI_LIMITS.exportConversationsMax,
    ).map((row) => {
      // The member's copy of everything kept: an answer's tool notes are in it too (never in what the page reads).
      const messages = this.sql(
        `SELECT id, role, content, attachments_json, model, prompt_version, credits, tool_notes, proposals_json, created_at
           FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC`,
        String(row.id),
      ).map((m) => ({ ...this.toMessage(m), ...(typeof m.tool_notes === "string" && m.tool_notes ? { toolNotes: m.tool_notes } : {}) }));
      return {
        ...this.toSummary({ ...row, message_count: messages.length }),
        messages,
      };
    });
    return { exportedAt: new Date(this.now()).toISOString(), schemaVersion: ASSISTANT_SCHEMA_VERSION, conversations };
  }

  /**
   * Deletes everything this object stores (GDPR art. 17). The next request starts empty.
   * `legacyKinds` stay marked as imported, so an erase can never be undone by copying the
   * old Postgres history back in on the next read.
   */
  async eraseAll(legacyKinds: readonly string[] = []): Promise<void> {
    this.ensureSchema();
    this.state.storage.transactionSync(() => {
      this.sql(`DELETE FROM messages`);
      this.sql(`DELETE FROM conversations`);
      this.sql(`DELETE FROM active_turn`);
      this.sql(`DELETE FROM meta`);
    });
    await this.state.storage.deleteAll();
    this.schemaReady = false;
    const kinds = legacyKinds.filter(isConversationKind);
    if (kinds.length > 0) {
      this.ensureSchema();
      for (const kind of kinds) this.metaSet(LEGACY_IMPORT_PREFIX + kind, String(this.now()));
    }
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

  /**
   * Keeps a running turn's lock: moves its expiry forward while THIS turn still holds it. It never
   * takes a lock — a renewal that lands after the turn ended, or after another turn took over an
   * expired lock, changes nothing, so a late heartbeat can never block the user's next message.
   */
  renewTurn(turnId: string, ttlMs: number = AI_LIMITS.turnLockMaxMs): boolean {
    this.ensureSchema();
    const ttl = Math.min(AI_LIMITS.turnLockMaxMs, Math.max(1_000, Math.trunc(ttlMs)));
    return this.state.storage.transactionSync(() => {
      const current = this.sql(`SELECT turn_id FROM active_turn WHERE id = 1`)[0];
      if (!current || String(current.turn_id) !== turnId) return false;
      this.sql(`UPDATE active_turn SET expires_at = ? WHERE id = 1`, this.now() + ttl);
      return true;
    });
  }

  /**
   * Ends a turn: its credit hold is no longer open (the Worker settled or released it), and the
   * lock is released — only if this turn still holds it.
   */
  releaseTurn(turnId: string): boolean {
    this.ensureSchema();
    return this.state.storage.transactionSync(() => {
      // The record goes with the turn it belongs to — or with the turn it was handed to as an orphan,
      // which released it on its way in (returnOrphan, under waitUntil).
      const open = this.openReservation();
      if (open && (open.turnId === turnId || open.handedTo === turnId)) this.sql(`DELETE FROM meta WHERE key = ?`, OPEN_RESERVATION_KEY);
      const current = this.sql(`SELECT turn_id FROM active_turn WHERE id = 1`)[0];
      if (!current || String(current.turn_id) !== turnId) return false;
      this.sql(`DELETE FROM active_turn WHERE id = 1`);
      return true;
    });
  }

  /**
   * Starts a turn: takes the lock, finds (or creates, with `opening` as its first message) the
   * conversation of `kind`, and returns its newest messages as context (plus, on request, its
   * first messages when a long conversation pushed them out of that window). Nothing of the turn
   * itself is written here — finishTurn stores the question and the answer together, so a
   * failed turn leaves no trace and a retry never duplicates the question.
   */
  beginTurn(input: TurnStartInput): TurnStartResult {
    this.ensureSchema();
    if (input.legacy && this.legacyImportPending(input.kind)) return { status: "needs_import" };
    // A retry of a question that was answered meanwhile gets that answer — the model is not asked twice.
    const answered = isUuid(input.userMessageId) ? this.storedAnswer(input.userMessageId) : null;
    if (answered) return { status: "answered", ...answered };

    const lock = this.acquireTurn(input.turnId, input.ttlMs);
    if (!lock.acquired) return { status: "busy", retryAfterMs: lock.retryAfterMs };
    // The lock was free, so no earlier turn is running: a hold it left open is handed to this turn
    // to release. The record is NOT dropped here — a begin whose answer was lost and is tried again
    // must get it again — but marked with the turn it went to, and cleared when that turn ends
    // (releaseTurn) or replaced by its own hold (/turn/reserved). Handing it out twice is harmless:
    // releasing a hold already released moves nothing.
    const orphan = this.openReservation();
    const orphanReservationId = orphan && orphan.turnId !== input.turnId ? orphan.reservationId : null;
    if (orphan && orphanReservationId) this.metaSet(OPEN_RESERVATION_KEY, JSON.stringify({ ...orphan, handedTo: input.turnId }));

    let created = false;
    let conversationId = this.latestConversationId(input.kind);
    if (!conversationId) {
      conversationId = this.createConversation(input.kind).id;
      created = true;
      if (input.opening) this.appendMessage(conversationId, { role: "assistant", content: input.opening });
    }

    const toTurnMessage = (row: Row): TurnHistoryMessage => {
      const openProposals = row.role === "assistant" ? parseStoredProposals(row.proposals_json) : [];
      return {
        role: row.role === "assistant" ? "assistant" : "user",
        content: String(row.content ?? ""),
        ...(row.role === "assistant" && typeof row.tool_notes === "string" && row.tool_notes ? { toolNotes: row.tool_notes } : {}),
        ...(openProposals.length > 0 ? { openProposals } : {}),
      };
    };
    const limit = clampPageSize(input.historyLimit, AI_LIMITS.turnHistoryMax, 20);
    const rows = this.sql(
      `SELECT role, content, tool_notes, proposals_json FROM messages WHERE conversation_id = ?
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?`,
      conversationId, limit,
    );
    // Only the newest answers' notes travel whole — the prompt reads the last TURN_TOOL_NOTES at most. An
    // older answer keeps only the lines naming a change it proposed (a few hundred characters): a
    // validation card the member dismissed is then not proposed again in every third answer.
    let answers = 0;
    const history = rows.map((row) => {
      if (row.role !== "assistant") return row;
      answers += 1;
      return answers <= TURN_TOOL_NOTES ? row : { ...row, tool_notes: proposalLines(row.tool_notes) };
    }).reverse().map(toTurnMessage);

    // Same order as above, so the head ends exactly where the window starts — never overlapping.
    let head: TurnHistoryMessage[] = [];
    const headLimit = typeof input.headLimit === "number" && input.headLimit >= 1 ? clampPageSize(input.headLimit, AI_LIMITS.turnHeadMax, 0) : 0;
    if (headLimit > 0 && history.length === limit) {
      const total = Number(this.sql(`SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?`, conversationId)[0]?.n ?? 0);
      const beyond = total - limit;
      if (beyond > 0) {
        head = this.sql(
          `SELECT role, content FROM messages WHERE conversation_id = ?
            ORDER BY created_at ASC, rowid ASC
            LIMIT ?`,
          conversationId, Math.min(headLimit, beyond),
        ).map(toTurnMessage);
      }
    }
    return { status: "ok", conversationId, created, history, head, orphanReservationId };
  }

  /** The answer stored with this question (finishTurn writes both in one transaction), or null. */
  private storedAnswer(userMessageId: string): { conversationId: string; userMessageId: string; assistantMessageId: string; content: string; proposals?: StoredProposalCard[] } | null {
    const question = this.sql(`SELECT conversation_id, rowid AS position FROM messages WHERE id = ? AND role = 'user'`, userMessageId)[0];
    if (!question) return null;
    const answer = this.sql(
      `SELECT id, role, content, proposals_json FROM messages WHERE conversation_id = ? AND rowid > ? ORDER BY rowid ASC LIMIT 1`,
      question.conversation_id, question.position,
    )[0];
    if (!answer || answer.role !== "assistant") return null;
    const proposals = parseStoredProposals(answer.proposals_json);
    return {
      conversationId: String(question.conversation_id),
      userMessageId,
      assistantMessageId: String(answer.id),
      content: String(answer.content ?? ""),
      ...(proposals.length > 0 ? { proposals } : {}),
    };
  }

  /** The open credit hold recorded by /turn/reserved, if any, and the turn it was handed to as an orphan. */
  private openReservation(): { turnId: string; reservationId: string; handedTo: string | null } | null {
    const raw = this.metaGet(OPEN_RESERVATION_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!isUuid(parsed?.turnId) || !isUuid(parsed?.reservationId)) return null;
      return { turnId: parsed.turnId, reservationId: parsed.reservationId, handedTo: isUuid(parsed?.handedTo) ? parsed.handedTo : null };
    } catch {
      return null;
    }
  }

  /** Records this turn's credit hold with its lock — only while the turn still holds the lock. */
  recordReservation(turnId: string, reservationId: string): boolean {
    this.ensureSchema();
    return this.state.storage.transactionSync(() => {
      const current = this.sql(`SELECT turn_id FROM active_turn WHERE id = 1`)[0];
      if (!current || String(current.turn_id) !== turnId) return false;
      this.metaSet(OPEN_RESERVATION_KEY, JSON.stringify({ turnId, reservationId }));
      return true;
    });
  }

  /**
   * Ends a turn: stores the question and the answer in one transaction, then releases the
   * lock. Idempotent — a retried call finds the question already stored. If the conversation
   * was deleted meanwhile (the user reset the chat), nothing is written.
   */
  finishTurn(input: FinishTurnInput): { stored: boolean; duplicate?: boolean } {
    this.ensureSchema();
    const user = this.prepareMessage({ id: input.user?.id, role: "user", content: input.user?.content, attachments: input.user?.attachments });
    const assistant = this.prepareMessage({ ...input.assistant, role: "assistant" });
    let outcome: "stored" | "duplicate" | "missing" = "missing";
    if (isUuid(input.conversationId) && user && assistant) {
      const ts = this.now();
      outcome = this.state.storage.transactionSync(() => {
        if (this.sql(`SELECT 1 AS found FROM messages WHERE id = ?`, user.id)[0]) return "duplicate" as const;
        if (!this.insertMessageRow(input.conversationId, user, ts)) return "missing" as const;
        this.insertMessageRow(input.conversationId, assistant, ts);
        return "stored" as const;
      });
    }
    this.releaseTurn(input.turnId);
    if (outcome === "duplicate") return { stored: true, duplicate: true };
    return { stored: outcome === "stored" };
  }

  // --------------------------------------------------------------------------------------

  private sql(query: string, ...bindings: unknown[]): Row[] {
    return this.state.storage.sql.exec(query, ...(bindings as SqlStorageValue[])).toArray() as Row[];
  }

  private ensureSchema(): void {
    if (this.schemaReady) return;
    for (const statement of SCHEMA) this.sql(statement);
    // An object created before tool notes existed gains the column once; its messages are untouched.
    // Only a missing column is that case: any other failure is not hidden behind an ALTER.
    try {
      this.sql(`SELECT tool_notes FROM messages LIMIT 0`);
    } catch (error) {
      if (!String(error).includes("no such column")) throw error;
      this.sql(`ALTER TABLE messages ADD COLUMN tool_notes TEXT`);
    }
    // Objects created before confirmation cards were persisted gain the column once.
    try {
      this.sql(`SELECT proposals_json FROM messages LIMIT 0`);
    } catch (error) {
      if (!String(error).includes("no such column")) throw error;
      this.sql(`ALTER TABLE messages ADD COLUMN proposals_json TEXT`);
    }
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

  private metaGet(key: string): string | null {
    const row = this.sql(`SELECT value FROM meta WHERE key = ?`, key)[0];
    return row ? String(row.value) : null;
  }

  private metaSet(key: string, value: string): void {
    this.sql(`INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value);
  }

  private latestConversationId(kind: string): string | null {
    const row = this.sql(
      `SELECT id FROM conversations WHERE kind = ? AND archived = 0 ORDER BY updated_at DESC, id DESC LIMIT 1`,
      kind,
    )[0];
    return row ? String(row.id) : null;
  }

  private legacyImportPending(kind: string): boolean {
    return this.metaGet(LEGACY_IMPORT_PREFIX + kind) === null && this.latestConversationId(kind) === null;
  }

  /** Validates and bounds a message; null when it must not be stored. */
  private prepareMessage(message: Partial<NewMessage>): PreparedMessage | null {
    if (message.role !== "user" && message.role !== "assistant") return null;
    const content = normalizeUserText(message.content, AI_LIMITS.messageMaxChars);
    if (!content.trim()) return null;
    return {
      id: isUuid(message.id) ? message.id.toLowerCase() : crypto.randomUUID(),
      role: message.role,
      content,
      attachments: Array.isArray(message.attachments) && message.attachments.length > 0
        ? JSON.stringify(message.attachments).slice(0, 8_000)
        : null,
      model: optionalText(message.model, 120),
      promptVersion: optionalText(message.promptVersion, 64),
      inputTokens: optionalCount(message.inputTokens),
      outputTokens: optionalCount(message.outputTokens),
      credits: optionalCount(message.credits),
      reservationId: isUuid(message.reservationId) ? message.reservationId : null,
      toolNotes: message.role === "assistant" ? optionalText(message.toolNotes, TOOL_NOTES_MAX_CHARS) : null,
      proposalsJson: message.role === "assistant" && Array.isArray(message.proposals)
        ? serializeStoredProposals(parseStoredProposals(message.proposals))
        : null,
    };
  }

  /** Inserts one prepared message and touches its conversation. Call inside a transaction. */
  private insertMessageRow(conversationId: string, message: PreparedMessage, ts: number): boolean {
    const exists = this.sql(`SELECT title FROM conversations WHERE id = ?`, conversationId)[0];
    if (!exists) return false;
    this.sql(
      `INSERT INTO messages (id, conversation_id, role, content, attachments_json, model, prompt_version,
                             input_tokens, output_tokens, credits, reservation_id, tool_notes, proposals_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      message.id, conversationId, message.role, message.content, message.attachments,
      message.model, message.promptVersion, message.inputTokens, message.outputTokens, message.credits,
      message.reservationId, message.toolNotes, message.proposalsJson, ts,
    );
    // A specialist's answer the platform put in the chat is not the member's words: never the title.
    const needsTitle = message.role === "user" && !isPanfiloUpdateMessage(message.content) && String(exists.title ?? "") === "";
    if (needsTitle) {
      this.sql(`UPDATE conversations SET updated_at = ?, title = ? WHERE id = ?`, ts, normalizeTitle(message.content.slice(0, 80)), conversationId);
    } else {
      this.sql(`UPDATE conversations SET updated_at = ? WHERE id = ?`, ts, conversationId);
    }
    return true;
  }

  private toMessage(row: Row): StoredMessage {
    const proposals = row.role === "assistant" ? parseStoredProposals(row.proposals_json) : [];
    return {
      id: String(row.id),
      role: row.role === "assistant" ? "assistant" : "user",
      content: String(row.content ?? ""),
      attachments: parseAttachments(row.attachments_json),
      model: row.model === null || row.model === undefined ? null : String(row.model),
      promptVersion: row.prompt_version === null || row.prompt_version === undefined ? null : String(row.prompt_version),
      credits: toNumberOrNull(row.credits),
      createdAt: Number(row.created_at),
      ...(proposals.length > 0 ? { proposals } : {}),
    };
  }
}
