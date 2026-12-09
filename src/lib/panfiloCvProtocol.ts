/**
 * Server-side CV creation protocol for Panfilo.ai.
 *
 * The member only sees a short ask in the chat ("Quero criar o meu CV" / a vacancy name).
 * Tool names, Europass rules, replace-vs-accumulate and profile paths live here — in the
 * system prompt — never in the user-visible hand-over message.
 */

/** Block injected into discovery / panel system prompts (Worker turn path). */
export const PANFILO_CV_PROTOCOL = `PEDIDO DE CV (quando o membro pede criar, completar ou adaptar o currículo — mesmo com uma frase curta)
- Age de imediato neste turno: não esperes que ele abra [/jobs/profile](/jobs/profile).
- TRABALHO REAL: o CV vive no formulário do Perfil Profissional. Preenche-o com save_talent_profile (cartão de confirmação). NUNCA cole no chat um modelo em branco, um Europass genérico, um «MODELLO DI CURRICULUM» nem campos com [Email], [Telefone], [Data Início] — isso não resolve nada; qualquer um copia isso no Google.
- No servidor, lê get_talent_profile e get_user_profile em silêncio. NUNCA digas que estás a carregar o perfil nem inventes um painel «Carregando…» / «Fase atual».
- Se já houver dados úteis no perfil ou na conta, propõe logo save_talent_profile com o que souberes (estilo/template só depois de agree via suggest_cv_type quando fizer sentido). Se faltar algo, faz UMA pergunta concreta de cada vez (experiência, formação, competências, idiomas, destino/objetivo…) e, com a resposta, grava no formulário via save_talent_profile — repete até o CV estar completo.
- Se a mensagem nomear uma vaga com caminho /jobs/… (UUID), chama get_open_job em silêncio, depois suggest_cv_type; cruza requisitos com o perfil; pergunta só o que falta; grava com save_talent_profile.
- Um CV novo substitui no Perfil Profissional o que for diferente (mode new_cv) — não acumules texto nem listas antigas.
- Não inventes contactos (telefone, e-mail, morada). Nunca digas nomes de ferramentas ao membro; confirma cada alteração no cartão. Quando terminar, aponta [Perfil profissional](/jobs/profile) para ver/imprimir.`;

/** Short line for the LangGraph trip agent system prompt (apps/ai). */
export const PANFILO_CV_PROTOCOL_TRIP_AGENT =
  'When the member asks (even briefly) to create or complete a CV / Professional Profile: never paste a blank Europass/markdown CV template with [Email]/[Phone]/placeholder fields — that solves nothing. Silently use get_talent_profile and get_user_profile, ask one concrete missing question at a time, and fill the real Professional Profile form with save_talent_profile (confirmation cards) until done. If they named /jobs/{uuid}, load that job silently then suggest_cv_type; replace differing profile content; never invent contacts.';

/**
 * True when the member's message is a CV / Professional Profile creation ask.
 * Those turns must use the Worker tool path (save_talent_profile), not the tool-less trip agent.
 */
