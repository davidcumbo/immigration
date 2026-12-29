# Fase 2 — capacidades de cópia do Muse para o Panfilo

**Data:** 28 de dezembro de 2026
**Branch:** `feat/fase2-capacidades-muse` (PR em draft, sem merge)
**Base:** `main` @ `3071d8d`
**Âmbito:** runtime `apps/ai` (FastAPI + LangGraph), frontend (`src/`), SQL
preparado em `supabase/pending/`. Sem Supabase ao vivo, sem credenciais,
sem deploys, sem segredos.

## O que muda

### 1. Artefactos no chat — planear → gerar → rever → entregar
- `POST /v1/ai/artifacts` (runtime; o Worker expõe `POST /api/ai/artifacts`
  em janeiro) com `template` + `format` (`pdf`/`docx`) + `audience`
  (`trip` | `business`) + `data` estruturada.
- Templates Trip: carta de motivação, CV Europass, checklist de
  documentos, resumo de processo. Templates **Business**: relatório de
  campanha patrocinada, resumo de leads, ficha de caso jurídico / de
  trabalho.
- Renderização sem novas dependências: PDF mínimo (stdlib) e DOCX OOXML
  mínimo (stdlib `zipfile` + XML). Sem `reportlab`, sem `python-docx`.
- Revisão automática antes de entregar: rejeita `[placeholders]` por
  preencher, frases de garantia de visto e texto vazio. Nada é guardado
  se a revisão falhar.
- Armazenamento: `LocalArtifactStore` (dev/testes) ou R2 S3-compatível
  (SigV4 em stdlib) via `ARTIFACTS_STORAGE=r2`. A decisão do bucket
  (reutilizar `immigration-media` em `artifacts/` ou bucket dedicado) é
  de janeiro.
- Resposta estruturada (`ArtifactResponse`) + `GET .../block` devolve o
  bloco `file` que o frontend renderiza como cartão de artefacto.
- O CV nunca emite contactos vazios (`[Email]`/`[Phone]`) — segue a
  regra do system prompt auditada (§1.3 da auditoria do agente).

### 2. Voz — desenho e esqueleto
- Interfaces `SttProvider` / `TtsProvider`; provider por variável de
  ambiente (`VOICE_STT_PROVIDER` / `VOICE_TTS_PROVIDER`).
- `POST /v1/ai/voice/transcribe` (multipart) e
  `POST /v1/ai/voice/synthesize` (JSON → áudio). Sem provider
  configurado, 503 `voice_provider_not_configured` (fail-closed).
- **Nenhum provider pago ligado.** A escolha (OpenAI / ElevenLabs /
  Google / Azure) é de janeiro; a implementação cabe num só ficheiro
  (`app/voice/providers.py`).
- A voz é transporte à volta do turno de texto (transcrever → intake →
  sintetizar), nunca um segundo agente.

### 3. Proatividade / agendamento — desenho e esqueleto
- Modelos `Reminder` (uma vez, `due_at`) e `ScheduledTask` (cron UTC).
  Tipos: follow-up de prazo, documento em falta, digest do caso,
  relatório de campanha, follow-up de lead. `surface`: `social` |
  `business`.
- Esquema SQL **preparado** em
  `supabase/pending/20261228120000_panfilo_reminders_scheduled_tasks.sql`
  (`panfilo_reminders`, `panfilo_scheduled_tasks`, `business_leads`),
  com RLS por tenant (`panfilo_is_tenant_member`) e `REVOKE` a
  `public`/`anon`. **Não aplicar antes de janeiro** (convenção de
  `supabase/pending/README.md`).
- Scheduler: `run_due_reminders()` + worker CLI
  (`python -m app.scheduling.worker`), chamado por Cron Trigger da
  Cloudflare a cada minuto. A entrega real (enfileirar follow-up em
  `panfilo-ai-chat-realtime` para o agente iniciar a conversa) é o
  callback de janeiro; hoje o callback de dev só regista e marca `sent`.
- Endpoints: criar/listar/cancelar lembretes + `POST .../run-due`.

### 4. Integrações — desenho e interfaces (nada ligado)
- **Gmail** (`app/integrations/gmail.py`): listar/ler/enviar. **Google
  Calendar** (`calendar.py`): listar/criar/apagar eventos. Ambos atrás
  de OAuth (scopes em `oauth.py`); sem conta ligada, levantam
  `IntegrationNotConnected`. Enviar email / criar evento continua a
  exigir aprovação HITL a montante — estes módulos não aprovam nada.
- **HandyPay — faturação/pagamentos do Business** (`billing.py`):
  `create_checkout`, `get_payment_status`, `list_refunds`. O HandyPay
  já é o processador da plataforma (o Stripe foi removido sem nunca ter
  entrado em produção — auditoria §5.5). Sem configuração, tudo falha
  fechado (`BillingNotConfigured`). Criar checkout/pagamento é ação de
  risco PAYMENT: só atrás de aprovação HITL, e quem paga é o
  anunciante, nunca o agente.
