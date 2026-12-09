import { describe, expect, it } from 'vitest';
import {
  PANFILO_START_MAX_LENGTH,
  countryTravelPanfiloMessage,
  panfiloOpenState,
  panfiloStartState,
  readPanfiloJobId,
  readPanfiloOpen,
  readPanfiloStart,
  talentCvPanfiloMessage,
  talentCvForJobPanfiloMessage,
  withTalentJobPathForModel,
} from './panfiloLaunch';
import { readSource } from '../test/readSource';

describe('the first words that take the member from the Home to Panfilo.ai\'s chat', () => {
  it('travel as navigation state, trimmed, and are read back once as plain text', () => {
    const state = panfiloStartState('  Quero emigrar para Portugal  ');
    expect(state).toEqual({ panfiloStart: 'Quero emigrar para Portugal' });
    expect(readPanfiloStart(state)).toBe('Quero emigrar para Portugal');
  });

  it('are bounded, and anything that is not a non-empty string is ignored', () => {
    expect(panfiloStartState('x'.repeat(PANFILO_START_MAX_LENGTH + 500)).panfiloStart).toHaveLength(PANFILO_START_MAX_LENGTH);
    expect(readPanfiloStart({ panfiloStart: 'y'.repeat(PANFILO_START_MAX_LENGTH + 5) })).toHaveLength(PANFILO_START_MAX_LENGTH);
    for (const bad of [null, undefined, 'text', 5, {}, { panfiloStart: 3 }, { panfiloStart: '   ' }, { panfiloStart: { a: 1 } }]) {
      expect(readPanfiloStart(bad)).toBeNull();
    }
  });
});

describe('Panfilo.ai\'s avatar and name on the Home open the chat with nothing typed', () => {
  it('travel as a marker that is only ever read as the boolean true', () => {
    expect(panfiloOpenState()).toEqual({ panfiloOpen: true });
    expect(readPanfiloOpen(panfiloOpenState())).toBe(true);
    // It carries no words, so it is never mistaken for a first message, nor a message for it.
    expect(readPanfiloStart(panfiloOpenState())).toBeNull();
    expect(readPanfiloOpen(panfiloStartState('Olá'))).toBe(false);
    for (const bad of [null, undefined, 'panfiloOpen', 1, {}, { panfiloOpen: 'true' }, { panfiloOpen: 1 }, { panfiloOpen: false }]) {
      expect(readPanfiloOpen(bad)).toBe(false);
    }
  });
});

describe('Destinos "Criar uma nova viagem" opens Panfilo.ai already talking about that country', () => {
  it('writes the travel intent in every reader language', () => {
    expect(countryTravelPanfiloMessage('Angola', 'pt')).toBe('Quero viajar para Angola');
    expect(countryTravelPanfiloMessage('Angola', 'en')).toBe('I want to travel to Angola');
    expect(countryTravelPanfiloMessage('Angola', 'es')).toBe('Quiero viajar a Angola');
    expect(countryTravelPanfiloMessage('Angola', 'fr')).toBe('Je veux voyager vers Angola');
    expect(countryTravelPanfiloMessage('Angola', 'sw')).toBe('Ninataka kusafiri kwenda Angola');
    // African UI locales → delivery catalogue (not left(2), which breaks umb/ibinda).
    expect(countryTravelPanfiloMessage('Angola', 'ln')).toBe('Je veux voyager vers Angola');
    expect(countryTravelPanfiloMessage('Angola', 'umb')).toBe('Quero viajar para Angola');
    expect(countryTravelPanfiloMessage('Angola', 'zu')).toBe('I want to travel to Angola');
  });

  it('is handed to the Painel de Viagem the same way as the Home box', () => {
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('countryTravelPanfiloMessage(');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain('panfiloStartState(');
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain("navigate('/my-journey'");
    // Signed out: /auth keeps a nested from → /my-journey with the same start state.
    expect(readSource('src/pages/CountryDetailPage.tsx')).toContain("navigate('/auth'");
    expect(readSource('src/App.tsx')).toContain('function AuthSignedInRedirect');
  });
});

