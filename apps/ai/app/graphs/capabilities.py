"""Full platform capability answers for Trip vs Business Panfilo chats."""

from __future__ import annotations

from typing import Any

from app.schemas.agent import AgentName


def prefers_portuguese(question: str) -> bool:
    q = question.casefold()
    return any(
        marker in q
        for marker in (
            "ç", "ã", "õ", "ção", "quero", "criar", "processo", "viagem", "visto",
            "origem", "destino", "tarefa", "olá", "ola", "obrigad",
            "oque", "o que", "podes", "pode ", "fazer", "por mim", "ajuda", "ajudar",
            "diz-me", "diga-me", "continuar", "emigr", "imigr", "negócio", "negocio",
            "capacidades", "funcionalidades", "plataforma",
        )
    )


def is_capability_ask(question: str) -> bool:
    """Member asking what Panfilo / the platform can do together."""
    q = " ".join(question.casefold().split())
    if not q:
        return False
    needles = (
        "o que podes",
        "oque podes",
        "o que pode",
        "oque pode",
        "o que fazes",
        "oque fazes",
        "o que fazemos",
        "oque fazemos",
        "o que consegues",
        "podes fazer",
        "pode fazer",
        "por mim",
        "capacidades",
        "funcionalidades",
        "what can you",
        "what do you do",
        "what we do",
        "what can we",
        "your capabilities",
        "help me with",
        "ajuda-me",
        "ajudar-me",
        "que fazes",
        "que podes",
    )
    return any(n in q for n in needles)


def trip_capabilities(pt: bool, *, name: str | None = None) -> str:
    who = f", {name}" if name else ""
    if pt:
        return (
            f"Olá{who}. A **HIMMIH TRIP** (immitrip.com) é a nossa rede social e plataforma de emigração e viagem: "
            "comunidade de compatriotas, empregos, alojamento, especialistas, serviços, eventos, bolsas, loja, "
            "**Painel de Viagem** e avaliações. Eu sou o **Panfilo.ai** — o assistente oficial desta equipa "
            "(não um fornecedor externo).\n\n"
            "Eis o que fazemos juntos:\n"
            "1. **Organizar a ideia de emigração** do zero — motivação, nacionalidade, destino, via/visto, prazo — "
            "e construir o plano passo a passo no **Painel de Viagem** (/my-journey).\n"
            "2. **Perfil de viagem** — guardar e atualizar origem, destino, família, estudos, trabalho e finanças, "
            "sempre com a tua confirmação.\n"
            "3. **Documentos** — checklist por origem/destino, pedidos na aba Documentos, análise do ficheiro e "
            "validação com **cartão de confirmação**.\n"
            "4. **Plano de ação** — tarefas, marcos, orçamento e progresso da relocação "
            "(alterações só depois de confirmares o cartão).\n"
            "5. **Tudo o que a plataforma tem** — empregos, alojamento, comunidades/grupos, especialistas, serviços, "
            "mentoria por vídeo, eventos, bolsas, artigos, loja (**HIMMIH BUY**) e marcações (/reservations).\n"
            "6. **Pesquisas na plataforma** — vagas, casas, grupos de compatriotas, profissionais, produtos, "
            "escolas/cursos, mentores e opções de viagem (quando houver fornecedor).\n"
            "7. **Marcações e Modo PANFILO.ai** — marcar serviços ou sessões de vídeo; quando nenhum serviço listado "
            "serve, pedimos propostas a especialistas verificados (com a tua confirmação).\n"
            "8. **Processo / caso** — prazos e checklist, regras oficiais com citação, rascunhos e pedidos que só "
            "avançam após o cartão; nunca garantimos aprovação de visto.\n"
            "9. **Avaliação de imigração e Relocação** no painel — fontes oficiais e plano de ação quando fizer sentido.\n"
            "10. **Orientação geral** (não aconselhamento jurídico) — vias legais com prós e contras; fora da "
            "plataforma, só fontes oficiais.\n\n"
            "Não sou um escritório de advogados e **nunca garanto aprovação de visto**. Por onde vamos começar?"
        )
    return (
        f"Hi{who}. **HIMMIH TRIP** (immitrip.com) is our social network and emigration/travel platform: "
        "compatriot communities, jobs, housing, specialists, services, events, scholarships, shop, "
        "**Travel Dashboard** and reviews. I am **Panfilo.ai** — the official assistant of this team "
        "(not an outside vendor).\n\n"
        "Here is what we do together:\n"
        "1. **Shape an emigration idea** from scratch — motivation, nationality, destination, visa path, timeline — "
        "and build the plan step by step in the **Travel Dashboard** (/my-journey).\n"
        "2. **Travel profile** — save and update origin, destination, family, studies, work and finances, "
        "always with your confirmation.\n"
        "3. **Documents** — checklist by origin/destination, Document tab requests, file review and "
        "**confirmation-card** validation.\n"
        "4. **Action plan** — tasks, milestones, budget and relocation progress "
        "(writes only after you confirm the card).\n"
        "5. **Everything on the platform** — jobs, housing, communities/groups, specialists, services, "
        "video mentoring, events, scholarships, articles, shop (**HIMMIH BUY**) and bookings (/reservations).\n"
        "6. **In-platform search** — openings, homes, compatriot groups, professionals, products, "
        "schools/courses, mentors and travel options (when a provider exists).\n"
        "7. **Bookings and PANFILO.ai Mode** — book services or video sessions; when no listed service fits, "
        "we request proposals from verified specialists (with your confirmation).\n"
        "8. **Process / case** — deadlines and checklist, official rules with citations, drafts and requests "
        "that only move after the card; we never guarantee visa approval.\n"
        "9. **Immigration assessment and Relocation** in the dashboard — official sources and an action plan when useful.\n"
        "10. **General guidance** (not legal advice) — legal pathways with pros and cons; outside **HIMMIH TRIP**, "
        "official sources only.\n\n"
        "I am not a law firm and I **never guarantee a visa outcome**. Where shall we start?"
    )


