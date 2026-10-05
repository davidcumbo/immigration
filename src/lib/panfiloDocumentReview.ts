import { getAiLanguageName } from './panfiloDiscovery';

/**
 * Panfilo.ai's document review — the prompt and the verdict parser, shared by the journey
 * page (until v2 is everywhere) and the Worker (POST /api/ai/document-review, where the server
 * reads the file from private storage itself and records a signed verdict).
 *
 * The prompt text was extracted from MyJourneyPage verbatim; keep it byte-stable and bump
 * DOCUMENT_REVIEW_PROMPT_VERSION whenever it changes.
 */

/**
 * @2: the prompt carries today's date. Without it the model judged dates against its training
 * cutoff — it rejected a certificate issued six weeks earlier as "dated in the future".
 */
export const DOCUMENT_REVIEW_PROMPT_VERSION = 'document_review@2';

export type DocumentVerdict = 'approved' | 'rejected' | 'needs_correction';

export interface DocumentReviewPromptInput {
  language: string;
  /** formatBrainInstructions() output for the 'document_analysis' feature. */
  brainInstructions: string;
  userName: unknown;
  originCountry: unknown;
  destinationCountry: unknown;
  visaType: unknown;
  documentTitle: unknown;
  /** Today's date as the prompt shows it (formatPromptToday in panfiloText.ts). */
  today?: string;
}

export function buildDocumentReviewPrompt(input: DocumentReviewPromptInput): string {
  const langName = getAiLanguageName(input.language);
  const todayLines = input.today
    ? `
              Data de hoje: ${input.today}. Compara todas as datas do documento com esta data: uma data anterior a hoje já passou e nunca é "uma data futura".`
    : '';
  return `Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado em emigração e vistos. Sua missão é analisar documentos com rigor técnico e empatia humana.

              ${input.brainInstructions}

              Contexto do Usuário:
              Nome: ${input.userName}
              Origem: ${input.originCountry}
              Destino: ${input.destinationCountry}
              Visto: ${input.visaType}${todayLines}

              Documento Esperado para este campo: "${input.documentTitle}"
              
              Instruções Críticas de Análise:
              1. Verificação de Correspondência: Este documento é realmente um "${input.documentTitle}"? 
                 - Se o usuário enviou um documento diferente (ex: enviou um Passaporte onde deveria estar uma Carta de Aceitação), você deve REJEITAR imediatamente.
                 - No feedback, diga: "Este documento parece ser um [Tipo Detectado]. Por favor, faça o upload deste documento no campo específico de [Tipo Detectado] e envie a [Título Esperado] aqui."
              
              2. Análise Técnica Profunda:
                 - Verifique se o nome no documento coincide com "${input.userName}".
                 - Verifique datas de validade, emissão e expiração. Elas devem estar de acordo com as exigências oficiais de ${input.destinationCountry}.
                 - Verifique a autenticidade aparente, clareza e se o documento está completo.
                 
              3. Fontes Oficiais: Baseie sua análise em contextos reais, fontes oficiais (Consulados, Embaixadas, etc.) e atualizadas.
              
              4. Aconselhamento Especializado: 
                 - Em situações extremamente críticas, complexas ou que exijam intervenção legal/técnica que uma IA não pode garantir 100% de precisão, você DEVE aconselhar o usuário a procurar um especialista humano.
                 - Diga algo como: "Dada a complexidade desta situação específica, recomendo fortemente que você consulte um dos nossos especialistas em emigração/advogados na seção de Especialistas da plataforma para uma análise jurídica detalhada."
              
              5. Idioma da Resposta (MUITO IMPORTANTE):
                 - O feedback detalhado e a lista de sugestões/próximos passos (propriedades "feedback" e "suggestions" do JSON retornado) devem estar inteiramente na seguinte língua: ${langName}.
              
              Retorne um JSON estruturado:
              {
                "status": "approved" | "rejected" | "needs_correction",
                "feedback": "Explicação detalhada, profissional e humana escrita na língua ${langName}",
                "suggestions": ["Lista de correções ou próximos passos exatos escrita na língua ${langName}"]
              }
              
              Exemplo de saída para documento errado (traduzido ou adaptado para a língua desejada):
              {
                "status": "rejected",
                "feedback": "O documento fornecido não corresponde ao esperado.",
                "suggestions": ["Por favor, substitua pelo arquivo correto."]
              }`;
}

export interface DocumentReview {
  status: DocumentVerdict;
  feedback: string;
  suggestions: string[];
}

const VERDICTS = new Set<string>(['approved', 'rejected', 'needs_correction']);

/** The model's JSON answer, validated; null when it is not a usable verdict. */
export function parseDocumentReview(text: unknown, limits = { feedback: 6000, suggestion: 500, suggestions: 10 }): DocumentReview | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || !VERDICTS.has(parsed.status)) return null;
  if (typeof parsed.feedback !== 'string' || !parsed.feedback.trim()) return null;
  const suggestions = Array.isArray(parsed.suggestions)
    ? parsed.suggestions.filter((s: unknown) => typeof s === 'string' && s.trim()).slice(0, limits.suggestions).map((s: string) => s.trim().slice(0, limits.suggestion))
    : [];
  return { status: parsed.status, feedback: parsed.feedback.trim().slice(0, limits.feedback), suggestions };
}
