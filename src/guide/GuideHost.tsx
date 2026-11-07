import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { usePlatformReducedMotion } from '../components/ui/PlatformMotion';
import { GUIDE_CHAPTERS, isPanfiloStep, type GuideChapter, type GuideStep } from './chapters';
import {
  guideFinished, mergeGuideProgress, onGuideSignal, readLocalGuide, writeLocalGuide,
  type GuideChapterName, type GuideProgress, type GuideSignal,
} from './core';
import { candidateChapters, decideStep, nextStep, stepMissing, type Found } from './engine';
import { fetchGuide, saveGuideStep } from './guideClient';
import { GuideBubble } from './GuideBubble';
import type { Box } from './shapes';
import './guide.css';

/**
 * The first-visit guide, running (docs/guia-primeira-vez.md). Loaded by GuideGate only while a
 * chapter is still to do. It looks at the screen four times a second — only while it is loaded —
 * and decides, with engine.ts, which bubble to show: the page's chapter at the step the member
 * reached, or an earlier step when the control of that one is gone.
 *
 * It never takes a tap: the dimmed screen and the ring let every touch through, and a step is done
 * when the member taps the real control (or the screen signals the action). "Mais tarde" puts the
 * chapter away until the page is opened again; nothing is ever skipped.
 */

const LOOK_EVERY_MS = 250;
/** How long a step's control must be gone before the chapter goes back to an earlier step. */
const GONE_FOR_MS = 700;
/** The pause between one bubble and the next, so the screen can finish what the tap started. */
const BETWEEN_MS = 450;
/** After a story is published the tray shows it going up; the next bubble waits for it. */
const AFTER_PUBLISH_MS = 1600;

interface View {
  chapter: GuideChapter;
  index: number;
  which: number;
  box: Box;
  radius: number;
}

function boxOf(rect: DOMRect): Box {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
}

/** Something that must not be talked over: the welcome stamp, any marked layer. */
function blocked(): boolean {
  return document.querySelector('[data-guide-block]') !== null;
}

/** Controls already brought into view once: after that, the member's own scrolling wins. */
const scrolledTo = new WeakSet<Element>();
let scrollSmoothly = true;

/** The first selector of `step` with something on the page, and whether the member can see it. */
function findTarget(step: GuideStep): Found<HTMLElement> | null {
  for (let which = 0; which < step.target.length; which++) {
    const el = document.querySelector<HTMLElement>(step.target[which]);
    if (!el || !el.isConnected) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (el.closest('[inert], [aria-hidden="true"]')) return { el, which, state: 'covered' };
    const inView = rect.top >= 0 && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth;
    if (!inView) {
      // Just out of reach (the fourth tab of a strip scrolled sideways, a list below the fold): bring
      // it into view once; the next look finds it there.
      if (!scrolledTo.has(el)) {
        scrolledTo.add(el);
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollSmoothly ? 'smooth' : 'auto' });
      }
      return { el, which, state: 'covered' };
    }
    // On top where it is drawn? A sheet, the menu or a dialog over it means the member cannot tap it.
    const x = Math.min(Math.max(rect.left + rect.width / 2, 1), window.innerWidth - 1);
    const y = Math.min(Math.max(rect.top + rect.height / 2, 1), window.innerHeight - 1);
    const hit = document.elementFromPoint(x, y);
    const onTop = !!hit && (el === hit || el.contains(hit) || hit.contains(el));
    return { el, which, state: onTop ? 'visible' : 'covered' };
  }
  return null;
}

function sameView(a: View | null, b: View | null): boolean {
  if (!a || !b) return a === b;
  const r = (n: number) => Math.round(n);
  return a.chapter === b.chapter && a.index === b.index && a.which === b.which
    && r(a.box.left) === r(b.box.left) && r(a.box.top) === r(b.box.top)
    && r(a.box.width) === r(b.box.width) && r(a.box.height) === r(b.box.height);
}