- **Endpoint de email — achado:** o `.env.example` (raiz) cita
  `/api/send-verification-email` com `RESEND_API_KEY`, mas a rota **não
  existe** no código verificado: grep da auditoria de 28 Dez a
  `worker/index.ts` e `server.ts` deu 0 ocorrências, e o `search_code`
  do GitHub devolve 0 até para termos existentes (limitação conhecida).
  Proposta: criar `POST /api/send-verification-email` no Worker
  principal (`worker/index.ts`, junto às rotas `/api/auth/*`), com
  Resend, rate limit e token de verificação com expiração — ou confirmar
  com o Davi se o envio vive noutro serviço. Não foi criado neste PR
  porque exige decisão de onde vive o envio + segredo Resend (janeiro).

### 5. Mostrar coisas no chat
- Contrato `app/chat_blocks.py` ↔ `src/lib/chatBlocks.ts`:
  `text | file | table | image | map | card`, com envelope
  `ChatBlockEnvelope`. O frontend ignora `kind` desconhecido.
- Implementados no frontend: `ChatBlockRenderer.tsx` (cartão de
  ficheiro/artefacto, tabela, cartão de resumo, imagem, mapa mínimo).
- Cliente de artefactos: `src/lib/panfiloArtifacts.ts`
  (`listArtifactTemplates`, `createArtifact` com `audience`).

### 6. Panfilo no HIMMIH BUSINESS (novo requisito do Davi)
O agente funciona **também** em `business.immitrip.com`, não só no
Social. O que isto significa neste PR:
- **Atendimento a empresas:** os modelos e endpoints aceitam
  `audience/surface = business` em artefactos, lembretes e tarefas
  agendadas; o agente distingue o contexto Trip (viajante) do contexto
  Business (anunciante/parceiro) pelo `tenant_id` + `audience`.
- **Posts patrocinados:** template de relatório de campanha
  (`sponsored_campaign_report`) + lembrete `campaign_report_due` +
  bloco `card` com métrica para o resumo no chat. A consulta de
  campanhas usa as leituras Business já existentes no edge
  (`list_ads_campaigns`, `get_ads_overview` — `worker/panfilo/caseTools.ts`);
  criar campanha continua a ser ação HITL (não implementada aqui).
- **Leads de negócio:** tabela `business_leads` (preparada, por
  aplicar) com pipeline `new → contacted → qualified → converted →
  lost`, `consent_to_share` (só partilhar com parceiro com consentimento
  dentro da plataforma) e **sem PII de contacto** na tabela (só
  referência + estado); template `leads_summary` e lembrete
  `lead_follow_up`.
- **Faturação:** conector HandyPay (ver §4). O Business agent pode
  consultar o estado de um pagamento e iniciar um checkout de campanha
  patrocinada — sempre atrás de HITL, sempre pago pelo anunciante.
- Por decidir em janeiro: o Business agent é o mesmo grafo com
  `agent=business` (já existe `AgentName.BUSINESS`) ou um grafo
  separado; e que leituras Business entram no `member_context` do
  turno (hoje só há contexto Trip).

## Como testar (sem Supabase ao vivo)

```bash
cd apps/ai
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
AI_RUNTIME_SHARED_SECRET=test-secret python -m pytest tests/test_fase2_*.py -q
# 32 testes: artefactos (templates, PDF/DOCX, review, router),
# voz (fail-closed), agendamento (dispatch), integrações (not-connected),
# blocos de chat.
```

## O que fica por validar / decidir em janeiro

1. **Davi — conta Google + OAuth client:** criar o cliente OAuth no
   Google Cloud, aprovar os scopes (`gmail.readonly/send/modify`,
   `calendar`, `calendar.events`) e ligar a conta em
   Definições > Integrações. Sem isto, Gmail/Calendário continuam a
   responder `IntegrationNotConnected`.
2. **Davi — provider de voz:** escolher um (OpenAI / ElevenLabs /
   Google / Azure) e fornecer a chave via secret manager.
3. **Davi — HandyPay:** confirmar base URL + chave (live vs test) e o
   segredo do webhook; decidir o bucket R2 dos artefactos.
4. **Aplicar a migração** `20261228120000` (mover para
   `supabase/migrations/` e aplicar) + ligar o `SupabaseReminderStore`.
5. **Worker:** criar as rotas proxy `POST /api/ai/artifacts`,
   `/api/ai/voice/*`, `/api/ai/reminders` (e equivalentes no Business)
   no Worker `immigration` → runtime `/v1/ai/*`; criar
   `POST /api/send-verification-email` (ver §4) ou confirmar onde vive.
6. **Scheduler real:** Cron Trigger em `worker-panfilo` + callback de
   entrega (enqueue em `panfilo-ai-chat-realtime`).
7. **Frontend:** ligar o `ChatBlockRenderer` ao componente de chat do
   Panfilo (Social + Business) e o gravador/player de voz.
8. **CI:** confirmar que `npm test` / `pytest` passam no PR (o workflow
   `security.yml` corre `npm test`; os testes Python novos correm com
   pytest — verificar que o CI os inclui ou adicionar passo).
9. **Decisão Business:** mesmo grafo vs grafo separado; que dados
   Business entram no contexto do turno.

## Segurança (o que este PR NÃO faz)
- Nenhuma credencial, token ou segredo em código ou em `.env.example`
  (só nomes de variáveis).
- Auth fail-closed em todos os endpoints novos (401 sem segredo).
- RLS fail-closed nas tabelas novas; `REVOKE` a `public`/`anon`.
- Artefactos nunca afirmam aprovação de visto; leads sem PII.
- Nada de deploy, nada de merge para `main` (PR em draft).
