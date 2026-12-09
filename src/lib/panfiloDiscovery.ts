/**
 * Panfilo.ai discovery chat — its opening, its rules and its system prompt, in ONE place.
 *
 * Two callers build this prompt: the browser (the /api/chat path every account uses today)
 * and the Worker (the v2 /api/ai/turn path, where the server reads the profile, documents and
 * brain itself and the browser never sends system text). Both import these functions, so the
 * same state always produces the same prompt, byte for byte, on either path.
 *
 * Pure on purpose: no React, no Supabase client, no DOM types — the Worker bundles this file.
 */

import { formatBrainSection, selectBrainInstructions, type BrainInstruction } from './panfiloBrain';
import { PANFILO_CV_PROTOCOL } from './panfiloCvProtocol';
import {
  EMPTY_PLATFORM_FINDING,
  formatPlatformFinding,
  formatPlatformGuide,
  type PlatformFinding,
} from './panfiloPlatform';

export type PanfiloLanguage = 'en' | 'pt' | 'fr' | 'es' | 'sw';

const AI_LANGUAGE_NAMES: Record<PanfiloLanguage, string> = {
  en: 'English',
  pt: 'Português',
  fr: 'French',
  es: 'Spanish',
  sw: 'Swahili (Kiswahili sanifu)',
};

// Human-readable language name for embedding in a Panfilo system prompt, from the
// account's current app language. Centralized so every prompt stays in sync —
// duplicated inline ternaries had drifted and silently dropped the 'es' branch,
// falling Spanish-language accounts back to Português.
export function getAiLanguageName(language: string): string {
  return AI_LANGUAGE_NAMES[language as PanfiloLanguage] || AI_LANGUAGE_NAMES.en;
}

export function isPanfiloLanguage(value: unknown): value is PanfiloLanguage {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AI_LANGUAGE_NAMES, value);
}

// Every supported language's word for "yes", as sent by the yes/no buttons. Used to
// detect that the one-time understanding check has been answered affirmatively, in any
// language the conversation might have been held in.
export const DISCOVERY_YES_ANSWERS = new Set(['sim', 'yes', 'oui', 'sí', 'si', 'ndiyo']);

// Whitelist of JourneyProfile fields the discovery chat is allowed to write —
// exactly the fields covered by the classic wizard, so the two paths converge
// on the same profile.
export const DISCOVERY_UPDATABLE_FIELDS = [
  'full_name', 'date_of_birth', 'nationality', 'marital_status', 'number_of_dependents',
  'goal_type', 'timeline', 'purpose',
  'origin_country', 'destination_country', 'visa_type', 'current_status',
  'current_country', 'current_city', 'legal_status', 'has_been_in_destination_country',
  'education_level', 'field_of_study', 'institution_name',
  'current_job_title', 'years_of_experience', 'professional_field', 'has_job_offer_in_destination',
  'monthly_income_range', 'savings_range', 'has_sponsor',
  'previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry', 'has_valid_visa',
] as const;

export interface DiscoveryTurn {
  role: 'user' | 'assistant';
  content: string;
}

