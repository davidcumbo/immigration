-- Permitir que visitantes SEM SESSAO vejam as paginas de conteudo publico.
-- Regra que guia tudo abaixo: o anonimo ganha LEITURA do que ja e publico e
-- NADA MAIS. A escrita anonima foi revogada por completo na migration anterior.

-- ---------------------------------------------------------------------------
-- profiles: o feed mostra nome/avatar do autor, mas a tabela guarda email,
-- data de nascimento, genero, estado de banimento, etc. RLS e por LINHA, nao
-- por coluna — a ferramenta certa aqui e privilegio ao nivel da COLUNA.
-- O anon perde o SELECT sobre a tabela inteira e recebe-o apenas nas colunas
-- de apresentacao publica. Assim `select=email` devolve 401 mesmo que alguem
-- o tente a mao com a chave anon (que e publica, esta no bundle).
-- `authenticated` mantem acesso a tabela toda, como antes.
-- ---------------------------------------------------------------------------
revoke select on public.profiles from anon;
grant select (
  id, username, full_name, avatar_url, bio, created_at, role,
  continent, country, current_city,
  origin_continent, origin_country, origin_city,
  spoken_languages, profession, interests,
  platform_role, leadership_country_id, leadership_city, community_visas
) on public.profiles to anon;

-- Mesmas LINHAS que um utilizador autenticado ja via (a policy existente e
-- `USING (true)` para authenticated); a diferenca fica toda nas colunas.
create policy "profiles_select_anon" on public.profiles
  for select to anon
  using (true);

-- ---------------------------------------------------------------------------
-- events: a pagina /eventos e publica, mas o anon nem SELECT tinha (dava 401).
-- A pagina le apenas o participant_count desnormalizado em events, por isso
-- event_participants continua fechado ao anonimo.
-- ---------------------------------------------------------------------------
grant select on public.events to anon;
create policy "events_select_public" on public.events
  for select to anon
  using (true);

-- ---------------------------------------------------------------------------
-- market_items: so anuncios ATIVOS ficam visiveis sem sessao.
-- ---------------------------------------------------------------------------
create policy "market_items_select_public" on public.market_items
  for select to anon
  using (status = 'active');

-- ---------------------------------------------------------------------------
-- accommodation_photos: as fotos so eram visiveis ao dono e ao admin — ou seja,
-- a galeria de um alojamento ATIVO estava vazia ate para utilizadores com
-- sessao. Corrige isso para toda a gente, ligando a visibilidade da foto a
-- visibilidade do alojamento a que pertence.
-- ---------------------------------------------------------------------------
create policy "accommodation_photos_select_public" on public.accommodation_photos
  for select to public
  using (
    exists (
      select 1 from public.accommodations a
      where a.id = accommodation_photos.accommodation_id
        and a.status = 'active'
    )
  );
