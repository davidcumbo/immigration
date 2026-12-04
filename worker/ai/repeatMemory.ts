/**
 * A simple question asked again in this conversation. The earlier answer is enough.
 * Law, documents, payments and bookings are asked again.
 */
import type { TurnHistoryMessage } from "./assistant";

const MAX_CHARS = 280;
const SERIOUS = [
  "visa", "visto", "law", "lei", "regulament", "passport", "passaporte",
  "document", "documento", "payment", "pagamento", "invoice", "fatura",
  "booking", "reserva", "hotel", "flight", "voo",
];

export function questionKey(message: string): string {
  return message.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

export function isSimpleQuestion(message: string): boolean {
  const key = questionKey(message);
  if (!key || key.length > MAX_CHARS) return false;
  return !SERIOUS.some((word) => key.includes(word));
}

const LAW = ["visa", "visto", "law", "lei", "regulament", "passport", "passaporte"];

/** The model finished and said nothing. The member still gets an answer. */
export function answerWhenEmpty(message: string): string {
  const asked = message.replace(/\s+/g, " ").trim().slice(0, 240);
  const law = LAW.some((word) => asked.toLowerCase().includes(word));
  if (law) {
    return `Percebi a pergunta assim: ${asked}. Não tenho uma fonte oficial com versão e data para isto, por isso é uma explicação geral, não uma lei citada. Confirma a regra atual nas fontes oficiais desse país.`;
  }
  return asked ? `Percebi a pergunta assim: ${asked}. Posso continuar por aqui.` : "Posso continuar por aqui.";
}

/** The last assistant answer to this same simple question, if one is already in the history. */
export function repeatedSimpleAnswer(history: readonly TurnHistoryMessage[], message: string): string | null {
  if (!isSimpleQuestion(message)) return null;
  const key = questionKey(message);
  let found: string | null = null;
  for (let i = 0; i < history.length - 1; i += 1) {
    const current = history[i];
    const next = history[i + 1];
    if (current.role !== "user" || questionKey(current.content) !== key) continue;
    if (next.role !== "assistant" || !next.content.trim()) continue;
    if (next.toolNotes || (next.openProposals && next.openProposals.length > 0)) continue;
    found = next.content;
  }
  return found;
}
