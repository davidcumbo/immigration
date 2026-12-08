import React, { useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Send } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryClient } from '../../lib/queryClient';
import { APP_BUILD_VERSION } from '../../lib/queryClient';
import { fetchSupportContactId } from '../../lib/supportContact';
import { messageApi } from '../../lib/socialApi';
import { nativeBridge } from '../../lib/nativeBridge';
import { normalizeUserText } from '../../lib/textSecurity';
import { UiCard, UiChips } from '../ui/Surface';
import { SettingsHero } from './SettingsHero';
import './settings.css';

/**
 * Settings › Ajuda e apoio › Comunicar um problema. One form: what it is about, what happened.
 * It goes where every support conversation already goes — the support account, through the
 * Worker (messageApi.sendAdmin) — so the team answers in Messages and the member keeps the thread.
 * The app's version and the platform ride along in the text, the one thing people forget to say.
 */

const CATEGORIES = ['app', 'account', 'payments', 'content', 'other'] as const;
type Category = (typeof CATEGORIES)[number];
const CATEGORY_KEYS: Record<Category, string> = {
  app: 'reportCategoryApp',
  account: 'reportCategoryAccount',
  payments: 'reportCategoryPayments',
  content: 'reportCategoryContent',
  other: 'reportCategoryOther',
};
export const REPORT_MIN_LENGTH = 10;
export const REPORT_MAX_LENGTH = 2000;

/** Where the person is: the app and its version, or the site and its build. Never who they are. */
export function reportContext(language: string): string {
  const bridge = nativeBridge();
  const where = bridge ? `${bridge.platform} ${bridge.appVersion}` : `web ${String(APP_BUILD_VERSION).slice(0, 12)}`;
  return `HIMMIH TRIP ${where} · ${language}`;
}

/** Same path as the settings form: support account via messageApi.sendAdmin. */
export async function sendSupportReport(input: {
  categoryLabel: string;
  description: string;
  language: string;
  extraLine?: string;
}): Promise<void> {
  const description = normalizeUserText(input.description, REPORT_MAX_LENGTH);
  if (description.length < REPORT_MIN_LENGTH) throw new Error('report_too_short');
  const supportId = await fetchSupportContactId(queryClient);
  if (!supportId) throw new Error('no support contact');
  const lead = `[${input.categoryLabel}] ${description}`;
  const tail = input.extraLine ? `\n\n${input.extraLine}` : '';
  await messageApi.sendAdmin({
    id: crypto.randomUUID(),
    receiverId: supportId,
    text: `${lead}${tail}\n\n${reportContext(input.language)}`,
  });
}

export function ReportProblem() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [category, setCategory] = useState<Category>('app');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const textId = useId();
  const description = normalizeUserText(text, REPORT_MAX_LENGTH);
  const ready = description.length >= REPORT_MIN_LENGTH && !busy;

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      const supportId = await fetchSupportContactId(queryClient);
      if (!supportId) throw new Error('no support contact');
      await messageApi.sendAdmin({
        id: crypto.randomUUID(),
        receiverId: supportId,
        text: `[${t(CATEGORY_KEYS[category])}] ${description}\n\n${reportContext(language)}`,
      });
      setSent(true);
    } catch {
      addToast(t('reportFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <UiCard padded>
        <SettingsHero icon={CheckCircle2} title={t('reportSentTitle')} lead={t('reportSentBody')} />
        <button type="button" className="settings-cta" onClick={() => navigate('/messages')}>{t('reportOpenMessages')}</button>
      </UiCard>
    );
  }

  return (
    <form onSubmit={(event) => void send(event)}>
      <SettingsHero icon={AlertTriangle} title={t('helpReportProblem')} lead={t('settingsLeadReport')} />
      <UiCard padded>
        <p className="settings-form-label" style={{ marginBottom: 10 }}>{t('reportCategoryLabel')}</p>
        <UiChips
          options={[...CATEGORIES]}
          selected={[category]}
          mode="single"
          onToggle={(id) => setCategory(id as Category)}
          renderLabel={(id) => t(CATEGORY_KEYS[id as Category])}
        />
        <label className="settings-form-label" htmlFor={textId} style={{ display: 'block', margin: '18px 0 8px' }}>{t('reportDescriptionLabel')}</label>
        <textarea
          id={textId}
          className="settings-textarea"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('reportDescriptionPlaceholder')}
          maxLength={REPORT_MAX_LENGTH}
          disabled={busy}
          required
        />
        <p className="settings-counter">{description.length} / {REPORT_MAX_LENGTH}</p>
        <p className="settings-note" style={{ margin: '8px 0 0' }}>{t('reportContextNote')} {reportContext(language)}</p>
        <button type="submit" className="settings-cta" disabled={!ready}>
          {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Send size={18} aria-hidden />}
          {t('reportSend')}
        </button>
      </UiCard>
    </form>
  );
}