describe('Perfil Profissional "Criar com IA" opens Panfilo.ai already asking for a CV', () => {
  it('writes a short CV ask in the reader\'s language — no tools or Europass in the chat bubble', () => {
    expect(talentCvPanfiloMessage('pt')).toBe('Quero criar o meu CV');
    expect(talentCvPanfiloMessage('pt')).not.toMatch(/get_talent_profile|Europass|substitui|\/jobs\/profile/);
    expect(talentCvPanfiloMessage('pt')).not.toMatch(/para a vaga/);
    expect(talentCvPanfiloMessage('en')).toBe('I want to create my CV');
    expect(talentCvPanfiloMessage('es')).toBe('Quiero crear mi CV');
    expect(talentCvPanfiloMessage('fr')).toBe('Je veux créer mon CV');
    expect(talentCvPanfiloMessage('sw')).toMatch(/CV/);
    expect(talentCvPanfiloMessage('ln')).toBe('Je veux créer mon CV'); // → fr delivery
    expect(talentCvPanfiloMessage('umb')).toBe('Quero criar o meu CV');
    expect(talentCvPanfiloMessage('zu')).toBe('I want to create my CV');
  });

  it('is handed to the Painel de Viagem from the Professional Profile page', () => {
    expect(readSource('src/pages/TalentProfilePage.tsx')).toContain('talentCvPanfiloMessage(');
    expect(readSource('src/pages/TalentProfilePage.tsx')).toContain('panfiloStartState(');
    expect(readSource('src/pages/TalentProfilePage.tsx')).toContain("navigate('/my-journey'");
    expect(readSource('src/pages/TalentProfilePage.tsx')).toContain('tpCreateWithAi');
  });
});

describe('Job detail "Criar CV para esta vaga" opens Panfilo.ai already naming that job', () => {
  const jobId = '22222222-2222-4222-8222-222222222222';

  it('names the vacancy title only — never the job UUID or /jobs/ path in the bubble', () => {
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Enfermeira', language: 'pt' }))
      .toBe('Quero um CV para a vaga «Enfermeira»');
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Nurse', language: 'en' }))
      .toBe('I want a CV for the job “Nurse”');
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Nurse', language: 'en' }))
      .not.toMatch(/cross the requirements|Europass|get_open_job|\/jobs\//i);
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Infirmière', language: 'fr' }))
      .toBe('Je veux un CV pour le poste « Infirmière »');
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'X', language: 'umb' }))
      .not.toMatch(/\/jobs\//);
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Enfermeira', language: 'pt' }))
      .not.toContain(jobId);
  });

  it('carries the vacancy UUID separately for the Worker — never in the visible start words', () => {
    const visible = talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Enfermeira', language: 'pt' });
    const state = panfiloStartState(visible, { jobId });
    expect(readPanfiloStart(state)).toBe(visible);
    expect(readPanfiloJobId(state)).toBe(jobId);
    expect(JSON.stringify(state)).toContain(jobId);
    expect(visible).not.toContain(jobId);
    expect(withTalentJobPathForModel(visible, jobId))
      .toBe(`Quero um CV para a vaga «Enfermeira» (/jobs/${jobId})`);
    expect(readPanfiloJobId(panfiloStartState(visible, { jobId: 'not-a-uuid' }))).toBeNull();
    expect(readPanfiloJobId(panfiloStartState(visible))).toBeNull();
  });

  it('falls back to the generic CV intent when the job id is not a UUID', () => {
    expect(talentCvForJobPanfiloMessage({ jobId: 'not-a-job', jobTitle: 'X', language: 'pt' }))
      .toBe(talentCvPanfiloMessage('pt'));
  });

  it('keeps profile and job launches as different short intents', () => {
    expect(talentCvPanfiloMessage('pt')).not.toBe(
      talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Nurse', language: 'pt' }),
    );
    expect(talentCvForJobPanfiloMessage({ jobId, jobTitle: 'Nurse', language: 'pt' }))
      .toContain('Nurse');
  });

  it('is handed to the Painel de Viagem from the job detail page with jobId in state', () => {
    expect(readSource('src/pages/JobsPage.tsx')).toContain('talentCvForJobPanfiloMessage(');
    expect(readSource('src/pages/JobsPage.tsx')).toContain('panfiloStartState(');
    expect(readSource('src/pages/JobsPage.tsx')).toContain('{ jobId: job.id }');
    expect(readSource('src/pages/JobsPage.tsx')).toContain("navigate('/my-journey'");
    expect(readSource('src/pages/JobsPage.tsx')).toContain('tpCreateCvForJob');
  });
});

