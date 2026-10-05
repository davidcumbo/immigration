/**
 * Panfilo.ai's "brain" — the knowledge and memory the admin curates in Admin > Panfilo.ai
 * Intelligence (journey_ai_instructions) — and how much of it every Panfilo prompt carries.
 *
 * One implementation for the three places that must agree: the Worker (v2 prompts), the
 * journey page (legacy prompts) and the admin screen, which shows exactly what the assistant
 * reads. The rules:
 *   - deterministic order: the order the admin created the instructions in;
 *   - whole instructions only: an instruction is in or out, never cut in the middle;
 *   - a budget, and nothing silent about it: whatever does not fit is reported (to the admin
 *     screen and the Worker log), never dropped quietly.
 *
 * Pure: no React, no Supabase client, no DOM types — the Worker bundles this file.
 */

export interface BrainInstruction {
  id?: string;
  title: string;
  category: string;
  content: string;
  created_at?: string | null;
}

/** Characters of instructions one prompt carries (~6k tokens). The brain held 13,450 in October 2026. */
export const BRAIN_MAX_CHARS = 24_000;

/** Every feature that embeds the brain, as recorded in journey_ai_instruction_usage. */
export const BRAIN_FEATURES = [
  'discovery_chat',
  'interview_chat',
  'document_analysis',
  'document_generation',
  'interview_prep',
  'situation_analysis',
  'auto_list_documents',
] as const;
export type BrainFeature = typeof BRAIN_FEATURES[number];

/** What one instruction costs inside a prompt: its heading line plus its text. */
export function brainInstructionChars(instruction: Pick<BrainInstruction, 'title' | 'category' | 'content'>): number {
  return instruction.category.length + instruction.title.length + instruction.content.length + 8;
}

/**
 * A created_at as milliseconds; missing or unreadable dates sort last. Postgres sends
 * microseconds ("…:55.466467+00:00", or "… 14:14:55.466467+00" as text), which not every
 * JavaScript engine parses, so it is brought to strict ISO first — the Worker and every
 * browser must agree.
 */
function createdAtMs(value: string | null | undefined): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const iso = value.trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/(T[\d:.]+[+-]\d{2})$/, '$1:00');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/** Oldest first; ties (or missing dates) by id, compared by code unit so no locale changes it. */
export function orderBrainInstructions<T extends BrainInstruction>(instructions: ReadonlyArray<T>): T[] {
  return instructions
    .map((instruction) => ({ instruction, at: createdAtMs(instruction.created_at), id: String(instruction.id ?? '') }))
    .sort((a, b) => (a.at !== b.at ? (a.at < b.at ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ instruction }) => instruction);
}

export interface BrainSelection<T extends BrainInstruction> {
  /** What the prompt carries, in reading order. */
  included: T[];
  /** Active instructions that did not fit the budget — shown to the admin, logged by the Worker. */
  omitted: T[];
  usedChars: number;
  totalChars: number;
}

/** In reading order, every instruction that fits the remaining budget; the rest is reported. */
export function selectBrainInstructions<T extends BrainInstruction>(
  instructions: ReadonlyArray<T>,
  budget: number = BRAIN_MAX_CHARS,
): BrainSelection<T> {
  const included: T[] = [];
  const omitted: T[] = [];
  let usedChars = 0;
  let totalChars = 0;
  for (const instruction of orderBrainInstructions(instructions)) {
    const chars = brainInstructionChars(instruction);
    totalChars += chars;
    if (usedChars + chars <= budget) {
      included.push(instruction);
      usedChars += chars;
    } else {
      omitted.push(instruction);
    }
  }
  return { included, omitted, usedChars, totalChars };
}

/**
 * The brain as the v2 prompts carry it: a section of its own, after the assistant's rules and
 * before anything that changes per user, so it stays in the provider's prompt-prefix cache.
 * `note` adds an assistant-specific line (e.g. "stay in character").
 */
export function formatBrainSection(instructions: ReadonlyArray<BrainInstruction>, note?: string): string {
  if (instructions.length === 0) return '';
  const body = instructions
    .map((inst) => `[${inst.category.toUpperCase()}: ${inst.title.trim()}]\n${inst.content.trim()}`)
    .join('\n\n');
  return `INSTRUÇÕES DO ADMINISTRADOR (Panfilo.ai Brain) — obrigatórias. Se alguma entrar em conflito com as regras da plataforma do início, prevalecem as regras da plataforma.${note ? `\n${note}` : ''}\n\n${body}`;
}

// The admin-curated "brain" (journey_ai_instructions), in the format the journey page's other
// generations (document review, plans, interview guide…) have always embedded.
export function formatBrainInstructions(instructions: ReadonlyArray<BrainInstruction>): string {
  if (!instructions || instructions.length === 0) return "";
  return `
    --- INSTRUÇÕES ADICIONAIS DO CÉREBRO (PANFILO.AI BRAIN) ---
    Você deve obrigatoriamente respeitar as diretrizes e atualizações abaixo definidas pelo administrador:

    ${instructions.map(inst => `[${inst.category.toUpperCase()}: ${inst.title}]
    ${inst.content}`).join('\n\n')}
    ---------------------------------------------------------
    `;
}
