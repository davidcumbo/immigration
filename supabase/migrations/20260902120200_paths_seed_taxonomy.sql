-- Paths — seed taxonomy: classifier vocabulary, Path definitions and stages.
--
-- Everything here is DATA. There is no Portugal-specific branch anywhere in the code:
-- the Paths below are produced by a cross join of destination countries with objectives,
-- so adding a destination is one INSERT into public.countries away from having a full set
-- of Paths, and adding an objective is one row in the template list below.
--
-- Safe to re-run: every insert is ON CONFLICT DO NOTHING against the natural-key indexes
-- declared in the core migration.

-- ---------------------------------------------------------------------------
-- 1. Country keywords — generated from the countries table itself.
--
-- Weight 1.0 deliberately: a bare country name is weak evidence. "Portugal" appears in
-- tourism clips, football highlights and news. It says WHERE, never WHAT the viewer wants,
-- so on its own it can never carry a score to HIGH confidence (§9).
-- ---------------------------------------------------------------------------
INSERT INTO public.path_keywords (keyword, locale, country_id, weight)
SELECT c.name, 'any', c.id, 1.0
FROM public.countries c
WHERE length(btrim(c.name)) BETWEEN 2 AND 80
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Topic / intent vocabulary.
--
-- Phrases carry more weight than single words because they are far more diagnostic:
-- "como emigrar para" states an objective, while "trabalho" appears in any context.
-- Portuguese first (the platform's primary language), then English, then the Spanish and
-- French that appear in this content.
-- ---------------------------------------------------------------------------
INSERT INTO public.path_keywords (keyword, locale, topic, intent_type, industry, immigration_stage, weight) VALUES
-- ---- Moving / emigrating (the umbrella objective) --------------------------
('como emigrar',            'pt', 'getting_started', 'move_to_country', NULL, 'researching', 3.0),
('emigrar para',            'pt', 'getting_started', 'move_to_country', NULL, 'researching', 3.0),
('mudar de pais',           'pt', 'getting_started', 'move_to_country', NULL, 'researching', 2.5),
('mudar-me para',           'pt', 'getting_started', 'move_to_country', NULL, 'researching', 2.5),
('viver em',                'pt', 'getting_started', 'move_to_country', NULL, 'researching', 1.5),
('morar em',                'pt', 'getting_started', 'move_to_country', NULL, 'researching', 1.5),
('imigracao',               'pt', 'getting_started', 'move_to_country', NULL, NULL,          2.0),
('imigrante',               'pt', 'getting_started', 'move_to_country', NULL, NULL,          1.5),
-- Spelling and stem variants seen in real posts on this platform. Portuguese speakers
-- write "migração" as often as "imigração", and the classifier matches whole words only.
('migracao',                'pt', 'getting_started', 'move_to_country', NULL, NULL,          2.0),
('migrar',                  'pt', 'getting_started', 'move_to_country', NULL, 'researching', 2.0),
-- Matching is whole-word, so "migrar" does NOT match inside "imigrar"/"emigrar". Each
-- prefix therefore needs its own row; this is the single easiest thing to get wrong when
-- extending the vocabulary.
('imigrar',                 'pt', 'getting_started', 'move_to_country', NULL, 'researching', 2.5),
('emigrar',                 'pt', 'getting_started', 'move_to_country', NULL, 'researching', 2.5),
('vale a pena',             'pt', 'getting_started', 'move_to_country', NULL, 'researching', 1.5),
('passo a passo',           'pt', 'getting_started', NULL,              NULL, 'preparing',   1.0),
('migrante',                'pt', 'getting_started', 'move_to_country', NULL, NULL,          1.5),
('emigracao',               'pt', 'getting_started', 'move_to_country', NULL, NULL,          2.0),
('emigrante',               'pt', 'getting_started', 'move_to_country', NULL, NULL,          1.5),
('estrangeiro',             'pt', 'getting_started', NULL,              NULL, NULL,          1.0),
('migration',               'en', 'getting_started', 'move_to_country', NULL, NULL,          2.0),
('migrant',                 'en', 'getting_started', 'move_to_country', NULL, NULL,          1.5),
('how to move to',          'en', 'getting_started', 'move_to_country', NULL, 'researching', 3.0),
('moving to',               'en', 'getting_started', 'move_to_country', NULL, 'researching', 2.5),
('living in',               'en', 'getting_started', 'move_to_country', NULL, 'researching', 1.5),
('relocating to',           'en', 'getting_started', 'move_to_country', NULL, 'researching', 3.0),
('immigration',             'en', 'getting_started', 'move_to_country', NULL, NULL,          2.0),
('expat',                   'en', 'getting_started', 'move_to_country', NULL, NULL,          1.5),
('emigrar a',               'es', 'getting_started', 'move_to_country', NULL, 'researching', 3.0),
('vivir en',                'es', 'getting_started', 'move_to_country', NULL, 'researching', 1.5),
('immigrer',                'fr', 'getting_started', 'move_to_country', NULL, 'researching', 3.0),

-- ---- Cost of living --------------------------------------------------------
('custo de vida',           'pt', 'cost_of_living', 'move_to_country', NULL, 'researching', 3.0),
('quanto custa viver',      'pt', 'cost_of_living', 'move_to_country', NULL, 'researching', 3.0),
('preco das casas',         'pt', 'cost_of_living', NULL,              NULL, NULL,          1.5),
('cost of living',          'en', 'cost_of_living', 'move_to_country', NULL, 'researching', 3.0),
('how expensive',           'en', 'cost_of_living', NULL,              NULL, NULL,          1.5),
('coste de vida',           'es', 'cost_of_living', 'move_to_country', NULL, 'researching', 3.0),

-- ---- Work ------------------------------------------------------------------
('arranjar emprego',        'pt', 'jobs', 'work_in_country', NULL, 'applying',   3.5),
('procurar emprego',        'pt', 'jobs', 'work_in_country', NULL, 'applying',   3.5),
('encontrar trabalho',      'pt', 'jobs', 'work_in_country', NULL, 'applying',   3.5),
('emprego para estrangeiros','pt','jobs', 'work_in_country', NULL, 'applying',   4.0),
('vagas de emprego',        'pt', 'jobs', 'work_in_country', NULL, 'applying',   3.0),
('mercado de trabalho',     'pt', 'jobs', 'work_in_country', NULL, 'researching',2.5),
('contrato de trabalho',    'pt', 'jobs', 'work_in_country', NULL, 'arriving',   2.5),
('find a job',              'en', 'jobs', 'work_in_country', NULL, 'applying',   3.5),
('jobs for foreigners',     'en', 'jobs', 'work_in_country', NULL, 'applying',   4.0),
('job market',              'en', 'jobs', 'work_in_country', NULL, 'researching',2.5),
('work permit',             'en', 'jobs', 'work_in_country', NULL, 'applying',   3.0),
('encontrar trabajo',       'es', 'jobs', 'work_in_country', NULL, 'applying',   3.5),
('trouver un emploi',       'fr', 'jobs', 'work_in_country', NULL, 'applying',   3.5),

-- ---- CV and applications ---------------------------------------------------
('curriculo',               'pt', 'cv', 'work_in_country', NULL, 'preparing', 3.0),
('fazer um cv',             'pt', 'cv', 'work_in_country', NULL, 'preparing', 3.5),
('carta de apresentacao',   'pt', 'cv', 'work_in_country', NULL, 'preparing', 3.0),
('candidatura',             'pt', 'cv', 'work_in_country', NULL, 'applying',  2.0),
('resume',                  'en', 'cv', 'work_in_country', NULL, 'preparing', 2.5),
('cover letter',            'en', 'cv', 'work_in_country', NULL, 'preparing', 3.0),
('curriculum vitae',        'any','cv', 'work_in_country', NULL, 'preparing', 3.0),

-- ---- Interviews ------------------------------------------------------------
('entrevista de emprego',   'pt', 'interviews', 'work_in_country', NULL, 'applying', 3.5),
('job interview',           'en', 'interviews', 'work_in_country', NULL, 'applying', 3.5),
('entrevista de trabajo',   'es', 'interviews', 'work_in_country', NULL, 'applying', 3.5),

-- ---- Salaries and taxes ----------------------------------------------------
('salario minimo',          'pt', 'salaries', 'work_in_country', NULL, 'researching', 3.0),
('quanto se ganha',         'pt', 'salaries', 'work_in_country', NULL, 'researching', 3.0),
('salarios em',             'pt', 'salaries', 'work_in_country', NULL, 'researching', 2.5),
('minimum wage',            'en', 'salaries', 'work_in_country', NULL, 'researching', 3.0),
('average salary',          'en', 'salaries', 'work_in_country', NULL, 'researching', 3.0),
('impostos',                'pt', 'taxes',    NULL,              NULL, 'settling',    2.0),
('seguranca social',        'pt', 'taxes',    'settle_in_country', NULL, 'settling',  2.5),
('social security',         'en', 'taxes',    'settle_in_country', NULL, 'settling',  2.5),

-- ---- Visas -----------------------------------------------------------------
('visto de trabalho',       'pt', 'visa', 'understand_visa', NULL, 'applying',   4.0),
('visto de residencia',     'pt', 'visa', 'understand_visa', NULL, 'applying',   4.0),
('visto de estudante',      'pt', 'visa', 'study_in_country', NULL, 'applying',  4.0),
('pedido de visto',         'pt', 'visa', 'understand_visa', NULL, 'applying',   4.0),
('tipos de visto',          'pt', 'visa', 'understand_visa', NULL, 'researching',3.5),
('autorizacao de residencia','pt','visa', 'understand_visa', NULL, 'applying',   4.0),
('legalizacao',             'pt', 'visa', 'understand_visa', NULL, 'applying',   3.0),
('work visa',               'en', 'visa', 'understand_visa', NULL, 'applying',   4.0),
('residence permit',        'en', 'visa', 'understand_visa', NULL, 'applying',   4.0),
('student visa',            'en', 'visa', 'study_in_country', NULL, 'applying',  4.0),
('visa application',        'en', 'visa', 'understand_visa', NULL, 'applying',   4.0),
('visado',                  'es', 'visa', 'understand_visa', NULL, 'applying',   3.5),

-- ---- Documents -------------------------------------------------------------
('nif',                     'any','documents', 'prepare_documents', NULL, 'arriving',  4.0),
('numero de identificacao fiscal','pt','documents','prepare_documents', NULL,'arriving',4.0),
('niss',                    'any','documents', 'prepare_documents', NULL, 'arriving',  4.0),
('documentos necessarios',  'pt', 'documents', 'prepare_documents', NULL, 'preparing', 3.5),
('certidao',                'pt', 'documents', 'prepare_documents', NULL, 'preparing', 2.5),
('apostila',                'pt', 'documents', 'prepare_documents', NULL, 'preparing', 3.0),
('traducao certificada',    'pt', 'documents', 'prepare_documents', NULL, 'preparing', 3.0),
('required documents',      'en', 'documents', 'prepare_documents', NULL, 'preparing', 3.5),
('tax number',              'en', 'documents', 'prepare_documents', NULL, 'arriving',  3.0),
('sworn translation',       'en', 'documents', 'prepare_documents', NULL, 'preparing', 3.0),
('marcacao',                'pt', 'documents', 'prepare_documents', NULL, 'applying',  2.0),

-- ---- Accommodation ---------------------------------------------------------
('arrendar casa',           'pt', 'accommodation', 'find_accommodation', NULL, 'arriving',   4.0),
('alugar casa',             'pt', 'accommodation', 'find_accommodation', NULL, 'arriving',   4.0),
('procurar casa',           'pt', 'accommodation', 'find_accommodation', NULL, 'arriving',   4.0),
('arrendamento',            'pt', 'accommodation', 'find_accommodation', NULL, 'arriving',   3.5),
('contrato de arrendamento','pt', 'contracts',     'find_accommodation', NULL, 'arriving',   3.5),
('quarto para alugar',      'pt', 'accommodation', 'find_accommodation', NULL, 'arriving',   3.5),
('renting an apartment',    'en', 'accommodation', 'find_accommodation', NULL, 'arriving',   4.0),
('find housing',            'en', 'accommodation', 'find_accommodation', NULL, 'arriving',   4.0),
('rental contract',         'en', 'contracts',     'find_accommodation', NULL, 'arriving',   3.5),
('alquilar piso',           'es', 'accommodation', 'find_accommodation', NULL, 'arriving',   4.0),
('bairros',                 'pt', 'neighbourhoods', NULL,               NULL, NULL,         1.5),
('onde morar',              'pt', 'neighbourhoods','find_accommodation', NULL, 'researching',3.0),
('best neighbourhoods',     'en', 'neighbourhoods','find_accommodation', NULL, 'researching',3.0),

-- ---- Study -----------------------------------------------------------------
('universidade',            'pt', 'universities', 'study_in_country', NULL, 'researching', 2.5),
('estudar em',              'pt', 'universities', 'study_in_country', NULL, 'researching', 3.5),
('candidatura universidade','pt', 'universities', 'study_in_country', NULL, 'applying',    3.5),
('propinas',                'pt', 'universities', 'study_in_country', NULL, 'researching', 3.0),
('bolsa de estudo',         'pt', 'scholarships', 'study_in_country', NULL, 'applying',    3.5),
('study abroad',            'en', 'universities', 'study_in_country', NULL, 'researching', 3.5),
('tuition fees',            'en', 'universities', 'study_in_country', NULL, 'researching', 3.0),
('scholarship',             'en', 'scholarships', 'study_in_country', NULL, 'applying',    3.5),
('vida de estudante',       'pt', 'student_life', 'study_in_country', NULL, 'settling',    2.5),

-- ---- Settling in -----------------------------------------------------------
('abrir conta bancaria',    'pt', 'banking', 'settle_in_country', NULL, 'arriving', 3.5),
('conta bancaria',          'pt', 'banking', 'settle_in_country', NULL, 'arriving', 2.5),
('open a bank account',     'en', 'banking', 'settle_in_country', NULL, 'arriving', 3.5),
('servico nacional de saude','pt','health',  'settle_in_country', NULL, 'settling', 3.5),
('numero de utente',        'pt', 'health',  'settle_in_country', NULL, 'settling', 3.5),
('healthcare',              'en', 'health',  'settle_in_country', NULL, 'settling', 2.5),
('health system',           'en', 'health',  'settle_in_country', NULL, 'settling', 3.0),
('transportes publicos',    'pt', 'transport', NULL,              NULL, 'settling', 2.0),
('public transport',        'en', 'transport', NULL,              NULL, 'settling', 2.0),
('carta de conducao',       'pt', 'documents', 'settle_in_country', NULL, 'settling', 3.0),
('driving licence',         'en', 'documents', 'settle_in_country', NULL, 'settling', 3.0),

-- ---- Integration and community --------------------------------------------
('aprender a lingua',       'pt', 'language',  'integrate_locally', NULL, 'settling', 3.0),
('aprender portugues',      'pt', 'language',  'integrate_locally', NULL, 'settling', 3.0),
('curso de lingua',         'pt', 'language',  'integrate_locally', NULL, 'settling', 3.0),
('learn the language',      'en', 'language',  'integrate_locally', NULL, 'settling', 3.0),
('language course',         'en', 'language',  'integrate_locally', NULL, 'settling', 3.0),
('comunidade de imigrantes','pt', 'community', 'integrate_locally', NULL, 'settling', 3.5),
('fazer amigos',            'pt', 'community', 'integrate_locally', NULL, 'settling', 2.5),
('immigrant community',     'en', 'community', 'integrate_locally', NULL, 'settling', 3.5),
('choque cultural',         'pt', 'culture',   'integrate_locally', NULL, 'settling', 3.0),
('culture shock',           'en', 'culture',   'integrate_locally', NULL, 'settling', 3.0),
('nacionalidade',           'pt', 'documents', 'settle_in_country', NULL, 'settling', 3.0),
('citizenship',             'en', 'documents', 'settle_in_country', NULL, 'settling', 3.0),

-- ---- Business --------------------------------------------------------------
('abrir empresa',           'pt', 'business', 'start_business', NULL, 'applying',    4.0),
('criar empresa',           'pt', 'business', 'start_business', NULL, 'applying',    4.0),
('trabalhar por conta propria','pt','business','start_business', NULL, 'applying',   3.5),
('recibos verdes',          'pt', 'business', 'start_business', NULL, 'settling',    3.5),
('start a business',        'en', 'business', 'start_business', NULL, 'applying',    4.0),
('self employed',           'en', 'business', 'start_business', NULL, 'applying',    3.5),
('freelancer',              'any','business', 'start_business', NULL, NULL,          2.0),

-- ---- Visiting --------------------------------------------------------------
('viajar para',             'pt', 'getting_started', 'visit_country', NULL, 'researching', 2.0),
('o que visitar',           'pt', 'culture',         'visit_country', NULL, 'researching', 2.5),
('roteiro de viagem',       'pt', 'culture',         'visit_country', NULL, 'researching', 3.0),
('things to do in',         'en', 'culture',         'visit_country', NULL, 'researching', 2.5),
('travel guide',            'en', 'culture',         'visit_country', NULL, 'researching', 2.5),

-- ---- Industries (dimension only, no objective of their own) ----------------
('restauracao',             'pt', 'jobs', 'work_in_country', 'hospitality',  NULL, 2.0),
('hotelaria',               'pt', 'jobs', 'work_in_country', 'hospitality',  NULL, 2.0),
('hospitality',             'en', 'jobs', 'work_in_country', 'hospitality',  NULL, 2.0),
('construcao civil',        'pt', 'jobs', 'work_in_country', 'construction', NULL, 2.0),
('construction',            'en', 'jobs', 'work_in_country', 'construction', NULL, 2.0),
('programador',             'pt', 'jobs', 'work_in_country', 'technology',   NULL, 2.0),
('tecnologia',              'pt', 'jobs', 'work_in_country', 'technology',   NULL, 1.5),
('software engineer',       'en', 'jobs', 'work_in_country', 'technology',   NULL, 2.0),
('enfermagem',              'pt', 'jobs', 'work_in_country', 'health',       NULL, 2.0),
('nursing',                 'en', 'jobs', 'work_in_country', 'health',       NULL, 2.0),
('motorista',               'pt', 'jobs', 'work_in_country', 'transport',    NULL, 2.0),
('truck driver',            'en', 'jobs', 'work_in_country', 'transport',    NULL, 2.0)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Path definitions — objectives x destinations, generated.
--
-- The destination list is the set of countries this platform's audience actually moves
-- to and from. It is a starting point, not a limit: an admin adding a country and running
-- this same INSERT gets the full set of Paths for it.
-- ---------------------------------------------------------------------------
WITH objectives(type, slug_prefix, title_pt, title_en, icon, description_pt, description_en, topics) AS (
  VALUES
    ('move_to_country', 'mudar-para', 'Mudar para %s', 'Moving to %s', '🧭',
     'Explore custo de vida, vistos, documentos, trabalho e alojamento.',
     'Explore cost of living, visas, documents, work and housing.',
     ARRAY['getting_started','cost_of_living','visa','documents','jobs','accommodation']),
    ('work_in_country', 'trabalhar-em', 'Trabalhar em %s', 'Working in %s', '💼',
     'Explore empregos, CV, entrevistas, salários e documentos.',
     'Explore jobs, CVs, interviews, salaries and documents.',
     ARRAY['getting_started','jobs','cv','interviews','salaries','documents','accommodation']),
    ('study_in_country', 'estudar-em', 'Estudar em %s', 'Studying in %s', '🎓',
     'Explore universidades, propinas, bolsas e vida de estudante.',
     'Explore universities, tuition, scholarships and student life.',
     ARRAY['getting_started','universities','visa','scholarships','accommodation','student_life']),
    ('find_accommodation', 'alojamento-em', 'Alojamento em %s', 'Housing in %s', '🏠',
     'Explore como procurar casa, contratos, custos e bairros.',
     'Explore how to find housing, contracts, costs and neighbourhoods.',
     ARRAY['getting_started','accommodation','contracts','cost_of_living','neighbourhoods']),
    ('understand_visa', 'vistos-para', 'Vistos para %s', 'Visas for %s', '📄',
     'Explore tipos de visto, requisitos e o processo de candidatura.',
     'Explore visa types, requirements and the application process.',
     ARRAY['getting_started','visa','documents']),
    ('prepare_documents', 'documentos-para', 'Documentos para %s', 'Documents for %s', '🗂️',
     'Explore que documentos precisa, traduções e marcações.',
     'Explore which documents you need, translations and appointments.',
     ARRAY['getting_started','documents','visa']),
    ('settle_in_country', 'instalar-se-em', 'Instalar-se em %s', 'Settling in %s', '🧳',
     'Explore banca, saúde, transportes e burocracia do dia a dia.',
     'Explore banking, healthcare, transport and everyday bureaucracy.',
     ARRAY['getting_started','banking','health','transport','taxes','documents']),
    ('integrate_locally', 'integrar-se-em', 'Integrar-se em %s', 'Integrating in %s', '👥',
     'Explore língua, comunidade, cultura e vida local.',
     'Explore language, community, culture and local life.',
     ARRAY['getting_started','language','community','culture']),
    ('start_business', 'negocio-em', 'Abrir negócio em %s', 'Starting a business in %s', '🏢',
     'Explore como abrir empresa, impostos e trabalho independente.',
     'Explore company setup, taxes and self-employment.',
     ARRAY['getting_started','business','documents','taxes'])
),
destinations AS (
  SELECT c.id, c.name
  FROM public.countries c
  WHERE c.name IN (
    'Portugal', 'Espanha', 'Alemanha', 'França', 'Reino Unido', 'Irlanda',
    'Países Baixos', 'Bélgica', 'Suíça', 'Luxemburgo',
    'Estados Unidos', 'Canadá', 'Brasil'
  )
)
INSERT INTO public.paths (
  type, slug, title_pt, title_en, description_pt, description_en,
  destination_country_id, topics, icon, status
)
SELECT
  o.type,
  o.slug_prefix || '-' || replace(public.paths_normalize_text(d.name), ' ', '-'),
  format(o.title_pt, d.name),
  format(o.title_en, d.name),
  o.description_pt,
  o.description_en,
  d.id,
  o.topics,
  o.icon,
  'active'
FROM objectives o
CROSS JOIN destinations d
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Stages — topic groupings per objective, applied to every Path of that type.
--
-- These are NOT ordered steps with fixed content. Each stage names a set of topics; the
-- videos inside it are resolved fresh on every read by paths_detail(), so two users on
-- the same Path see different content (§5).
-- ---------------------------------------------------------------------------
WITH stage_templates(path_type, slug, title_pt, title_en, topics, position) AS (
  VALUES
    -- move_to_country
    ('move_to_country', 'comecar',       'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('move_to_country', 'custo-de-vida', 'Custo de vida',     'Cost of living',   ARRAY['cost_of_living'],  1),
    ('move_to_country', 'vistos',        'Vistos',            'Visas',            ARRAY['visa'],            2),
    ('move_to_country', 'documentos',    'Documentos',        'Documents',        ARRAY['documents'],       3),
    ('move_to_country', 'trabalho',      'Trabalho',          'Work',             ARRAY['jobs','cv'],       4),
    ('move_to_country', 'alojamento',    'Alojamento',        'Housing',          ARRAY['accommodation','neighbourhoods'], 5),
    -- work_in_country
    ('work_in_country', 'comecar',       'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('work_in_country', 'empregos',      'Empregos',          'Jobs',             ARRAY['jobs'],            1),
    ('work_in_country', 'cv',            'CV e candidaturas', 'CV & applications',ARRAY['cv'],              2),
    ('work_in_country', 'entrevistas',   'Entrevistas',       'Interviews',       ARRAY['interviews'],      3),
    ('work_in_country', 'salarios',      'Salários',          'Salaries',         ARRAY['salaries','taxes'],4),
    ('work_in_country', 'documentos',    'Documentos',        'Documents',        ARRAY['documents','visa'],5),
    ('work_in_country', 'alojamento',    'Alojamento',        'Housing',          ARRAY['accommodation'],   6),
    -- study_in_country
    ('study_in_country', 'comecar',      'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('study_in_country', 'universidades','Universidades',     'Universities',     ARRAY['universities'],    1),
    ('study_in_country', 'visto',        'Visto de estudante','Student visa',     ARRAY['visa'],            2),
    ('study_in_country', 'bolsas',       'Bolsas',            'Scholarships',     ARRAY['scholarships'],    3),
    ('study_in_country', 'alojamento',   'Alojamento',        'Housing',          ARRAY['accommodation'],   4),
    ('study_in_country', 'vida',         'Vida de estudante', 'Student life',     ARRAY['student_life','community'], 5),
    -- find_accommodation
    ('find_accommodation', 'comecar',    'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('find_accommodation', 'procurar',   'Procurar casa',     'Finding a home',   ARRAY['accommodation'],   1),
    ('find_accommodation', 'bairros',    'Bairros',           'Neighbourhoods',   ARRAY['neighbourhoods'],  2),
    ('find_accommodation', 'contratos',  'Contratos',         'Contracts',        ARRAY['contracts','documents'], 3),
    ('find_accommodation', 'custos',     'Custos',            'Costs',            ARRAY['cost_of_living'],  4),
    -- understand_visa
    ('understand_visa', 'comecar',       'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('understand_visa', 'tipos',         'Tipos de visto',    'Visa types',       ARRAY['visa'],            1),
    ('understand_visa', 'documentos',    'Documentos',        'Documents',        ARRAY['documents'],       2),
    -- prepare_documents
    ('prepare_documents', 'comecar',     'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('prepare_documents', 'essenciais',  'Documentos essenciais','Essential documents', ARRAY['documents'], 1),
    ('prepare_documents', 'vistos',      'Vistos',            'Visas',            ARRAY['visa'],            2),
    -- settle_in_country
    ('settle_in_country', 'comecar',     'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('settle_in_country', 'banca',       'Banca',             'Banking',          ARRAY['banking'],         1),
    ('settle_in_country', 'saude',       'Saúde',             'Healthcare',       ARRAY['health'],          2),
    ('settle_in_country', 'transportes', 'Transportes',       'Transport',        ARRAY['transport'],       3),
    ('settle_in_country', 'burocracia',  'Burocracia',        'Bureaucracy',      ARRAY['documents','taxes'],4),
    -- integrate_locally
    ('integrate_locally', 'comecar',     'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('integrate_locally', 'lingua',      'Língua',            'Language',         ARRAY['language'],        1),
    ('integrate_locally', 'comunidade',  'Comunidade',        'Community',        ARRAY['community'],       2),
    ('integrate_locally', 'cultura',     'Cultura',           'Culture',          ARRAY['culture'],         3),
    -- start_business
    ('start_business', 'comecar',        'Começar',           'Getting started',  ARRAY['getting_started'], 0),
    ('start_business', 'abrir',          'Abrir empresa',     'Company setup',    ARRAY['business'],        1),
    ('start_business', 'impostos',       'Impostos',          'Taxes',            ARRAY['taxes'],           2),
    ('start_business', 'documentos',     'Documentos',        'Documents',        ARRAY['documents'],       3)
)
INSERT INTO public.path_stages (path_id, slug, title_pt, title_en, topics, position)
SELECT p.id, st.slug, st.title_pt, st.title_en, st.topics, st.position
FROM public.paths p
JOIN stage_templates st ON st.path_type = p.type
ON CONFLICT (path_id, slug) DO NOTHING;