def business_capabilities(pt: bool, *, name: str | None = None, org_name: str | None = None) -> str:
    who = f", {name}" if name else ""
    org = org_name.strip() if isinstance(org_name, str) and org_name.strip() else None
    if pt:
        org_bit = f"«**{org}**»" if org else None
        org_line = (
            f"Trabalho connosco na organização {org_bit} dentro do **HIMMIH Business** (business.immitrip.com) — "
            "o espaço B2B desta equipa, ligado à **HIMMIH TRIP** onde vivem candidatos, comunidades e compradores.\n\n"
            if org_bit
            else "Trabalho connosco no **HIMMIH Business** (business.immitrip.com) — o espaço B2B desta organização, "
            "ligado à **HIMMIH TRIP** onde vivem candidatos, comunidades e compradores.\n\n"
        )
        return (
            f"Olá{who}. Sou o **Panfilo.ai** para negócio — o **Business Agent** desta organização. "
            "Falamos e agimos como parte da vossa equipa (não como um fornecedor externo). "
            + org_line
            + "Eis o que fazemos juntos nesta plataforma:\n"
            "1. **Casos de emigração / vistos** — listar e abrir casos; painel de casos (inbox, tarefas, prazos, "
            "lacunas de documentos, produtividade); abrir caso a partir de um lead; rascunhos de "
            "formulário/carta/e-mail/resumo/assinatura para confirmação humana em /panfilo/cases; "
            "aprovações pendentes; regras oficiais com citação. Nunca invento caso, honorário, mensagem, "
            "fatura nem aprovação de visto.\n"
            "2. **Vendas e loja (HIMMIH BUY)** — visão do que vende; rascunhos e atualizações de produtos; "
            "publicar/pausar; encomendas — escritas só após **cartão de confirmação**.\n"
            "3. **Contratação / HIMMIH Talent** — visão de hiring; rascunhos e publicação de vagas; candidaturas; "
            "scorecard face ao posto (nunca classificar pessoas); mover fases; pesquisar perfis descobertos.\n"
            "4. **Documentos de contratação internacional** — cartas de oferta, contornos de contrato, políticas "
            "de relocação/remoto, checklists de patrocínio de visto, avisos de proteção de dados — sempre como "
            "rascunhos para um advogado qualificado do país.\n"
            "5. **Marketing e HIMMIH Ads** de ponta a ponta neste chat — visão geral, campanhas e criativos, "
            "anexar, submeter, pausar/retomar, retirar, editar, orçamentos, públicos, relatórios, faturação, "
            "equipa, verificação, ligar/desligar conta — escritas com cartões.\n"
            "6. **Relocação** — visão geral, casos, sugestões de documentos, atualização de fases "
            "(com cartões quando escrevemos).\n"
            "7. **Audiência e comunidade** — insights de audiência (grupos arredondados de 20+); pulso da "
            "comunidade (temas, nunca citar mensagens).\n"
            "8. **Relatórios e estratégia** — relatórios semanais/mensais da equipa; entrada em mercado por "
            "país/nicho, preços, canais, parceiros, sazonalidade; pontos legais/fiscais a validar com um profissional.\n"
            "9. **Públicos-alvo na HIMMIH TRIP** — para quem é um produto ou uma vaga, por destino, origem, "
            "interesses, competências e línguas — só com números das ferramentas.\n"
            "10. **Um só chat** para Business + Ads + loja + vagas + casos — não te mando para outra página a "
            "terminar uma escrita quando um cartão neste chat a pode fazer.\n"
            "11. **Organização** — visão geral, equipa/membros, dados da organização, verificação, "
            "atividade/auditoria e parceiros, conforme o teu papel.\n\n"
            "Alterações só depois de confirmares o **cartão**. **Nunca garanto aprovação de visto**. "
            "Por onde vamos começar?"
        )
    org_bit = f"«**{org}**»" if org else None
    org_line = (
        f"I work with you inside the organization {org_bit} on **HIMMIH Business** (business.immitrip.com) — "
        "this team's B2B workspace, connected to **HIMMIH TRIP** where candidates, communities and buyers live.\n\n"
        if org_bit
        else "I work with you on **HIMMIH Business** (business.immitrip.com) — this organization's B2B workspace, "
        "connected to **HIMMIH TRIP** where candidates, communities and buyers live.\n\n"
    )
    return (
        f"Hi{who}. I am **Panfilo.ai** for business — the **Business Agent** of this organization. "
        "We speak and act as part of your team (not as an outside vendor). "
        + org_line
        + "Here is what we do together on this platform:\n"
        "1. **Emigration / visa cases** — list and open cases; case desk (inbox, tasks, deadlines, document gaps, "
        "productivity); open a case from a lead; draft form/letter/email/summary/sign-off drafts for human "
        "confirmation at /panfilo/cases; pending HITL; official regulations with citations. Never invent a case, "
        "fee, message, invoice or visa approval.\n"
        "2. **Sales & shop (HIMMIH BUY)** — what sells; product drafts/updates; publish/pause; orders — writes "
        "only after a **confirmation card**.\n"
        "3. **Hiring / HIMMIH Talent** — hiring overview; job drafts and publish; applications; scorecard vs the "
        "role (never rank people); move stages; search discoverable talent.\n"
        "4. **International hiring documents** — offer letters, contract outlines, relocation/remote policies, "
        "visa-sponsorship checklists, data-protection notices — always drafts for a qualified lawyer of that country.\n"
        "5. **Marketing & HIMMIH Ads** end-to-end in this chat — overview, campaigns and creatives, attach, "
        "submit, pause/resume, withdraw, edit, budgets, audiences, reports, billing, team, verification, "
        "link/unlink — writes via cards.\n"
        "6. **Relocation** — overview, cases, document suggestions, stage updates (with cards when writing).\n"
        "7. **Audience & community** — audience insights (rounded groups of 20+); community pulse "
        "(themes only — never quote messages).\n"
        "8. **Reports & strategy** — weekly/monthly team reports; country/niche market entry, pricing, channels, "
        "partners, seasonality; legal/tax points to check with a professional.\n"
        "9. **Target groups on HIMMIH TRIP** — who a product or job is for, by destination, origin, interests, "
        "skills and languages — tool figures only.\n"
        "10. **One chat** for Business + Ads + shop + jobs + cases — we never send you away to finish a write "
        "when a card here can do it.\n"
        "11. **Organization** — overview, team/members, organization profile, verification, activity/audit and "
        "partners, per your role.\n\n"
        "Nothing is saved until you confirm the **card**. We **never guarantee visa approval**. Where shall we start?"
    )


