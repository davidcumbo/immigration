-- Search: the directories find in the index what they used to find in the browser.
--
-- The directories (specialists, services, the market, ...) now search on the server, through the
-- platform's index (search_documents, GET /api/search) instead of filtering a downloaded table.
-- Three things they used to match were not in the index:
--
--   * a specialist by the NAME of their category — "advogado" for a page whose category is the
--     key `lawyer` (the browser compared the translated label). The index held only the key.
--   * a service by the name of the business that offers it.
--   * a market item by the name of its seller.
--
-- 1. search_business_category_terms(): each category key with its name in pt/en/es/fr, generated
--    from the locale files by scripts/generate-search-category-terms.mjs (its test fails when a
--    key or a name changes, so this cannot drift silently). Free-text categories need nothing:
--    they are already text in the document.
-- 2. search_project_entity(): the LIVE definition (20261006120000_paths_content_tags.sql, read
--    with pg_get_functiondef on 2026-10-06) with three branches extended — business (category
--    names), service (business name), market_item (seller name; the listing's "[cat:…][cur:…]"
--    suffix is no longer indexed or shown as its summary). Every other line is unchanged.
-- 3. A renamed business re-projects its services; a renamed account re-projects its listings.
-- 4. Backfill: every business, service and market item is projected again (10, 8 and 1 rows on
--    2026-10-06; at volume, run it in batches).

-- ---------------------------------------------------------------------------
-- 1. Category names
-- ---------------------------------------------------------------------------
create or replace function public.search_business_category_terms(p_categories text[])
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select string_agg(l.terms, ' ' order by l.key)
    from (select distinct unnest(coalesce(p_categories, '{}'::text[])) as key) c
    join (values
      ('lawyer', 'Advogado Lawyer Abogado Avocat'),
      ('consultant', 'Consultor Consultant'),
      ('travelAgency', 'Agência de Viagens Travel Agency Agencia de Viajes Agence de voyage'),
      ('mentorshipCategory', 'Mentoria Mentorship Mentoría Mentorat'),
      ('education', 'Educação Education Educación Éducation'),
      ('realEstate', 'Imobiliário Real Estate Bienes Raíces Immobilier'),
      ('translation', 'Tradução Translation Traducción Traduction'),
      ('taxAdvisor', 'Consultor Fiscal Tax Advisor Asesor Fiscal Conseiller fiscal'),
      ('recruitment', 'Recrutamento Recruitment Reclutamiento Recrutement'),
      ('insurance', 'Seguros Insurance Assurance'),
      ('logistics', 'Logística Logistics Logistique'),
      ('healthAndWellness', 'Saúde e Bem-estar Health & Wellness Salud y Bienestar Santé et bien-être'),
      ('relocation', 'Relocação Relocation Reubicación Relocalisation'),
      ('legalAdvisory', 'Assessoria Jurídica Legal Advisory Asesoría Legal Conseil juridique'),
      ('visaSpecialist', 'Especialista em Vistos Visa Specialist Especialista en Visas Spécialiste des visas'),
      ('itServices', 'Serviços de TI IT Services Servicios de TI Services informatiques'),
      ('accounting', 'Contabilidade Accounting Contabilidad Comptabilité'),
      ('marketing', 'Marketing'),
      ('investments', 'Investimentos Investments Inversiones Investissements'),
      ('digitalNomads', 'Nómades Digitais Digital Nomads Nómadas Digitales Nomades numériques'),
      ('internationalTaxation', 'Tributação Internacional International Taxation Tributación Internacional Fiscalité internationale'),
      ('doubleTaxation', 'Dupla Tributação Double Taxation Doble Tributación Double imposition'),
      ('expatFinances', 'Finanças para Expatriados Expat Finances Finanzas para Expatriados Finances des expatriés'),
      ('bankAccounts', 'Contas Bancárias Bank Accounts Cuentas Bancarias Comptes bancaires'),
      ('expatCoaching', 'Coaching para Expatriados Expat Coaching Coaching pour expatriés'),
      ('culturalIntegration', 'Integração Cultural Cultural Integration Integración Cultural Intégration culturelle'),
      ('psychologicalSupport', 'Apoio Psicológico Psychological Support Apoyo Psicológico Soutien psychologique'),
      ('expatConcierge', 'Concierge para Expatriados Expat Concierge Conserjería para Expatriados Conciergerie pour expatriés'),
      ('networking', 'Networking Réseautage'),
      ('internationalCareer', 'Carreira Internacional International Career Carrera Internacional Carrière internationale'),
      ('localEmployability', 'Empregabilidade Local Local Employability Empleabilidad Local Employabilité locale'),
      ('spouseSupport', 'Apoio ao Cônjuge Spouse Support Apoyo al Cónyuge Soutien au conjoint'),
      ('internationalBusiness', 'Negócios Internacionais International Business Negocios Internacionales Commerce international'),
      ('housingRelocation', 'Relocação Habitacional Housing Relocation Reubicación de Vivienda Relogement'),
      ('temporaryRental', 'Aluguel Temporário Temporary Rental Alquiler Temporal Location temporaire'),
      ('homeSetup', 'Instalação Doméstica Home Setup Instalación del Hogar Installation domestique'),
      ('internationalSchools', 'Escolas Internacionais International Schools Escuelas Internacionales Écoles internationales'),
      ('childcare', 'Cuidado Infantil Childcare Garde d''enfants'),
      ('internationalInsurance', 'Seguro Internacional International Insurance Assurance internationale'),
      ('healthSystems', 'Sistemas de Saúde Health Systems Sistemas de Salud Systèmes de santé'),
      ('internationalMoving', 'Mudança Internacional International Moving Mudanza Internacional Déménagement international'),
      ('petRelocation', 'Relocação de Animais Pet Relocation Reubicación de Mascotas Relocalisation d''animaux'),
      ('storage', 'Armazenamento Storage Almacenamiento Stockage'),
      ('citizenship', 'Cidadania Citizenship Ciudadanía Citoyenneté'),
      ('goldenVisa', 'Visto Gold Golden Visa Visa Dorada'),
      ('compliance', 'Conformidade Compliance Cumplimiento Conformité'),
      ('remoteWork', 'Trabalho Remoto Remote Work Trabajo Remoto Travail à distance'),
      ('coworking', 'Coworking'),
      ('digitalTools', 'Ferramentas Digitais Digital Tools Herramientas Digitales Outils numériques'),
      ('immigrationAutomation', 'Automação de Imigração Immigration Automation Automatización de Inmigración Automatisation de l''immigration'),
      ('lifestylePlanning', 'Planeamento de Estilo de Vida Lifestyle Planning Planificación de Estilo de Vida Planification du mode de vie'),
      ('diversityInclusion', 'Diversidade e Inclusão Diversity & Inclusion Diversidad e Inclusión Diversité et inclusion')
    ) as l(key, terms) on l.key = c.key;