describe('the Painel de Viagem receives them', () => {
  const page = readSource('src/pages/MyJourneyPage.tsx');

  it('waits for the page and the chat\'s history, puts a member with no plan on the "no idea" path, opens the chat full screen and sends once', () => {
    expect(page).toContain('const launchMessage = readPanfiloStart(location.state);');
    expect(page).toContain('const launchJobId = readPanfiloJobId(location.state);');
    expect(page).toContain('const launchRequested = launchMessage !== null || readPanfiloOpen(location.state);');
    expect(page).toContain('if (launchHandled.current || loading || !profile || !user?.id || !discoveryHistoryReady) return;');
    expect(page).toContain("void handleUpdateProfile({ planning_stage: 'exploring' });");
    expect(page).toContain("navigate(`${location.pathname}${location.search}`, { replace: true, state: null });");
    expect(page).toContain('openPanfiloJourneyChat(user.id);');
    // Opened from the avatar and name there is no message: the chat opens full screen and nothing is sent.
    // A CV / Destinos hand-over always queues the words — loadFailed must not drop them.
    expect(page).toContain('openAssistant(launchMessage ?? undefined, launchJobId);');
    expect(page).not.toContain('openAssistant(launchMessage && !discoveryTurn.loadFailed ? launchMessage : undefined);');
    expect(page).toContain('setDiscoveryHistoryReady(true);');
    // Durable queue on openPanfiloJourneyChat — KeepAlive drains with the live send.
    expect(page).toContain('launchMessage: prompt');
    expect(page).toContain('launchJobId: jobId');
    // React backup must not double-send after KeepAlive landed the same words; both clear the durable queue.
    expect(page).toContain('m.role === \'user\' && m.content === pendingAssistantPrompt');
    expect(page).toContain('if (!handleSendDiscoveryMessage(pendingAssistantPrompt)) return;');
    expect(page).toContain('clearPanfiloLaunchMessage();');
  });

  it('is the chat from the first frame: open and full screen at once, and its own frame instead of the page\'s skeleton until the chat is there', () => {
    expect(page.match(/useState\(launchRequested\)/g)).toHaveLength(1);
    expect(page).toContain('panfiloJourneyShowsStage(location.pathname)');
    const shell = page.indexOf('<PanfiloOpeningShell');
    const skeleton = page.indexOf('return <JourneySkeleton />;');
    expect(shell).toBeGreaterThan(-1);
    expect(shell).toBeLessThan(skeleton);
    // Never held for ever: a hand-over that cannot complete gives the page back.
    expect(page).toContain('launchRequested && !launchGaveUp && !chatOnScreen');
    expect(page).toContain('setLaunchGaveUp(true)');
  });

  it('hands over once: a profile change under the effect never opens the chat and sends the words a second time', () => {
    expect(page).toContain('if (launchHandled.current || loading || !profile || !user?.id || !discoveryHistoryReady) return;');
    expect(page).toContain('launchHandled.current = true;');
    expect(page).toContain('launchHandled.current = false;');
    // Full screen the chat takes the shell's place at once, with no fade over the page behind it.
    expect(page).toContain('initial={isDiscoveryExpanded ? false : { opacity: 0, y: 20 }}');
    // ...and neither does the wrapper that holds it (the card is fixed, but it follows an ancestor's opacity and offset).
    expect(page.split('initial={isDiscoveryExpanded ? false : { opacity: 0, y: 20 }}')).toHaveLength(3);
  });
});

describe('KeepAlive sends jobId to the Worker without putting it in the bubble', () => {
  it('passes pendingLaunchJobId as turn jobId while question.content stays title-only', () => {
    const keepAlive = readSource('src/components/panfilo/PanfiloJourneyKeepAlive.tsx');
    expect(keepAlive).toContain('pendingLaunchJobId');
    expect(keepAlive).toContain('jobId: launchJobId');
    expect(keepAlive).toContain("content: launchText");
    expect(readSource('src/lib/aiAssistantClient.ts')).toContain('jobId: options.jobId');
    expect(readSource('worker/index.ts')).toContain('withTalentJobPathForModel');
    expect(readSource('worker/index.ts')).toContain('storeMessage: turnStoreMessage');
  });
});
