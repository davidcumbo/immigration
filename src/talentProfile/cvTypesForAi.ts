/**
 * CV types Panfilo.ai can create and suggest:
 *  - content approaches (how the CV is written)
 *  - international models / conventions (Europass, US, Canadian, Brazilian, Russian,
 *    Chinese, Japanese, …) for workers, emigrants and students
 *  - offered visual styles on HIMMIH Talent (mapped closest to each model)
 *
 * Framework-free so the Worker and tests can import it without the app shell.
 */
import { OFFERED_STYLES, type Layout, type Region } from './styles';

export const CV_APPROACHES = [
  {
    id: 'chronological',
    name_en: 'Chronological',
    name_pt: 'Cronológico',
    summary_en: 'Experience newest-first; best when the career path matches the job.',
    summary_pt: 'Experiência da mais recente; ideal quando o percurso encaixa na vaga.',
    when_en: 'Stable career in the same field; most corporate and healthcare roles.',
    when_pt: 'Carreira estável na mesma área; maioria das vagas empresariais e de saúde.',
  },
  {
    id: 'functional',
    name_en: 'Functional (skills-first)',
    name_pt: 'Funcional (competências primeiro)',
    summary_en: 'Leads with skills and achievements; light on dates/employers.',
    summary_pt: 'Começa por competências e resultados; datas/empregadores em segundo plano.',
    when_en: 'Career change, gaps, first job abroad, or skills matter more than titles.',
    when_pt: 'Mudança de área, lacunas, primeiro emprego no estrangeiro, ou as competências pesam mais que os cargos.',
  },
  {
    id: 'combination',
    name_en: 'Combination',
    name_pt: 'Misto',
    summary_en: 'Skills summary on top, then a clear chronological experience list.',
    summary_pt: 'Resumo de competências no topo e depois a experiência em ordem cronológica.',
    when_en: 'Experienced candidates with strong skills and a relevant history.',
    when_pt: 'Candidatos experientes com boas competências e historial relevante.',
  },
  {
    id: 'academic',
    name_en: 'Academic / research',
    name_pt: 'Académico / investigação',
    summary_en: 'Education, publications, teaching and research first.',
    summary_pt: 'Formação, publicações, ensino e investigação em primeiro lugar.',
    when_en: 'University, research, teaching, PhD, scholarships.',
    when_pt: 'Universidade, investigação, ensino, doutoramento, bolsas.',
  },
  {
    id: 'executive',
    name_en: 'Executive brief',
    name_pt: 'Executivo',
    summary_en: 'Short leadership profile: impact, scope, board-ready tone.',
    summary_pt: 'Perfil de liderança curto: impacto, âmbito, tom para direção.',
    when_en: 'Director, manager, founder, C-level, senior leadership.',
    when_pt: 'Direção, gestão, fundador, cargos de topo, liderança sénior.',
  },
] as const;

export type CvApproachId = typeof CV_APPROACHES[number]['id'];

/**
 * International CV / résumé conventions Panfilo knows how to write for.
 * Visual layout is always a HIMMIH Talent template_id (closest match); the model
 * drives content order, what to include/omit, length and tone.
 */
