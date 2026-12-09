import { describe, expect, it } from 'vitest';
import {
  clearActivePanfiloChat,
  clearPanfiloLaunchMessage,
  expandPanfiloJourneyChat,
  getPanfiloChatState,
  minimizePanfiloJourneyChat,
  openPanfiloJourneyChat,
  endPanfiloJourneyChat,
  panfiloJourneyShowsStage,
  journeyPanfiloPath,
} from './activePanfiloChat';
import { readSource } from '../test/readSource';

describe('the Painel Panfilo.ai chat in progress (lib/activePanfiloChat.ts)', () => {
  it('opens full screen by default and ends with the account', () => {
    openPanfiloJourneyChat('user-1');
    expect(getPanfiloChatState()).toMatchObject({ chat: { userId: 'user-1' }, expanded: true });
    minimizePanfiloJourneyChat();
    expect(getPanfiloChatState().expanded).toBe(false);
    expandPanfiloJourneyChat();
    expect(getPanfiloChatState().expanded).toBe(true);
    endPanfiloJourneyChat();
    expect(getPanfiloChatState().chat).toBeNull();
    openPanfiloJourneyChat('user-2');
    clearActivePanfiloChat();
    expect(getPanfiloChatState().chat).toBeNull();
  });

  it('keeps a launch message until clearPanfiloLaunchMessage — later opens without a message do not drop it', () => {
    openPanfiloJourneyChat('user-1', { launchMessage: '  Preciso de um CV  ' });
    expect(getPanfiloChatState().chat).toMatchObject({
      userId: 'user-1',
      pendingLaunchMessage: 'Preciso de um CV',
    });
    openPanfiloJourneyChat('user-1');
    expect(getPanfiloChatState().chat?.pendingLaunchMessage).toBe('Preciso de um CV');
    clearPanfiloLaunchMessage();
    expect(getPanfiloChatState().chat).toEqual({ userId: 'user-1' });
    clearActivePanfiloChat();
  });

  it('keeps a CV-for-job vacancy id with the launch message for the Worker only', () => {
    const jobId = '22222222-2222-4222-8222-222222222222';
    openPanfiloJourneyChat('user-1', {
      launchMessage: 'Quero um CV para a vaga «Enfermeira»',
      launchJobId: jobId,
    });
    expect(getPanfiloChatState().chat).toMatchObject({
      pendingLaunchMessage: 'Quero um CV para a vaga «Enfermeira»',
      pendingLaunchJobId: jobId,
    });
    openPanfiloJourneyChat('user-1');
    expect(getPanfiloChatState().chat?.pendingLaunchJobId).toBe(jobId);
    clearPanfiloLaunchMessage();
    expect(getPanfiloChatState().chat).toEqual({ userId: 'user-1' });
    clearActivePanfiloChat();
  });

  it('shows full screen only on the journey route while expanded', () => {
    openPanfiloJourneyChat('user-1');
    expect(panfiloJourneyShowsStage(journeyPanfiloPath)).toBe(true);
    expect(panfiloJourneyShowsStage('/feed')).toBe(false);
    minimizePanfiloJourneyChat();
    expect(panfiloJourneyShowsStage(journeyPanfiloPath)).toBe(false);
    clearActivePanfiloChat();
  });
});

describe('App mounts the Panfilo host beside the call host', () => {
  it('draws nothing without a session, and never replaces ActiveCallHost', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('{session && <ActiveCallHost />}');
    expect(app).toContain('{session && <ActivePanfiloHost />}');
    expect(readSource('src/components/panfilo/ActivePanfiloHost.tsx')).toContain('PanfiloJourneyKeepAlive');
    expect(readSource('src/components/panfilo/ActivePanfiloHost.tsx')).toContain('<PanfiloMini');
  });
});