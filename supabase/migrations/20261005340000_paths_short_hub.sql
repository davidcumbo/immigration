-- Paths on Shorts — the "short hub": everything on the platform that relates to the video
-- a member is watching (jobs, specialists, services, accommodation, community groups,
-- articles, posts, events, scholarships, other Shorts), computed ONCE per Short and served
-- from the Worker's cache (worker/cache/shortHub.ts), never per viewer and never per scroll.
--
-- What this migration changes, and why:
--
--   1. Country knowledge in four languages. The classifier knew each country by its
--      Portuguese name only, so "France", "Francia", a job's `country_code` "FR" or a
--      community group's "fr" never met "França". `path_country_codes` adds the ISO 3166-1
--      alpha-2 code per country, the aliases below add the EN/FR/ES names and the everyday
--      spellings ("EUA", "UK", "Holanda"), and `paths_resolve_country()` resolves any of
--      those forms. `rec_resolve_country()` delegates to it, so every classifier in the
--      recommendation engine gains the same knowledge without a second table.
--
--   2. Topic-only vocabulary. Authors tag a Short with a free-text category ("Trabalho",
--      "Visto", "Habitação") and write thin captions. Bare words like "emprego" or
--      "alojamento" now map to a TOPIC and deliberately to NO intent: a topic steers which
--      sections of the hub come first, an intent feeds a member's intent scores — and a bare
--      word is not evidence of intent (the HIGH threshold stays exactly where it was).
--
--   3. Classifier v4 for Shorts. Same text heuristics as v3, plus a PUBLISHER PRIOR: the
--      page that published the Short (its name and categories, e.g. "Advogados de
--      Imigração", and the country it is located in) is read into two NEW columns,
--      `publisher_topics` and `publisher_country_id`. They are separate from `topics` /
--      `country_id` on purpose — nothing that scores a member's intents reads them — so a
--      lawyer's meme cannot teach the engine that the viewer wants a visa. The hub uses them
--      only when the video itself says nothing, and labels that honestly (`basis`).
--
--   4. Two SECURITY DEFINER read functions for the Worker, both viewer-independent:
--      `get_cached_short_context` (what the Short is about + the query for the semantic
--      index; classifies on demand) and `get_cached_short_hub` (the ranked sections). They
--      answer only for Shorts that are published, approved, not deleted and PUBLIC, and
--      return only columns of `search_documents`, the projection every search result is
--      already built from. Per-viewer blocking is applied by the Worker after the cache, as
--      the feed, profile and story-comment routes already do.
--
--   5. One expression index on `search_documents` so "documents in country X of type Y,
--      newest first" is an index probe, not a scan — also usable by search_candidates_v1,
--      which filters on the identical expression.
--
-- Nothing here touches RLS or grants of existing tables. New table: deny-all RLS, no
-- grants (read only through the DEFINER functions). New functions: EXECUTE for
-- authenticated only.

-- ---------------------------------------------------------------------------
-- 1. ISO 3166-1 alpha-2 per country.
-- Keyed by the country's NAME, never its uuid, so the same file seeds a fresh database and
-- production alike. A row whose name is not in `countries` is simply skipped.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.path_country_codes (
  country_id uuid PRIMARY KEY REFERENCES public.countries(id) ON DELETE CASCADE,
  iso2 text NOT NULL UNIQUE CHECK (iso2 ~ '^[A-Z]{2}$')
);
COMMENT ON TABLE public.path_country_codes IS
  'ISO 3166-1 alpha-2 code per public.countries row. Read only through the Paths DEFINER functions.';
ALTER TABLE public.path_country_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.path_country_codes FROM PUBLIC, anon, authenticated;

INSERT INTO public.path_country_codes (country_id, iso2)
SELECT c.id, v.iso2
FROM (VALUES
  ('África do Sul', 'ZA'),
  ('Alemanha', 'DE'),
  ('Angola', 'AO'),
  ('Arábia Saudita', 'SA'),
  ('Argélia', 'DZ'),
  ('Argentina', 'AR'),
  ('Austrália', 'AU'),
  ('Áustria', 'AT'),
  ('Bahrein', 'BH'),
  ('Bangladesh', 'BD'),
  ('Bélgica', 'BE'),
  ('Bolívia', 'BO'),
  ('Brasil', 'BR'),
  ('Bulgária', 'BG'),
  ('Burkina Faso', 'BF'),
  ('Cabo Verde', 'CV'),
  ('Camarões', 'CM'),
  ('Canadá', 'CA'),
  ('Chile', 'CL'),
  ('China', 'CN'),
  ('Chipre', 'CY'),
  ('Colômbia', 'CO'),
  ('Coreia do Sul', 'KR'),
  ('Costa do Marfim', 'CI'),
  ('Costa Rica', 'CR'),
  ('Croácia', 'HR'),
  ('Cuba', 'CU'),
  ('Dinamarca', 'DK'),
  ('Egito', 'EG'),
  ('El Salvador', 'SV'),
  ('Emirados Árabes Unidos', 'AE'),
  ('Equador', 'EC'),
  ('Eritreia', 'ER'),
  ('Eslováquia', 'SK'),
  ('Eslovénia', 'SI'),
  ('Espanha', 'ES'),
  ('Estados Unidos', 'US'),
  ('Estónia', 'EE'),
  ('Etiópia', 'ET'),
  ('Filipinas', 'PH'),
  ('Finlândia', 'FI'),
  ('França', 'FR'),
  ('Gana', 'GH'),
  ('Grécia', 'GR'),
  ('Guatemala', 'GT'),
  ('Guiné-Bissau', 'GW'),
  ('Haiti', 'HT'),
  ('Honduras', 'HN'),
  ('Hungria', 'HU'),
  ('Índia', 'IN'),
  ('Indonésia', 'ID'),
  ('Irlanda', 'IE'),
  ('Israel', 'IL'),
  ('Itália', 'IT'),
  ('Jamaica', 'JM'),
  ('Japão', 'JP'),
  ('Jordânia', 'JO'),
  ('Kuwait', 'KW'),
  ('Letónia', 'LV'),
  ('Lituânia', 'LT'),
  ('Luxemburgo', 'LU'),
  ('Malásia', 'MY'),
  ('Mali', 'ML'),
  ('Malta', 'MT'),
  ('Marrocos', 'MA'),
  ('México', 'MX'),
  ('Moçambique', 'MZ'),
  ('Namíbia', 'NA'),
  ('Nepal', 'NP'),
  ('Nicarágua', 'NI'),
  ('Níger', 'NE'),
  ('Nigéria', 'NG'),
  ('Noruega', 'NO'),
  ('Nova Zelândia', 'NZ'),
  ('Omã', 'OM'),
  ('Países Baixos (Holanda)', 'NL'),
  ('Panamá', 'PA'),
  ('Paquistão', 'PK'),
  ('Paraguai', 'PY'),
  ('Peru', 'PE'),
  ('Polónia', 'PL'),
  ('Portugal', 'PT'),
  ('Qatar', 'QA'),
  ('Quénia', 'KE'),
  ('Reino Unido', 'GB'),
  ('República Checa', 'CZ'),
  ('República Democrática do Congo', 'CD'),
  ('República Dominicana', 'DO'),
  ('Roménia', 'RO'),
  ('São Tomé e Príncipe', 'ST'),
  ('Senegal', 'SN'),
  ('Singapura', 'SG'),
  ('Somália', 'SO'),
  ('Sri Lanka', 'LK'),
  ('Sudão', 'SD'),
  ('Suécia', 'SE'),
  ('Suíça', 'CH'),
  ('Tailândia', 'TH'),
  ('Tanzânia', 'TZ'),
  ('Tunísia', 'TN'),
  ('Turquia', 'TR'),
  ('Uganda', 'UG'),
  ('Uruguai', 'UY'),
  ('Vietname', 'VN'),
  ('Zimbábue', 'ZW')
) AS v(name, iso2)
JOIN public.countries c ON c.name = v.name
ON CONFLICT (country_id) DO UPDATE SET iso2 = EXCLUDED.iso2;

-- ---------------------------------------------------------------------------
-- 2. Country names in EN/FR/ES and everyday spellings, as country keywords.
-- Weight 1.0 like the Portuguese names seeded by 20260902120200: a bare country name says
-- WHERE, never WHAT the viewer wants. Generated from CLDR (Intl.DisplayNames) and reviewed
-- by hand; names that are also everyday words were dropped ("Salvador", "Jordan", "chili").
-- ---------------------------------------------------------------------------
INSERT INTO public.path_keywords (keyword, locale, country_id, weight)
SELECT v.keyword, v.locale, c.id, 1.0
FROM (VALUES
  ('África do Sul', 'South Africa', 'en'),
  ('África do Sul', 'Afrique du Sud', 'fr'),
  ('África do Sul', 'Sudáfrica', 'es'),
  ('Alemanha', 'Germany', 'en'),
  ('Alemanha', 'Allemagne', 'fr'),
  ('Alemanha', 'Alemania', 'es'),
  ('Arábia Saudita', 'Saudi Arabia', 'en'),
  ('Arábia Saudita', 'Arabie saoudite', 'fr'),
  ('Arábia Saudita', 'Arabia Saudí', 'es'),
  ('Argélia', 'Algeria', 'en'),
  ('Argélia', 'Algérie', 'fr'),
  ('Argentina', 'Argentine', 'fr'),
  ('Austrália', 'Australie', 'fr'),
  ('Áustria', 'Autriche', 'fr'),
  ('Bahrein', 'Barém', 'pt'),
  ('Bahrein', 'Barein', 'pt'),
  ('Bahrein', 'Bahrain', 'en'),
  ('Bangladesh', 'Bangladeche', 'pt'),
  ('Bangladesh', 'Bangladés', 'es'),
  ('Bélgica', 'Belgium', 'en'),
  ('Bélgica', 'Belgique', 'fr'),
  ('Bolívia', 'Bolivie', 'fr'),
  ('Brasil', 'Brazil', 'en'),
  ('Brasil', 'Brésil', 'fr'),
  ('Bulgária', 'Bulgarie', 'fr'),
  ('Burkina Faso', 'Burquina Faso', 'pt'),
  ('Cabo Verde', 'Cape Verde', 'en'),
  ('Cabo Verde', 'Cap-Vert', 'fr'),
  ('Camarões', 'Cameroon', 'en'),
  ('Camarões', 'Cameroun', 'fr'),
  ('Camarões', 'Camerún', 'es'),
  ('China', 'Chine', 'fr'),
  ('Chipre', 'Cyprus', 'en'),
  ('Chipre', 'Chypre', 'fr'),
  ('Colômbia', 'Colombie', 'fr'),
  ('Coreia do Sul', 'South Korea', 'en'),
  ('Coreia do Sul', 'Corée du Sud', 'fr'),
  ('Coreia do Sul', 'Corea del Sur', 'es'),
  ('Costa do Marfim', 'Côte d’Ivoire', 'pt'),
  ('Costa do Marfim', 'Ivory Coast', 'en'),
  ('Croácia', 'Croatia', 'en'),
  ('Croácia', 'Croatie', 'fr'),
  ('Dinamarca', 'Denmark', 'en'),
  ('Dinamarca', 'Danemark', 'fr'),
  ('Egito', 'Egypt', 'en'),
  ('Egito', 'Égypte', 'fr'),
  ('Egito', 'Egipto', 'es'),
  ('Emirados Árabes Unidos', 'United Arab Emirates', 'en'),
  ('Emirados Árabes Unidos', 'Émirats arabes unis', 'fr'),
  ('Emirados Árabes Unidos', 'Emiratos Árabes Unidos', 'es'),
  ('Emirados Árabes Unidos', 'Emirados', 'pt'),
  ('Emirados Árabes Unidos', 'UAE', 'en'),
  ('Equador', 'Ecuador', 'en'),
  ('Equador', 'Équateur', 'fr'),
  ('Eritreia', 'Eritrea', 'en'),
  ('Eritreia', 'Érythrée', 'fr'),
  ('Eslováquia', 'Slovakia', 'en'),
  ('Eslováquia', 'Slovaquie', 'fr'),
  ('Eslovénia', 'Slovenia', 'en'),
  ('Eslovénia', 'Slovénie', 'fr'),
  ('Espanha', 'Spain', 'en'),
  ('Espanha', 'Espagne', 'fr'),
  ('Espanha', 'España', 'es'),
  ('Estados Unidos', 'United States', 'en'),
  ('Estados Unidos', 'États-Unis', 'fr'),
  ('Estados Unidos', 'EUA', 'pt'),
  ('Estados Unidos', 'USA', 'en'),
  ('Estados Unidos', 'Estados Unidos da América', 'pt'),
  ('Estados Unidos', 'EEUU', 'es'),
  ('Estónia', 'Estonie', 'fr'),
  ('Etiópia', 'Ethiopia', 'en'),
  ('Etiópia', 'Éthiopie', 'fr'),
  ('Filipinas', 'Philippines', 'en'),
  ('Finlândia', 'Finland', 'en'),
  ('Finlândia', 'Finlande', 'fr'),
  ('França', 'France', 'en'),
  ('França', 'Francia', 'es'),
  ('Gana', 'Ghana', 'en'),
  ('Grécia', 'Greece', 'en'),
  ('Grécia', 'Grèce', 'fr'),
  ('Guiné-Bissau', 'Guinea-Bissau', 'en'),
  ('Guiné-Bissau', 'Guinée-Bissau', 'fr'),
  ('Guiné-Bissau', 'Guinea-Bisáu', 'es'),
  ('Hungria', 'Hungary', 'en'),
  ('Hungria', 'Hongrie', 'fr'),
  ('Índia', 'Inde', 'fr'),
  ('Indonésia', 'Indonésie', 'fr'),
  ('Irlanda', 'Ireland', 'en'),
  ('Irlanda', 'Irlande', 'fr'),
  ('Itália', 'Italy', 'en'),
  ('Itália', 'Italie', 'fr'),
  ('Jamaica', 'Jamaïque', 'fr'),
  ('Japão', 'Japan', 'en'),
  ('Japão', 'Japon', 'fr'),
  ('Jordânia', 'Jordanie', 'fr'),
  ('Kuwait', 'Koweit', 'pt'),
  ('Letónia', 'Latvia', 'en'),
  ('Letónia', 'Lettonie', 'fr'),
  ('Lituânia', 'Lithuania', 'en'),
  ('Lituânia', 'Lituanie', 'fr'),
  ('Luxemburgo', 'Luxembourg', 'en'),
  ('Malásia', 'Malaysia', 'en'),
  ('Malásia', 'Malaisie', 'fr'),
  ('Malta', 'Malte', 'fr'),
  ('Marrocos', 'Morocco', 'en'),
  ('Marrocos', 'Maroc', 'fr'),
  ('Marrocos', 'Marruecos', 'es'),
  ('México', 'Mexique', 'fr'),
  ('Moçambique', 'Mozambique', 'en'),
  ('Namíbia', 'Namibie', 'fr'),
  ('Noruega', 'Norway', 'en'),
  ('Noruega', 'Norvège', 'fr'),
  ('Nova Zelândia', 'New Zealand', 'en'),
  ('Nova Zelândia', 'Nouvelle-Zélande', 'fr'),
  ('Nova Zelândia', 'Nueva Zelanda', 'es'),
  ('Omã', 'Oman', 'en'),
  ('Países Baixos (Holanda)', 'Países Baixos', 'pt'),
  ('Países Baixos (Holanda)', 'Netherlands', 'en'),
  ('Países Baixos (Holanda)', 'Pays-Bas', 'fr'),
  ('Países Baixos (Holanda)', 'Países Bajos', 'es'),
  ('Países Baixos (Holanda)', 'Holanda', 'pt'),
  ('Países Baixos (Holanda)', 'Holland', 'en'),
  ('Países Baixos (Holanda)', 'Hollande', 'fr'),
  ('Paquistão', 'Pakistan', 'en'),
  ('Paraguai', 'Paraguay', 'en'),
  ('Peru', 'Pérou', 'fr'),
  ('Polónia', 'Poland', 'en'),
  ('Polónia', 'Pologne', 'fr'),
  ('Qatar', 'Catar', 'pt'),
  ('Quénia', 'Kenya', 'en'),
  ('Quénia', 'Kenia', 'es'),
  ('Reino Unido', 'United Kingdom', 'en'),
  ('Reino Unido', 'Royaume-Uni', 'fr'),
  ('Reino Unido', 'UK', 'en'),
  ('Reino Unido', 'Inglaterra', 'pt'),
  ('Reino Unido', 'England', 'en'),
  ('Reino Unido', 'Grã-Bretanha', 'pt'),
  ('Reino Unido', 'Great Britain', 'en'),
  ('Reino Unido', 'Angleterre', 'fr'),
  ('República Checa', 'Chéquia', 'pt'),
  ('República Checa', 'Tchéquia', 'pt'),
  ('República Checa', 'Czechia', 'en'),
  ('República Checa', 'Tchéquie', 'fr'),
  ('República Checa', 'Czech Republic', 'en'),
  ('República Democrática do Congo', 'Congo-Kinshasa', 'pt'),
  ('República Democrática do Congo', 'Congo - Kinshasa', 'pt'),
  ('República Democrática do Congo', 'República Democrática del Congo', 'es'),
  ('República Democrática do Congo', 'RDC', 'pt'),
  ('República Democrática do Congo', 'RD Congo', 'pt'),
  ('República Democrática do Congo', 'DR Congo', 'en'),
  ('República Dominicana', 'Dominican Republic', 'en'),
  ('República Dominicana', 'République dominicaine', 'fr'),
  ('Roménia', 'Romania', 'en'),
  ('Roménia', 'Roumanie', 'fr'),
  ('Roménia', 'Rumanía', 'es'),
  ('São Tomé e Príncipe', 'São Tomé & Príncipe', 'en'),
  ('São Tomé e Príncipe', 'Sao Tomé-et-Principe', 'fr'),
  ('São Tomé e Príncipe', 'Santo Tomé y Príncipe', 'es'),
  ('Singapura', 'Singapore', 'en'),
  ('Singapura', 'Singapour', 'fr'),
  ('Singapura', 'Singapur', 'es'),
  ('Somália', 'Somalie', 'fr'),
  ('Sri Lanka', 'Sri Lanca', 'pt'),
  ('Sudão', 'Sudan', 'en'),
  ('Sudão', 'Soudan', 'fr'),
  ('Suécia', 'Sweden', 'en'),
  ('Suécia', 'Suède', 'fr'),
  ('Suíça', 'Switzerland', 'en'),
  ('Suíça', 'Suisse', 'fr'),
  ('Suíça', 'Suiza', 'es'),
  ('Tailândia', 'Thailand', 'en'),
  ('Tailândia', 'Thaïlande', 'fr'),
  ('Tanzânia', 'Tanzanie', 'fr'),
  ('Tunísia', 'Tunisie', 'fr'),
  ('Tunísia', 'Túnez', 'es'),
  ('Turquia', 'Türkiye', 'en'),
  ('Turquia', 'Turquie', 'fr'),
  ('Turquia', 'Turkey', 'en'),
  ('Uganda', 'Ouganda', 'fr'),
  ('Uruguai', 'Uruguay', 'en'),
  ('Vietname', 'Vietnã', 'pt'),
  ('Vietname', 'Vietnam', 'en'),
  ('Vietname', 'Viêt Nam', 'fr'),
  ('Zimbábue', 'Zimbabwe', 'en')
) AS v(name, keyword, locale)
JOIN public.countries c ON c.name = v.name
WHERE length(btrim(v.keyword)) BETWEEN 2 AND 80
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Topic-only vocabulary (NO intent_type, see header §2). Weight 1.0: a single word.
-- Locale is informational — the matcher runs every active keyword against every text.
-- ---------------------------------------------------------------------------
INSERT INTO public.path_keywords (keyword, locale, topic, weight) VALUES
-- jobs
('trabalho', 'pt', 'jobs', 1.0), ('trabalhos', 'pt', 'jobs', 1.0), ('emprego', 'pt', 'jobs', 1.0),
('empregos', 'pt', 'jobs', 1.0), ('vaga', 'pt', 'jobs', 1.0), ('vagas', 'pt', 'jobs', 1.0),
('recrutamento', 'pt', 'jobs', 1.0), ('contratacao', 'pt', 'jobs', 1.0), ('mao de obra', 'pt', 'jobs', 1.5),
('mao de obras', 'pt', 'jobs', 1.5), ('mao-de-obra', 'pt', 'jobs', 1.5),
('trabalhar', 'pt', 'jobs', 1.0), ('job', 'en', 'jobs', 1.0), ('jobs', 'en', 'jobs', 1.0),
('employment', 'en', 'jobs', 1.0), ('hiring', 'en', 'jobs', 1.0), ('trabajo', 'es', 'jobs', 1.0),
('empleo', 'es', 'jobs', 1.0), ('emploi', 'fr', 'jobs', 1.0), ('travail', 'fr', 'jobs', 1.0),
('recrutement', 'fr', 'jobs', 1.0),
-- salaries
('salario', 'pt', 'salaries', 1.0), ('salarios', 'pt', 'salaries', 1.0), ('salary', 'en', 'salaries', 1.0),
('salaire', 'fr', 'salaries', 1.0), ('sueldo', 'es', 'salaries', 1.0),
-- visa
('visto', 'pt', 'visa', 1.0), ('vistos', 'pt', 'visa', 1.0), ('visa', 'any', 'visa', 1.0),
('visas', 'any', 'visa', 1.0), ('residencia', 'pt', 'visa', 1.0), ('consultoria de imigracao', 'pt', 'visa', 1.5),
('consultant', 'en', 'visa', 1.0), ('consultor', 'pt', 'visa', 1.0),
-- documents
('documentos', 'pt', 'documents', 1.0), ('documentacao', 'pt', 'documents', 1.0), ('documento', 'pt', 'documents', 1.0),
('passaporte', 'pt', 'documents', 1.0), ('passport', 'en', 'documents', 1.0), ('documents', 'en', 'documents', 1.0),
('paperwork', 'en', 'documents', 1.0), ('papeles', 'es', 'documents', 1.0), ('papiers', 'fr', 'documents', 1.0),
('apostille', 'any', 'documents', 1.0), ('legalizar', 'pt', 'documents', 1.0), ('equivalencia', 'pt', 'documents', 1.0),
('equivalencia de diplomas', 'pt', 'documents', 1.5), ('traducao', 'pt', 'documents', 1.0),
-- legal (new topic: lawyers and legal help)
('advogado', 'pt', 'legal', 1.0), ('advogados', 'pt', 'legal', 1.0), ('advocacia', 'pt', 'legal', 1.0),
('juridico', 'pt', 'legal', 1.0), ('lawyer', 'en', 'legal', 1.0), ('lawyers', 'en', 'legal', 1.0),
('attorney', 'en', 'legal', 1.0), ('solicitor', 'en', 'legal', 1.0), ('abogado', 'es', 'legal', 1.0),
('avocat', 'fr', 'legal', 1.0), ('nacionalidade', 'pt', 'legal', 1.0), ('cidadania', 'pt', 'legal', 1.0),
-- accommodation
('habitacao', 'pt', 'accommodation', 1.0), ('alojamento', 'pt', 'accommodation', 1.0), ('arrendar', 'pt', 'accommodation', 1.0),
('aluguer', 'pt', 'accommodation', 1.0), ('aluguel', 'pt', 'accommodation', 1.0), ('apartamento', 'pt', 'accommodation', 1.0),
('housing', 'en', 'accommodation', 1.0), ('accommodation', 'en', 'accommodation', 1.0), ('apartment', 'en', 'accommodation', 1.0),
('rent', 'en', 'accommodation', 1.0), ('logement', 'fr', 'accommodation', 1.0), ('alojamiento', 'es', 'accommodation', 1.0),
('vivienda', 'es', 'accommodation', 1.0), ('imobiliaria', 'pt', 'accommodation', 1.0),
-- universities / studies
('estudar', 'pt', 'universities', 1.0), ('estudos', 'pt', 'universities', 1.0), ('estudante', 'pt', 'universities', 1.0),
('estudantes', 'pt', 'universities', 1.0), ('faculdade', 'pt', 'universities', 1.0), ('mestrado', 'pt', 'universities', 1.0),
('licenciatura', 'pt', 'universities', 1.0), ('doutoramento', 'pt', 'universities', 1.0), ('erasmus', 'any', 'universities', 1.0),
('study', 'en', 'universities', 1.0), ('student', 'en', 'universities', 1.0), ('students', 'en', 'universities', 1.0),
('university', 'en', 'universities', 1.0), ('universidad', 'es', 'universities', 1.0), ('estudiar', 'es', 'universities', 1.0),
('universite', 'fr', 'universities', 1.0), ('etudiant', 'fr', 'universities', 1.0), ('etudes', 'fr', 'universities', 1.0),
('education', 'en', 'universities', 1.0), ('educacao', 'pt', 'universities', 1.0), ('ensino', 'pt', 'universities', 1.0),
-- scholarships
('bolsas de estudo', 'pt', 'scholarships', 1.5), ('scholarships', 'en', 'scholarships', 1.0), ('beca', 'es', 'scholarships', 1.0),
('becas', 'es', 'scholarships', 1.0), ('bourse', 'fr', 'scholarships', 1.0), ('bourses', 'fr', 'scholarships', 1.0),
('daad', 'any', 'scholarships', 1.0),
-- travel (new topic: trips, tourism, agencies)
('viagem', 'pt', 'travel', 1.0), ('viagens', 'pt', 'travel', 1.0), ('viajar', 'any', 'travel', 1.0),
('turismo', 'any', 'travel', 1.0), ('turista', 'pt', 'travel', 1.0), ('ferias', 'pt', 'travel', 1.0),
('travel', 'en', 'travel', 1.0), ('trip', 'en', 'travel', 1.0), ('tourism', 'en', 'travel', 1.0),
('tourist', 'en', 'travel', 1.0), ('voyage', 'fr', 'travel', 1.0), ('voyager', 'fr', 'travel', 1.0),
('viaje', 'es', 'travel', 1.0), ('vacaciones', 'es', 'travel', 1.0), ('vacances', 'fr', 'travel', 1.0),
('agencia de viagens', 'pt', 'travel', 1.5), ('agencias de viagens', 'pt', 'travel', 1.5),
-- health
('saude', 'pt', 'health', 1.0), ('hospital', 'any', 'health', 1.0), ('medico', 'pt', 'health', 1.0),
('health', 'en', 'health', 1.0), ('doctor', 'en', 'health', 1.0), ('salud', 'es', 'health', 1.0),
('sante', 'fr', 'health', 1.0), ('seguro de saude', 'pt', 'health', 1.5), ('seguros', 'pt', 'health', 1.0),
-- language
('idioma', 'any', 'language', 1.0), ('idiomas', 'any', 'language', 1.0), ('langue', 'fr', 'language', 1.0),
-- business
('negocio', 'any', 'business', 1.0), ('negocios', 'any', 'business', 1.0), ('empresa', 'any', 'business', 1.0),
('empreendedor', 'pt', 'business', 1.0), ('empreendedorismo', 'pt', 'business', 1.0), ('investimento', 'pt', 'business', 1.0),
('investir', 'pt', 'business', 1.0), ('business', 'en', 'business', 1.0), ('entrepreneur', 'en', 'business', 1.0),
('startup', 'any', 'business', 1.0), ('entreprise', 'fr', 'business', 1.0),
-- community
('comunidade', 'pt', 'community', 1.0), ('comunidades', 'pt', 'community', 1.0), ('diaspora', 'any', 'community', 1.0),
('community', 'en', 'community', 1.0), ('communaute', 'fr', 'community', 1.0), ('comunidad', 'es', 'community', 1.0),
('associacao', 'pt', 'community', 1.0),
-- culture
('cultura', 'any', 'culture', 1.0), ('culture', 'any', 'culture', 1.0), ('tradicoes', 'pt', 'culture', 1.0),
('gastronomia', 'pt', 'culture', 1.0), ('comida', 'pt', 'culture', 1.0), ('food', 'en', 'culture', 1.0),
-- taxes / banking / transport / neighbourhoods
('imposto', 'pt', 'taxes', 1.0), ('taxes', 'en', 'taxes', 1.0), ('impuestos', 'es', 'taxes', 1.0),
('impots', 'fr', 'taxes', 1.0), ('banco', 'any', 'banking', 1.0), ('bank', 'en', 'banking', 1.0),
('banque', 'fr', 'banking', 1.0), ('transporte', 'pt', 'transport', 1.0), ('transportes', 'pt', 'transport', 1.0),
('bairro', 'pt', 'neighbourhoods', 1.0)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Publisher prior columns (header §3). Nothing that scores intents reads these.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_content_tags
  ADD COLUMN IF NOT EXISTS publisher_topics text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS publisher_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.path_content_tags.publisher_topics IS
  'Topics read from the PUBLISHING page (name + categories), not from the content. Hub ordering only; never intent scoring.';
COMMENT ON COLUMN public.path_content_tags.publisher_country_id IS
  'Country of the publishing page. Hub fallback only when the content names no country; never intent scoring.';

-- ---------------------------------------------------------------------------
-- 5. Resolve a country from any form: Portuguese name, ISO-2 code, alias in any language.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_resolve_country(p_value text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH v AS (
    SELECT NULLIF(public.paths_normalize_text(btrim(COALESCE(p_value, ''))), '') AS t
  )
  SELECT COALESCE(
    (SELECT c.id FROM public.countries c, v
      WHERE v.t IS NOT NULL AND public.paths_normalize_text(c.name::text) = v.t LIMIT 1),
    (SELECT pc.country_id FROM public.path_country_codes pc, v
      WHERE v.t IS NOT NULL AND length(v.t) = 2 AND lower(pc.iso2) = v.t LIMIT 1),
    (SELECT k.country_id FROM public.path_keywords k, v
      WHERE v.t IS NOT NULL AND k.is_active AND k.country_id IS NOT NULL
        AND public.paths_normalize_text(k.keyword) = v.t
      ORDER BY k.weight DESC LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.paths_resolve_country(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_resolve_country(text) TO authenticated;

-- The recommendation engine's resolver used to accept the Portuguese name only, so a job's
-- "AO" or a group's "cn" resolved to nothing. Same signature, same security, wider input.
CREATE OR REPLACE FUNCTION public.rec_resolve_country(p_name text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.paths_resolve_country(p_name);
$$;

-- ---------------------------------------------------------------------------
-- 6. Meaningful words of a caption, for the lexical leg of the hub.
-- Normalised, split on anything that is not a letter or digit, 4–30 characters, not a
-- stop word in PT/EN/ES/FR, not a word in p_exclude (the destination's own names, which
-- are matched structurally). Order of first appearance, at most 10. IMMUTABLE: pure text.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_caption_terms(p_text text, p_exclude text[] DEFAULT '{}')
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  WITH words AS (
    SELECT w, ord
    FROM regexp_split_to_table(public.paths_normalize_text(left(COALESCE(p_text, ''), 2000)), '[^a-z0-9]+')
         WITH ORDINALITY AS t(w, ord)
    WHERE length(w) BETWEEN 4 AND 30
      AND w !~ '^[0-9]+$'
      AND w <> ALL (COALESCE(p_exclude, '{}'::text[]))
      AND w <> ALL (ARRAY[
        -- pt
        'para','como','mais','muito','muita','muitos','muitas','isso','esse','essa','este','esta','estes','estas',
        'pela','pelo','pelos','pelas','seus','suas','meus','minhas','minha','nosso','nossa','nossos','nossas',
        'aqui','hoje','agora','ainda','quando','onde','porque','sobre','entre','depois','antes','tambem','sempre',
        'nunca','todos','todas','tudo','nada','cada','qual','quais','quem','esta','estao','estou','ser','ter','tem',
        'fazer','pode','podem','vamos','voce','voces','eles','elas','mesmo','mesma','assim','entao','coisa','coisas',
        'gente','pessoa','pessoas','dias','anos','vida','bom','boa','melhor','pior','grande','pequeno','novo','nova',
        'novos','novas','outro','outra','outros','outras','algum','alguma','alguns','algumas','nenhum','nenhuma',
        'sendo','foram','eram','esta','estava','seja','sejam','tinha','tenho','temos','querem','quero','queres',
        'preciso','precisa','olha','olhem','veja','vejam','siga','sigam','segue','sigo','curte','curtir','comenta',
        'comentem','partilha','partilhem','compartilha','link','video','videos','short','shorts','reels','viral',
        'canal','perfil','pagina','conta','real','talk','parte','final','primeiro','primeira','ultimo','ultima',
        -- en
        'that','this','with','from','have','what','your','they','them','will','would','about','there','their',
        'which','when','than','then','been','were','just','like','make','more','some','into','also','only','over',
        'very','much','here','where','these','those','because','should','could','every','after','before','while',
        'follow','watch','check','subscribe','comment','share','part','today','tomorrow','yesterday',
        -- es
        'pero','porque','para','esto','esta','estos','estas','ellos','ellas','nosotros','ustedes','donde','cuando',
        'tambien','siempre','nunca','todos','todas','nada','algo','mucho','mucha','muchos','muchas','ahora','aqui',
        -- fr
        'pour','avec','dans','cette','vous','nous','sont','plus','tout','tous','toute','toutes','bien','mais','aussi',
        'etre','faire','cela','celui','celle','elle','elles','leur','leurs','donc','alors','parce','comme','sans',
        'chez','encore','jamais','toujours','quand','maintenant','aujourd','hier','demain'
      ])
  ),
  firsts AS (
    SELECT w, min(ord) AS first_ord FROM words GROUP BY w
  )
  SELECT COALESCE((SELECT array_agg(w ORDER BY first_ord) FROM (SELECT w, first_ord FROM firsts ORDER BY first_ord LIMIT 10) x), '{}'::text[]);
$$;
REVOKE ALL ON FUNCTION public.paths_caption_terms(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_caption_terms(text, text[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Classifier v4 for Shorts (header §3). Same signature, same security as v3.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_classify_short(p_short_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_classifier_version constant smallint := 4;

  c_dest_markers constant text :=
    '(para|pra|rumo a|ate|em|no|na|nos|nas|to|into|in|hacia|en|au|aux|vers)';
  c_origin_markers constant text :=
    '(de|da|do|dos|das|desde|from|vindo de|saindo de|sair de)';

  v_short public.shorts;
  v_text text;
  v_topics text[] := '{}';
  v_intents text[] := '{}';
  v_kw text;
  v_country_explicit uuid;
  v_country_fallback uuid;
  v_origin uuid;
  v_city text;
  v_industry text;
  v_stage text;
  v_strength numeric := 0;
  v_is_dest boolean;
  v_is_origin boolean;
  -- Publisher prior: what the publishing page is about, kept apart from the content.
  v_pub_text text;
  v_pub_country uuid;
  v_pub_topics text[] := '{}';
  k record;
BEGIN
  IF p_short_id IS NULL THEN RETURN; END IF;

  IF NOT p_force AND EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE kind = 'short' AND target_id = p_short_id
      AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_text := public.paths_normalize_text(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '')
  );

  IF v_short.business_page_id IS NOT NULL THEN
    -- Name and categories only — not the bio, which is long free text that would drown the
    -- few words that actually describe what the page does.
    SELECT public.paths_normalize_text(concat_ws(' ', b.business_name, b.name, b.category,
                                                 array_to_string(COALESCE(b.categories, '{}'::text[]), ' '))),
           b.country_id
      INTO v_pub_text, v_pub_country
      FROM public.business_profiles b
     WHERE b.id = v_short.business_page_id;
  END IF;

  FOR k IN
    SELECT * FROM public.path_keywords
    WHERE is_active
    ORDER BY weight DESC, keyword
  LOOP
    v_kw := public.paths_regex_quote(public.paths_normalize_text(k.keyword));

    -- Publisher prior: topics only. No intent, no country from text — the page's country
    -- comes from its structured column above.
    IF k.topic IS NOT NULL AND v_pub_text IS NOT NULL AND NOT (k.topic = ANY (v_pub_topics))
       AND v_pub_text ~ ('\m' || v_kw || '\M') THEN
      v_pub_topics := v_pub_topics || k.topic;
    END IF;

    CONTINUE WHEN v_text !~ ('\m' || v_kw || '\M');

    v_strength := v_strength + k.weight;

    IF k.topic IS NOT NULL AND NOT (k.topic = ANY (v_topics)) THEN
      v_topics := v_topics || k.topic;
    END IF;
    IF k.intent_type IS NOT NULL AND NOT (k.intent_type = ANY (v_intents)) THEN
      v_intents := v_intents || k.intent_type;
    END IF;
    v_city     := COALESCE(v_city, k.city);
    v_industry := COALESCE(v_industry, k.industry);
    v_stage    := COALESCE(v_stage, k.immigration_stage);

    CONTINUE WHEN k.country_id IS NULL;

    v_is_dest   := v_text ~ ('\m' || c_dest_markers   || '\s+' || v_kw || '\M');
    v_is_origin := v_text ~ ('\m' || c_origin_markers || '\s+' || v_kw || '\M');

    IF v_is_dest THEN
      v_country_explicit := COALESCE(v_country_explicit, k.country_id);
    ELSIF v_is_origin THEN
      v_origin := COALESCE(v_origin, k.country_id);
    ELSE
      v_country_fallback := COALESCE(v_country_fallback, k.country_id);
    END IF;
  END LOOP;

  -- Trust the author's explicit country tag over anything the text heuristic guessed.
  -- If they set `country_id`, that IS the destination.
  INSERT INTO public.path_content_tags AS t (
    kind, target_id, topics, intent_types, country_id, origin_country_id, city, industry,
    immigration_stage, language, author_id, business_id, entity_created_at,
    publisher_topics, publisher_country_id,
    match_strength, classifier_version, classified_at
  )
  VALUES (
    'short', p_short_id, v_topics, v_intents,
    COALESCE(v_short.country_id, v_country_explicit, v_country_fallback),
    v_origin, v_city, v_industry, v_stage,
    NULLIF(btrim(COALESCE(v_short.language, '')), ''),
    v_short.author_user_id, v_short.business_page_id, v_short.created_at,
    v_pub_topics, v_pub_country,
    least(v_strength, 999.99), v_classifier_version, now()
  )
  ON CONFLICT (kind, target_id) DO UPDATE SET
    topics = EXCLUDED.topics,
    intent_types = EXCLUDED.intent_types,
    country_id = EXCLUDED.country_id,
    origin_country_id = EXCLUDED.origin_country_id,
    city = EXCLUDED.city,
    industry = EXCLUDED.industry,
    immigration_stage = EXCLUDED.immigration_stage,
    language = EXCLUDED.language,
    author_id = EXCLUDED.author_id,
    business_id = EXCLUDED.business_id,
    entity_created_at = EXCLUDED.entity_created_at,
    publisher_topics = EXCLUDED.publisher_topics,
    publisher_country_id = EXCLUDED.publisher_country_id,
    match_strength = EXCLUDED.match_strength,
    classifier_version = EXCLUDED.classifier_version,
    classified_at = now();
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Path matching, extracted from paths_contextual_for_short so the hub can reuse the
-- exact same three-tier rule (exact with industry > intent and destination > destination
-- fallback) without a second copy of it. Pure function of the tags; STABLE.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_match_for_tags(p_country_id uuid, p_intent_types text[], p_industry text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_path public.paths;
  v_match text;
  v_stages jsonb;
BEGIN
  IF p_country_id IS NULL THEN RETURN NULL; END IF;

  SELECT * INTO v_path
  FROM public.paths p
  WHERE p.status = 'active'
    AND p.destination_country_id = p_country_id
    AND p_intent_types IS NOT NULL
    AND p.type = ANY (p_intent_types)
    AND p_industry IS NOT NULL
    AND p.industry IS NOT DISTINCT FROM p_industry
  ORDER BY p.type
  LIMIT 1;
  IF FOUND THEN v_match := 'exact_with_industry'; END IF;

  IF v_path.id IS NULL THEN
    SELECT * INTO v_path
    FROM public.paths p
    WHERE p.status = 'active'
      AND p.destination_country_id = p_country_id
      AND p_intent_types IS NOT NULL
      AND p.type = ANY (p_intent_types)
      AND p.industry IS NULL
    ORDER BY (p.type = 'move_to_country')::int, p.type
    LIMIT 1;
    IF FOUND THEN v_match := 'intent_and_destination'; END IF;
  END IF;

  IF v_path.id IS NULL THEN
    SELECT * INTO v_path
    FROM public.paths p
    WHERE p.status = 'active'
      AND p.destination_country_id = p_country_id
      AND p.type = 'move_to_country'
      AND p.industry IS NULL
    LIMIT 1;
    IF FOUND THEN v_match := 'destination_fallback'; END IF;
  END IF;

  IF v_path.id IS NULL THEN RETURN NULL; END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY x.position), '[]'::jsonb) INTO v_stages
  FROM (
    SELECT ps.slug, ps.title_pt, ps.title_en, ps.position
    FROM public.path_stages ps
    WHERE ps.path_id = v_path.id
      AND ps.slug <> 'comecar'
    ORDER BY ps.position
    LIMIT 4
  ) x;

  RETURN jsonb_build_object(
    'path', jsonb_build_object(
      'id', v_path.id,
      'slug', v_path.slug,
      'type', v_path.type,
      'title_pt', v_path.title_pt,
      'title_en', v_path.title_en,
      'icon', v_path.icon,
      'destination_country_id', v_path.destination_country_id,
      'destination_country', (SELECT name FROM public.countries WHERE id = v_path.destination_country_id),
      'destination_city', v_path.destination_city,
      'industry', v_path.industry
    ),
    'stages', v_stages,
    'match', v_match
  );
END;
$$;
REVOKE ALL ON FUNCTION public.paths_match_for_tags(uuid, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_match_for_tags(uuid, text[], text) TO authenticated;

-- Unchanged contract (per-viewer gate, lazy classification, same JSON); the matching now
-- goes through paths_match_for_tags. Version bound raised to 4 with the classifier.
CREATE OR REPLACE FUNCTION public.paths_contextual_for_short(p_short_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  t public.path_content_tags;
  v_match jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND
     OR NOT s.contextual_paths_enabled
     OR NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE kind = 'short' AND target_id = p_short_id AND classifier_version >= 4
  ) THEN
    PERFORM public.paths_classify_short(p_short_id, false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags
   WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND OR t.country_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_match := public.paths_match_for_tags(t.country_id, t.intent_types, t.industry);
  IF v_match IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object('found', true) || v_match;
END;
$$;

-- The admin backfill's notion of "pending" follows the classifier version.
CREATE OR REPLACE FUNCTION public.paths_admin_classify_pending_shorts(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_seen integer := 0;
  v_id uuid;
BEGIN
  PERFORM public.paths_admin_guard();

  FOR v_id IN
    SELECT s.id
    FROM public.shorts s
    LEFT JOIN public.path_content_tags t
      ON t.kind = 'short' AND t.target_id = s.id
    WHERE s.status = 'published'
      AND s.deleted_at IS NULL
      AND (t.target_id IS NULL OR t.classifier_version < 4)
    LIMIT greatest(1, least(COALESCE(p_limit, 100), 500))
  LOOP
    PERFORM public.paths_classify_short(v_id, false);
    v_seen := v_seen + 1;
  END LOOP;

  RETURN jsonb_build_object('classified', v_seen);
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. The hub's index on the search projection (header §5).
-- The expression is the one search_candidates_v1 already filters on, verbatim.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS search_documents_type_country_created_idx
  ON public.search_documents (entity_type, (public.paths_normalize_text(COALESCE(country, ''))), source_created_at DESC)
  WHERE deleted_at IS NULL AND visibility = 'public';

CREATE INDEX IF NOT EXISTS business_profiles_country_active_idx
  ON public.business_profiles (country_id)
  WHERE country_id IS NOT NULL AND status = 'active';

-- ---------------------------------------------------------------------------
-- 10. get_cached_short_context — what the Short is about (header §4).
-- VOLATILE because it classifies on demand. Viewer-independent by construction: the only
-- per-viewer check is "has a session". Returns nothing about a Short that is not public.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_cached_short_context(p_short_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_short public.shorts;
  t public.path_content_tags;
  v_dest uuid;
  v_dest_from text;
  v_dest_name text;
  v_origin_name text;
  v_topics text[];
  v_pub_topics text[];
  v_terms text[];
  v_basis text;
  v_query text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_short_id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR NOT s.contextual_paths_enabled THEN
    RETURN jsonb_build_object('found', false, 'reason', 'disabled');
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND
     OR v_short.status <> 'published'
     OR v_short.moderation_status <> 'approved'
     OR v_short.deleted_at IS NOT NULL
     OR v_short.visibility <> 'public' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE kind = 'short' AND target_id = p_short_id AND classifier_version >= 4
  ) THEN
    PERFORM public.paths_classify_short(p_short_id, false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false, 'reason', 'unclassified'); END IF;

  v_topics := COALESCE(t.topics, '{}'::text[]);
  v_pub_topics := COALESCE(t.publisher_topics, '{}'::text[]);

  IF t.country_id IS NOT NULL THEN
    v_dest := t.country_id; v_dest_from := 'video';
  ELSIF t.publisher_country_id IS NOT NULL THEN
    v_dest := t.publisher_country_id; v_dest_from := 'publisher';
  END IF;
  IF v_dest IS NOT NULL THEN
    SELECT c.name INTO v_dest_name FROM public.countries c WHERE c.id = v_dest;
  END IF;
  IF t.origin_country_id IS NOT NULL THEN
    SELECT c.name INTO v_origin_name FROM public.countries c WHERE c.id = t.origin_country_id;
  END IF;

  v_basis := CASE
    WHEN t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN 'video'
    WHEN v_dest IS NOT NULL OR cardinality(v_pub_topics) > 0 THEN 'publisher'
    ELSE 'popular'
  END;

  v_terms := public.paths_caption_terms(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, ''),
    CASE WHEN v_dest IS NULL THEN '{}'::text[] ELSE
      ARRAY(SELECT public.paths_normalize_text(k.keyword) FROM public.path_keywords k WHERE k.country_id = v_dest) END
  );

  -- The semantic query: only when the video itself carries meaning. A caption of one or
  -- two filler words would make the index return its nearest neighbours of nothing.
  IF cardinality(v_terms) >= 2 OR t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN
    v_query := left(btrim(concat_ws(' ',
      public.search_doc_clip(COALESCE(v_short.caption, ''), 240),
      v_short.category,
      CASE WHEN t.country_id IS NOT NULL THEN v_dest_name END,
      array_to_string(v_topics, ' ')
    )), 400);
    IF length(v_query) < 4 THEN v_query := NULL; END IF;
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'v', 1,
    'basis', v_basis,
    'destination', CASE WHEN v_dest IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_dest, 'name', v_dest_name, 'from', v_dest_from,
      'iso2', (SELECT iso2 FROM public.path_country_codes WHERE country_id = v_dest)) END,
    'origin', CASE WHEN t.origin_country_id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', t.origin_country_id, 'name', v_origin_name,
      'iso2', (SELECT iso2 FROM public.path_country_codes WHERE country_id = t.origin_country_id)) END,
    'city', t.city,
    'topics', to_jsonb(v_topics),
    'publisher_topics', to_jsonb(v_pub_topics),
    'terms', to_jsonb(v_terms),
    'query', v_query
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_cached_short_context(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cached_short_context(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 11. get_cached_short_hub — the ranked sections (header §4).
--
-- Candidate generation is a union of BOUNDED, index-backed legs:
--   • semantic refs from the Worker (AI Search), at most 40, validated here;
--   • destination by structured country (jobs, accommodation, events, scholarships,
--     Shorts) — a probe of search_documents_type_country_created_idx per (type, form);
--   • destination named in the text (groups like "Angolanos em França", specialists,
--     articles, posts, services) — the GIN lexeme index, newest first, capped per type;
--   • specialists located in the destination and their services (business_profiles);
--   • the Short's ORIGIN country's community groups;
--   • the caption's own words against the lexeme index;
--   • with no destination at all: the newest documents of the types the topics point to.
-- Every candidate is then hydrated from search_documents under the projection's public
-- visibility contract, scored, gated on having a real relation to the video (unless basis
-- is 'popular', which says so), capped per type and grouped into sections ordered by their
-- best score.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_cached_short_hub(p_short_id uuid, p_semantic jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_short public.shorts;
  t public.path_content_tags;

  c_types constant text[] := ARRAY['job','business','service','accommodation','community_group',
                                   'blog_post','post','event','scholarship','short'];
  -- Types whose `country` column is the DESTINATION (a code or a name). community_group's
  -- is the ORIGIN of its members and is matched separately.
  c_struct_types constant text[] := ARRAY['job','accommodation','event','scholarship','short'];
  c_lex_types constant text[] := ARRAY['community_group','business','service','blog_post','post','short'];
  c_sem_floor constant numeric := 3.6;   -- of 8: a semantic hit alone counts as related above this

  v_dest uuid;
  v_dest_from text;
  v_dest_scale numeric := 1.0;
  v_dest_code text;
  v_dest_names text[] := '{}';
  v_dest_forms text[] := '{}';
  v_dest_tsq tsquery;
  v_origin uuid;
  v_origin_code text;
  v_city text;
  v_topics text[];
  v_pub_topics text[];
  v_eff_topics text[];
  v_topic_scale numeric := 1.0;
  v_basis text;
  v_terms text[];
  v_terms_tsq tsquery;
  v_sem_strong boolean := false;
  v_sections jsonb;
  v_publisher jsonb;
  v_path jsonb;
  v_name text;
  q tsquery;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_short_id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR NOT s.contextual_paths_enabled THEN
    RETURN jsonb_build_object('found', false, 'reason', 'disabled');
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND
     OR v_short.status <> 'published'
     OR v_short.moderation_status <> 'approved'
     OR v_short.deleted_at IS NOT NULL
     OR v_short.visibility <> 'public' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false, 'reason', 'unclassified'); END IF;

  -- ---- context ----------------------------------------------------------------------
  v_topics := COALESCE(t.topics, '{}'::text[]);
  v_pub_topics := COALESCE(t.publisher_topics, '{}'::text[]);
  v_city := NULLIF(btrim(COALESCE(t.city, '')), '');

  IF t.country_id IS NOT NULL THEN
    v_dest := t.country_id; v_dest_from := 'video';
  ELSIF t.publisher_country_id IS NOT NULL THEN
    v_dest := t.publisher_country_id; v_dest_from := 'publisher'; v_dest_scale := 0.7;
  END IF;

  IF cardinality(v_topics) > 0 THEN
    v_eff_topics := v_topics;
  ELSE
    v_eff_topics := v_pub_topics; v_topic_scale := 0.5;
  END IF;

  v_basis := CASE
    WHEN t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN 'video'
    WHEN v_dest IS NOT NULL OR cardinality(v_pub_topics) > 0 THEN 'publisher'
    ELSE 'popular'
  END;

  IF v_dest IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_dest_code FROM public.path_country_codes pc WHERE pc.country_id = v_dest;
    SELECT COALESCE(array_agg(DISTINCT f), '{}'::text[]) INTO v_dest_names
    FROM (
      SELECT public.paths_normalize_text(c.name::text) AS f FROM public.countries c WHERE c.id = v_dest
      UNION
      SELECT public.paths_normalize_text(k.keyword) FROM public.path_keywords k
       WHERE k.country_id = v_dest AND k.is_active
    ) x
    WHERE length(f) >= 3;
    v_dest_forms := v_dest_names || CASE WHEN v_dest_code IS NULL THEN '{}'::text[] ELSE ARRAY[v_dest_code] END;
    FOREACH v_name IN ARRAY v_dest_names LOOP
      q := phraseto_tsquery('simple', v_name);
      CONTINUE WHEN q IS NULL OR numnode(q) = 0;
      v_dest_tsq := CASE WHEN v_dest_tsq IS NULL THEN q ELSE v_dest_tsq || q END;
    END LOOP;
  END IF;

  v_origin := t.origin_country_id;
  IF v_origin IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_origin_code FROM public.path_country_codes pc WHERE pc.country_id = v_origin;
  END IF;

  v_terms := public.paths_caption_terms(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, ''), v_dest_names);
  FOREACH v_name IN ARRAY v_terms LOOP
    q := plainto_tsquery('simple', v_name);
    CONTINUE WHEN q IS NULL OR numnode(q) = 0;
    v_terms_tsq := CASE WHEN v_terms_tsq IS NULL THEN q ELSE v_terms_tsq || q END;
  END LOOP;

  -- ---- the publishing page (public row only) ------------------------------------------
  IF v_short.business_page_id IS NOT NULL THEN
    SELECT jsonb_build_object(
             'id', b.id,
             'name', COALESCE(NULLIF(btrim(b.business_name), ''), b.name),
             'logo', b.logo_url,
             'category', COALESCE(b.category, b.categories[1]),
             'verified', COALESCE(b.is_verified, false),
             'link', '/specialists/' || b.id::text,
             'owner', b.owner_id)
      INTO v_publisher
      FROM public.business_profiles b
     WHERE b.id = v_short.business_page_id
       AND b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now());
  END IF;

  -- ---- the Path (same rule as the contextual card) -----------------------------------
  v_path := public.paths_match_for_tags(t.country_id, t.intent_types, t.industry);

  -- ---- candidates → score → sections --------------------------------------------------
  WITH sem AS (
    SELECT (e ->> 't') AS entity_type, (e ->> 'id')::uuid AS entity_id,
           least(8, greatest(0, (e ->> 's')::numeric)) AS s, ord
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END)
         WITH ORDINALITY AS x(e, ord)
    WHERE ord <= 40
      AND jsonb_typeof(e) = 'object'
      AND (e ->> 't') = ANY (c_types)
      AND (e ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
  ),
  c_sem AS (
    SELECT entity_type, entity_id FROM sem
  ),
  c_dest_struct AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_struct_types) AS ty, unnest(v_dest_forms) AS f,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND public.paths_normalize_text(COALESCE(d.country, '')) = f
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 25
    ) d
    WHERE v_dest IS NOT NULL
  ),
  c_dest_lex AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_lex_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_dest_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 40
    ) d
    WHERE v_dest_tsq IS NOT NULL
  ),
  c_biz AS (
    SELECT 'business'::text AS entity_type, b.id AS entity_id
    FROM public.business_profiles b
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND b.status = 'active'
    ORDER BY b.is_verified DESC NULLS LAST, b.created_at DESC
    LIMIT 30
  ),
  c_biz_services AS (
    SELECT 'service'::text AS entity_type, sv.id AS entity_id
    FROM public.services sv
    JOIN public.business_profiles b ON b.id = sv.business_id
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND b.status = 'active' AND sv.status = 'active'
    ORDER BY sv.created_at DESC
    LIMIT 30
  ),
  c_origin_groups AS (
    SELECT d.entity_type, d.entity_id
    FROM public.search_documents d
    WHERE v_origin_code IS NOT NULL
      AND d.entity_type = 'community_group'
      AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code
      AND d.deleted_at IS NULL AND d.visibility = 'public'
    ORDER BY d.source_created_at DESC
    LIMIT 20
  ),
  c_terms AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_terms_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 20
    ) d
    WHERE v_terms_tsq IS NOT NULL
  ),
  affinity AS (
    -- Which document types a topic points at, and how strongly (0..2).
    SELECT a.topic, a.entity_type, a.w
    FROM (VALUES
      ('jobs','job',2.0), ('cv','job',2.0), ('interviews','job',2.0), ('salaries','job',2.0),
      ('jobs','business',0.5), ('salaries','blog_post',0.5),
      ('accommodation','accommodation',2.0), ('neighbourhoods','accommodation',2.0),
      ('contracts','accommodation',2.0), ('cost_of_living','accommodation',1.5),
      ('visa','business',2.0), ('visa','service',1.5), ('visa','blog_post',0.5),
      ('documents','business',2.0), ('documents','service',1.5), ('documents','blog_post',0.5),
      ('legal','business',2.0), ('legal','service',1.5),
      ('taxes','business',1.0), ('banking','business',1.0), ('health','business',1.0), ('health','blog_post',0.5),
      ('business','business',1.5), ('business','service',1.0),
      ('universities','scholarship',2.0), ('scholarships','scholarship',2.0), ('student_life','scholarship',1.5),
      ('universities','blog_post',0.5), ('scholarships','blog_post',0.5),
      ('community','community_group',2.0), ('culture','community_group',1.0), ('culture','event',1.5),
      ('language','community_group',1.0), ('language','service',1.0),
      ('community','event',1.5), ('getting_started','blog_post',1.0), ('getting_started','business',1.0),
      ('getting_started','community_group',0.5), ('travel','accommodation',1.0), ('travel','event',1.0),
      ('travel','business',1.0), ('transport','blog_post',0.5)
    ) AS a(topic, entity_type, w)
    WHERE a.topic = ANY (v_eff_topics)
  ),
  type_affinity AS (
    SELECT entity_type, least(2.0, max(w)) * v_topic_scale AS w FROM affinity GROUP BY entity_type
  ),
  c_topic_latest AS (
    -- Only when the video names no destination: the newest documents of the types the
    -- topics point at. With a destination these would fail the relation gate anyway.
    SELECT d.entity_type, d.entity_id
    FROM type_affinity ta,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ta.entity_type
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 12
    ) d
    WHERE v_dest IS NULL AND ta.w > 0
  ),
  c_popular AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(ARRAY['job','business','accommodation','community_group','blog_post','event','scholarship','short']) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 6
    ) d
    WHERE v_basis = 'popular'
  ),
  cand AS (
    SELECT entity_type, entity_id FROM c_sem
    UNION SELECT entity_type, entity_id FROM c_dest_struct
    UNION SELECT entity_type, entity_id FROM c_dest_lex
    UNION SELECT entity_type, entity_id FROM c_biz
    UNION SELECT entity_type, entity_id FROM c_biz_services
    UNION SELECT entity_type, entity_id FROM c_origin_groups
    UNION SELECT entity_type, entity_id FROM c_terms
    UNION SELECT entity_type, entity_id FROM c_topic_latest
    UNION SELECT entity_type, entity_id FROM c_popular
  ),
  hydrated AS (
    SELECT d.entity_type, d.entity_id, d.owner_id, d.title, d.summary, d.category, d.country, d.city,
           d.thumbnail, d.link_path, d.source_created_at,
           public.paths_normalize_text(COALESCE(d.country, '')) AS country_norm,
           -- The country a structured-country document is about, in canonical form. For a
           -- group it is the members' ORIGIN, so it is not read as "about".
           CASE WHEN d.entity_type = ANY (c_struct_types) AND d.country IS NOT NULL
                THEN public.paths_resolve_country(d.country) END AS item_country,
           (v_dest IS NOT NULL AND d.entity_type = ANY (c_struct_types)
              AND public.paths_normalize_text(COALESCE(d.country, '')) = ANY (v_dest_forms)) AS dest_struct,
           -- Named anywhere in the indexed text …
           (v_dest_tsq IS NOT NULL AND d.lexeme @@ v_dest_tsq) AS dest_lex_any,
           -- … and named in the title or summary. A long article mentions many countries in
           -- passing; only the head of the document says what it is ABOUT.
           (v_dest_tsq IS NOT NULL
              AND to_tsvector('simple', d.title_norm || ' ' || public.paths_normalize_text(COALESCE(d.summary, ''))) @@ v_dest_tsq) AS dest_lex_head,
           (v_dest IS NOT NULL AND (
                 (d.entity_type = 'business' AND EXISTS (SELECT 1 FROM c_biz x WHERE x.entity_id = d.entity_id))
              OR (d.entity_type = 'service'  AND EXISTS (SELECT 1 FROM c_biz_services x WHERE x.entity_id = d.entity_id))
           )) AS biz_country,
           (v_origin_code IS NOT NULL AND d.entity_type = 'community_group'
              AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code) AS origin_match,
           (v_city IS NOT NULL AND public.paths_normalize_text(COALESCE(d.city, '')) = public.paths_normalize_text(v_city)) AS city_match,
           CASE WHEN v_terms_tsq IS NOT NULL THEN COALESCE(ts_rank_cd(d.lexeme, v_terms_tsq), 0) ELSE 0 END AS term_rank,
           (SELECT count(*) FROM unnest(v_terms) tm WHERE d.lexeme @@ plainto_tsquery('simple', tm)) AS term_hits,
           COALESCE((SELECT max(sm.s) FROM sem sm WHERE sm.entity_type = d.entity_type AND sm.entity_id = d.entity_id), 0) AS sem_s,
           COALESCE((SELECT ta.w FROM type_affinity ta WHERE ta.entity_type = d.entity_type), 0) AS affinity
    FROM cand c
    JOIN public.search_documents d ON d.entity_type = c.entity_type AND d.entity_id = c.entity_id
    WHERE d.deleted_at IS NULL
      AND d.visibility = 'public'
      AND d.entity_type = ANY (c_types)
      AND NOT (d.entity_type = 'short' AND d.entity_id = p_short_id)
      AND (d.entity_type <> 'business' OR v_short.business_page_id IS NULL OR d.entity_id <> v_short.business_page_id)
  ),
  judged AS (
    SELECT h.*,
      -- "About the destination": structurally, by location, or named in the head of the
      -- document. For short texts (a group's name, a specialist's page, a caption) any
      -- mention counts; for articles and posts only the head does.
      (h.dest_struct OR h.biz_country OR h.dest_lex_head
        OR (h.dest_lex_any AND h.entity_type NOT IN ('blog_post', 'post'))) AS dest_hit,
      -- A document that is plainly about ANOTHER country than the one the video names is
      -- not related to it, whatever words they share: a job in Angola is not "trabalho em
      -- Portugal". Only when the destination comes from the video itself — the publisher's
      -- location is a hint, not a statement.
      (v_dest_from = 'video' AND (
           (h.item_country IS NOT NULL AND h.item_country <> v_dest)
        OR (h.entity_type = 'community_group' AND NOT h.dest_lex_any)
      )) AS conflict
    FROM hydrated h
  ),
  scored AS (
    SELECT j.*,
      (CASE WHEN j.dest_struct THEN 3.0
            WHEN j.biz_country THEN 2.5
            WHEN j.entity_type = 'community_group' AND j.dest_lex_any THEN 3.0
            WHEN j.dest_lex_head THEN 2.0
            WHEN j.dest_lex_any THEN (CASE WHEN j.entity_type IN ('blog_post', 'post') THEN 0.8 ELSE 2.0 END)
            ELSE 0 END) * v_dest_scale
      + CASE WHEN j.origin_match THEN (CASE WHEN j.dest_hit THEN 1.5 ELSE 0.8 END) ELSE 0 END
      + CASE WHEN j.city_match THEN 1.0 ELSE 0 END
      + j.affinity
      + least(1.0, j.term_rank * 10) * 1.5
      + (j.sem_s / 8.0) * 3.0
      + 0.5 * exp(-ln(2) * greatest(0, extract(epoch FROM (now() - COALESCE(j.source_created_at, now()))) / 86400.0) / 90.0)
      AS score,
      (NOT j.conflict AND (
           j.dest_hit
        OR j.origin_match
        OR j.sem_s >= c_sem_floor
        -- Shared words: two of them when the video names a destination the document does
        -- not, one when there is no destination to disagree with.
        OR j.term_hits >= (CASE WHEN v_dest_from = 'video' THEN 2 ELSE 1 END)
        OR (j.affinity > 0 AND v_dest IS NULL)
      )) AS related,
      CASE WHEN j.dest_hit THEN 'destination'
           WHEN j.origin_match THEN 'origin'
           WHEN j.sem_s >= c_sem_floor THEN 'semantic'
           WHEN j.term_hits > 0 THEN 'terms'
           WHEN j.affinity > 0 THEN 'topic'
           ELSE 'popular' END AS why
    FROM judged j
  ),
  capped AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY sc.entity_type ORDER BY sc.score DESC, sc.source_created_at DESC, sc.entity_id) AS rn
    FROM scored sc
    WHERE (v_basis = 'popular' AND NOT sc.conflict) OR sc.related
  ),
  items AS (
    SELECT c.*
    FROM capped c
    WHERE c.rn <= CASE c.entity_type
      WHEN 'community_group' THEN 8
      WHEN 'job' THEN 4 WHEN 'business' THEN 4 WHEN 'accommodation' THEN 4
      WHEN 'blog_post' THEN 4 WHEN 'post' THEN 4 WHEN 'short' THEN 4
      WHEN 'service' THEN 3 WHEN 'event' THEN 3 WHEN 'scholarship' THEN 3
      ELSE 0 END
  ),
  sections AS (
    SELECT i.entity_type,
           max(i.score) AS top,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             't', i.entity_type,
             'id', i.entity_id,
             'title', left(i.title, 140),
             'summary', NULLIF(left(btrim(regexp_replace(regexp_replace(
                 replace(replace(replace(COALESCE(i.summary, ''), '&nbsp;', ' '), '&amp;', '&'), '&quot;', '"'),
                 '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 140), ''),
             'category', NULLIF(left(i.category, 60), ''),
             -- For a group the stored country is its members' ORIGIN, so it is sent as
             -- `origin` (the code) and never as the place the group is about.
             'country', CASE WHEN i.item_country IS NOT NULL
                             THEN (SELECT c.name FROM public.countries c WHERE c.id = i.item_country) END,
             'city', NULLIF(left(i.city, 60), ''),
             'thumbnail', i.thumbnail,
             'link', i.link_path,
             'owner', i.owner_id,
             'why', i.why,
             'origin', CASE WHEN i.entity_type = 'community_group' THEN i.country_norm END,
             'created', i.source_created_at
           )) ORDER BY i.score DESC, i.source_created_at DESC, i.entity_id) AS items
    FROM items i
    GROUP BY i.entity_type
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('key', s2.entity_type, 'items', s2.items)
           ORDER BY s2.top DESC,
                    array_position(ARRAY['job','business','accommodation','community_group','blog_post',
                                         'service','event','scholarship','post','short'], s2.entity_type)),
         '[]'::jsonb)
    INTO v_sections
  FROM sections s2;

  -- A strong semantic hit is a relation to the video's meaning even when no keyword fired.
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END) e
    WHERE jsonb_typeof(e) = 'object'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
      AND (e ->> 's')::numeric >= c_sem_floor
  ) INTO v_sem_strong;
  IF v_basis = 'popular' AND v_sem_strong AND v_sections <> '[]'::jsonb THEN v_basis := 'video'; END IF;

  RETURN jsonb_build_object(
    'found', true,
    'v', 1,
    'basis', v_basis,
    'short', jsonb_build_object('id', v_short.id, 'author', v_short.author_user_id),
    'context', jsonb_build_object(
      'destination', CASE WHEN v_dest IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_dest, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_dest),
        'iso2', upper(v_dest_code), 'from', v_dest_from, 'link', '/countries/' || v_dest::text) END,
      'origin', CASE WHEN v_origin IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_origin, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_origin),
        'iso2', upper(v_origin_code)) END,
      'city', v_city,
      'topics', to_jsonb(v_topics),
      'publisher_topics', to_jsonb(v_pub_topics)
    ),
    'path', v_path,
    'publisher', v_publisher,
    'sections', v_sections,
    'generated_at', now()
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_cached_short_hub(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cached_short_hub(uuid, jsonb) TO authenticated;