export const CV_INTERNATIONAL_MODELS = [
  {
    id: 'europass',
    name_en: 'Europass',
    name_pt: 'Europass',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['EU', 'EEA', 'UK_mobility'],
    country_codes: ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'],
    default_approach: 'combination' as CvApproachId,
    template_ids: ['eu_classic', 'eu_swiss', 'classic_sidebar'],
    photo: 'optional',
    length_en: '2 pages typical; structured sections like Europass CV.',
    length_pt: '2 páginas típicas; secções estruturadas ao estilo Europass.',
    conventions_en: 'Clear personal details, work experience with dates, education, language levels (CEFR), digital skills, optional photo. Good for EU mobility, Erasmus and formal applications.',
    conventions_pt: 'Dados pessoais claros, experiência com datas, formação, níveis de língua (QECR), competências digitais, foto opcional. Bom para mobilidade UE, Erasmus e candidaturas formais.',
    for_students_en: 'Highlight education, mobility, languages and traineeships first.',
    for_students_pt: 'Destacar formação, mobilidade, línguas e estágios primeiro.',
  },
  {
    id: 'american',
    name_en: 'American résumé',
    name_pt: 'Currículo americano (résumé)',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['US'],
    country_codes: ['US'],
    default_approach: 'combination' as CvApproachId,
    template_ids: ['us_modern', 'classic_sidebar'],
    photo: 'no',
    length_en: '1 page preferred (2 only if senior).',
    length_pt: '1 página de preferência (2 só se sénior).',
    conventions_en: 'No photo, no age/marital status/nationality. Achievement bullets with metrics. Skills + experience. Cover letter separate. Never Europass layout for US employers.',
    conventions_pt: 'Sem foto, idade, estado civil ou nacionalidade. Bullet points com resultados e métricas. Competências + experiência. Carta à parte. Nunca layout Europass para empregadores nos EUA.',
    for_students_en: 'Education near the top; internships and projects; GPA only if strong.',
    for_students_pt: 'Formação perto do topo; estágios e projetos; média só se for forte.',
  },
  {
    id: 'canadian',
    name_en: 'Canadian résumé',
    name_pt: 'Currículo canadiano',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['CA'],
    country_codes: ['CA'],
    default_approach: 'combination' as CvApproachId,
    template_ids: ['ca_classic', 'eu_classic'],
    photo: 'no',
    length_en: '1–2 pages; bilingual FR/EN when applying in Québec.',
    length_pt: '1–2 páginas; bilingue FR/EN no Québec.',
    conventions_en: 'No photo or personal demographics. Clear chronology, soft skills lightly, Canadian spelling. Express Entry / provincial programmes: emphasise credentials and language tests in summary when relevant.',
    conventions_pt: 'Sem foto nem dados demográficos pessoais. Cronologia clara, soft skills com leveza, ortografia canadiana. Express Entry / programas provinciais: destacar credenciais e testes de língua no resumo quando fizer sentido.',
    for_students_en: 'Co-op, research and volunteer roles matter; list study permit-friendly wording carefully.',
    for_students_pt: 'Co-op, investigação e voluntariado importam; cuidado com a redação ligada ao visto de estudo.',
  },
  {
    id: 'brazilian',
    name_en: 'Brazilian currículo',
    name_pt: 'Currículo brasileiro',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['BR'],
    country_codes: ['BR'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['us_modern', 'classic_sidebar', 'eu_classic'],
    photo: 'optional',
    length_en: '1–2 pages; objective line common.',
    length_pt: '1–2 páginas; objetivo profissional é comum.',
    conventions_en: 'Portuguese (BR). Often starts with objective. Photo optional. Include city/state. Formal tone for corporate; creative freer. CPF never required on CV sent abroad.',
    conventions_pt: 'Português do Brasil. Costuma começar pelo objetivo. Foto opcional. Incluir cidade/UF. Tom formal no corporativo. Nunca exigir CPF em CV enviado para o estrangeiro.',
    for_students_en: 'Lead with formação acadêmica, cursos e estágios.',
    for_students_pt: 'Começar pela formação académica, cursos e estágios.',
  },
  {
    id: 'british',
    name_en: 'British CV',
    name_pt: 'CV britânico',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['UK'],
    country_codes: ['GB', 'UK'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'eu_swiss', 'classic_sidebar'],
    photo: 'no',
    length_en: '2 pages standard.',
    length_pt: '2 páginas padrão.',
    conventions_en: 'No photo or DOB (equality). Personal statement, reverse chronology, UK English. Referees “available on request”.',
    conventions_pt: 'Sem foto nem data de nascimento. Declaração pessoal, cronologia inversa, inglês britânico. Referências “disponíveis a pedido”.',
    for_students_en: 'Education and placements first; UCAS-style clarity for graduates.',
    for_students_pt: 'Formação e placements primeiro; clareza estilo finalista/recém-graduado.',
  },
  {
    id: 'french',
    name_en: 'French CV',
    name_pt: 'CV francês',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['FR', 'BE_FR', 'CH_FR', 'LU'],
    country_codes: ['FR', 'BE', 'LU', 'MC'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'eu_swiss', 'classic_sidebar'],
    photo: 'common',
    length_en: '1 page preferred for juniors; 2 for seniors.',
    length_pt: '1 página para júniores; 2 para séniores.',
    conventions_en: 'Photo common. Age and nationality often listed. “Permis de conduire” and localisation. Formal French. Europass accepted for EU mobility but a classic French CV is often preferred locally.',
    conventions_pt: 'Foto frequente. Idade e nacionalidade muitas vezes indicadas. Carta de condução e localização. Francês formal. Europass ok para mobilidade UE, mas o CV francês clássico é muitas vezes preferido localmente.',
    for_students_en: 'Formation + stages + compétences linguistiques clearly labelled.',
    for_students_pt: 'Formation + stages + compétences linguistiques bem etiquetadas.',
  },
  {
    id: 'german',
    name_en: 'German Lebenslauf',
    name_pt: 'Lebenslauf alemão',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['DE', 'AT', 'CH_DE'],
    country_codes: ['DE', 'AT'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_swiss', 'eu_classic'],
    photo: 'common',
    length_en: '2 pages; tabular chronology valued.',
    length_pt: '2 páginas; cronologia tabular valorizada.',
    conventions_en: 'Photo still common. Precise dates (MM/YYYY). Sign and date historically; keep factual. Anschreiben separate. Swiss German market: even more precision (eu_swiss).',
    conventions_pt: 'Foto ainda comum. Datas precisas (MM/AAAA). Tom factual. Carta (Anschreiben) à parte. Mercado suíço-alemão: ainda mais precisão (estilo suíço).',
    for_students_en: 'Ausbildung / Studium / Praktika with exact periods.',
    for_students_pt: 'Ausbildung / Studium / Praktika com períodos exactos.',
  },
  {
    id: 'iberian',
    name_en: 'Iberian / Lusophone European CV',
    name_pt: 'CV ibérico / lusófono europeu',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['PT', 'ES'],
    country_codes: ['PT', 'ES', 'AD'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'classic_sidebar'],
    photo: 'optional',
    length_en: '1–2 pages; Europass widely understood.',
    length_pt: '1–2 páginas; Europass bem compreendido.',
    conventions_en: 'Portuguese or Spanish. Photo optional. Clear localisation and languages. For Portugal/Spain jobs Europass or classic EU layout both work; match language of the vacancy.',
    conventions_pt: 'Português ou espanhol. Foto opcional. Localização e línguas claras. Em PT/ES Europass ou layout UE clássico servem; seguir a língua da vaga.',
    for_students_en: 'Formação and estágios/prácticas first when experience is short.',
    for_students_pt: 'Formação e estágios/prácticas primeiro quando a experiência é curta.',
  },
  {
    id: 'russian',
    name_en: 'Russian резюме',
    name_pt: 'Currículo russo (резюме)',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['RU', 'BY', 'KZ', 'UA_RU'],
    country_codes: ['RU', 'BY', 'KZ'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'classic_sidebar', 'eu_swiss'],
    photo: 'common',
    length_en: '1–2 pages; detailed chronology.',
    length_pt: '1–2 páginas; cronologia detalhada.',
    conventions_en: 'Photo common. Birth date and city often expected locally. Reverse chronology, detailed duties. For jobs outside the CIS, drop DOB/photo and follow the destination model instead.',
    conventions_pt: 'Foto comum. Data de nascimento e cidade muitas vezes esperadas localmente. Cronologia inversa, funções detalhadas. Fora da CEI, omitir data de nascimento/foto e seguir o modelo do destino.',
    for_students_en: 'Education, olympiads, research and language certificates.',
    for_students_pt: 'Formação, olimpíadas, investigação e certificados de língua.',
  },
  {
    id: 'chinese',
    name_en: 'Chinese 简历',
    name_pt: 'Currículo chinês (简历)',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['CN', 'HK', 'TW', 'SG_CN'],
    country_codes: ['CN', 'HK', 'TW', 'MO'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'us_modern', 'classic_sidebar'],
    photo: 'common',
    length_en: '1–2 pages; education often first for graduates.',
    length_pt: '1–2 páginas; formação muitas vezes primeiro para finalistas.',
    conventions_en: 'Photo common for local CN applications. Education heavily weighted for early career. Self-evaluation section sometimes expected. For international / US-style roles in China, prefer American or combination without photo.',
    conventions_pt: 'Foto comum em candidaturas locais na China. Formação pesa muito no início de carreira. Secção de autoavaliação por vezes esperada. Em papéis internacionais/estilo US na China, preferir americano ou misto sem foto.',
    for_students_en: 'GPA, rankings, competitions, research and English/other language scores.',
    for_students_pt: 'Média, rankings, competições, investigação e notas de línguas.',
  },
  {
    id: 'japanese',
    name_en: 'Japanese 履歴書 (rirekisho)',
    name_pt: 'Currículo japonês (履歴書)',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['JP'],
    country_codes: ['JP'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_swiss', 'eu_classic', 'classic_sidebar'],
    photo: 'yes',
    length_en: 'Standard rirekisho + shokumu keirekisho for mid/senior.',
    length_pt: 'Rirekisho padrão + shokumu keirekisho para médio/sénior.',
    conventions_en: 'Photo required locally. Handwritten forms still exist; digital must stay neat and chronological (education then work). Furigana for name. For foreign firms in Japan, a Western résumé may be accepted — ask the employer.',
    conventions_pt: 'Foto exigida localmente. Formulários manuscritos ainda existem; digital deve ser limpo e cronológico (formação depois trabalho). Furigana no nome. Em empresas estrangeiras no Japão, um résumé ocidental pode servir — confirmar com o empregador.',
    for_students_en: 'School chronology, club activities, certifications (JLPT).',
    for_students_pt: 'Cronologia escolar, clubes, certificações (JLPT).',
  },
  {
    id: 'korean',
    name_en: 'Korean 이력서',
    name_pt: 'Currículo coreano (이력서)',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['KR'],
    country_codes: ['KR'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'us_modern'],
    photo: 'common',
    length_en: '1–2 pages; education and specs valued.',
    length_pt: '1–2 páginas; formação e especificações valorizadas.',
    conventions_en: 'Photo still common. Specs (TOEIC, certificates) listed clearly. Chaebol forms differ; for startups Western résumé OK.',
    conventions_pt: 'Foto ainda comum. Specs (TOEIC, certificados) bem listados. Formulários de chaebol diferem; em startups o résumé ocidental serve.',
    for_students_en: 'GPA, language scores, military service note when relevant.',
    for_students_pt: 'Média, notas de língua, serviço militar quando relevante.',
  },
  {
    id: 'indian',
    name_en: 'Indian CV / résumé',
    name_pt: 'Currículo indiano',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['IN'],
    country_codes: ['IN'],
    default_approach: 'combination' as CvApproachId,
    template_ids: ['us_modern', 'classic_sidebar', 'eu_classic'],
    photo: 'optional',
    length_en: '1–2 pages; projects and skills prominent for tech.',
    length_pt: '1–2 páginas; projetos e competências em destaque na tecnologia.',
    conventions_en: 'Photo optional. Tech roles: skills + projects first. Avoid caste/religion/marital status for international applications. For Gulf migration, see gulf model.',
    conventions_pt: 'Foto opcional. Em tech: competências + projetos primeiro. Evitar casta/religião/estado civil em candidaturas internacionais. Para o Golfo, ver modelo gulf.',
    for_students_en: 'Academic projects, hackathons, internships.',
    for_students_pt: 'Projetos académicos, hackathons, estágios.',
  },
  {
    id: 'australian',
    name_en: 'Australian / NZ CV',
    name_pt: 'CV australiano / neozelandês',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['AU', 'NZ'],
    country_codes: ['AU', 'NZ'],
    default_approach: 'combination' as CvApproachId,
    template_ids: ['us_modern', 'ca_classic', 'eu_classic'],
    photo: 'no',
    length_en: '2–4 pages acceptable; referees often named.',
    length_pt: '2–4 páginas aceitáveis; referências muitas vezes nomeadas.',
    conventions_en: 'No photo. Achievement focus. Referees with contacts common (unlike UK). Visa / residency status can be stated briefly for emigrants.',
    conventions_pt: 'Sem foto. Foco em resultados. Referências com contactos são comuns (ao contrário do Reino Unido). Estado de visto/residência pode ser indicado em breve para emigrantes.',
    for_students_en: 'Education, casual work and volunteering all count.',
    for_students_pt: 'Formação, trabalho casual e voluntariado contam.',
  },
  {
    id: 'gulf',
    name_en: 'Gulf / Middle East CV',
    name_pt: 'CV Golfo / Médio Oriente',
    audiences: ['worker', 'emigrant'] as const,
    regions: ['GCC', 'MENA'],
    country_codes: ['AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'JO', 'LB', 'EG'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['classic_sidebar', 'eu_classic', 'us_modern'],
    photo: 'common',
    length_en: '2–3 pages; nationality and visa status often requested.',
    length_pt: '2–3 páginas; nacionalidade e visto muitas vezes pedidos.',
    conventions_en: 'Photo common. Nationality, marital status, visa/iqama sometimes expected by local recruiters. For Western firms in the Gulf, prefer American/British without sensitive extras unless asked.',
    conventions_pt: 'Foto comum. Nacionalidade, estado civil, visto/iqama por vezes esperados por recrutadores locais. Em empresas ocidentais no Golfo, preferir americano/britânico sem extras sensíveis salvo pedido.',
    for_students_en: 'Less common; use combination + education focus.',
    for_students_pt: 'Menos comum; usar misto com foco na formação.',
  },
  {
    id: 'african',
    name_en: 'African professional CV',
    name_pt: 'CV profissional africano',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['AF'],
    country_codes: ['AO', 'CD', 'CG', 'CM', 'CI', 'SN', 'NG', 'GH', 'KE', 'TZ', 'ZA', 'MZ', 'CV', 'GW', 'ST'],
    default_approach: 'combination' as CvApproachId,
    template_ids: ['af_panfilo', 'af_lenvo', 'af_bekombe', 'eu_classic', 'classic_sidebar'],
    photo: 'optional',
    length_en: '1–2 pages; language of the vacancy (PT/FR/EN).',
    length_pt: '1–2 páginas; língua da vaga (PT/FR/EN).',
    conventions_en: 'Match colonial/business language of the employer. Photo optional. Emigrants: also prepare destination-country model (Europass, Canadian, etc.). African visual styles available on the platform when cultural identity helps.',
    conventions_pt: 'Seguir a língua colonial/empresarial do empregador. Foto opcional. Emigrantes: preparar também o modelo do país de destino (Europass, canadiano, etc.). Estilos visuais africanos na plataforma quando a identidade cultural ajuda.',
    for_students_en: 'Formation, langues and bénévolat/voluntariado.',
    for_students_pt: 'Formação, línguas e voluntariado.',
  },
  {
    id: 'nordic',
    name_en: 'Nordic CV',
    name_pt: 'CV nórdico',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['SE', 'NO', 'DK', 'FI', 'IS'],
    country_codes: ['SE', 'NO', 'DK', 'FI', 'IS'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_swiss', 'eu_classic', 'classic_sidebar'],
    photo: 'optional',
    length_en: '1–2 pages; egalitarian, factual tone.',
    length_pt: '1–2 páginas; tom igualitário e factual.',
    conventions_en: 'Little personal fluff. Photo optional (more common in FI). English often OK for internationals. Personal number never on CV.',
    conventions_pt: 'Pouco “enfeite” pessoal. Foto opcional (mais comum na Finlândia). Inglês muitas vezes ok para internacionais. Nunca colocar o número pessoal no CV.',
    for_students_en: 'Education + summer jobs + student union roles.',
    for_students_pt: 'Formação + trabalhos de verão + associações estudantis.',
  },
  {
    id: 'swiss',
    name_en: 'Swiss CV',
    name_pt: 'CV suíço',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['CH'],
    country_codes: ['CH', 'LI'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_swiss', 'eu_classic'],
    photo: 'common',
    length_en: '2 pages; extremely precise dates and skills.',
    length_pt: '2 páginas; datas e competências extremamente precisas.',
    conventions_en: 'Photo common. Language of the canton. Exact MM.YYYY gaps explained. Work permits matter for emigrants.',
    conventions_pt: 'Foto comum. Língua do cantão. Lacunas MM.AAAA explicadas. Autorização de trabalho importa para emigrantes.',
    for_students_en: 'Maturité / Bachelor with grades when strong; apprenticeships valued.',
    for_students_pt: 'Maturité / Bachelor com notas se forem fortes; aprendizagens valorizadas.',
  },
  {
    id: 'italian',
    name_en: 'Italian CV',
    name_pt: 'CV italiano',
    audiences: ['worker', 'emigrant', 'student'] as const,
    regions: ['IT'],
    country_codes: ['IT', 'SM', 'VA'],
    default_approach: 'chronological' as CvApproachId,
    template_ids: ['eu_classic', 'classic_sidebar'],
    photo: 'optional',
    length_en: '1–2 pages; Europass very common.',
    length_pt: '1–2 páginas; Europass muito comum.',
    conventions_en: 'Europass widely used. Privacy law: avoid excess personal data. Italian or English per vacancy.',
    conventions_pt: 'Europass muito usado. Privacidade: evitar dados pessoais em excesso. Italiano ou inglês conforme a vaga.',
    for_students_en: 'Laurea, tirocini, certificazioni linguistiche.',
    for_students_pt: 'Laurea, tirocini, certificazioni linguistiche.',
  },
  {
    id: 'student_international',
    name_en: 'International student CV',
    name_pt: 'CV de estudante internacional',
    audiences: ['student', 'emigrant'] as const,
    regions: ['GLOBAL'],
    country_codes: [],
    default_approach: 'functional' as CvApproachId,
    template_ids: ['eu_classic', 'us_modern', 'ca_classic', 'classic_sidebar'],
    photo: 'follow_destination',
    length_en: '1 page; education and projects first.',
    length_pt: '1 página; formação e projetos primeiro.',
    conventions_en: 'For scholarships, exchange, campus jobs and first visas. Lead with education, languages, mobility and relevant projects. Then overlay destination rules (US no photo, Europass CEFR, etc.).',
    conventions_pt: 'Para bolsas, intercâmbio, empregos no campus e primeiros vistos. Começar por formação, línguas, mobilidade e projetos. Depois aplicar as regras do destino (EUA sem foto, Europass QECR, etc.).',
    for_students_en: 'This is the default when the member is clearly a student.',
    for_students_pt: 'Predefinição quando o membro é claramente estudante.',
  },
  {
    id: 'academic_cv',
    name_en: 'Academic CV',
    name_pt: 'CV académico',
    audiences: ['student', 'worker'] as const,
    regions: ['GLOBAL'],
    country_codes: [],
    default_approach: 'academic' as CvApproachId,
    template_ids: ['eu_swiss', 'eu_classic', 'classic_sidebar'],
    photo: 'rare',
    length_en: 'Multi-page OK; publications and teaching listed.',
    length_pt: 'Várias páginas ok; publicações e ensino listados.',
    conventions_en: 'Education, publications, conferences, teaching, grants. Longer than industry résumé. Pair with destination photo/privacy norms.',
    conventions_pt: 'Formação, publicações, conferências, ensino, bolsas. Mais longo que o résumé industrial. Respeitar normas de foto/privacidade do destino.',
    for_students_en: 'PhD / Master track: research statement tone in summary.',
    for_students_pt: 'Percurso de mestrado/doutoramento: tom de research no resumo.',
  },
] as const;

export type CvInternationalModelId = typeof CV_INTERNATIONAL_MODELS[number]['id'];

const STYLE_META: Record<string, { name_en: string; name_pt: string; desc_en: string; desc_pt: string; fit_en: string; fit_pt: string }> = {
  af_panfilo: {
    name_en: 'Panfilo', name_pt: 'Panfilo',
    desc_en: 'Kente-weave frame and tribal triangle band.',
    desc_pt: 'Moldura tecida kente e faixa de triângulos tribais.',
    fit_en: 'African markets; stands out with cultural craft — avoid for ultra-formal banks unless the member wants it.',
    fit_pt: 'Mercados africanos; destaca o artesanato cultural — evite em bancos ultra-formais salvo se o membro quiser.',
  },
  af_bekombe: {
    name_en: 'Bekombe', name_pt: 'Bekombe',
    desc_en: 'Tribal triangles in the margins; executive layout.',
    desc_pt: 'Triângulos tribais nas margens; layout executivo.',
    fit_en: 'Leadership and formal roles with an African visual identity.',
    fit_pt: 'Liderança e cargos formais com identidade visual africana.',
  },
  af_cumbo: {
    name_en: 'Cumbo', name_pt: 'Cumbo',
    desc_en: 'Mud-cloth dots, crosses and circles; modern layout.',
    desc_pt: 'Pano de lama com pontos, cruzes e círculos; layout moderno.',
    fit_en: 'Tech, product and creative roles with African roots.',
    fit_pt: 'Tecnologia, produto e criativos com raízes africanas.',
  },
  af_lenvo: {
    name_en: 'Lenvo', name_pt: 'Lenvo',
    desc_en: 'Angolan sona (lusona) sand drawings; minimal layout.',
    desc_pt: 'Desenhos sona (lusona) de Angola; layout minimalista.',
    fit_en: 'Angola/Cabinda and clean professional CVs (health, admin, education).',
    fit_pt: 'Angola/Cabinda e CV limpos (saúde, administração, educação).',
  },
  af_dambo: {
    name_en: 'Dambo', name_pt: 'Dambo',
    desc_en: 'Spirals and rings on a sober margin; minimal.',
    desc_pt: 'Espirais e anéis numa margem sóbria; minimalista.',
    fit_en: 'Quiet professional tone; NGOs, community, careful formal work.',
    fit_pt: 'Tom profissional discreto; ONG, comunidade, trabalho formal sóbrio.',
  },
  af_empunu: {
    name_en: 'Empunú', name_pt: 'Empunú',
    desc_en: 'Sun mandala around the photo; executive.',
    desc_pt: 'Sol-mandala à volta da foto; executivo.',
    fit_en: 'Public-facing leadership and hospitality with African identity.',
    fit_pt: 'Liderança de contacto com o público e hotelaria com identidade africana.',
  },
  af_baoba: {
    name_en: 'Baoba', name_pt: 'Baoba',
    desc_en: 'Baobabs and dunes in the sidebar.',
    desc_pt: 'Imbondeiros e dunas na coluna lateral.',
    fit_en: 'Environment, tourism, culture, African destination roles.',
    fit_pt: 'Ambiente, turismo, cultura, vagas ligadas a destinos africanos.',
  },
  af_kitoko: {
    name_en: 'Kitoko', name_pt: 'Kitoko',
    desc_en: 'Patchwork frame with African symbols.',
    desc_pt: 'Moldura de retalhos com símbolos africanos.',
    fit_en: 'Creative, culture and community roles.',
    fit_pt: 'Criativos, cultura e comunidade.',
  },
  af_nzau: {
    name_en: 'Nzau', name_pt: 'Nzau',
    desc_en: 'Elephants on a savanna wave; executive.',
    desc_pt: 'Elefantes em marcha e sóis; executivo.',
    fit_en: 'Senior roles wanting a strong African signature.',
    fit_pt: 'Cargos sénior com assinatura africana forte.',
  },
  af_bakama: {
    name_en: 'Bakama', name_pt: 'Bakama',
    desc_en: 'Mask, eye and sun band; modern.',
    desc_pt: 'Faixa de máscaras, olhos e sóis; moderno.',
    fit_en: 'Arts, media and cultural entrepreneurship.',
    fit_pt: 'Artes, média e empreendedorismo cultural.',
  },
  eu_classic: {
    name_en: 'European', name_pt: 'Europeu',
    desc_en: 'Left column titles — common EU CV pattern.',
    desc_pt: 'Títulos numa coluna à esquerda — padrão europeu.',
    fit_en: 'EU employers and Europass-friendly applications.',
    fit_pt: 'Empregadores na UE e candidaturas compatíveis com Europass.',
  },
  eu_swiss: {
    name_en: 'Swiss', name_pt: 'Suíço',
    desc_en: 'Precise date column and grid.',
    desc_pt: 'Coluna de datas e grelha precisa.',
    fit_en: 'Switzerland, finance, engineering, formal EU corporate, Japanese-style precision.',
    fit_pt: 'Suíça, finanças, engenharia, corporativo europeu formal, precisão estilo japonês.',
  },
  ca_classic: {
    name_en: 'Canada Classic', name_pt: 'Canadá Clássico',
    desc_en: 'Strong top rule and clean sections.',
    desc_pt: 'Linha forte no topo e secções limpas.',
    fit_en: 'Canadian employers and immigration-to-Canada job tracks.',
    fit_pt: 'Empregadores canadianos e vias de emprego para o Canadá.',
  },
  us_modern: {
    name_en: 'US Modern', name_pt: 'EUA Moderno',
    desc_en: 'Coloured name and strong rule.',
    desc_pt: 'Nome a cor e linha forte.',
    fit_en: 'US résumé and many Americas tech/business roles.',
    fit_pt: 'Résumé dos EUA e muitas vagas de negócios/tecnologia nas Américas.',
  },
  classic_sidebar: {
    name_en: 'Classic (HIMMIH)', name_pt: 'Clássico (HIMMIH)',
    desc_en: 'Default HIMMIH sidebar with contacts and skills.',
    desc_pt: 'Coluna lateral HIMMIH com contactos e competências.',
    fit_en: 'Safe default when the destination is mixed or unclear.',
    fit_pt: 'Predefinição segura quando o destino é misto ou pouco claro.',
  },
};

const AFRICA_CC = new Set([
  'AO', 'CD', 'CG', 'CM', 'CI', 'SN', 'ML', 'BF', 'NE', 'GN', 'GW', 'CV', 'ST', 'GQ', 'GA',
  'NG', 'GH', 'BJ', 'TG', 'LR', 'SL', 'GM', 'MR', 'KE', 'TZ', 'UG', 'RW', 'BI', 'ET', 'ER',
  'SO', 'DJ', 'SS', 'SD', 'EG', 'LY', 'TN', 'DZ', 'MA', 'EH', 'ZA', 'NA', 'BW', 'ZW', 'ZM',
  'MW', 'MZ', 'MG', 'MU', 'SC', 'LS', 'SZ',
]);
const EUROPE_CC = new Set([
  'PT', 'ES', 'FR', 'DE', 'IT', 'BE', 'NL', 'LU', 'AT', 'CH', 'IE', 'GB', 'UK', 'SE', 'NO',
  'DK', 'FI', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'HR', 'SI', 'GR', 'CY', 'MT', 'EE', 'LV',
  'LT', 'IS', 'LI',
]);

export type JobHint = {
  title?: string | null;
  country_code?: string | null;
  city?: string | null;
  employment_type?: string | null;
  workplace?: string | null;
  skills?: string[] | null;
  description?: string | null;
  min_education?: string | null;
  audience?: 'worker' | 'emigrant' | 'student' | null;
};

function textBlob(job: JobHint): string {
  return [
    job.title, job.description, job.min_education,
    ...(job.skills ?? []),
  ].filter(Boolean).join(' ').toLowerCase();
}

function detectAudience(job: JobHint | null): 'worker' | 'emigrant' | 'student' {
  if (job?.audience === 'student' || job?.audience === 'emigrant' || job?.audience === 'worker') {
    return job.audience;
  }
  const blob = job ? textBlob(job) : '';
  if (/\b(student|estudante|étudiant|scholarship|bolsa|erasmus|internship|estágio|stage\b|trainee|university|universidade|master'?s|phd|doutoramento)\b/.test(blob)) {
    return 'student';
  }
  if (/\b(visa|visto|immigra|emigra|relocation|reloca|express entry|permanent resident|work permit)\b/.test(blob)) {
    return 'emigrant';
  }
  return 'worker';
}

function pickApproach(job: JobHint | null): { id: CvApproachId; reason_en: string; reason_pt: string } {
  const blob = job ? textBlob(job) : '';
  if (/\b(phd|doutor|doctorat|professor|research|investig|universit|académ|academic|lectur)\b/.test(blob)) {
    return {
      id: 'academic',
      reason_en: 'The vacancy reads as academic or research-led.',
      reason_pt: 'A vaga lê-se como académica ou de investigação.',
    };
  }
  if (/\b(ceo|cto|cfo|director|diretor|directrice|manager|gerente|founder|fundador|head of|chief|vp\b|vice[- ]president)\b/.test(blob)) {
    return {
      id: 'executive',
      reason_en: 'Leadership seniority fits a short executive brief.',
      reason_pt: 'A senioridade de liderança encaixa num CV executivo curto.',
    };
  }
  if (/\b(career change|reconvers|primeira experi|first job|internship|estágio|sem experi|no experience|entry[- ]level)\b/.test(blob)) {
    return {
      id: 'functional',
      reason_en: 'Skills-first helps when titles or history are thin or shifting.',
      reason_pt: 'Competências primeiro ajuda quando o historial ou os cargos são curtos ou em mudança.',
    };
  }
  if (blob.length > 80) {
    return {
      id: 'combination',
      reason_en: 'A skills summary plus chronological experience usually reads best for this opening.',
      reason_pt: 'Um resumo de competências mais a experiência cronológica costuma ler-se melhor nesta vaga.',
    };
  }
  return {
    id: 'chronological',
    reason_en: 'A clear chronological career story matches most open roles.',
    reason_pt: 'Uma carreira cronológica clara encaixa na maioria das vagas.',
  };
}

function layoutPreference(job: JobHint | null): Layout | null {
  const blob = job ? textBlob(job) : '';
  if (/\b(ceo|cto|cfo|director|diretor|manager|gerente|founder|head of|chief)\b/.test(blob)) return 'executive';
  if (/\b(design|creative|criativ|product|produto|marketing|media|média|ux|ui)\b/.test(blob)) return 'modern';
  if (/\b(nurse|enferm|doctor|médic|admin|secretar|contab|account|clerk|recep)\b/.test(blob)) return 'minimal';
  return null;
}

function regionForCountry(code: string | null | undefined): Region | 'mixed' {
  const cc = (code ?? '').trim().toUpperCase();
  if (!cc) return 'mixed';
  if (cc === 'CA') return 'canada';
  if (cc === 'US' || cc === 'MX' || cc === 'BR' || cc === 'AR' || cc === 'CL' || cc === 'CO' || cc === 'PE') return 'america';
  if (AFRICA_CC.has(cc)) return 'africa';
  if (EUROPE_CC.has(cc)) return 'europe';
  return 'mixed';
}

function scoreStyle(id: string, region: Region | 'mixed', preferredLayout: Layout | null, country: string | null, preferredTemplates: readonly string[]): number {
  const style = OFFERED_STYLES.find((row) => row.id === id);
  if (!style) return -100;
  let score = 0;
  const preferredIndex = preferredTemplates.indexOf(id);
  if (preferredIndex === 0) score += 50;
  else if (preferredIndex === 1) score += 35;
  else if (preferredIndex >= 2) score += 20;
  if (region !== 'mixed' && style.region === region) score += 25;
  if (region === 'mixed' && style.region === 'himmih') score += 10;
  if (preferredLayout && style.layout === preferredLayout) score += 15;
  if (country === 'AO' && (id === 'af_lenvo' || id === 'af_panfilo')) score += 15;
  if (country === 'CH' && id === 'eu_swiss') score += 25;
  if (country === 'CA' && id === 'ca_classic') score += 25;
  if (country === 'US' && id === 'us_modern') score += 25;
  if ((country === 'PT' || country === 'FR' || country === 'ES' || country === 'DE') && id === 'eu_classic') score += 12;
  if (style.region === 'himmih') score += 2;
  return score;
}

function pickInternationalModel(job: JobHint | null, audience: 'worker' | 'emigrant' | 'student') {
  const country = job?.country_code?.trim().toUpperCase() || '';
  const blob = job ? textBlob(job) : '';

  if (/\b(phd|doutor|research fellow|professor|académ|academic cv|curriculum vitae academic)\b/.test(blob)) {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'academic_cv')!,
      reason_en: 'An academic CV lists publications, teaching and research properly.',
      reason_pt: 'Um CV académico lista bem publicações, ensino e investigação.',
    };
  }
  if (/\b(europass)\b/.test(blob) || (/\b(erasmus|eu mobility|mobilidade europeia)\b/.test(blob) && EUROPE_CC.has(country || 'PT'))) {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'europass')!,
      reason_en: 'Europass fits EU mobility and formal European applications.',
      reason_pt: 'O Europass encaixa na mobilidade UE e em candidaturas europeias formais.',
    };
  }
  if (audience === 'student' && !country) {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'student_international')!,
      reason_en: 'An international student CV leads with education and projects until a destination country is clear.',
      reason_pt: 'Um CV de estudante internacional começa pela formação e pelos projetos até o país de destino estar claro.',
    };
  }

  const byCountry = CV_INTERNATIONAL_MODELS.find((row) =>
    (row.country_codes as readonly string[]).includes(country)
    && row.id !== 'student_international'
    && row.id !== 'academic_cv'
    && row.id !== 'europass'
    && (row.audiences as readonly string[]).includes(audience),
  );
  if (byCountry) {
    return {
      model: byCountry,
      reason_en: `Local convention for ${country}: ${byCountry.name_en}.`,
      reason_pt: `Convenção local para ${country}: ${byCountry.name_pt}.`,
    };
  }

  // Broader regional fallbacks
  if (country === 'GB' || country === 'UK') {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'british')!,
      reason_en: 'British CV conventions for the UK labour market.',
      reason_pt: 'Convenções de CV britânico para o mercado do Reino Unido.',
    };
  }
  if (EUROPE_CC.has(country)) {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'europass')!,
      reason_en: 'Europass is the safest shared model across much of Europe for workers and migrants.',
      reason_pt: 'O Europass é o modelo partilhado mais seguro em grande parte da Europa para trabalhadores e emigrantes.',
    };
  }
  if (AFRICA_CC.has(country)) {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'african')!,
      reason_en: 'African professional CV conventions, with destination overlay when emigrating further.',
      reason_pt: 'Convenções de CV profissional africano, com sobreposição do destino quando há emigração adicional.',
    };
  }
  if (['AE', 'SA', 'QA', 'KW', 'BH', 'OM'].includes(country)) {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'gulf')!,
      reason_en: 'Gulf recruiters often expect nationality/visa cues and a photo.',
      reason_pt: 'Recrutadores do Golfo costumam esperar pistas de nacionalidade/visto e foto.',
    };
  }

  if (audience === 'student') {
    return {
      model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'student_international')!,
      reason_en: 'Student-first structure until a stronger national model applies.',
      reason_pt: 'Estrutura centrada no estudante até um modelo nacional mais forte se aplicar.',
    };
  }

  return {
    model: CV_INTERNATIONAL_MODELS.find((row) => row.id === 'europass')!,
    reason_en: 'Europass / European combination is a safe default for international mobility.',
    reason_pt: 'Europass / combinação europeia é uma predefinição segura para mobilidade internacional.',
  };
}

