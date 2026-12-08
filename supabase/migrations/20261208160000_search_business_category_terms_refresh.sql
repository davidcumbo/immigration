-- Refresh search_business_category_terms from locale labels (pt/en/es/fr).
-- Regenerated after French UI wording changed category cognates.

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
      ('consultant', 'Consultor Consultant Conseiller'),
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
      ('goldenVisa', 'Visto Gold Golden Visa Visa Dorada Visa doré'),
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
grant execute on function public.search_business_category_terms(text[]) to anon, authenticated, service_role;
