/**
 * Contextual signals for ad targeting: what is ON SCREEN, never who is reading.
 *
 * An ad set can name contexts (`ad_context_categories`: flights, accommodation, study abroad, …).
 * HIMMIH promises advertisers and readers alike that targeting is contextual and privacy-first,
 * so a context is matched against the text of the surface around the slot — the posts next to a
 * Feed ad, a search query, the answer Panfilo just gave — and never against a profile.
 *
 * The classifier is keyword phrases in the four app languages, matched on whole words after
 * lowercasing and removing accents. It is deliberately precise rather than eager: ambiguous single
 * words are written as phrases ("visto de", not "visto", which in Portuguese is also "seen";
 * "tipo de cambio", not "cambio", which in Spanish is any change), because a false context shows an
 * advertiser's ad next to unrelated content and bills them for it.
 */

const COMBINING_MARKS = /[̀-ͯ]/g;

/** Lowercase, accents removed, anything not a letter or digit as one space, padded with spaces. */
export function normalizeContextText(value: string): string {
  return ` ${value
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/** Phrases per context, already normalized (no accents, single spaces). pt · en · es · fr. */
export const CONTEXT_PHRASES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  FLIGHTS: [
    'voo', 'voos', 'aviao', 'avioes', 'passagem aerea', 'passagens aereas', 'bilhete de aviao', 'bilhetes de aviao',
    'companhia aerea', 'companhias aereas', 'aeroporto', 'aeroportos',
    'flight', 'flights', 'airline', 'airlines', 'plane ticket', 'plane tickets', 'airfare', 'airport',
    'vuelo', 'vuelos', 'pasaje aereo', 'pasajes aereos', 'boleto de avion', 'aerolinea', 'aerolineas', 'aeropuerto',
    'billet d avion', 'billets d avion', 'compagnie aerienne', 'aeroport', 'vol direct', 'vols directs',
  ],
  ACCOMMODATION: [
    'alojamento', 'alojamentos', 'arrendar', 'arrendamento', 'arrendamentos', 'aluguel', 'aluguer', 'alugar casa',
    'alugar quarto', 'apartamento', 'apartamentos', 'quarto para alugar', 'casa para alugar', 'hostel', 'hosteis',
    'hotel', 'hoteis', 'residencia estudantil',
    'accommodation', 'housing', 'room to rent', 'rent a room', 'apartment', 'apartments', 'flat to rent', 'landlord',
    'alojamiento', 'alquiler', 'alquilar piso', 'piso compartido', 'habitacion en alquiler',
    'logement', 'logements', 'appartement', 'appartements', 'loyer', 'colocation', 'hebergement',
  ],
  TRAVEL_INSURANCE: [
    'seguro de viagem', 'seguro viagem', 'seguros de viagem', 'seguro de saude', 'seguro saude',
    'travel insurance', 'health insurance',
    'seguro de viaje', 'seguro medico',
    'assurance voyage', 'assurance sante',
  ],
  IMMIGRATION_SERVICES: [
    'visto de', 'vistos de', 'pedido de visto', 'visto para', 'visto gold', 'visto schengen', 'visto consular',
    'autorizacao de residencia', 'titulo de residencia', 'residencia permanente', 'imigracao', 'imigrante',
    'imigrantes', 'aima', 'sef', 'manifestacao de interesse', 'reagrupamento familiar', 'nacionalidade',
    'cidadania', 'passaporte',
    // Never bare "visa": in Portuguese it is also the verb "aims" ("o projeto visa apoiar").
    'golden visa', 'visa application', 'tourist visa', 'schengen visa', 'green card', 'residence permit',
    'immigration', 'immigrant', 'immigrants', 'citizenship', 'naturalization', 'naturalisation',
    'solicitud de visa', 'visa de residencia', 'permiso de residencia', 'inmigracion', 'inmigrante', 'inmigrantes',
    'ciudadania', 'nacionalidad',
    'demande de visa', 'visa long sejour', 'titre de sejour', 'carte de sejour', 'prefecture',
  ],
  INTERNATIONAL_EDUCATION: [
    'universidade', 'universidades', 'faculdade', 'licenciatura', 'mestrado', 'mestrados', 'doutoramento',
    'doutorado', 'pos graduacao', 'bolsa de estudo', 'bolsas de estudo', 'ensino superior',
    'university', 'universities', 'college', 'bachelor s degree', 'master s degree', 'masters degree', 'phd',
    'scholarship', 'scholarships', 'tuition',
    'universidad', 'maestria', 'beca', 'becas', 'doctorado',
    'universite', 'universites', 'bourse d etudes', 'doctorat', 'grande ecole',
  ],
  LANGUAGE_COURSES: [
    'curso de portugues', 'curso de ingles', 'curso de frances', 'curso de espanhol', 'curso de alemao',
    'curso de idiomas', 'cursos de idiomas', 'aulas de ingles', 'aulas de portugues', 'aprender ingles',
    'aprender portugues', 'aprender frances', 'aprender alemao', 'escola de linguas', 'escola de idiomas',
    'language course', 'language courses', 'language school', 'learn english', 'learn portuguese', 'learn french',
    // Not "DELE": in Portuguese "dele" is "his".
    'english classes', 'ielts', 'toefl', 'delf', 'dalf', 'celpe bras', 'caple',
    'clases de ingles', 'aprender espanol', 'escuela de idiomas',
    'cours de langue', 'cours de langues', 'cours de francais', 'cours d anglais', 'apprendre le francais',
    'apprendre l anglais', 'ecole de langues',
  ],
  TRAINING: [
    'formacao profissional', 'curso profissional', 'cursos profissionais', 'certificacao', 'certificado profissional',
    'workshop', 'workshops', 'bootcamp', 'capacitacao',
    'professional training', 'training course', 'certification', 'upskilling',
    'formacion profesional', 'capacitacion', 'certificacion',
    'formation professionnelle', 'formation continue', 'certification professionnelle',
  ],
  TOURISM: [
    'turismo', 'turista', 'turistas', 'ferias', 'passeio', 'passeios', 'pontos turisticos', 'roteiro turistico',
    'excursao', 'excursoes', 'praia', 'praias',
    'tourism', 'tourist', 'tourists', 'vacation', 'holiday', 'holidays', 'sightseeing', 'beach',
    'vacaciones', 'excursion', 'playa',
    'tourisme', 'touriste', 'vacances', 'plage',
  ],
  MONEY_TRANSFER: [
    'transferencia de dinheiro', 'transferencias de dinheiro', 'enviar dinheiro', 'envio de dinheiro', 'remessa',
    'remessas', 'taxa de cambio', 'casa de cambio', 'transferencia internacional',
    'money transfer', 'send money', 'remittance', 'remittances', 'exchange rate', 'wire transfer',
    'currency exchange', 'western union', 'moneygram', 'remitly',
    'enviar dinero', 'envio de dinero', 'remesa', 'remesas', 'tipo de cambio',
    'transfert d argent', 'envoyer de l argent', 'taux de change',
  ],
  TELECOMMUNICATIONS: [
    'cartao sim', 'cartoes sim', 'esim', 'tarifario', 'operadora', 'operadoras', 'internet movel', 'dados moveis',
    'roaming', 'telemovel', 'celular',
    'sim card', 'sim cards', 'mobile plan', 'phone plan', 'mobile data',
    'tarjeta sim', 'plan movil', 'datos moviles',
    'carte sim', 'forfait mobile', 'operateur',
  ],
  TRANSPORT: [
    'transporte', 'transportes', 'transporte publico', 'metro', 'autocarro', 'autocarros', 'onibus', 'comboio',
    'comboios', 'trem', 'trens', 'passe de transporte', 'passe navegante', 'carta de conducao',
    'carteira de motorista', 'uber', 'bolt', 'taxi',
    'public transport', 'bus', 'buses', 'trains', 'train station', 'train ticket', 'subway', 'driving licence',
    'driver s license', 'transportation',
    'autobus', 'tren', 'licencia de conducir', 'carnet de conducir',
    'transports en commun', 'permis de conduire',
  ],
  TRAVEL_PLANNING: [
    'planear viagem', 'planejar viagem', 'planeamento de viagem', 'planejamento de viagem', 'roteiro', 'roteiros',
    'itinerario', 'itinerarios', 'mala de viagem', 'malas de viagem', 'bagagem', 'bagagens',
    'checklist de viagem', 'documentos de viagem',
    'travel planning', 'plan a trip', 'itinerary', 'itineraries', 'packing list', 'luggage', 'baggage',
    'planificar viaje', 'equipaje',
    'planifier un voyage', 'itineraire', 'bagages', 'valise',
  ],
  STUDY_ABROAD: [
    'estudar no estrangeiro', 'estudar no exterior', 'estudar fora', 'intercambio', 'intercambios', 'erasmus',
    'visto de estudante', 'visto de estudo', 'estudante internacional', 'estudantes internacionais',
    'study abroad', 'studying abroad', 'exchange program', 'exchange student', 'student visa',
    'international student', 'international students',
    'estudiar en el extranjero', 'visa de estudiante', 'estudiante internacional',
    'etudier a l etranger', 'visa etudiant', 'etudiant international', 'etudiants internationaux',
  ],
  WORK_ABROAD: [
    'trabalhar no estrangeiro', 'trabalhar no exterior', 'trabalhar fora', 'emprego no estrangeiro',
    'emprego no exterior', 'visto de trabalho', 'oferta de emprego', 'ofertas de emprego', 'contrato de trabalho',
    'vaga de emprego', 'vagas de emprego',
    'work abroad', 'working abroad', 'job offer', 'job offers', 'work visa', 'work permit', 'jobs abroad',
    'trabajar en el extranjero', 'visa de trabajo', 'oferta de empleo', 'ofertas de empleo', 'permiso de trabajo',
    'travailler a l etranger', 'permis de travail', 'offre d emploi', 'offres d emploi',
  ],
  RELOCATION: [
    // Not bare "mudar para": it is also "switch to" ("mudar para o modo escuro").
    'mudar me para', 'mudei me para', 'mudar de pais', 'mudanca de pais', 'emigrar', 'emigracao', 'morar fora',
    'viver no estrangeiro', 'viver no exterior', 'expatriado', 'expatriados',
    'relocation', 'relocate', 'relocating', 'moving abroad', 'move abroad', 'moving to another country',
    'expat', 'expats',
    'mudarse a', 'mudarse al extranjero', 'vivir en el extranjero',
    'demenager', 's installer a', 'expatriation', 'expatrie', 'expatries',
  ],
});

/** Longest text classified per call; a slot's neighbours are a few posts, not a novel. */
const MAX_TEXT = 6000;

/**
 * The contexts `text` is about, in the order of CONTEXT_PHRASES. `allowed`, when given, limits the
 * answer to the categories the database currently lists as active.
 */
export function detectAdContexts(text: string, allowed?: ReadonlySet<string>): string[] {
  if (!text) return [];
  const haystack = normalizeContextText(text.slice(0, MAX_TEXT));
  if (haystack.trim() === '') return [];
  const found: string[] = [];
  for (const [code, phrases] of Object.entries(CONTEXT_PHRASES)) {
    if (allowed && !allowed.has(code)) continue;
    if (phrases.some((phrase) => haystack.includes(` ${phrase} `))) found.push(code);
  }
  return found;
}

/** Fields of a feed item (or its nested posts/events) that carry what the reader actually sees. */
const TEXT_FIELDS = ['title', 'content', 'description', 'caption', 'text', 'body', 'name', 'destination', 'location'];
const NESTED_LISTS = ['posts', 'events', 'requests', 'items', 'stops'];

function stripMarkup(value: string): string {
  // Classification only — nothing here is ever rendered, so dropping tags is enough.
  return value.replace(/<[^>]*>/g, ' ');
}

/**
 * The visible text of one feed item, whatever its type (post, journey, event group, …), bounded.
 * Unknown shapes simply contribute nothing.
 */
export function feedItemText(item: unknown, depth = 0): string {
  if (typeof item !== 'object' || item === null || depth > 2) return '';
  const record = item as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of TEXT_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value) parts.push(stripMarkup(value).slice(0, 1500));
  }
  for (const list of NESTED_LISTS) {
    const value = record[list];
    if (Array.isArray(value)) {
      for (const child of value.slice(0, 6)) parts.push(feedItemText(child, depth + 1));
    }
  }
  return parts.join(' ').slice(0, 3000);
}
