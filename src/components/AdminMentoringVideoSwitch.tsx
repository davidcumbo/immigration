import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { localeTag } from '../lib/i18n/language';
import { fillCopy } from '../lib/bookingTime';
import {
  fetchMentoringVideoState, setMentoringVideo, setMentoringVideoCode, type MentoringVideoState,
} from '../lib/mentoringAdmin';
import { Modal } from './ui/Modal';
import { Switch } from './ui/Switch';
import { FormError } from './hub/FormError';
import '../dashboard/finance.css';

type Dialog = 'off' | 'on' | 'code' | null;

/**
 * A dialog's two buttons in the dashboard's controls. The dialog itself is the platform's (it traps
 * the focus, answers Escape and holds the page still) and is drawn outside the console, so the
 * wrapper brings the kit's tokens with it and adds no box of its own.
 */
function DialogActions({ confirm, disabled, onCancel, onConfirm }: {
  confirm: string;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="dash fin-scope">
      <button type="button" className="dash-btn" onClick={onCancel}>{t('cancel')}</button>
      <button type="button" className="dash-btn dash-btn--ink" disabled={disabled} onClick={onConfirm}>{confirm}</button>
    </div>
  );
}

/**
 * The console's face-to-face switch. Off is immediate after a confirmation: it stops every video
 * booking, room and call (lib/mentoringAdmin.ts). On asks for the security code, and when none is set
 * yet the dialog sets it first. Nothing changes on screen until the database says it did. Below the
 * state, in red, the video provider refusing the platform — its credentials or its configuration —
 * and since when: no session can be prepared until someone fixes it.
 */
export function AdminMentoringVideoSwitch() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [state, setState] = useState<MentoringVideoState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [code, setCode] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A double click must not send two writes: the ref closes the door on the first one.
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setState(await fetchMentoringVideoState());
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const close = () => {
    setDialog(null);
    setCode('');
    setCurrentCode('');
    setError(null);
  };

  const run = async (write: () => Promise<string | null>, success: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const refusal = await write();
      if (refusal) {
        setError(t(refusal));
        return;
      }
      addToast(success, 'success');
      close();
      await load();
    } catch {
      setError(t('adminModerationError'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const when = (instant: string) => new Intl.DateTimeFormat(localeTag(language), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(instant));
  const changed = state?.updatedAt
    ? fillCopy(t('adminVideoChanged'), { name: state.updatedByName ?? '—', date: when(state.updatedAt) })
    : null;
  const health = state?.providerHealth;
  const providerAlert = health && !health.ok
    ? fillCopy(t(health.code === 'config_error' ? 'adminVideoProviderConfigError' : 'adminVideoProviderAuthError'), { date: when(health.since) })
    : null;

  return (
    <section className="fin-switch dash-switch">
      <div className="fin-switch-main">
        <h3 className="fin-switch-title">
          <Video size={16} aria-hidden="true" />
          {t('adminVideoTitle')}
        </h3>
        <p className="dash-card-desc">{t('adminVideoDesc')}</p>
        {state && (
          <span className="fin-chips">
            <span className={cn('dash-chip', state.enabled && 'dash-chip--good')}>{t(state.enabled ? 'adminVideoStateOn' : 'adminVideoStateOff')}</span>
            {state.enabled && state.pilotBusinesses > 0 && <span className="dash-chip">{fillCopy(t('adminVideoPilot'), { n: String(state.pilotBusinesses) })}</span>}
          </span>
        )}
        {changed && <p className="dash-card-desc">{changed}</p>}
        {providerAlert && <p className="text-xs font-semibold text-error" role="alert">{providerAlert}</p>}
        {loadFailed && (
          <p className="flex flex-wrap items-center gap-3 text-xs font-semibold text-error" role="alert">
            {t('hubLoadError')}
            <button type="button" className="dash-btn" onClick={() => void load()}>{t('retry')}</button>
          </p>
        )}
        {state?.hasCode && (
          <button type="button" className="dash-btn" onClick={() => setDialog('code')}>
            {t('adminVideoChangeCode')}
          </button>
        )}
      </div>
      <Switch
        checked={state?.enabled ?? false}
        label={t('adminVideoTitle')}
        disabled={!state || busy}
        onChange={(next) => setDialog(next ? (state?.hasCode ? 'on' : 'code') : 'off')}
      />

      {dialog === 'off' && (
        <Modal
          title={t('adminVideoTurnOffTitle')}
          onClose={close}
          footer={<DialogActions confirm={t('adminVideoTurnOff')} disabled={busy} onCancel={close} onConfirm={() => void run(() => setMentoringVideo(false, null), t('adminVideoOffToast'))} />}
        >
          <div className="dash fin-dialog">
            <p className="fin-dialog-text">{t('adminVideoTurnOffBody')}</p>
            <FormError message={error} />
          </div>
        </Modal>
      )}

      {dialog === 'on' && (
        <Modal
          title={t('adminVideoTurnOnTitle')}
          onClose={close}
          footer={<DialogActions confirm={t('adminVideoTurnOn')} disabled={busy || code.trim() === ''} onCancel={close} onConfirm={() => void run(() => setMentoringVideo(true, code), t('adminVideoOnToast'))} />}
        >
          <div className="dash fin-dialog">
            <p className="fin-dialog-text">{t('adminVideoTurnOnBody')}</p>
            <label className="dash-field">
              <span className="dash-field-label">{t('adminVideoCodeLabel')}</span>
              <input type="password" className="dash-input" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} autoFocus />
            </label>
            <FormError message={error} />
          </div>
        </Modal>
      )}

      {dialog === 'code' && (
        <Modal
          title={t('adminVideoSetCodeTitle')}
          onClose={close}
          footer={<DialogActions confirm={t('adminVideoSaveCode')} disabled={busy || code.trim().length < 8} onCancel={close} onConfirm={() => void run(() => setMentoringVideoCode(code.trim(), state?.hasCode ? currentCode : null), t('adminCodeSaved'))} />}
        >
          <div className="dash fin-dialog">
            <p className="fin-dialog-text">{t('adminVideoSetCodeBody')}</p>
            {state?.hasCode && (
              <label className="dash-field">
                <span className="dash-field-label">{t('adminVideoCurrentCode')}</span>
                <input type="password" className="dash-input" autoComplete="off" value={currentCode} onChange={(event) => setCurrentCode(event.target.value)} />
              </label>
            )}
            <label className="dash-field">
              <span className="dash-field-label">{t('adminVideoNewCode')}</span>
              <input type="password" className="dash-input" autoComplete="new-password" value={code} onChange={(event) => setCode(event.target.value)} autoFocus={!state?.hasCode} />
            </label>
            <FormError message={error} />
          </div>
        </Modal>
      )}
    </section>
  );
}
