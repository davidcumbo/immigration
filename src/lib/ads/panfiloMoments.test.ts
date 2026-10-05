import { describe, expect, it } from 'vitest';
import { displayAssistantText } from '../panfiloText';
import { normalizeContextText } from './contexts';
import {
  contextMentions,
  DECISION_CONTEXT,
  PANFILO_TOPIC_PHRASES,
  presentsRoutes,
  PROVIDER_PHRASES,
  readPanfiloConversation,
  type PanfiloChat,
} from './panfiloMoments';
import { DISTRESS_QUIET_ANSWERS } from './panfiloSafety';

type Message = { id?: string; role: string; content: string };

const OPENING: Message = { id: 'opening', role: 'assistant', content: 'Olá! Sou o Panfilo. O que te faz querer emigrar?' };

/** A conversation: the opening, then question → answer pairs, ids numbered in order. */
function chat(...exchanges: [question: string, answer: string][]): Message[] {
  return [OPENING, ...exchanges.flatMap(([question, answer], i): Message[] => [
    { id: `q${i + 1}`, role: 'user', content: question },
    { id: `a${i + 1}`, role: 'assistant', content: answer },
  ])];
}

/** `count` ordinary exchanges, about nothing a partner does. */
const smallTalk = (count: number): [string, string][] =>
  Array.from({ length: count }, (_, i) => [`Pergunta ${i + 1}`, `Resposta simples número ${i + 1}, sem nada de especial.`]);

const read = (messages: Message[], chatName: PanfiloChat = 'discovery') =>
  readPanfiloConversation(messages, { chat: chatName, shown: (content) => displayAssistantText(content) });

const ROUTES = `Para trabalhar em Portugal tens três vias principais:

1. **Visto de procura de trabalho** — Prós: podes procurar no local. Contras: dura só 120 dias.
2. **Visto de trabalho subordinado** — Vantagens: residência imediata. Desvantagens: precisas de contrato.
3. **Cartão Azul UE** — Prós: salário alto. Contras: exige diploma superior.

Qual destas te interessa mais?`;

describe('readPanfiloConversation — answers and the tail', () => {
  it('counts every answer after the opening, markers or not', () => {
    const conversation = read(chat(
      ['Olá', 'Compreendes como funciona emigrar? [YESNO_CHECK][/YESNO_CHECK]'],
      ['Sim', 'Ótimo. Qual é o teu nome? [FIELD_REQUEST]{"field":"full_name"}[/FIELD_REQUEST]'],
      ['Ana', 'Obrigado, Ana.'],
    ));
    expect(conversation.answers.map((answer) => [answer.id, answer.ordinal])).toEqual([['a1', 1], ['a2', 2], ['a3', 3]]);
    expect(conversation.tail?.id).toBe('a3');
  });

  it('has a tail only when the last message is a completed answer', () => {
    const waiting = [...chat(['Olá', 'Olá!']), { id: 'q2', role: 'user', content: 'E agora?' }];
    expect(read(waiting).tail).toBeNull();
    expect(read([OPENING]).tail).toBeNull();
    expect(read([...chat(['Olá', 'Olá!']), { role: 'assistant', content: 'Sem id ainda' }]).tail).toBeNull();
  });

  it('keys an answer by its place and words: stable when ids are re-minted, new in a new conversation', () => {
    const first = read(chat(['Olá', 'Olá!'], ['Voos?', 'Os voos custam 600 euros.']));
    const reloaded = read(chat(['Olá', 'Olá!'], ['Voos?', 'Os voos custam 600 euros.']).map((message, i) => ({ ...message, id: `fresh-${i}` })));
    const restarted = read(chat(['Olá', 'Bem-vindo de volta!'], ['Voos?', 'Os voos custam 700 euros.']));
    expect(reloaded.answers.map((answer) => answer.key)).toEqual(first.answers.map((answer) => answer.key));
    expect(restarted.answers.map((answer) => answer.key)).not.toContain(first.answers[1].key);
  });
});