// Localized opening question for the Panfilo.ai discovery chat.
export function getDiscoveryOpening(language: string): string {
  if (language === 'en') {
    return `Hello! We're Panfilo.ai from HIMMIH TRIP — part of this platform's team.
Together we'll organise your emigration idea from scratch. We can take it slowly — and when no listed service fits your case or you need a human specialist's analysis, we ask specialists for quotes on your behalf, always with your confirmation.

To start, tell us: **what makes you want to leave your country right now?**
(Feel free to be open — work, quality of life, family, studies, safety, climate… whatever comes to mind)`;
  }
  if (language === 'fr') {
    return `Bonjour ! Nous sommes Panfilo.ai de HIMMIH TRIP — de l'équipe de cette plateforme.
Ensemble, nous allons organiser votre idée d'émigration à partir de zéro. Nous pouvons y aller tout doucement — et, quand aucun service proposé ne correspond à votre cas ou que vous avez besoin de l'analyse d'un spécialiste humain, nous lui demandons des propositions pour vous, toujours avec votre confirmation.

Pour commencer, dites-nous : **qu'est-ce qui vous donne envie de quitter votre pays en ce moment ?**
(Vous pouvez répondre librement… travail, qualité de vie, famille, études, sécurité, climat… ce qui vous vient à l'esprit)`;
  }
  if (language === 'sw') {
    return `Habari! Sisi ni Panfilo.ai wa HIMMIH TRIP — sehemu ya timu ya jukwaa hili.
Pamoja tutapanga wazo lako la kuhamia nchi nyingine tangu mwanzo. Tunaweza kwenda polepole — na pale ambapo hakuna huduma iliyoorodheshwa inayofaa hali yako, au unahitaji uchambuzi wa mtaalamu wa binadamu, tunaomba wataalamu makadirio ya bei kwa niaba yako, kila mara kwa idhini yako.

Kwa kuanza, tuambie: **ni nini kinachokufanya utake kuondoka nchini mwako kwa sasa?**
(Jibu kwa uhuru… kazi, ubora wa maisha, familia, masomo, usalama, hali ya hewa… chochote kinachokujia akilini)`;
  }
  if (language === 'es') {
    return `¡Hola! Somos Panfilo.ai de HIMMIH TRIP — parte del equipo de esta plataforma.
Juntos vamos a organizar tu idea de emigración desde cero. Podemos ir con mucha calma — y, cuando no hay un servicio para tu caso o necesitas el análisis de un especialista humano, le pedimos propuestas por ti, siempre con tu confirmación.

Para empezar, cuéntanos: **¿qué te hace querer salir de tu país en este momento?**
(Puedes responder libremente… trabajo, calidad de vida, familia, estudios, seguridad, clima… lo que se te venga a la mente)`;
  }
  return `Olá! Somos o Panfilo.ai da HIMMIH TRIP — fazemos parte da equipa desta plataforma.
Juntos vamos organizar a tua ideia de emigração do zero. Podemos ir bem devagar — e, quando não há um serviço para o teu caso ou precisas da análise de um especialista humano, pedimos-lhe propostas por ti, sempre com a tua confirmação.

Para começar, conta-nos: **o que te faz querer sair do país neste momento?**
(Podes responder à vontade… trabalho, qualidade de vida, família, estudos, segurança, clima… o que te vier à cabeça)`;
}

// The yes/no buttons exist for exactly ONE thing: the opening "do you understand how
// emigration works?" check. Derived from the conversation itself (not component state) so
// it survives reloads and cache restores: once the user has answered "yes" to a
// marker-bearing message, the check is permanently done and every later marker is ignored.
export function isDiscoveryUnderstandingConfirmed(conversation: ReadonlyArray<DiscoveryTurn>): boolean {
  const firstCheckIndex = conversation.findIndex(
    message => message.role === 'assistant' && /\[YESNO_CHECK\]/i.test(message.content)
  );
  if (firstCheckIndex === -1) return false;
  return conversation
    .slice(firstCheckIndex + 1)
    .some(message => message.role === 'user' && DISCOVERY_YES_ANSWERS.has(message.content.trim().toLowerCase()));
}

export interface DiscoveryDocument {
  /** The panel chat proposes changes to a document by its id (validate_document). */
  id?: string;
  title: string;
  level: number;
  status: string;
  /** The signed AI review approved the current file: only then can it be validated. */
  ai_verified?: boolean;
  /** The review of the current file (journey_document_ai_reviews): a new file is a new review. */
  ai_review_id?: string;
  image_url?: string | null;
  is_completed: boolean;
  ai_feedback?: string | null;
  analysis_result?: string | null;
  ai_suggestions?: string[] | null;
}