$$;
revoke all on function public.search_business_category_terms(text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The projection
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_project_entity(p_entity_type text, p_entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_visible boolean := false;
  v_owner uuid;
  v_title text;
  v_summary text;
  v_extra text;
  v_category text;
  v_country text;
  v_city text;
  v_language text;
  v_thumb text;
  v_link text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF p_entity_id IS NULL THEN RETURN; END IF;

  -- Delegated: soft delete makes this branch's visibility rule non-trivial, and it is the
  -- one branch another team actively adds state columns to.
  IF p_entity_type = 'help_request' THEN
    PERFORM public.search_project_help_request(p_entity_id);
    RETURN;
  END IF;

  CASE p_entity_type
    WHEN 'profile' THEN
      SELECT p.id,
             NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now()),
             p.full_name, p.bio,
             concat_ws(' ', p.username, p.profession,
                       array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
                       array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')),
             p.profession, coalesce(p.country, p.origin_country),
             coalesce(p.current_city, p.origin_city), p.preferred_language,
             p.avatar_url, '/profile/' || p.id::text, p.created_at, p.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.profiles p WHERE p.id = p_entity_id;

    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce(p.moderated_at, p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;

    WHEN 'community_group' THEN
      SELECT g.created_by, true, g.name, g.description,
             concat_ws(' ', g.category, g.country_code), g.category, g.country_code,
             g.banner_url, '/chat-group/' || g.id::text, g.created_at, g.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_thumb, v_link, v_created, v_updated
        FROM public.community_groups g WHERE g.id = p_entity_id;

    WHEN 'business' THEN
      SELECT b.owner_id,
             b.status = 'active'
               AND (b.deactivated_until IS NULL OR b.deactivated_until < now()),
             coalesce(b.business_name, b.name), b.bio,
             concat_ws(' ', b.category, array_to_string(coalesce(b.categories, '{}'::text[]), ' '),
                       b.address, b.public_id,
                       public.search_business_category_terms(array_append(coalesce(b.categories, '{}'::text[]), b.category))),
             coalesce(b.category, b.categories[1]), b.address, b.logo_url,
             '/specialists/' || b.id::text, b.created_at, coalesce(b.updated_at, b.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_city,
             v_thumb, v_link, v_created, v_updated
        FROM public.business_profiles b WHERE b.id = p_entity_id;

    WHEN 'service' THEN
      SELECT b.owner_id, s.status = 'active',
             coalesce(nullif(btrim(s.title), ''), s.name), s.description,
             concat_ws(' ', s.duration, coalesce(b.business_name, b.name)),
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
             s.created_at, coalesce(s.moderated_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_link, v_created, v_updated
        FROM public.services s
        LEFT JOIN public.business_profiles b ON b.id = s.business_id
       WHERE s.id = p_entity_id;

    WHEN 'job' THEN
      -- HIMMIH Talent: only open jobs of active organizations are visible.
      SELECT j.created_by, public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at), j.title, j.description,
             concat_ws(' ', j.city, j.country_code, o.name), j.country_code, j.city,
             '/jobs/' || j.id::text, coalesce(j.published_at, j.created_at), j.updated_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.talent_jobs j JOIN public.organizations o ON o.id = j.organization_id
       WHERE j.id = p_entity_id;

    WHEN 'accommodation' THEN
      SELECT a.owner_id, a.status = 'active', a.title, a.description,
             concat_ws(' ', a.property_type, a.location_city, a.location_country,
                       array_to_string(coalesce(a.amenities, '{}'::text[]), ' ')),
             a.property_type, a.location_country, a.location_city,
             (coalesce(a.images, '{}'::text[]))[1],
             '/accommodations/' || a.id::text, a.created_at,
             coalesce(a.moderated_at, a.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_thumb, v_link, v_created, v_updated
        FROM public.accommodations a WHERE a.id = p_entity_id;

    WHEN 'scholarship' THEN
      SELECT true, s.title, s.requirements,
             concat_ws(' ', s.provider, s.education_level, s.funding_type, s.country),
             s.education_level, s.country, '/statistics/' || s.id::text,
             s.created_at, s.created_at
        INTO v_visible, v_title, v_summary, v_extra, v_category, v_country, v_link,
             v_created, v_updated
        FROM public.scholarships s WHERE s.id = p_entity_id;

    WHEN 'event' THEN
      SELECT e.organizer_id, true, e.title, e.description,
             concat_ws(' ', e.category, e.venue_name, e.address, e.city, c.name),
             e.category, c.name, e.city, '/eventos/' || e.id::text,
             e.created_at, e.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_link, v_created, v_updated
        FROM public.events e
        LEFT JOIN public.countries c ON c.id = e.country_id
       WHERE e.id = p_entity_id;

    WHEN 'market_item' THEN
      SELECT m.seller_id, m.status = 'active', m.name,
             regexp_replace(coalesce(m.description, ''), '\s*(\[cat:[a-z_]+\])?(\[cur:[A-Z]+\])?\s*$', ''),
             concat_ws(' ', m.category, p.full_name, p.username),
             m.category, m.image, '/market/' || m.id::text, m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m
        LEFT JOIN public.profiles p ON p.id = m.seller_id
       WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, array_to_string(coalesce(s.hashtags, '{}'::text[]), ' '),
                       s.route_phrase, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;

    WHEN 'turismo_journey' THEN
      SELECT t.user_id, t.status = 'published', t.title, t.description, t.objective,
             t.media_url, '/turismo/jornada/' || t.id::text, t.created_at,
             coalesce(t.updated_at, t.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.turismo_journeys t WHERE t.id = p_entity_id;

    WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;

    ELSE
      RETURN;
  END CASE;

  IF NOT FOUND OR NOT coalesce(v_visible, false) THEN
    PERFORM public.search_doc_remove(p_entity_type, p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      p_entity_type, p_entity_id, v_owner, v_title, v_summary, v_extra,
      v_category, v_country, v_city, v_language, 'public', v_thumb, v_link,
      v_created, v_updated
    );
  END IF;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Names other rows carry
-- ---------------------------------------------------------------------------
create or replace function public.search_sync_business_services()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  -- A service's search text carries its business's name.
  for v_id in select s.id from public.services s where s.business_id = new.id loop
    perform public.search_project_entity('service', v_id);
  end loop;
  return null;
end;
$$;
revoke all on function public.search_sync_business_services() from public, anon, authenticated;

drop trigger if exists search_sync_business_services on public.business_profiles;
create trigger search_sync_business_services
  after update of business_name, name on public.business_profiles
  for each row
  when (old.business_name is distinct from new.business_name or old.name is distinct from new.name)
  execute function public.search_sync_business_services();

create or replace function public.search_sync_seller_listings()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  -- A market item's search text carries its seller's name.
  for v_id in select m.id from public.market_items m where m.seller_id = new.id loop
    perform public.search_project_entity('market_item', v_id);
  end loop;
  return null;
end;
$$;
revoke all on function public.search_sync_seller_listings() from public, anon, authenticated;

drop trigger if exists search_sync_seller_listings on public.profiles;
create trigger search_sync_seller_listings
  after update of full_name, username on public.profiles
  for each row
  when (old.full_name is distinct from new.full_name or old.username is distinct from new.username)
  execute function public.search_sync_seller_listings();

-- ---------------------------------------------------------------------------
-- 4. Backfill
-- ---------------------------------------------------------------------------
do $backfill$
declare
  v_id uuid;
begin
  for v_id in select b.id from public.business_profiles b loop
    perform public.search_project_entity('business', v_id);
  end loop;
  for v_id in select s.id from public.services s loop
    perform public.search_project_entity('service', v_id);
  end loop;
  for v_id in select m.id from public.market_items m loop
    perform public.search_project_entity('market_item', v_id);
  end loop;
end;
$backfill$;
