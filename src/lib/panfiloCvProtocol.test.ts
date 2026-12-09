import { describe, expect, it } from 'vitest';
import { PANFILO_CV_PROTOCOL, PANFILO_CV_PROTOCOL_TRIP_AGENT, stripCvLoadingNarration } from './panfiloCvProtocol';
import { buildDiscoveryFastSystemPrompt } from './panfiloDiscovery';
import { PANEL_TOOL_RULES, buildPanelSystemPrompt } from './panfiloDashboard';
import { readSource } from '../test/readSource';
import { talentCvForJobPanfiloMessage, talentCvPanfiloMessage } from './panfiloLaunch';

describe('Panfilo CV protocol lives on the server, not in the chat hand-over', () => {
  it('keeps tool names and Europass rules in the system protocol', () => {
    expect(PANFILO_CV_PROTOCOL).toContain('get_talent_profile');
    expect(PANFILO_CV_PROTOCOL).toContain('get_open_job');
    expect(PANFILO_CV_PROTOCOL).toContain('Europass');
    expect(PANFILO_CV_PROTOCOL).toMatch(/substitui|new_cv/);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toContain('get_talent_profile');
  });

  it('forbids narrating profile loads or inventing a Carregando status panel', () => {
    expect(PANFILO_CV_PROTOCOL).toMatch(/em silêncio|NUNCA digas.*carregar/i);
    expect(PANFILO_CV_PROTOCOL).toMatch(/Carregando/);
    expect(PANFILO_CV_PROTOCOL).toMatch(/direto à resolução|próximo passo/);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toMatch(/silently|never tell them you are loading/i);
    expect(PANFILO_CV_PROTOCOL_TRIP_AGENT).toMatch(/go straight/i);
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
    expect(discovery).toContain('get_talent_profile');
    expect(PANEL_TOOL_RULES).toContain('get_talent_profile');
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
    expect(panel).toContain('get_talent_profile');
  });

  it('keeps the member-facing hand-over short — no tool names or Europass lists', () => {
    const profile = talentCvPanfiloMessage('pt');
    expect(profile).toBe('Quero criar o meu CV');
    expect(profile).not.toMatch(/get_talent_profile|Europass|substitui/);
    const jobId = '22222222-2222-4222-8222-222222222222';
    const job = talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Enfermeira', language: 'pt' });
    expect(job).toBe(`Quero um CV para a vaga «Enfermeira» (/jobs/${jobId})`);
    expect(job).not.toMatch(/get_open_job|Europass|modelo internacional|substitui/);
  });

  it('trip agent system prompt carries the CV protocol', () => {
    expect(readSource('apps/ai/app/core/assistant_model.py')).toContain('get_talent_profile');
    expect(readSource('apps/ai/app/core/assistant_model.py')).toContain('Professional Profile');
  });

  it('strips invented Carregando / talent-user status panels from the answer', () => {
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
      'Aqui está o modelo de Currículo Internacional recomendado (formato Europass).',
    ].join('\n');
    const cleaned = stripCvLoadingNarration(raw);
    expect(cleaned).toContain('Europass');
    expect(cleaned).not.toMatch(/Carregando/i);
    expect(cleaned).not.toMatch(/Perfil de Talento|Perfil de Usuário|Painel de Criação|Fase Atual|Iniciando gera/i);
    expect(cleaned).not.toMatch(/Vou carregar o seu perfil/i);
  });
});