export function listCvTypesForModel() {
  const approaches = CV_APPROACHES.map((row) => ({
    id: row.id,
    name_en: row.name_en,
    name_pt: row.name_pt,
    summary_en: row.summary_en,
    summary_pt: row.summary_pt,
    when_en: row.when_en,
    when_pt: row.when_pt,
  }));
  const international_models = CV_INTERNATIONAL_MODELS.map((row) => ({
    id: row.id,
    name_en: row.name_en,
    name_pt: row.name_pt,
    audiences: [...row.audiences],
    country_codes: [...row.country_codes],
    default_approach: row.default_approach,
    template_ids: [...row.template_ids],
    photo: row.photo,
    length_en: row.length_en,
    length_pt: row.length_pt,
    conventions_en: row.conventions_en,
    conventions_pt: row.conventions_pt,
    for_students_en: row.for_students_en,
    for_students_pt: row.for_students_pt,
  }));
  const styles = OFFERED_STYLES.map((style) => {
    const meta = STYLE_META[style.id];
    return {
      id: style.id,
      region: style.region,
      layout: style.layout,
      default_accent: style.accent,
      framed: 'framed' in style && style.framed === true,
      name_en: meta?.name_en ?? style.id,
      name_pt: meta?.name_pt ?? style.id,
      description_en: meta?.desc_en ?? '',
      description_pt: meta?.desc_pt ?? '',
      fit_en: meta?.fit_en ?? '',
      fit_pt: meta?.fit_pt ?? '',
    };
  });
  return {
    approaches,
    international_models,
    styles,
    accents: ['blue', 'graphite', 'navy', 'teal', 'indigo', 'forest', 'earth'],
    note: 'Know every international_model (Europass, American, Canadian, Brazilian, Russian, Chinese, Japanese, …). Suggest model + approach + visual style for the job/destination and audience (worker, emigrant, student). Apply conventions (photo yes/no, length, section order) in the content. Only template_id values from styles can be saved. Never invent contacts.',
  };
}

