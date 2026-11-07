import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { setPermissionAskHost, type PendingAsk, type PermissionAsk } from '../lib/permissionAsk';
import './transferEvidence.css';

const BRAND = 'HIMMIH TRIP';

/** The words each app brings. `ask`/`why` per device; `transferWhy` when the question is for the bank-transfer evidence. */
export interface PermissionAskWords {
  ask: Partial<Record<PermissionAsk, string>>;
  why: Partial<Record<PermissionAsk, string>>;
  transferWhy: Partial<Record<PermissionAsk, string>>;
  /** The question for a device the words above do not name. */
  askOther: string;
  next: string;
  notNow: string;
  continue: string;
}

/**
 * HIMMIH TRIP's own question before the browser's (lib/permissionAsk.ts), for the apps that do not have immitrip.com's
 * PermissionAskDialog — HIMMIH Ads and HIMMIH Business: the name, what is asked and why, and that the browser confirms
 * next. The owner's rule is the same everywhere: no question may say only the address. React and CSS only.
 */
export function PermissionAskHost({ words }: { words: PermissionAskWords }) {
  const [pending, setPending] = useState<PendingAsk | null>(null);
  useEffect(() => setPermissionAskHost(setPending), []);
  useEffect(() => {
    if (!pending) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') pending.answer(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending]);
  if (!pending || typeof document === 'undefined') return null;
  const ask = words.ask[pending.ask] ?? words.askOther;
  const why = (pending.context === 'transfer-evidence' ? words.transferWhy[pending.ask] : undefined) ?? words.why[pending.ask] ?? '';
  return createPortal(
    <div className="te-ask-backdrop">
      <div className="te-ask" role="alertdialog" aria-modal="true" aria-labelledby="te-ask-title" aria-describedby="te-ask-why">
        <p className="te-ask-brand">{BRAND}</p>
        <h2 id="te-ask-title" className="te-ask-title">{ask}</h2>
        {why && <p id="te-ask-why" className="te-ask-why">{why}</p>}
        <p className="te-ask-next">{words.next}</p>
        <div className="te-ask-actions">
          <button type="button" className="te-btn" onClick={() => pending.answer(false)}>{words.notNow}</button>
          <button type="button" className="te-btn te-btn--primary" autoFocus onClick={() => pending.answer(true)}>{words.continue}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
