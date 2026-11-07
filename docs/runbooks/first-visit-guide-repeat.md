# Repetir o guia da primeira vez para todos

Quando o dono pede que o guia comece outra vez para todos os utilizadores (feito em 2026-11-07: "repita guia para
todos usuarios", depois do ajuste do desfocado). O progresso vive em DOIS sítios e conta "concluído de um dos lados é
concluído" (`mergeGuideProgress`), por isso limpar só a base de dados não chega: um dispositivo com a cópia antiga
devolvê-la-ia. Por esta ordem:

1. **Código**: subir `GUIDE_EPOCH` em `src/guide/core.ts`. Uma cópia do dispositivo escrita com uma época mais antiga
   é ignorada. Testes + build + publicar o site (as três apps partilham o código: immitrip.com, Ads e Business).
2. **Cópia de segurança**: guardar as linhas de `public.first_visit_guide_progress` (JSON) fora da base de dados,
   por exemplo em `Documents\HIMMIH-copias-de-seguranca`. Contêm ids de utilizadores: não vão para o repositório.
3. **Limpar**: `delete from public.first_visit_guide_progress;` — só depois de o passo 1 estar em produção (se fosse
   antes, um dispositivo com a cópia antiga voltaria a dar tudo por feito). Não há nada mais a apagar: o guia não
   tem outras tabelas e o "Mais tarde" só vale até à visita seguinte.
4. **Verificar**: `select count(*) from public.first_visit_guide_progress` → 0; numa conta de teste, o primeiro
   balão do Feed volta a aparecer.

## Desfazer

Repor as linhas da cópia do passo 2:
`insert into public.first_visit_guide_progress (user_id, chapter, step, done, updated_at)
 select user_id, chapter, step, done, updated_at from jsonb_populate_recordset(null::public.first_visit_guide_progress, '<json>'::jsonb)
 on conflict (user_id, chapter) do nothing;`
Os dispositivos continuam a ignorar a cópia antiga (a época mantém-se), mas a base de dados manda: o guia lê-a.
Para calar o guia sem perder nada: `update public.platform_settings set bool_value = false where key = 'first_visit_guide_enabled';`
