/**
 * Modo PANFILO.ai — Panfilo's own word on a specialist's answer, in the panel chat.
 *
 * The page notices an answer (the session pulse re-reads the requests) and asks for an event turn naming
 * only the specialist's row. Everything else is read again here, as the member, never taken from the
 * browser: whether that row really has an answer to explain, the facts the model reads (get_quote_requests'
 * model view — typed values, never a specialist's words), and the id the hidden question is stored
 * under, derived from the answer (src/lib/panfiloUpdates.ts) so the assistant's store says it once.
 */
import { parsePanfiloRequestsPayload } from "../../src/lib/panfiloQuotes";
import { PANFILO_UPDATE_MARKER, panfiloUpdateFacts, panfiloUpdateId } from "../../src/lib/panfiloUpdates";
import { isUuid } from "./validation";

export interface PanfiloUpdateDeps {
  /** panfilo_requests_mine as the member: the raw payload, or null when it could not be read. */
  readRequests: () => Promise<unknown | null>;
  /** One request as the model reads get_quote_requests (its model view), or null when it could not be read. */
  readForModel: (requestId: string) => Promise<unknown | null>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The event a page may ask for: the specialist's row whose answer it saw, and nothing the server would take on trust. */
export function readPanfiloEvent(value: unknown): { recipientId: string } | null {
  if (!isRecord(value) || value.kind !== "panfilo_update" || !isUuid(value.recipientId)) return null;
  return { recipientId: value.recipientId.toLowerCase() };
}

/**
 * The hidden question of the event turn and the id it is stored under; null when that row has no
 * answer to explain (any more), or the requests could not be read — then nothing runs and nothing is spent.
 */
export async function panfiloUpdateTurn(
  userId: string,
  recipientId: string,
  deps: PanfiloUpdateDeps,
): Promise<{ message: string; questionId: string } | null> {
  const raw = await deps.readRequests();
  if (raw === null) return null;
  let requests;
  try {
    requests = parsePanfiloRequestsPayload(raw).requests;
  } catch {
    return null;
  }
  const fact = panfiloUpdateFacts(requests).find((entry) => entry.recipientId.toLowerCase() === recipientId);
  if (!fact) return null;
  const view = await deps.readForModel(fact.requestId);
  if (view === null) return null;
  const news = { request_id: fact.requestId, recipient_id: fact.recipientId, status: fact.status, version: fact.version, adjustment_answer: fact.adjAnswer };
  return {
    questionId: await panfiloUpdateId(userId, fact),
    message: `${PANFILO_UPDATE_MARKER} ${JSON.stringify({ news, requests: view })}`,
  };
}