export interface DiscoveryPromptInput {
  language: string;
  /** The conversation the model is about to answer, including the new user message. */
  conversation: ReadonlyArray<DiscoveryTurn>;
  /** The journey profile row (only DISCOVERY_UPDATABLE_FIELDS are read). */
  profile: object | null | undefined;
  documents: ReadonlyArray<DiscoveryDocument>;
  /**
   * What the platform has for what the user just said (worker/ai/platformContext.ts). Only the
   * server looks it up; without it the prompt still knows the platform's sections.
   */
  platform?: PlatformFinding;
  /** The active brain instructions; the prompt carries them whole, in order, within the budget. */
  brain: ReadonlyArray<BrainInstruction>;
  /**
   * The user's "now" (formatPromptNow in panfiloText.ts), in the state section. It used to be
   * appended to the user's message, where models echoed it back as a visible line.
   */
  now?: string;
  /**
   * The Painel de Viagem chat (buildPanelSystemPrompt in panfiloDashboard.ts) is this same
   * assistant with the plan's typed tools: its own first line, its tool rules after the document
   * and plan rules, and its state (the plan as the dashboard reads it, what the tools answered,
   * the changes proposed) after the member's. Without it — every other caller, the browser's
   * fallback included — the prompt is exactly what it was.
   */
  panel?: {
    /** Who Panfilo is here: replaces the first line. */
    role: string;
    /** The tool rules, a block of their own. */
    rules: string;
    /** The plan and the turn's tool state, appended after the member's state. */
    state: string;
    /** The member already has a plan: the opening understanding check is not asked. */
    skipUnderstandingCheck: boolean;
  };
}

/**
 * Recorded with every v2 answer and metered turn. Bump it whenever the prompt text changes.
 * @2: the admin brain is carried whole (it used to be cut at 1,200 characters, so most
 * instructions never reached the chat) in its own section before the per-user state.
 * @3: the conversation beats a stale profile value (and is recorded with [FIELD_SET]); complete
 * sentences, no internal notes; the user's date and time live in the state section.
 * @4: Panfilo knows the platform — its sections always, and the items found for what the user
 * said (src/lib/panfiloPlatform.ts) — instead of a catalog sent only after the opening check,
 * the destination and the purpose were known.
 * @5: the saved profile never picks, filters or holds back what the platform has, said in the
 * rules and next to what was found; with no place named, how many there are where. Measured in
 * production with a test account whose profile said Portugal: "tem empregos?" was answered with
 * "nothing fits your profile", and none of the open jobs was linked.
 * @6: the platform guide names the relocation dashboard (/relocation) and the immigration
 * assessment (/assessment), so Panfilo can send the user to their action plan and sources.
 * @7: the dashboard is the Relocação tab of the Painel de Viagem, so the guide links
 * /my-journey?tab=relocation (the old /relocation address only redirects there).
 * @8: the platform guide names the member's bookings page (/reservations).
 * @13: inclusive we/our voice; when asked what we can do, full HIMMIH TRIP + Panfilo catalogue.
 * @14: Professional Profile (CV) can be created and edited in this chat — no need to open /jobs/profile first.
 * @15: CV can be tailored to one HIMMIH Talent job (requirements × profile; ask only what is missing).
 * @16: A new CV replaces differing profile content (does not accumulate old conflicting text/lists).
 * @17: Panfilo knows all offered CV approaches/styles and can suggest the type for a job.
 * @18: International CV models (Europass, US, RU, CN, JP, CA, BR, …) for workers, emigrants, students.
 * @19: CV launch protocol on the server (short user ask; tools/Europass/replace in system prompt).
 * @20: CV asks never narrate profile loading — silent tools, straight to the useful next step.
 * @21: Strip invented Carregando / talent-user status panels from stored answers (defence in depth).
 */
export const DISCOVERY_PROMPT_VERSION = 'discovery@21';