export default function GuideHost({ userId }: { userId: string }) {
  const { t } = useLanguage();
  const location = useLocation();
  const reduceMotion = usePlatformReducedMotion();
  const [state, setState] = useState<'loading' | 'on' | 'off'>('loading');
  const [view, setView] = useState<View | null>(null);

  const progress = useRef<GuideProgress>(readLocalGuide(userId));
  const later = useRef(new Set<GuideChapterName>());
  const goneSince = useRef(new Map<GuideChapterName, number>());
  const quietUntil = useRef(0);
  const viewRef = useRef<View | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const pathname = useRef(location.pathname);
  const lastSent = useRef(new Map<GuideChapterName, string>());

  // ── Progress ──────────────────────────────────────────────────────────────────────────────

  const send = useCallback((name: GuideChapterName, step: number, done: boolean) => {
    const key = `${step}:${done}`;
    if (lastSent.current.get(name) === key) return;
    lastSent.current.set(name, key);
    void saveGuideStep(userId, name, step, done);
  }, [userId]);

  const record = useCallback((name: GuideChapterName, step: number, done: boolean) => {
    const current = progress.current[name];
    if (current?.done) return; // a finished chapter never reopens, here or in the database
    progress.current = { ...progress.current, [name]: { step, done } };
    writeLocalGuide(userId, progress.current);
    send(name, step, done);
    if (guideFinished(progress.current)) setState('off');
  }, [send, userId]);

  // One read when the guide loads. Anything but a clear answer keeps the guide quiet.
  useEffect(() => {
    let live = true;
    void fetchGuide(userId).then((outcome) => {
      if (!live) return;
      if (outcome.status !== 'ok' || !outcome.enabled) { setState('off'); return; }
      const local = progress.current;
      const merged = mergeGuideProgress(local, outcome.progress);
      progress.current = merged;
      writeLocalGuide(userId, merged);
      // What this device knows and the database does not (a step passed offline) goes up now.
      for (const [name, row] of Object.entries(merged) as Array<[GuideChapterName, { step: number; done: boolean }]>) {
        const server = outcome.progress[name];
        if (!server || (!server.done && (row.done || row.step > server.step))) send(name, row.step, row.done);
        else lastSent.current.set(name, `${server.step}:${server.done}`);
      }
      setState(guideFinished(merged) ? 'off' : 'on');
    });
    return () => { live = false; };
  }, [send, userId]);

  // A new page is a new visit: "Mais tarde" lasts until the member leaves the page.
  useEffect(() => {
    pathname.current = location.pathname;
    later.current.clear();
    goneSince.current.clear();
  }, [location.pathname]);

  // ── Moving on ─────────────────────────────────────────────────────────────────────────────

  const hide = useCallback(() => {
    targetRef.current = null;
    if (viewRef.current) { viewRef.current = null; setView(null); }
  }, []);

  const advance = useCallback((chapter: GuideChapter, index: number, pause = BETWEEN_MS) => {
    const next = nextStep(chapter, index);
    record(chapter.name, next.step, next.done);
    quietUntil.current = performance.now() + pause;
    goneSince.current.delete(chapter.name);
    hide();
  }, [hide, record]);

  const putAway = useCallback(() => {
    const current = viewRef.current;
    if (!current) return;
    later.current.add(current.chapter.name);
    hide();
  }, [hide]);

  // ── Looking at the screen ─────────────────────────────────────────────────────────────────

  const look = useCallback(() => {
    scrollSmoothly = !reduceMotion;
    if (document.hidden || blocked() || performance.now() < quietUntil.current) { hide(); return; }
    const now = performance.now();

    // The menu's chapter comes back the next time the menu opens.
    for (const name of later.current) {
      const chapter = GUIDE_CHAPTERS.find((c) => c.name === name);
      if (chapter && chapter.route === null && stepMissing(chapter, progress.current[name]?.step ?? 0, findTarget)) {
        later.current.delete(name);
      }
    }

    for (const chapter of candidateChapters(GUIDE_CHAPTERS, pathname.current, progress.current, later.current)) {
      const saved = progress.current[chapter.name]?.step ?? 0;
      const missing = stepMissing(chapter, saved, findTarget);
      if (missing) {
        if (!goneSince.current.has(chapter.name)) goneSince.current.set(chapter.name, now);
      } else {
        goneSince.current.delete(chapter.name);
      }
      const allowRewind = missing && now - (goneSince.current.get(chapter.name) ?? now) >= GONE_FOR_MS;
      const decision = decideStep(chapter, saved, findTarget, allowRewind);
      if (!decision) continue;
      if (decision.rewound) {
        record(chapter.name, decision.index, false);
        goneSince.current.delete(chapter.name);
      }
      const el = decision.found.el;
      const rect = el.getBoundingClientRect();
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 12;
      const next: View = { chapter, index: decision.index, which: decision.found.which, box: boxOf(rect), radius };
      targetRef.current = el;
      if (!sameView(viewRef.current, next)) { viewRef.current = next; setView(next); }
      return;
    }
    hide();
  }, [hide, record, reduceMotion]);

  useEffect(() => {
    if (state !== 'on') return;
    look();
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    const onResize = () => look();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, { passive: true, capture: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, { capture: true });
    };
  }, [look, state]);

  // A tap on the highlighted control is the step done. Capture phase: it is seen before the
  // control's own handler moves the screen on.
  useEffect(() => {
    if (state !== 'on') return;
    const onTap = (event: MouseEvent) => {
      const current = viewRef.current;
      const target = targetRef.current;
      if (!current || !target || !(event.target instanceof Node)) return;
      const step = current.chapter.steps[current.index];
      if (step.until === 'tap' && target.contains(event.target)) advance(current.chapter, current.index);
    };
    document.addEventListener('click', onTap, true);
    return () => document.removeEventListener('click', onTap, true);
  }, [advance, state]);

  // What a screen signals (a story published, a message sent to Panfilo.ai) completes the step that
  // waits for it — even if its bubble was hidden at that instant.
  useEffect(() => {
    if (state !== 'on') return;
    return onGuideSignal((name: GuideSignal) => {
      for (const chapter of candidateChapters(GUIDE_CHAPTERS, pathname.current, progress.current, new Set())) {
        const saved = progress.current[chapter.name]?.step ?? 0;
        if (chapter.steps[saved]?.until === name) {
          advance(chapter, saved, name === 'story-published' ? AFTER_PUBLISH_MS : BETWEEN_MS);
          return;
        }
      }
    });
  }, [advance, state]);

  // Escape is "Mais tarde".
  useEffect(() => {
    if (!view) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') putAway(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [putAway, view]);

  if (state !== 'on') return null;

  const step = view ? view.chapter.steps[view.index] : null;
  const pad = 4;
  const hole = view ? {
    left: view.box.left - pad, top: view.box.top - pad,
    width: view.box.width + pad * 2, height: view.box.height + pad * 2,
    borderRadius: Math.min(view.radius + pad, (view.box.height + pad * 2) / 2),
  } : null;
  const total = view?.chapter.steps.length ?? 0;
  const tag = !view || !step ? null
    : isPanfiloStep(step) ? 'Panfilo.ai'
    : total > 1 ? (t('guideStepCount') || '{n} de {total}').replace('{n}', String(view.index + 1)).replace('{total}', String(total))
    : null;

  return createPortal(
    <div className={`guide-root${reduceMotion ? ' guide-root--still' : ''}`}>
      <div className={`guide-dim${hole ? ' is-on' : ''}`} style={hole ?? undefined} aria-hidden="true" />
      <div
        className={`guide-ring${hole ? ' is-on' : ''}`}
        style={hole ? { left: hole.left - 2, top: hole.top - 2, width: hole.width + 4, height: hole.height + 4, borderRadius: hole.borderRadius + 2 } : undefined}
        aria-hidden="true"
      />
      {view && step && (
        <GuideBubble
          key={`${view.chapter.name}:${view.index}:${view.which}`}
          text={t(step.text[view.which]) || step.fallback[view.which]}
          tag={tag}
          laterLabel={t('guideLater') || 'Mais tarde'}
          shape={step.shape}
          place={step.place}
          target={view.box}
          onLater={putAway}
        />
      )}
    </div>,
    document.body,
  );
}
