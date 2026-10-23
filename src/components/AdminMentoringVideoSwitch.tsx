import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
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

type Dialog = 'off' | 'on' | 'code' | null;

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
    <section className="p-5 sm:p-6 border-b border-border">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Video size={16} aria-hidden="true" />
            {t('adminVideoTitle')}
          </h3>
          <p className="text-xs font-semibold text-muted-foreground mt-1">{t('adminVideoDesc')}</p>
          {state && (
            <p className="text-xs font-semibold text-foreground mt-2">
              {t(state.enabled ? 'adminVideoStateOn' : 'adminVideoStateOff')}
              {state.enabled && state.pilotBusinesses > 0 && ` · ${fillCopy(t('adminVideoPilot'), { n: String(state.pilotBusinesses) })}`}
            </p>
          )}
          {changed && <p className="text-xs text-muted-foreground mt-1">{changed}</p>}
          {providerAlert && <p className="text-xs font-semibold text-error mt-2">{providerAlert}</p>}
          {loadFailed && (
            <p className="text-xs font-semibold text-error mt-2">
              {t('hubLoadError')}{' '}
              <button type="button" onClick={() => void load()} className="underline">{t('retry')}</button>
            </p>
          )}
        </div>
        <Switch
          checked={state?.enabled ?? false}
          label={t('adminVideoTitle')}
          disabled={!state || busy}
          onChange={(next) => setDialog(next ? (state?.hasCode ? 'on' : 'code') : 'off')}
        />
      </div>
      {state?.hasCode && (
        <button type="button" onClick={() => setDialog('code')} className="mt-3 text-xs font-semibold text-accent">
          {t('adminVideoChangeCode')}
        </button>
      )}

      {dialog === 'off' && (
        <Modal
          title={t('adminVideoTurnOffTitle')}
          onClose={close}
          footer={<>
            <button type="button" onClick={close} className="ui-pill ui-pill--keep-label">{t('cancel')}</button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => setMentoringVideo(false, null), t('adminVideoOffToast'))}
              className="ui-pill ui-pill--primary ui-pill--keep-label"
            >
              {t('adminVideoTurnOff')}
            </button>
          </>}
        >
          <p className="text-sm text-foreground">{t('adminVideoTurnOffBody')}</p>
          <FormError message={error} />
        </Modal>
      )}

      {dialog === 'on' && (
        <Modal
          title={t('adminVideoTurnOnTitle')}
          onClose={close}
          footer={<>
            <button type="button" onClick={close} className="ui-pill ui-pill--keep-label">{t('cancel')}</button>
            <button
              type="button"
              disabled={busy || code.trim() === ''}
              onClick={() => void run(() => setMentoringVideo(true, code), t('adminVideoOnToast'))}
              className="ui-pill ui-pill--primary ui-pill--keep-label"
            >
              {t('adminVideoTurnOn')}
            </button>
          </>}
        >
          <p className="text-sm text-foreground mb-3">{t('adminVideoTurnOnBody')}</p>
          <label className="ui-field">
            <span className="ui-field-label">{t('adminVideoCodeLabel')}</span>
            <input type="password" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} autoFocus />
          </label>
          <FormError message={error} />
        </Modal>
      )}

      {dialog === 'code' && (
        <Modal
          title={t('adminVideoSetCodeTitle')}
          onClose={close}
          footer={<>
            <button type="button" onClick={close} className="ui-pill ui-pill--keep-label">{t('cancel')}</button>
            <button
              type="button"
              disabled={busy || code.trim().length < 8}
              onClick={() => void run(() => setMentoringVideoCode(code.trim(), state?.hasCode ? currentCode : null), t('adminCodeSaved'))}
              className="ui-pill ui-pill--primary ui-pill--keep-label"
            >
              {t('adminVideoSaveCode')}
            </button>
          </>}
        >
          <p className="text-sm text-foreground mb-3">{t('adminVideoSetCodeBody')}</p>
          {state?.hasCode && (
            <label className="ui-field">
              <span className="ui-field-label">{t('adminVideoCurrentCode')}</span>
              <input type="password" autoComplete="off" value={currentCode} onChange={(event) => setCurrentCode(event.target.value)} />
            </label>
          )}
          <label className="ui-field">
            <span className="ui-field-label">{t('adminVideoNewCode')}</span>
            <input type="password" autoComplete="new-password" value={code} onChange={(event) => setCode(event.target.value)} autoFocus={!state?.hasCode} />
          </label>
          <FormError message={error} />
        </Modal>
      )}
    </section>
  );
}