def answer_for_agent(
    *,
    agent: AgentName | str,
    question: str,
    context: dict[str, Any] | None = None,
) -> str:
    """Agent-aware reply: full platform tour on capability asks; short contextual otherwise."""
    pt = prefers_portuguese(question)
    name = None
    journey = None
    org_name = None
    if context:
        raw_name = context.get("display_name")
        name = raw_name if isinstance(raw_name, str) and raw_name.strip() else None
        journey = context.get("journey") if isinstance(context.get("journey"), dict) else None
        for key in ("organization_name", "org_name", "business_name"):
            raw_org = context.get(key)
            if isinstance(raw_org, str) and raw_org.strip():
                org_name = raw_org.strip()
                break
        org = context.get("organization") if isinstance(context.get("organization"), dict) else None
        if not org_name and org:
            raw_org = org.get("name") or org.get("display_name")
            if isinstance(raw_org, str) and raw_org.strip():
                org_name = raw_org.strip()

    agent_key = agent.value if isinstance(agent, AgentName) else str(agent or "")
    is_business = agent_key in {AgentName.BUSINESS.value, "business", "business_agent"}

    if is_capability_ask(question):
        if is_business:
            return business_capabilities(pt, name=name, org_name=org_name)
        return trip_capabilities(pt, name=name)

    # Non-capability short answers stay agent-aware (never give travel copy to Business).
    if is_business:
        if pt:
            org_bit = f" na «**{org_name}**»" if org_name else ""
            return (
                f"Olá{(', ' + name) if name else ''}. Sou o **Panfilo.ai** para negócio{org_bit}. "
                "Trabalhamos **casos** de emigração/vistos, **loja**, **Talent**, **Ads**, relocação, "
                "relatórios e a organização neste mesmo chat — com **cartões de confirmação**. "
                "Pergunta «o que podes fazer» para a lista completa, ou diz o que precisas agora."
            )
        org_bit = f" at «**{org_name}**»" if org_name else ""
        return (
            f"Hi{(', ' + name) if name else ''}. I am **Panfilo.ai** for business{org_bit}. "
            "We work emigration/visa **cases**, **shop**, **Talent**, **Ads**, relocation, reports and the "
            "organization in this same chat — with **confirmation cards**. "
            "Ask «what can you do» for the full list, or tell me what you need now."
        )

    who = f", {name}" if name else ""
    has_plan = bool(journey)
    if pt:
        if has_plan:
            return (
                f"Olá{who}. O teu plano no **Painel de Viagem** já está neste caso — continuo a partir daí. "
                "Ajudo com o processo completo e com tudo o que a **HIMMIH TRIP** tem (comunidade, empregos, "
                "alojamento, especialistas, loja, marcações…). "
                "Não prometo aprovação de visto. Alterações passam pelo **cartão de confirmação**. "
                "Pergunta «o que podes fazer» para a lista completa, ou diz por onde queres seguir."
            )
        return (
            f"Olá{who}. Sou o **Panfilo.ai** da **HIMMIH TRIP** — processo de viagem/emigração e toda a plataforma "
            "(**Painel de Viagem**, comunidade, empregos, alojamento, especialistas, loja, marcações…). "
            "Não sou um escritório de advogados e nunca garanto aprovação de visto. "
            "Pergunta «o que podes fazer» para a lista completa, ou diz de que país partes e para onde queres ir."
        )
    if has_plan:
        return (
            f"Hi{who}. Your **Travel Dashboard** plan is already on this case — I will keep working from it. "
            "I help with the full travel process and everything on **HIMMIH TRIP** (community, jobs, housing, "
            "specialists, shop, bookings…). "
            "I never promise a visa will be approved. Changes use the **confirmation card**. "
            "Ask «what can you do» for the full list, or tell me where you want to go next."
        )
    return (
        f"Hi{who}. I am **Panfilo.ai** on **HIMMIH TRIP** — full travel/emigration process and the whole platform "
        "(**Travel Dashboard**, community, jobs, housing, specialists, shop, bookings…). "
        "I am not a law firm and I never guarantee a visa outcome. "
        "Ask «what can you do» for the full list, or tell me where you leave from and where you want to go."
    )
