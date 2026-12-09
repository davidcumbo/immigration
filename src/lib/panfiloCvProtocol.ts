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