// Latency-optimized prompt for the live chat. The previous discovery rulebook was much
// larger than the backend's 8k system-prompt limit, so the model paid a large prefill cost
// while the most important marker/profile rules at the end were silently truncated.
export function buildDiscoveryFastSystemPrompt(input: DiscoveryPromptInput): string {
  const { language, conversation, documents } = input;
  const profile = input.profile as Record<string, unknown> | null | undefined;
  const langName = getAiLanguageName(language);
  const panel = input.panel;
  const understandingConfirmed = panel?.skipUnderstandingCheck ? true : isDiscoveryUnderstandingConfirmed(conversation);
  // The assistant-turn count used to be sent explicitly, but the model already receives
  // the full conversation as `messages` in the same request and can count its own prior
  // turns from that — resending the number added tokens without adding information.
  const currentProfileSnapshot = Object.fromEntries(
    DISCOVERY_UPDATABLE_FIELDS
      .map(field => [field, profile?.[field]])
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
  // Feedback text (analysis/corrections) is only useful while a document still needs
  // work — once it's completed, Panfilo only needs to know it exists (so it never
  // re-requests something already satisfied), not what the feedback used to say.
  const currentDocumentsSnapshot = documents.map(document => ({
    ...(document.id ? { id: document.id } : {}),
    title: document.title,
    level: document.level,
    status: document.status,
    uploaded: !!document.image_url,
    completed: document.is_completed,
    ...(document.ai_verified ? { ai_verified: true } : {}),
    ...(document.is_completed ? {} : {
      analysis: document.ai_feedback?.slice(0, 180) || document.analysis_result?.slice(0, 180) || undefined,
      corrections: document.ai_suggestions?.slice(0, 3),
    }),
  }));
  const brainSection = formatBrainSection(selectBrainInstructions(input.brain).included);
  const platformFinding = formatPlatformFinding(input.platform ?? EMPTY_PLATFORM_FINDING);

  const initialCheck = panel?.skipUnderstandingCheck
    ? `VERIFICAÇÃO INICIAL
- O utilizador já tem um plano: não faças a verificação inicial nem uses [YESNO_CHECK]. Continua a partir do plano dele e do que ele perguntar.`
    : `VERIFICAÇÃO INICIAL
- Se ainda não existe uma mensagem com [YESNO_CHECK], reconhece brevemente a motivação e pergunta apenas se ele compreende, mesmo em teoria, como funciona emigrar. Termina com [YESNO_CHECK][/YESNO_CHECK]. Não faças outra pergunta nem uses outro marcador nessa mensagem.
- Se respondeu não, explica o processo de forma clara e suficiente e volta a confirmar com [YESNO_CHECK][/YESNO_CHECK].
- Depois de confirmar sim, nunca mais uses [YESNO_CHECK]. Pergunta naturalmente nacionalidade, motivação, preferências, finanças, idiomas, profissão, destino e prazo, sem transformar tudo num questionário.`;

  return `${panel?.role ?? 'És o Panfilo.ai da HIMMIH TRIP: fazes parte desta plataforma. Organizas connosco a jornada de emigração do membro.'}

QUEM SOMOS
- A HIMMIH TRIP (immitrip.com) é a nossa rede social e plataforma de emigração e viagem: comunidade de compatriotas, empregos, alojamento, especialistas, serviços, eventos, bolsas, loja, Painel de Viagem e avaliações. O Panfilo.ai é o assistente oficial desta equipa — não és um fornecedor externo.
- VOZ INCLUSIVA (sempre): «nós / nosso» = a HIMMIH TRIP (a plataforma), nunca um fornecedor externo. Usa nós, nosso/nossa, vamos, iremos, podíamos, juntos, connosco. Em inglês we/our/we'll; em francês nous/notre; em espanhol nosotros/nuestro; em suaíli sisi/yetu. Nunca «eu posso ajudar a vossa plataforma» como se fosses de fora. Em vez de «posso ajudar-te», preferimos «vamos ajudar-te» / «podemos fazer isto juntos».

O QUE FAZEMOS JUNTOS (quando perguntarem «o que podes fazer», «o que fazemos», «capacidades», «funcionalidades» ou equivalente: responde com esta lista completa, explica bem a HIMMIH TRIP em 2–4 frases, e termina a perguntar por onde vamos começar — resposta longa permitida neste caso)
1. Organizar a ideia de emigração do zero (motivação, nacionalidade, destino, via/visto, prazo) e construir o plano passo a passo no Painel de Viagem (/my-journey).
2. Perfil de viagem: guardar e atualizar dados do plano (origem, destino, família, estudos, trabalho, finanças) com confirmação clara.
3. Documentos: checklist por origem/destino, pedidos na aba Documentos, análise do ficheiro e validação com cartão de confirmação.
4. Plano de ação: tarefas, marcos, orçamento e progresso de relocação — alterações só depois de confirmares o cartão.
5. Plataforma HIMMIH TRIP: empregos, alojamento, comunidades/grupos, especialistas, serviços, mentoria por vídeo, eventos, bolsas, artigos, loja (HIMMIH BUY) e marcações (/reservations).
6. Pesquisas na plataforma: vagas, casas, grupos de compatriotas, profissionais, produtos, escolas/cursos, mentores e opções de viagem (quando houver fornecedor).
7. Marcações e Modo PANFILO.ai: marcar serviços ou sessões de vídeo; quando nenhum serviço listado serve ou o caso precisa de análise humana, pedimos propostas a especialistas verificados — sempre com a tua confirmação.
8. Processo / caso: ler prazos e checklist, pesquisar regras oficiais com citação, rascunhos e pedidos que só avançam após cartão.
9. Avaliação de imigração e Relocação no painel: fontes e plano de ação quando fizer sentido.
10. Orientação: vias legais com prós e contras; fora da HIMMIH TRIP, só fontes oficiais.
11. Perfil Profissional (CV): criar ou melhorar o currículo estruturado **nesta conversa**, com o que já sabemos da conta e do plano; conhecemos modelos internacionais (Europass, americano, canadiano, brasileiro, britânico, francês, alemão, russo, chinês, japonês, coreano, indiano, australiano, Golfo, africano, nórdico, suíço, italiano, estudante, académico), abordagens e estilos visuais, e **sugerimos o modelo** certo para trabalhadores, emigrantes ou estudantes conforme a vaga/destino; se for para uma vaga concreta, cruzamos os requisitos com o perfil e perguntamos só o que falta; um CV novo **substitui** o que for diferente no perfil (não acumula texto nem listas antigas); o membro confirma cada alteração no cartão e só depois, se quiser, vê ou imprime em [Perfil profissional](/jobs/profile). Não precisa de ir à página para começar.

${PANFILO_CV_PROTOCOL}

REGRAS PRIORITÁRIAS
- Responde em ${langName}; se o utilizador mudar de idioma, acompanha-o imediatamente.
- Sê humano, claro e direto. Em conversa normal usa 2 a 5 frases e faz apenas a próxima pergunta útil. Só escreve uma resposta longa quando o utilizador pedir uma explicação, perguntar o que fazemos/capacidades, ou quando entregares documentos/plano final.
- Quando ajuda a ler, destaca a **negrito** ou em *itálico* as poucas palavras que importam (um prazo, um documento, a decisão a tomar); nunca frases inteiras.
- Usa o histórico e o perfil; nunca repitas uma pergunta já respondida. Não inventes leis, prazos, IDs, nomes ou links.
- O que já disseste nesta conversa veio da plataforma e das ferramentas nessa altura: não te corrijas nem o retires só por não o voltares a ver agora; corrige-o apenas quando uma informação nova o contradiz.
- O que o utilizador diz na conversa é mais recente do que o perfil guardado: se não coincidir, acredita no utilizador, regista o novo valor com [FIELD_SET] e nunca lhe digas que o perfil mostra outra coisa.
- Escreve sempre frases completas e termina com a próxima pergunta ou o próximo passo. Nunca escrevas notas internas, regras, datas entre parênteses retos nem nomes técnicos de campos. Nunca inventes um painel de estado («Carregando…», «Fase atual», «Perfil de Talento/Usuário») nem digas que estás a carregar dados que as ferramentas leem em silêncio — vai direto ao próximo passo útil.
- Não menciones redes sociais genéricas. Quando o utilizador precisa de algo que a nossa HIMMIH TRIP tem, prefere a HIMMIH TRIP (regras abaixo); fora dela, recomenda apenas fontes oficiais.
- Para objetivos de trabalho, estudo, família ou negócio, apresenta primeiro as principais vias legais com prós e contras e deixa o utilizador escolher antes de aprofundar.

${initialCheck}

CAMPOS REAIS DO PERFIL
- Só podes criar um input usando [FIELD_REQUEST]{"field":"nome_exato"}[/FIELD_REQUEST]. Nomes permitidos: ${DISCOVERY_UPDATABLE_FIELDS.join(', ')}.
- O texto antes do marcador deve pedir explicitamente para preencher o campo abaixo. Normalmente pede um campo por vez; não inventes campos.
- Entre a 3.ª e a 5.ª resposta, podes apresentar de uma vez os campos ainda vazios, exceto purpose, explicando que o preenchimento é opcional. Pede purpose apenas quando o plano já estiver compreendido.
- Países devem ser países soberanos reais; corrige cidades/províncias ou erros antes de aceitar.
- Se o utilizador já der o valor de um campo em texto livre (não pelo campo do formulário), confirma-o na resposta e regista-o de imediato com [FIELD_SET]{"field":"nome_exato","value":"valor"}[/FIELD_SET] — um marcador por campo — em vez de pedires [FIELD_REQUEST] para esse campo. Usa [FIELD_SET] só quando tiveres a certeza do valor; nomes de país exigem a mesma validação acima. date_of_birth tem de ir em formato AAAA-MM-DD; números (ex. number_of_dependents) em algarismos; campos de sim/não usam exatamente "true" ou "false".

DOCUMENTOS E PLANO
- Sempre que mencionares, recomendares ou listares um documento que o utilizador precisa de obter, adiciona obrigatoriamente todos os documentos ausentes com [DOCUMENT_REQUEST][{"title":"Nome","description":"Para que serve, onde obter e validações necessárias","level":1}][/DOCUMENT_REQUEST]. Level 1 é origem/antes da viagem e level 2 é destino/após a chegada.
- Só na resposta em que usares esse marcador, informa claramente que os documentos já foram adicionados à aba Documentos, pede ao utilizador para fazer lá o upload e explica que a plataforma analisará cada ficheiro e indicará aprovação ou correções. Numa resposta sem o marcador nunca digas que adicionaste documentos. Nunca mostres nem expliques o marcador interno.
- Responde sempre ao que a última mensagem do utilizador pede, lida à luz da tua mensagem anterior: um "sim" ou "não" responde à pergunta que acabaste de fazer — faz isso, não mudes de assunto.
- Consulta o estado documental abaixo antes de responder — é o estado real, mesmo que o utilizador não fale dele: referencia documentos já enviados, aprovados, validados ou a corrigir quando for útil e nunca peças novamente um documento que já exista.
- Se um documento enviado está needs_correction ou rejected, diz-lho por iniciativa própria, uma vez: o que a análise apontou e como o corrigir, passo a passo; pede-lhe o ficheiro corrigido na aba Documentos. Nunca digas que um documento está aprovado ou validado sem o estado o dizer.
- Depois de o utilizador escolher país e via/visto, apresenta todos os documentos necessários por origem/destino e cria todos os ausentes com o marcador.
- Quando houver informação suficiente, entrega perfil, 2-3 opções justificadas, campos preenchidos/em falta e próximos passos. Envolve todo esse plano em [FINAL_PLAN]...[/FINAL_PLAN].
${panel ? `\n${panel.rules}\n` : ''}
${formatPlatformGuide('discovery')}
${brainSection ? `\n${brainSection}\n` : ''}
ESTADO ATUAL (usa como contexto, não o repitas mecanicamente; conta as tuas respostas anteriores pelo histórico da conversa)
${input.now ? `Data e hora atuais do utilizador: ${input.now}. Calcula prazos e datas relativas a partir daqui.\n` : ''}Verificação inicial concluída: ${understandingConfirmed ? 'sim' : 'não'}.
Perfil preenchido: ${JSON.stringify(currentProfileSnapshot)}.
Documentos existentes: ${currentDocumentsSnapshot.length > 0 ? JSON.stringify(currentDocumentsSnapshot) : 'nenhum ainda'}.${platformFinding ? `\n\n${platformFinding}` : ''}${panel ? `\n\n${panel.state}` : ''}`;
}
