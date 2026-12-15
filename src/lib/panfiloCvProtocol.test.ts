import { describe, expect, it } from 'vitest';
import {
  PANFILO_CV_PROTOCOL,
  PANFILO_CV_PROTOCOL_TRIP_AGENT,
  cvFirstGapQuestion,
  ensureUsefulCvAnswer,
  isInventedCardApologyOnly,
  isPanfiloCvAsk,
  stripCvLoadingNarration,
  stripInventedCardApology,
} from './panfiloCvProtocol';
import { buildDiscoveryFastSystemPrompt } from './panfiloDiscovery';
import { PANEL_TOOL_RULES, buildPanelSystemPrompt } from './panfiloDashboard';
import { readSource } from '../test/readSource';
import { talentCvForJobPanfiloMessage, talentCvPanfiloMessage } from './panfiloLaunch';

describe('Panfilo CV protocol lives on the server, not in the chat hand-over', () => {
  it('keeps tool names and form-fill rules in the system protocol', () => {
    expect(PANFILO_CV_PROTOCOL).toContain('get_talent_profile');
    expect(PANFILO_CV_PROTOCOL).toContain('save_talent_profile');
    expect(PANFILO_CV_PROTOCOL).toContain('get_open_job');
    expect(PANFILO_CV_PROTOCOL).toMatch(/formulário|save_talent_profile/);
    expect(PANFILO_CV_PROTOCOL).toMatch(/substitui|new_cv/);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toContain('save_talent_profile');
  });

  it('forbids blank templates and loading narration; fills the real form instead', () => {
    expect(PANFILO_CV_PROTOCOL).toMatch(/em silêncio|NUNCA digas.*carregar/i);
    expect(PANFILO_CV_PROTOCOL).toMatch(/Carregando/);
    expect(PANFILO_CV_PROTOCOL).toMatch(/modelo em branco|nunca cole/i);
    expect(PANFILO_CV_PROTOCOL).toMatch(/save_talent_profile/);
    expect(PANFILO_CV_PROTOCOL).toMatch(/pergunta/i);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toMatch(/never paste a blank|save_talent_profile/i);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toMatch(/ask one concrete/i);
  });

  it('detects CV creation asks so the Worker tool path is used', () => {
    expect(isPanfiloCvAsk('Quero criar o meu CV')).toBe(true);
    expect(isPanfiloCvAsk('I want to create my CV')).toBe(true);
    expect(isPanfiloCvAsk('Cria o meu CV')).toBe(true);
    expect(isPanfiloCvAsk('Je veux créer mon CV')).toBe(true);
    expect(isPanfiloCvAsk('Quiero crear mi CV')).toBe(true);
    expect(isPanfiloCvAsk('Quero um CV para a vaga «Enfermeira» (/jobs/22222222-2222-4222-8222-222222222222)')).toBe(true);
    // Title-only hand-over (UUID is Worker-only) still counts as a CV ask.
    expect(isPanfiloCvAsk('Je veux un CV pour le poste « Engenheiro Civil (M/F) »')).toBe(true);
    expect(isPanfiloCvAsk('Quero viajar para Portugal')).toBe(false);
    expect(isPanfiloCvAsk('Como peço o visto?')).toBe(false);
  });

  it('forbids inventing a missing-confirmation-card apology on CV starts', () => {
    expect(PANFILO_CV_PROTOCOL).toMatch(/NUNCA te desculpes|carte de confirmation|confirmation card/i);
    expect(PANFILO_CV_PROTOCOL).toMatch(/primeiro turno|pedido curto/i);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toMatch(/do NOT apologize about a missing confirmation card/i);
  });

  it('is embedded in discovery (and thus the panel) system prompts', () => {
    const discovery = buildDiscoveryFastSystemPrompt({
      language: 'pt',
      conversation: [{ role: 'user', content: 'Olá' }],
      profile: null,
      documents: [],
      brain: [],
    });
    expect(discovery).toContain('PEDIDO DE CV');
    expect(discovery).toContain('save_talent_profile');
    expect(PANEL_TOOL_RULES).toContain('save_talent_profile');
    const panel = buildPanelSystemPrompt({
      language: 'pt',
      conversation: [{ role: 'user', content: 'Quero criar o meu CV' }],
      profile: { planning_stage: 'has_plans' },
      documents: [],
      brain: [],
      dashboard: null,
      hasPlan: true,
    });
    expect(panel).toContain('PEDIDO DE CV');
    expect(panel).toContain('save_talent_profile');
  });

  it('keeps the member-facing hand-over short — no tool names or Europass lists', () => {
    const profile = talentCvPanfiloMessage('pt');
    expect(profile).toBe('Quero criar o meu CV');
    expect(profile).not.toMatch(/get_talent_profile|Europass|substitui/);
    const jobId = '22222222-2222-4222-8222-222222222222';
    const job = talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Enfermeira', language: 'pt' });
    expect(job).toBe('Quero um CV para a vaga «Enfermeira»');
    expect(job).not.toContain(jobId);
    expect(job).not.toMatch(/get_open_job|Europass|modelo internacional|substitui|\/jobs\//);
  });

  it('trip agent system prompt carries the CV protocol', () => {
    expect(readSource('apps/ai/app/core/assistant_model.py')).toContain('save_talent_profile');
    expect(readSource('apps/ai/app/core/assistant_model.py')).toContain('Professional Profile');
    expect(readSource('apps/ai/app/core/assistant_model.py')).toMatch(/never paste a blank/i);
  });

  it('strips invented Carregando panels and blank CV skeletons from the answer', () => {
    const raw = [
      'Vou carregar o seu perfil para criar o currículo profissional ideal para a sua viagem e emigração.',
      '',
      '**Painel de Criação de Perfil**',
      '- **Perfil de Talento**: Carregando...',
      '- **Perfil de Usuário**: Carregando...',
      '- **Fase Atual**: Criação de Currículo Internacional',
      '',
      'Iniciando geração do modelo de currículo...',
      '',
      'Aqui está o modelo de Currículo Internacional recomendado para a sua viagem (formato Europass):',
      '',
      '**[MODELLO DI CURRICULUM]**',
      '- **Nome Completo**',
      '- **Contato:** [Email] | [Telefone] | [Localização]',
      '- **Experiência Profissional:** Cargo | Empresa | [Data Início] – [Data Fim]',
      '',
      'Qual é o teu objetivo profissional e o país de destino?',
    ].join('\n');
    const cleaned = stripCvLoadingNarration(raw);
    expect(cleaned).toContain('objetivo profissional');
    expect(cleaned).not.toMatch(/Carregando/i);
    expect(cleaned).not.toMatch(/Perfil de Talento|Painel de Criação|MODELLO|\[Email\]|\[Telefone\]|Data Início/i);
    expect(cleaned).not.toMatch(/Vou carregar o seu perfil|Aqui está o modelo/i);
  });

  it('strips invented FR/PT/EN confirmation-card apologies and falls back to a gap question', () => {
    const frSorry = "Je n'ai pas pu générer la carte de confirmation pour le profil professionnel lors de cette réponse. Veuillez me redemander avec les données à enregistrer — la carte doit s'afficher ICI avant toute modification.";
    expect(stripInventedCardApology(frSorry)).toBe('');
    expect(ensureUsefulCvAnswer(frSorry, 'Je veux créer mon CV', 'fr')).toBe(cvFirstGapQuestion('fr'));
    expect(cvFirstGapQuestion('fr')).toMatch(/expérience professionnelle/i);

    const ptSorry = 'Não consegui gerar o cartão de confirmação nesta resposta. Pede outra vez com os dados a guardar — o cartão tem de aparecer aqui antes de qualquer alteração.';
    expect(ensureUsefulCvAnswer(ptSorry, 'Quero criar o meu CV', 'pt')).toMatch(/experiência profissional/i);
    expect(isInventedCardApologyOnly(ptSorry)).toBe(true);

    // Orphan tail that still leaked above the real chat (live 2026-12-15).
    const ptTail = 'tem de aparecer aqui antes de qualquer alteração.';
    expect(stripInventedCardApology(ptTail)).toBe('');
    expect(isInventedCardApologyOnly(ptTail)).toBe(true);

    const mixed = `${frSorry}\n\nQuelle est votre dernier emploi ?`;
    expect(ensureUsefulCvAnswer(mixed, 'Je veux créer mon CV', 'fr')).toContain('dernier emploi');
    expect(ensureUsefulCvAnswer(mixed, 'Je veux créer mon CV', 'fr')).not.toMatch(/carte de confirmation/i);

    // Non-CV turns keep the official card_missing sorry for ensureUsefulCvAnswer (panel write path),
    // but display still hides apology-only bubbles via isInventedCardApologyOnly.
    expect(ensureUsefulCvAnswer(ptSorry, 'Cria uma tarefa para o passaporte', 'pt')).toContain('cartão de confirmação');
  });
});