describe('readPanfiloConversation — moments', () => {
  it('is a topic when the reader asks about something a partner does', () => {
    const tail = read(chat(['Quanto custa um voo para Lisboa?', 'Depende da época: entre 600 e 900 euros.'])).tail;
    expect(tail?.moment).toBe('topic');
    expect(tail?.contexts).toEqual(['FLIGHTS']);
  });

  it('is a topic when the answer keeps coming back to it, not when it mentions it in passing', () => {
    const passing = read(chat(['E quando chegar?', 'Do aeroporto, segue para o centro e trata do registo.'])).tail;
    expect(passing?.moment).toBeNull();
    const about = read(chat(['E quando chegar?', 'Procura alojamento temporário primeiro: um quarto ou um apartamento partilhado. O alojamento perto do metro é mais caro.'])).tail;
    expect(about?.moment).toBe('topic');
    // "metro" once is in passing; accommodation three times is the subject.
    expect(about?.contexts).toEqual(['ACCOMMODATION']);
  });

  it('never makes immigration words a topic — in this chat that is every answer', () => {
    const tail = read(chat(['Que documentos preciso para a autorização de residência?', 'Precisas do passaporte, do visto de residência e da autorização de residência.'])).tail;
    expect(tail?.moment).toBeNull();
    expect(tail?.contexts).toEqual([]);
  });

  it('brings immigration services in when the reader asks for a professional', () => {
    for (const question of [
      'Conhece algum advogado de imigração em Lisboa?',
      'Where can I get a certified translation of my diploma?',
      '¿Dónde puedo apostillar mi título?',
      'Il me faut un traducteur assermenté ?',
    ]) {
      const tail = read(chat([question, 'Há várias opções; posso explicar o que procurar.'])).tail;
      expect(tail?.moment).toBe('topic');
      expect(tail?.contexts).toEqual([DECISION_CONTEXT]);
    }
  });

  it('is routes when Panfilo weighs the options with their pros and cons', () => {
    const tail = read(chat(['Quero trabalhar em Portugal.', ROUTES])).tail;
    expect(tail?.moment).toBe('routes');
    expect(tail?.contexts.slice(-1)).toEqual([DECISION_CONTEXT]);
  });

  it('is documents when Panfilo adds them, with what the documents are about first', () => {
    const answer = 'Adicionei os documentos à aba Documentos. [DOCUMENT_REQUEST][{"title":"Seguro de viagem","description":"Cobertura mínima de 30 000 euros","level":1},{"title":"Passaporte válido","description":"Validade de 6 meses","level":1}][/DOCUMENT_REQUEST]';
    const tail = read(chat(['Que documentos preciso?', answer])).tail;
    expect(tail?.moment).toBe('documents');
    expect(tail?.contexts).toEqual(['TRAVEL_INSURANCE', DECISION_CONTEXT]);
  });

  it('is not documents when the block cannot be read — nothing was added', () => {
    const tail = read(chat(['Que documentos preciso?', 'Já adicionei. [DOCUMENT_REQUEST]{não é json[/DOCUMENT_REQUEST]'])).tail;
    expect(tail?.moment).toBeNull();
  });

  it('is plan when Panfilo delivers the final plan', () => {
    const tail = read(chat(['Pode resumir?', '[FINAL_PLAN]Destino: Portugal. Opções: procura de trabalho ou Cartão Azul. Próximos passos: reunir documentos.[/FINAL_PLAN]'])).tail;
    expect(tail?.moment).toBe('plan');
    expect(tail?.contexts).toEqual([DECISION_CONTEXT]);
  });

  it('reads documents and plans only in the discovery chat', () => {
    const tail = read(chat(['Pode resumir?', '[FINAL_PLAN]Destino: Portugal.[/FINAL_PLAN]']), 'prep').tail;
    expect(tail?.moment).toBeNull();
  });
});

