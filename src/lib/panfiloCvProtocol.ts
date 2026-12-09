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
- No servidor, lê get_talent_profile e get_user_profile em silêncio. NUNCA digas ao membro que estás a carregar, ler ou abrir o perfil profissional, o perfil da conta, o «Perfil de Talento» ou o «Perfil de Usuário». NUNCA inventes um painel, lista ou estado com «Carregando…», «Fase atual», «Iniciando geração» ou passos internos — o membro já sabe que o perfil existe; vai direto à resolução.
- Resposta visível: pergunta só o que falta (objetivo trabalho/estudo/emigrar e destino se ainda não souberes) OU propõe já o modelo internacional e o estilo adequados (Europass, americano, canadiano, brasileiro, japonês, …) e o próximo passo concreto.
- Se a mensagem nomear uma vaga com caminho /jobs/… (UUID), chama get_open_job em silêncio, depois suggest_cv_type com a vaga; cruza requisitos com o perfil e pergunta só o que falta — sem narrar essas leituras.
- Um CV novo substitui no Perfil Profissional o que for diferente (save_talent_profile mode new_cv) — não acumules texto nem listas antigas.
- Não inventes contactos (telefone, e-mail, morada). Nunca digas nomes de ferramentas ao membro; confirma cada alteração no cartão.`;

/** Short line for the LangGraph trip agent system prompt (apps/ai). */
export const PANFILO_CV_PROTOCOL_TRIP_AGENT =
  'When the member asks (even briefly) to create or complete a CV / Professional Profile: silently use get_talent_profile and get_user_profile on the server — never tell them you are loading a talent or user profile, never invent a status panel with Loading/Carregando or internal phases; go straight to asking what is missing or proposing the international CV model. If they named /jobs/{uuid}, load that job silently then suggest the model; otherwise ask goal and destination if unknown; replace differing profile content (do not accumulate); never invent contacts; confirmation cards before writes.';

/**
 * Defence in depth: drop invented “loading profile” status panels the model sometimes
 * narrates before solving the CV ask. Tools already read profiles on the server; the
 * member must only see the useful next step.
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

export function stripCvLoadingNarration(text: string): string {
  if (!text) return text;
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push(line);
      continue;
    }
    if (CV_LOADING_LINE.test(trimmed)) continue;
    if (CV_LOADING_START.test(trimmed)) continue;
    if (CV_LOADING_STATUS.test(trimmed) && CV_LOADING_SUBJECT.test(trimmed)) continue;
    kept.push(line);
  }
  let out = kept.join('\n');
  for (const opener of CV_LOADING_OPENERS) {
    out = out.replace(opener, '\n');
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