export function suggestCvTypeForJob(job: JobHint | null) {
  const audience = detectAudience(job);
  const international = pickInternationalModel(job, audience);
  const approachFromJob = pickApproach(job);
  // Prefer the model's default approach unless the job strongly signals academic/executive/functional.
  const approachId: CvApproachId =
    approachFromJob.id === 'academic' || approachFromJob.id === 'executive' || approachFromJob.id === 'functional'
      ? approachFromJob.id
      : international.model.default_approach;
  const approachMeta = CV_APPROACHES.find((row) => row.id === approachId)!;
  const country = job?.country_code?.trim().toUpperCase() || null;
  const region = regionForCountry(country);
  const preferredLayout = layoutPreference(job);
  const preferredTemplates = international.model.template_ids;

  const ranked = OFFERED_STYLES
    .map((style) => ({
      id: style.id,
      accent: style.accent,
      score: scoreStyle(style.id, region, preferredLayout, country, preferredTemplates),
      meta: STYLE_META[style.id],
      layout: style.layout,
      region: style.region,
    }))
    .sort((a, b) => b.score - a.score);

  const top = ranked.slice(0, 3).map((row) => ({
    template_id: row.id,
    accent: row.accent,
    layout: row.layout,
    region: row.region,
    name_en: row.meta?.name_en ?? row.id,
    name_pt: row.meta?.name_pt ?? row.id,
    why_en: row.meta?.fit_en ?? '',
    why_pt: row.meta?.fit_pt ?? '',
    score: row.score,
  }));

  const primary = top[0]!;
  return {
    audience,
    international_model: {
      id: international.model.id,
      name_en: international.model.name_en,
      name_pt: international.model.name_pt,
      reason_en: international.reason_en,
      reason_pt: international.reason_pt,
      photo: international.model.photo,
      length_en: international.model.length_en,
      length_pt: international.model.length_pt,
      conventions_en: international.model.conventions_en,
      conventions_pt: international.model.conventions_pt,
      for_students_en: international.model.for_students_en,
      for_students_pt: international.model.for_students_pt,
    },
    approach: {
      id: approachId,
      reason_en: approachFromJob.id === approachId ? approachFromJob.reason_en : `Default for ${international.model.name_en}.`,
      reason_pt: approachFromJob.id === approachId ? approachFromJob.reason_pt : `Predefinição para ${international.model.name_pt}.`,
      ...approachMeta,
    },
    recommended: {
      template_id: primary.template_id,
      accent: primary.accent,
      name_en: primary.name_en,
      name_pt: primary.name_pt,
      international_model_id: international.model.id,
    },
    alternatives: top.slice(1),
    job: job ? {
      title: job.title ?? null,
      country_code: country,
      region_hint: region,
    } : null,
    note: 'Present the international model (e.g. Europass, American, Japanese), the content approach and the visual style in the member’s language. Explain photo/privacy/length rules for workers, emigrants or students. After they agree, save template_id + accent and structure the profile to match the model’s conventions. Only HIMMIH visual styles can be stored — the international model guides the writing.',
  };
}
