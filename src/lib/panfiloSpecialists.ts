/**
 * Additive Panfilo specialist packs (Phase 3 R0).
 *
 * Product façades stay trip_agent / business_agent (+ Worker discovery/interview).
 * Specialists only refine prompts/tool subsets when explicitly enabled. Default off
 * means bit-compatible routing with the pre-specialist tip.
 */

export const PANFILO_SPECIALISTS = [
  'migration',
  'travel',
  'solo_traveler',
  'group_travel',
  'safety',
  'document',
  'job',
  'integration',
] as const;

export type PanfiloSpecialistId = (typeof PANFILO_SPECIALISTS)[number];

/** Public product agents — never replaced by specialists. */
export type PanfiloProductAgent = 'trip_agent' | 'business_agent';

export type SpecialistResolution = {
  specialist: PanfiloSpecialistId | null;
  /** Always the product façade — specialists never become the public agent. */
  productAgent: PanfiloProductAgent;
  /** Why this specialist was chosen (telemetry / tests). */
  reason: 'disabled' | 'default' | 'keyword' | 'forced';
};

/** Tool names each specialist may prefer (subset of existing Worker / runtime tools). */
export const SPECIALIST_TOOL_FOCUS: Readonly<Record<PanfiloSpecialistId, readonly string[]>> = {
  migration: [
    'search_regulations',
    'search_immigration_sources',
    'compare_destinations',
    'get_relocation_plan',
    'create_relocation_plan',
    'get_document_checklist',
    'check_deadlines',
  ],
  travel: [
    'search_travel_options',
    'search_flights',
    'search_hotels',
    'search_accommodation',
    'compare_destinations',
  ],
  solo_traveler: [
    'get_user_profile',
    'get_relocation_plan',
    'search_groups',
    'search_accommodation',
    'search_travel_options',
  ],
  group_travel: [
    'get_user_profile',
    'search_groups',
    'search_accommodation',
    'search_travel_options',
    'create_or_update_task',
  ],
  safety: [
    'search_regulations',
    'escalate_to_human',
    'validate_document',
    'search_immigration_sources',
  ],
  document: [
    'extract_document',
    'validate_document',
    'request_document',
    'get_document_checklist',
  ],
  job: [
    'search_jobs',
    'get_open_job',
    'get_talent_profile',
    'suggest_cv_type',
    'list_cv_types',
    'save_talent_profile',
  ],
  integration: [
    'search_flights',
    'search_hotels',
    'create_booking_draft',
    'send_client_message',
    'create_invoice',
    'request_payment',
  ],
};

const KEYWORDS: ReadonlyArray<{ id: PanfiloSpecialistId; re: RegExp }> = [
  { id: 'job', re: /\b(cv|curr[ií]culo|curriculum|resume|emprego|vaga|job|poste|vacante|nafasi)\b/i },
  { id: 'document', re: /\b(documento|document|passaporte|passport|visto\s+scan|ocr|checklist)\b/i },
  { id: 'migration', re: /\b(visto|visa|emigr|imigr|AIMA|asilo|asylum|green\s*card|resid[eê]ncia)\b/i },
  { id: 'group_travel', re: /\b(fam[ií]lia|family|grupo|group|dependente|children|filhos|companheiro)\b/i },
  { id: 'solo_traveler', re: /\b(sozinho|alone|solo|eu\s+s[oó]|just\s+me|sozinha)\b/i },
  { id: 'travel', re: /\b(voo|flight|hotel|alojamento|aloj|viagem|travel|destino|bilhete)\b/i },
  { id: 'safety', re: /\b(seguro|safety|risco|risk|fraude|scam|perigo|danger|legalidade)\b/i },
  { id: 'integration', re: /\b(integrar|integration|api|stripe|whatsapp|booking|pagamento\s+externo)\b/i },
];

/**
 * Parse enable list from env-style CSV / "on" / "all".
 * Empty / missing / "off" → none enabled (production default).
 */
export function parseSpecialistFlags(raw: string | null | undefined): ReadonlySet<PanfiloSpecialistId> {
  if (raw == null) return new Set();
  const value = raw.trim().toLowerCase();
  if (!value || value === 'off' || value === '0' || value === 'false') return new Set();
  if (value === 'on' || value === 'all' || value === '*') return new Set(PANFILO_SPECIALISTS);
  const out = new Set<PanfiloSpecialistId>();
  for (const part of value.split(/[,\s]+/)) {
    const id = part.trim() as PanfiloSpecialistId;
    if ((PANFILO_SPECIALISTS as readonly string[]).includes(id)) out.add(id);
  }
  return out;
}

export function resolvePanfiloSpecialist(input: {
  message: string;
  productAgent?: PanfiloProductAgent;
  enabled: ReadonlySet<PanfiloSpecialistId>;
  /** Test / future UI hint — only applied when that specialist is enabled. */
  forced?: PanfiloSpecialistId | null;
}): SpecialistResolution {
  const productAgent = input.productAgent ?? 'trip_agent';
  if (input.enabled.size === 0) {
    return { specialist: null, productAgent, reason: 'disabled' };
  }
  if (input.forced && input.enabled.has(input.forced)) {
    return { specialist: input.forced, productAgent, reason: 'forced' };
  }
  const text = input.message.trim();
  if (!text) return { specialist: null, productAgent, reason: 'default' };
  for (const rule of KEYWORDS) {
    if (input.enabled.has(rule.id) && rule.re.test(text)) {
      return { specialist: rule.id, productAgent, reason: 'keyword' };
    }
  }
  return { specialist: null, productAgent, reason: 'default' };
}

/** Focus list when a specialist is active; otherwise null (= full existing catalogue). */
export function specialistToolFocus(specialist: PanfiloSpecialistId | null): readonly string[] | null {
  if (!specialist) return null;
  return SPECIALIST_TOOL_FOCUS[specialist];
}

/**
 * Append a short focus hint for the model. Identity function when no specialist is active
 * (R0 default) so prompts stay byte-identical to the pre-specialist tip.
 */
export function withSpecialistFocusPrompt(
  system: string,
  resolution: SpecialistResolution,
): string {
  if (!resolution.specialist) return system;
  const tools = SPECIALIST_TOOL_FOCUS[resolution.specialist].join(', ');
  return (
    `${system}\n\nSPECIALIST_FOCUS (${resolution.specialist}): prefer these existing tools when relevant: ${tools}. `
    + `Never invent APIs, prices or legal outcomes. Product agent remains ${resolution.productAgent}.`
  );
}
