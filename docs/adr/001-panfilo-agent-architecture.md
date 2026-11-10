# ADR 001 — Panfilo AI: Trip Agent + Business Agent architecture

- **Status:** Accepted
- **Date:** 2026-11-10
- **Product:** ImmiTrip / HIMMIH — Panfilo AI (Trip Agent B2C, Business Agent B2B)
- **Deciders:** Platform owner + Principal Engineer (this goal)

## Context

Panfilo already exists on the production stack as journey discovery, interview simulation, and document vision review (`worker/ai/*`, `src/lib/panfilo*`, `journey_*` tables). The goal is to evolve that into a B2B2C case OS with regulatory RAG, human-in-the-loop, and scale separation: edge sessions vs AI execution vs Supabase truth.

The briefing contained conflicting instructions (e.g. LangGraph inside Durable Objects vs dedicated Python runtime; greenfield Next.js/FastAPI monorepo vs the live Vite + Cloudflare Workers + Supabase app). This ADR resolves those conflicts against non-negotiable rules and the current working tree.

## Decision

### 1. Evolve the existing platform — do not rewrite the frontend to Next.js for MVP

| Layer | Decision |
|---|---|
| Web | Keep Vite + React 19 (HIMMIH / Business / Ads). Add Trip + Business agent UIs inside existing surfaces. |
| Edge | Keep Cloudflare Workers + Durable Objects + Queues + R2 + KV. Extend; do not replace. |
| Data | Keep Supabase Postgres + Auth + RLS + Realtime as source of truth. Add case/tenant/agent tables. |
| AI Runtime | **New** dedicated Python FastAPI + LangGraph service (`apps/ai`), horizontally scaled. |

A future `apps/web` Next.js migration is out of MVP scope. Contracts may live under `packages/panfilo-contracts` so edge, web, and AI share Zod/JSON Schema event shapes without a full monorepo cutover.

### 2. Two planes — never run LangGraph in Workers or Durable Objects

**Non-negotiable:** LangGraph, OCR, embeddings, long LLM calls, and heavy processing run only in the AI Runtime.

| Plane | Runs | Does not run |
|---|---|---|
| Cloudflare edge | Auth, JWT/tenant checks, rate limit, routing, DO session lock/stream, Queue produce, SSE | LangGraph, OCR, RAG indexing, Stripe side-effects, model inference |
| AI Runtime (`apps/ai`) | LangGraph graphs, tools, OCR adapters, RAG, Celery/Arq jobs, checkpoints | Public browser traffic |
| Supabase | Cases, documents metadata, regulatory versions, audit, embeddings, Realtime | Session character streaming |

Instructions that place “LangGraph.js lifecycle inside a Durable Object” or “ctx.waitUntil as the sole Postgres write path for agent truth” are **rejected**: they contradict isolation, auditability, and checkpoint durability. DOs hold **ephemeral** session state only; durable agent state uses `AsyncPostgresSaver` in Supabase.

### 3. Scale model

- Dimension by **active AI events/sec**, not open sessions.
- One Durable Object per **active conversation/case session**, not one global DO.
- Supavisor transaction mode for edge; dedicated pooler + small SQLAlchemy pools for AI workers.
- Separate Queues: `ai-chat-realtime`, `ai-document-processing`, `ai-regulatory-refresh`, `notifications`, `integrations`, `dead-letter`.
- Degraded mode: without generative AI, users still see case, checklist, documents, deadlines, tasks.

### 4. Product agents (shared core)

| Agent | Audience | Focus |
|---|---|---|
| **Trip Agent** | Travellers / students / workers / families | Conversational onboarding, checklist, deadlines, plain-language citations |
| **Business Agent** | Agencies, immigration consultants, lawyers, schools, recruiters, tour ops | Case desk, document audit, risk signals, drafts for human signature, HITL outbound |

Both share: Case model, Document immutability, RegulatorySource versioning, atomic tools, audit logs, tenant isolation.

### 5. Safety and compliance defaults

- AI is an **assistant**, never a licensed substitute; never claims a visa will be approved.
- Sensitive tools (message send, payment, booking, submission) require **explicit human approval**.
- Regulatory answers require official source, version, effective date, jurisdiction, confidence; else escalate / refuse definitive answer (“fonte desconhecida”).
- Original documents: immutable R2 object + SHA-256; OCR/extraction as derived artifacts.
- Every AI action writes an audit record (actor, agent, model, tool, I/O summaries, approval, result, cost) **without** raw PII in logs/traces by default.

### 6. Integrations via adapters

External systems (OpenAI/Azure/Google OCR, Tavily/gov search, Stripe, GDS, WhatsApp, email) are accessed only through interfaces + adapters. No invented official APIs, fees, or legal requirements in code or prompts.

## Consequences

- **Positive:** Aligns with live production; clears path to 500k sessions without 500k DB/LLM connections; preserves security gates and R2 upload profile.
- **Trade-off:** MVP does not deliver a greenfield Next.js monorepo; Python AI service is a new deployable to operate.
- **Follow-ups:** ADR for regulatory ingestion pipeline; ADR for multi-tenant Business org ↔ case linkage; load test baselines with k6.

## MVP (first shippable slice)

> Onboarding de caso de emigração + recolha de documentos + checklist dinâmico + validação assistida + painel do consultor + aprovação humana antes de qualquer comunicação externa.

Explicitly in MVP:

1. Case entity (emigration) linked to journey/user + optional business org.
2. Document upload (existing R2 path) + extract/classify adapters + non-conformity payload.
3. Dynamic checklist by profile/destination/visa **type** (types from config/adapters, not invented law).
4. `search_regulations` with structured citations or refuse/escalate.
5. LangGraph intake graph with Postgres checkpointer + interrupt for HITL.
6. Business consultant panel: case status, pending docs, approvals queue.
7. Trip portal: case status, pending docs, deadlines, messages (internal only until approved).
8. Tests for HITL gate; docs for local AI worker + queue wiring.

Out of MVP: full Stripe bookings, GDS, WhatsApp inbox, Temporal, Qdrant migration, Next.js rewrite, 500k load certification.
