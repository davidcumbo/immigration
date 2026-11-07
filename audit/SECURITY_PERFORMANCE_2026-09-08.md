# Auditoria de seguran?a e performance ? 7/8 de setembro de 2026

Auditoria do c?digo e das depend?ncias, com corre??es locais, testes automatizados e verifica??es limitadas em produ??o. N?o ? uma certifica??o de aus?ncia de vulnerabilidades. As corre??es desta auditoria n?o foram publicadas pelo agente; a migra??o SQL foi validada com ROLLBACK e precisa ser aplicada permanentemente em uma publica??o autorizada.

## Achados e corre??es

| Prioridade | Achado | Corre??o e evid?ncia |
| --- | --- | --- |
| Alta | A fun??o SECURITY DEFINER get_turismo_post_by_id concedia EXECUTE ao papel anon e n?o exigia sess?o nem verificava bloqueios. A defini??o e o privil?gio foram confirmados nos metadados do banco. | Nova migra??o 20260908010000_harden_story_lookup.sql exige auth.uid(), revoga PUBLIC/anon e reutiliza users_are_blocked. Teste transacional verificou os privil?gios, a recusa sem sess?o e a execu??o autenticada para um ID inexistente. Acesso HTTP an?nimo a dados reais n?o foi explorado. |
| Alta | Upload multipart confiava no Content-Length antes de carregar o formul?rio; corpo sem esse cabe?alho podia exceder o limite antes da valida??o do arquivo. | Leitura real de bytes limitada a 25 MiB + 1 MiB de envelope, cancelamento do stream excessivo e respostas 413/400. Testes incluem aus?ncia e subdeclara??o do tamanho. |
| Alta | Falha ou resposta inv?lida na consulta de bloqueio administrativo era interpretada como conta liberada no Worker e Node. | Opera??o agora ? interrompida; apenas uma resposta booleana v?lida permite decidir. Testes cobrem erro de rede, HTTP 503, formatos inv?lidos e true/false. Uma indisponibilidade dessa consulta agora impede temporariamente as opera??es protegidas. |
| M?dia | Respostas HTTP privadas cache?veis n?o distinguiam tokens, criando risco de reutiliza??o ap?s troca de conta no mesmo navegador. | Vary: Authorization nos cinco GETs privados cache?veis; testes de cabe?alhos. Documentos privados assinados usam private, no-store. C?pias previamente baixadas n?o s?o removidas por essa mudan?a. |
| M?dia | Chaves JWKS conhecidas permaneciam indefinidamente no cache local; entradas JWT null/exp inv?lido n?o eram rejeitadas adequadamente. | Cache de chaves com limite de dez minutos, refresh compartilhado entre chamadas concorrentes, rejei??o antecipada de estruturas/expira??o inv?lidas. Verifica??o remota e cache de autoriza??o de 60 segundos preservados. Testes usam assinaturas ES256 reais, rota??o e concorr?ncia. |
| M?dia | O limite de sa?da do modelo de geração s? era enviado quando o cliente informava maxOutputTokens. | Teto de 8192 tokens sempre enviado no Worker e Node; valores informados continuam limitados. Testes cobrem configura??o ausente/inv?lida e extremos. |
| Vari?vel | npm audit inicial: 7 entradas vulner?veis, incluindo depend?ncias encadeadas; 1 alta e 6 moderadas. | Tiptap alinhado em 3.31.3; atualiza??o de Browserslist e fflate; override de qs 6.16.0 para evitar a restri??o vulner?vel do Express 4. Auditoria final: zero avisos conhecidos. |
| Controle preventivo | Novo renderizador de sondagens j? sanitizava HTML, mas faltavam registro no security gate e teste do ponto de renderiza??o. | Sanitizador existente preservado, ponto revisado registrado e teste de renderiza??o real contra script, onerror e javascript:. N?o foi confirmado XSS nesse componente. |

A valida??o tamb?m exigiu completar a tipagem da nova RPC e tr?s tradu??es ausentes. Altera??es paralelas do usu?rio foram preservadas; o workspace e o HEAD mudaram durante a auditoria.

## Performance

- Build de produ??o conclu?do com sucesso ap?s alinhar os pacotes Tiptap.
- JavaScript inicial referenciado no index.html: **234,9 KiB gzip**, or?amento de **300 KiB**.
- CSS inicial: **29,9 KiB gzip**.
- Maior m?dulo sob demanda: **PinMapView, 249,2 KiB gzip**, acima da meta por m?dulo de 200 KiB. O mapa n?o pertence ao carregamento inicial; permanece um ponto de aten??o para dispositivos lentos.
- JWKS concorrentes compartilham uma requisi??o, evitando chamadas desnecess?rias ? autentica??o durante atualiza??o das chaves.
- Os testes existentes cobrem limites de p?ginas, volume de mensagens, isolamento por sess?o, cache e limites de concorr?ncia do Worker.
- Duas requisi??es pontuais em produ??o observaram aproximadamente 265 ms na p?gina inicial e 221 ms na recusa do chat an?nimo. Isso n?o representa benchmark, Core Web Vitals ou percentis sob carga.

## Valida??o e limites

**Resultado final: 1.229 testes aprovados em 84 arquivos; lint, TypeScript do Worker, security:check e build de produ??o aprovados.**

O relat?rio dos testes finais est? em tests-final.log; lint-final.log e worker-types-final.log registram a checagem de tipos. security-final.log registra os controles de c?digo, rotas e consultas. npm-audit-final.json registra a auditoria das depend?ncias. bundle-final.log registra o tamanho do build v?lido.

A consulta de metadados n?o encontrou tabelas normais/particionadas no schema public com RLS desabilitado. Isso n?o comprova que todas as pol?ticas RLS existentes estejam corretas. A p?gina inicial apresentou CSP, HSTS, nosniff e X-Frame-Options; POST /api/chat sem autentica??o retornou 401 com no-store. Os detalhes est?o em 2026-09-07-live-checks.json.

A execu??o de story-lookup-validation.sql recebeu HTTP 201 e foi revertida integralmente. O resultado est? em story-lookup-validation-result.json. O filtro bilateral usa a fun??o central de bloqueios; este teste n?o criou dois usu?rios ou fixtures para simular todos os casos de bloqueio.

N?o foram realizados teste de carga distribu?da, medi??o em navegador/dispositivo real, revis?o exaustiva de todas as pol?ticas/RPCs, auditoria completa de segredos do hist?rico Git, pentest integral ou publica??o. O scanner npm cobre avisos conhecidos no momento da consulta e n?o detecta toda falha de l?gica.

## Refer?ncias t?cnicas

- [PostgreSQL: seguran?a de fun??es SECURITY DEFINER e privil?gios PUBLIC](https://www.postgresql.org/docs/current/sql-createfunction.html).
- [Supabase: cache, rota??o e revoga??o de chaves JWT](https://supabase.com/docs/guides/auth/signing-keys).
- [MDN: Vary e separa??o de respostas em cache](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Vary).
- [Tiptap: GHSA-cp6q-959q-f8rh](https://github.com/advisories/GHSA-cp6q-959q-f8rh).
- [qs: GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g).