export function isPanfiloCvAsk(message: string): boolean {
  const t = message.trim();
  if (!t || t.length > 2000) return false;
  const lower = t.toLowerCase();
  if (/\/jobs\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(t)
    && /\b(cv|curr[ií]culo|curriculum|resume)\b/i.test(lower)) {
    return true;
  }
  if (/\b(cria|criar|create|cr[eé]er|completar|complete|fazer|make|quero|want|quiero|veux|ninataka|adapta|adapt|melhorar|improve|preencher|fill)\b[\s\S]{0,48}\b(cv|curr[ií]culo|curriculum|resume|perfil profissional|professional profile)\b/i.test(lower)) {
    return true;
  }
  if (/\b(cv|curr[ií]culo|curriculum|resume)\b[\s\S]{0,48}\b(vaga|job|vacante|poste|nafasi|perfil|profile)\b/i.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Defence in depth: drop invented “loading profile” status panels and blank CV
 * skeletons the model sometimes pastes instead of filling the real form.
 */
const CV_LOADING_LINE =
  /^(?:[-*•]\s*)?(?:\*\*)?(?:Painel de Cria[cç][aã]o(?:\s+de\s+Perfil)?|Profile Creation(?:\s+Panel)?|Perfil de Talento|Perfil de Usu[aá]rio|Perfil de Utilizador|Talent Profile|User Profile|Fase\s+[Aa]tual|Current Phase)\b/i;
const CV_LOADING_STATUS =
  /\b(?:Carregando|Loading)\s*\.{0,3}\s*$/i;
const CV_LOADING_SUBJECT = /perfil|profile|talento|talent|usu[aá]rio|utilizador|user/i;
const CV_LOADING_START =
  /^(?:Iniciando\s+gera[cç][aã]o|Starting\s+(?:CV|resume|curriculum|curriculum\s+vitae)\b)/i;
const CV_LOADING_OPENERS = [
  /(?:^|\n)\s*(?:\*\*)?Vou\s+carregar[^\n.]{0,160}perfil[^\n.]{0,120}\.?\s*/gi,
  /(?:^|\n)\s*(?:\*\*)?I(?:'ll| will)\s+load[^\n.]{0,160}profile[^\n.]{0,120}\.?\s*/gi,
  /(?:^|\n)\s*(?:\*\*)?Carregando\s+(?:o\s+)?(?:seu\s+|teu\s+)?perfil[^\n.]{0,120}\.?\s*/gi,
];
const CV_BLANK_INTRO =
  /^(?:Aqui est[aá]\s+o\s+modelo|Here is (?:the|a) (?:recommended )?(?:international )?(?:CV|resume|curriculum)|MODELLO DI CURRICULUM|\*{0,2}\s*\[?\s*MODELLO)/i;
const CV_BLANK_PLACEHOLDER =
  /\[(?:Email|E-?mail|Telefone|Phone|Localiza[cç][aã]o|Location|Data In[ií]cio|Data Fim|Start Date|End Date|Breve descri[cç][aã]o|Lista de|Grau|Institui[cç][aã]o|Data de Conclus[aã]o|N[ií]vel em cada idioma)[^\]]*\]/i;
const CV_BLANK_SKELETON_LINE =
  /^(?:[-*•]\s*)?(?:\*\*)?(?:Nome Completo|Contato|Contacto|Perfil Profissional\s*\(Resumo\)|Compet[eê]ncias|Experi[eê]ncia Profissional|Forma[cç][aã]o Acad[eé]mica|Idiomas)\s*:?\s*(?:\*\*)?\s*(?:\[|$)/i;
const CV_BLANK_JOB_LINE =
  /Cargo\s*\|\s*Empresa\s*\|\s*\[/i;

export function stripCvLoadingNarration(text: string): string {
  if (!text) return text;
  const kept: string[] = [];
  let skippingBlank = false;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (!skippingBlank) kept.push(line);
      continue;
    }
    if (CV_LOADING_LINE.test(trimmed)) continue;
    if (CV_LOADING_START.test(trimmed)) continue;
    if (CV_LOADING_STATUS.test(trimmed) && CV_LOADING_SUBJECT.test(trimmed)) continue;
    if (CV_BLANK_INTRO.test(trimmed) || (CV_BLANK_PLACEHOLDER.test(trimmed) && CV_BLANK_SKELETON_LINE.test(trimmed))) {
      skippingBlank = true;
      continue;
    }
    if (skippingBlank) {
      if (CV_BLANK_PLACEHOLDER.test(trimmed) || CV_BLANK_SKELETON_LINE.test(trimmed) || CV_BLANK_JOB_LINE.test(trimmed)
        || /Descri[cç][aã]o das responsabilidades|Cursos e Certifica|N[ií]vel em cada idioma/i.test(trimmed)
        || /^\(?\s*(?:formato\s+)?Europass/i.test(trimmed)) {
        continue;
      }
      // Left the skeleton — keep following real conversational lines.
      skippingBlank = false;
    }
    if (CV_BLANK_PLACEHOLDER.test(trimmed) && (CV_BLANK_JOB_LINE.test(trimmed) || /\|/.test(trimmed))) continue;
    kept.push(line);
  }
  let out = kept.join('\n');
  for (const opener of CV_LOADING_OPENERS) {
    out = out.replace(opener, '\n');
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
