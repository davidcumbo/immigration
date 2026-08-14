-- Indices identicos confirmados por definicao (nao por nome) via pg_indexes.
-- Nos 3 primeiros casos o indice "idx_" e uma copia solta de um indice que ja
-- existe para dar suporte a uma constraint UNIQUE/PK — dropar so a copia, nunca
-- o indice que sustenta a constraint.
drop index if exists public.idx_business_profiles_public_id;   -- duplica business_profiles_public_id_key (UNIQUE)
drop index if exists public.idx_group_members_group_user;       -- duplica group_members_group_id_user_id_key (UNIQUE)
drop index if exists public.idx_journey_notes_user_id;          -- duplica journey_notes_pkey
drop index if exists public.idx_profiles_username;              -- duplica profiles_username_key (UNIQUE)

-- Par sem constraint por tras — ambos plain btree (author_id, created_at desc)
-- em posts, criados por migrations diferentes. Mantem-se so um.
drop index if exists public.idx_posts_author_created;