describe('readPanfiloConversation — what holds a card back', () => {
  it('holds an answer that asks the reader for something', () => {
    expect(read(chat(['Voos?', 'Os voos custam 600 euros. De onde partes? [FIELD_REQUEST]{"field":"current_city"}[/FIELD_REQUEST]'])).tail?.hold).toBe('asks');
    expect(read(chat(['Voos?', 'Percebes como funciona? [YESNO_CHECK][/YESNO_CHECK]'])).tail?.hold).toBe('asks');
    expect(read(chat(['Voos para a entrevista?', 'Mostre-me a reserva do voo. [REQUEST_DOCUMENT]']), 'prep').tail?.hold).toBe('asks');
  });

  it('holds the answer straight after personal data — recorded, typed in a form, or written freely', () => {
    const recorded = read(chat(['Sou a Ana e quero voos baratos.', 'Prazer, Ana! Os voos custam 600 euros. [FIELD_SET]{"field":"full_name","value":"Ana"}[/FIELD_SET]'])).tail;
    expect(recorded?.hold).toBe('personal');

    const form = read([
      OPENING,
      { id: 'q1', role: 'user', content: 'Voos?' },
      { id: 'a1', role: 'assistant', content: 'Antes, qual é a tua data de nascimento? [FIELD_REQUEST]{"field":"date_of_birth"}[/FIELD_REQUEST]' },
      { id: 'q2', role: 'user', content: 'Data de nascimento: 1990-05-01' },
      { id: 'a2', role: 'assistant', content: 'Obrigado. Os voos custam 600 euros.' },
    ]).tail;
    expect(form?.hold).toBe('personal');

    expect(read(chat(['Tenho 34 anos e procuro voos baratos.', 'Os voos custam 600 euros.'])).tail?.hold).toBe('personal');
  });

  it('never holds for the plan itself: destination, profession, studies', () => {
    const tail = read(chat(['Quero ir para Portugal e preciso de voo.', 'Ótimo! Os voos custam 600 euros. [FIELD_SET]{"field":"destination_country","value":"Portugal"}[/FIELD_SET]'])).tail;
    expect(tail?.hold).toBeNull();
    expect(tail?.moment).toBe('topic');
  });

  it('holds only the answer that names a sensitive situation, when it is Panfilo who names it', () => {
    const conversation = read(chat(['Que opções tenho?', 'Podes ir com visto de trabalho, de estudo, ou em último caso fazer um pedido de asilo.']));
    expect(conversation.tail?.hold).toBe('sensitive');
    expect(conversation.sensitive).toBe(false);
  });

  it('closes the whole conversation once the reader brings a sensitive situation up', () => {
    const conversation = read(chat(
      ['O meu visto foi recusado no ano passado.', 'Lamento. Podemos ver como voltar a pedir.'],
      ...smallTalk(12),
      ['Quanto custa um voo para Lisboa?', 'Entre 600 e 900 euros.'],
    ));
    expect(conversation.sensitive).toBe(true);
    expect(conversation.tail?.moment).toBe('topic');
  });

  it('closes the conversation when Panfilo records a sensitive situation', () => {
    const conversation = read(chat(['Sim, uma vez.', 'Obrigado por partilhares. [FIELD_SET]{"field":"previous_deportation","value":"true"}[/FIELD_SET]']));
    expect(conversation.sensitive).toBe(true);
    const no = read(chat(['Nunca fui recusado.', 'Ótimo. [FIELD_SET]{"field":"previous_visa_refusal","value":"false"}[/FIELD_SET]']));
    expect(no.sensitive).toBe(false);
  });

  it('keeps the next answers quiet after distress, then lets them be', () => {
    const quiet = (after: number) => read(chat(
      ['Estou desesperado, tenho medo de não conseguir.', 'Compreendo. Vamos com calma.'],
      ...smallTalk(after - 1),
      ['Quanto custa um voo para Lisboa?', 'Entre 600 e 900 euros.'],
    )).tail;
    expect(quiet(DISTRESS_QUIET_ANSWERS - 1)?.hold).toBe('distress');
    expect(quiet(DISTRESS_QUIET_ANSWERS)?.hold).toBeNull();
  });
});

describe('the topics the shared classifier leaves out', () => {
  it('reads layovers and bank accounts — as phrases, never "escala" alone', () => {
    expect(read(chat(['Tenho escala em Paris, preciso de visto?', 'Para uma escala curta não precisas.'])).tail?.contexts).toContain('FLIGHTS');
    expect(read(chat(['I have a layover in Frankfurt.', 'Short layovers stay airside.'])).tail?.contexts).toContain('FLIGHTS');
    expect(read(chat(['Qual é a escala salarial de um enfermeiro?', 'Depende do hospital e da experiência.'])).tail?.moment).toBeNull();
    expect(read(chat(['Como abro uma conta bancária em Portugal?', 'Precisas do passaporte e do NIF.'])).tail?.contexts).toEqual(['MONEY_TRANSFER']);
  });

  it('writes every phrase already normalized, so none can silently never match', () => {
    for (const phrase of [...Object.values(PANFILO_TOPIC_PHRASES).flat(), ...PROVIDER_PHRASES]) {
      expect(normalizeContextText(phrase).trim()).toBe(phrase);
    }
  });
});

describe('contextMentions and presentsRoutes', () => {
  it('counts the places a context is mentioned, not the phrases that match there', () => {
    expect(contextMentions('O transporte público é bom e o transporte privado também.').get('TRANSPORT')).toBe(2);
    expect(contextMentions('').size).toBe(0);
  });

  it('needs a list and both sides of the scale', () => {
    expect(presentsRoutes(ROUTES)).toBe(true);
    expect(presentsRoutes('Prós: barato. Contras: longe.')).toBe(false);
    expect(presentsRoutes('1. Lisboa\n2. Porto\n3. Faro')).toBe(false);
    expect(presentsRoutes('- Lisboa tem vantagens\n- Porto também tem vantagens')).toBe(false);
  });
});
