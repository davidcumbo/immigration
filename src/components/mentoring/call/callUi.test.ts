import { describe, expect, it } from 'vitest';
import { readSource } from '../../../test/readSource';

const call = (file: string) => readSource(`src/components/mentoring/call/${file}`);

describe('the call is the story viewer (the owner, 2026-10-17)', () => {
  it('uses the story viewer\'s own geometry — one hook for both, never a copy', () => {
    expect(readSource('src/components/StoryLightbox.tsx')).toContain("import { useStoryBox } from './story/useStoryBox';");
    expect(readSource('src/components/StoryLightbox.tsx')).not.toContain('function useStoryBox');
    const frame = call('CallFrame.tsx');
    expect(frame).toContain("import type { StoryBox } from '../../story/useStoryBox';");
    expect(call('CallRuntime.tsx')).toContain('const box = useStoryBox();');
    expect(readSource('src/pages/MentoringCallPage.tsx')).toContain('const box = useStoryBox();');
  });

  it('draws the story\'s parts: the band under the status bar, the rounded card with its scrim, the progress line, the header on the image, the bar below', () => {
    const frame = call('CallFrame.tsx');
    expect(frame).toContain("paddingTop: box.isDesktop ? undefined : 'max(env(safe-area-inset-top), 1.75rem)'");
    expect(frame).toContain('relative min-h-0 flex-1 overflow-hidden rounded-xl border border-black/90');
    expect(frame).toContain('bg-gradient-to-b from-black/50 via-transparent to-black/10');
    // The story's progress line is the session's clock, with the time at its end (session/SessionTimeLine.tsx).
    expect(frame).toContain('<SessionTimeLine startsAt={startsAt} endsAt={endsAt} className="pointer-events-none absolute inset-x-2 top-2 z-10" />');
    expect(frame).toContain('absolute inset-x-3 top-6 z-10 flex items-start justify-between gap-2');
    expect(frame).toContain('h-8 w-8 shrink-0 overflow-hidden rounded-full border border-white/25');
    expect(frame).toContain('truncate text-sm font-bold text-white');
    expect(frame).toContain('shrink-0 border-t border-black/90 bg-black/25 px-3 backdrop-blur-xl');
    expect(frame).toContain("box.isDesktop ? 'absolute inset-0 bg-black/70 backdrop-blur-md' : 'absolute inset-y-0 -left-[2px] -right-[2px] bg-black'");
  });

  it('puts glass controls ON the video: the platform\'s liquid material, dark, blue with black icons when pressed', () => {
    expect(call('CallFrame.tsx')).toContain("'call-disc ui-liquid ui-liquid--dark'");
    const css = call('call.css');
    expect(css).toMatch(/\.call-disc\[aria-pressed="true"\] \{ color: #000000; --lg-veil: var\(--color-accent\);/);
    expect(css).toMatch(/\.call-disc \{[^}]*width: 56px;[^}]*height: 56px;/);
    const stage = call('CallStage.tsx');
    expect(stage).toContain('absolute inset-x-0 bottom-5 z-20 flex items-center justify-center');
    for (const label of ['mentoringCamOff', 'mentoringFlipCamera', 'mentoringShareScreen', 'mentoringMicOff', 'mentoringHangUp']) {
      expect(stage, label).toContain(label);
    }
  });

  it('never a red, yellow or glowing decoration: the hang-up is glass too; red only for the error token', () => {
    for (const file of ['CallFrame.tsx', 'CallStage.tsx', 'CallMini.tsx', 'CallRuntime.tsx', 'CallDevicesSheet.tsx', 'call.css']) {
      expect(call(file), file).not.toMatch(/(bg|text|border|ring|shadow)-(red|rose|yellow|amber|orange)-|#ff0000|drop-shadow-\[0_0/i);
    }
  });
});

describe('the minimised call: the floating window', () => {
  it('lives above the routes: leaving the page minimises, only End hangs up', () => {
    const runtime = call('CallRuntime.tsx');
    expect(runtime).toContain('onMinimize={minimize}');
    // The tap switches the view at once; the route (held while its page loads) catches up.
    expect(runtime).toMatch(/const minimize = useCallback\(\(\) => \{\s*setRequestedView\('mini'\);\s*goBack\(\);/);
    expect(runtime).toMatch(/const expand = useCallback\(\(\) => \{\s*setRequestedView\('stage'\);\s*navigate\(callPath\(call\.bookingId\)\);/);
    expect(runtime).toContain("onHangUp={() => finish('left')}");
    expect(runtime).toContain('<CallMini name={name} muted={!snapshot.selfAudio} onExpand={expand}>');
    expect(runtime).toContain('const onCallPage = location.pathname.toLowerCase() === callPath(call.bookingId).toLowerCase();');
    // The page never leaves the meeting on its way out any more: the runtime owns it.
    expect(readSource('src/pages/MentoringCallPage.tsx')).not.toContain('.leave(');
  });

  it('the floating window is dragged anywhere, settles in a corner clear of the bars, and opens on a tap', () => {
    const mini = call('CallMini.tsx');
    expect(mini).toContain('nearestCorner(drag, layout.size, layout.bounds)');
    // The tap is a click (finger, mouse, keyboard, screen reader); the click that ends a drag is not one.
    expect(mini).toMatch(/onClick=\{\(\) => \{\s*if \(justDragged\.current\) \{\s*justDragged\.current = false;\s*return;\s*\}\s*onExpand\(\);/);
    expect(call('CallStage.tsx')).toMatch(/onClick=\{\(\) => \{\s*if \(justDragged\.current\) \{\s*justDragged\.current = false;\s*return;\s*\}\s*onTap\(\);/);
    expect(mini).toContain('BOTTOM_NAV_PX');
    expect(mini).toContain("aria-label={t('mentoringExpandCall').replace('{name}', name)}");
    expect(mini).toMatch(/className="call-float fixed z-\[9000\]/);
  });

  it('the sound belongs to the runtime, not to a view: minimising never cuts it', () => {
    const runtime = call('CallRuntime.tsx');
    expect(runtime).toContain('const audio = useRemoteAudio(meeting);');
    expect(call('CallVideo.tsx').match(/autoPlay playsInline muted/g)).toHaveLength(2);
  });
});

describe('ultra fast (the owner: "logo que o usuário clicar em entrar na sessão, a sessão deve abrir já")', () => {
  it('the Join button warms the page, the call and the provider connection while it can be pressed', () => {
    const button = readSource('src/components/mentoring/JoinSessionButton.tsx');
    expect(button).toContain("if (phase === 'open') prefetchCall();");
  });

  it('starts at once with the ticket — no lobby, no second button — and enters the room at the booked start', () => {
    const runtime = call('CallRuntime.tsx');
    expect(runtime).toMatch(/useEffect\(\(\) => \{\s*let cancelled = false;\s*initMeeting\(\{ authToken: call\.join\.authToken/);
    // The owner, 2026-10-22: "mesmo entrando, a sessão só começa logo que bater o tempo" — the
    // countdown until then, by the server's clock, and the join the moment it comes.
    expect(runtime).toContain('const [beforeStart, setBeforeStart] = useState(() => Date.parse(call.join.startsAt) > serverNow());');
    expect(runtime).toContain('const timer = setTimeout(() => setBeforeStart(false), clampTimer(untilStart));');
    expect(runtime).toMatch(/if \(!meeting \|\| beforeStart\) return undefined;\s*let current = true;\s*meeting\.join\(\)/);
    expect(runtime).toContain('beforeStart={beforeStart}');
    expect(call('CallStage.tsx')).toMatch(/props\.beforeStart \? \(\s*<WaitingCountdown startsAt=\{props\.startsAt\}/);
    // Never two inits at once (the SDK refuses the second): each waits for the one before it.
    expect(runtime).toContain('const next = initQueue.then(() => RealtimeKitClient.init(options));');
    expect(runtime).not.toContain('RtkMeeting');
    expect(runtime).not.toContain('showSetupScreen');
  });

  it('skips the device check when both devices are already allowed, and runs ticket, check and chunk side by side', () => {
    const page = readSource('src/pages/MentoringCallPage.tsx');
    expect(page).toContain("navigator.permissions.query({ name: 'camera' })");
    expect(page).toContain('if (await devicesAlreadyAllowed()) return { audio: true, video: true, errorKey: null };');
    expect(page).toMatch(/await Promise\.all\(\[\s*probe \? probeDevices\(\)/);
    expect(page).toContain('void loadCallRuntime().catch(() => undefined);');
  });

  it('the page steps aside only once the call is on screen: no empty frame between the two', () => {
    expect(readSource('src/pages/MentoringCallPage.tsx')).toContain('if (live && callState.shown) return null;');
    expect(call('CallRuntime.tsx')).toContain('markCallShown(call.bookingId);');
  });
});

describe('mentoring presence pings', () => {
  it('keeps specialist heartbeats while the window is open, including when minimised (not tied to showStage)', () => {
    const runtime = call('CallRuntime.tsx');
    expect(runtime).toContain('pingMentoringPresence(call.bookingId)');
    expect(runtime).toMatch(/useEffect\(\(\) => \{[\s\S]*if \(!isMentor\) return[\s\S]*pingMentoringPresence[\s\S]*\}, \[isMentor, call\.bookingId, call\.join\.startsAt, call\.join\.endsAt\]\)/);
    expect(runtime).not.toContain('[isMentor, call.bookingId, call.join.startsAt, call.join.endsAt, showStage]');
  });

  it('stops pings when the runtime unmounts after endCall (interval cleanup)', () => {
    const runtime = call('CallRuntime.tsx');
    expect(runtime).toContain('return () => window.clearInterval(id);');
    expect(runtime).toContain("endCall(call.bookingId, 'timeUp')");
  });
});

describe('the booked time is the call\'s time (the owner, 2026-10-22)', () => {
  it('hangs up by itself when the consultation ends, warned five minutes before: "deve desligar automaticamente"', () => {
    const runtime = call('CallRuntime.tsx');
    expect(runtime).toContain('const schedule = leaveSchedule(call.join.endsAt, call.readyAt);');
    expect(runtime).toContain("timers.push(setTimeout(() => finishRef.current('timeUp'), clampTimer(schedule.leaveInMs)));");
  });

  it('a session whose time is over does not start, even with a ticket the server still gives', () => {
    expect(readSource('src/pages/MentoringCallPage.tsx'))
      .toMatch(/if \(serverNow\(\) >= Date\.parse\(result\.endsAt\)\) \{\s*setStage\(\{ kind: 'message', textKey: 'mentoringEndedMessage' \}\);\s*return;/);
  });
});
