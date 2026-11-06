import { useState } from 'react';
import { Loader2, MapPin, RefreshCw } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import type { DeviceLocation } from '../lib/specialistVerification';
import { requestCurrentPosition } from '../lib/permissionAsk';

type State =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'ready'; location: DeviceLocation }
  | { kind: 'failed'; reason: 'denied' | 'unavailable' | 'timeout' | 'unsupported' };

const FAILURE_KEYS = {
  denied: 'locationFailedDenied',
  unavailable: 'locationFailedUnavailable',
  timeout: 'locationFailedTimeout',
  unsupported: 'locationFailedUnsupported',
} as const;

/**
 * The device's current location, asked for only when the person presses the button (never on
 * page load) and sent once with the request it belongs to. The same control HIMMIH Business uses
 * when an organization is created (src/business/LocationCapture.tsx — that bundle is isolated,
 * so this is its counterpart here, not an import). Only HIMMIH reviewers see the result.
 */
export function DeviceLocationCapture({ required, why, onChange }: {
  required: boolean;
  /** One line on why it is asked and who sees it. */
  why: string;
  onChange(location: DeviceLocation | null): void;
}) {
  const { t } = useLanguage();
  const [state, setState] = useState<State>({ kind: 'idle' });

  function locate() {
    if (!('geolocation' in navigator)) {
      setState({ kind: 'failed', reason: 'unsupported' });
      onChange(null);
      return;
    }
    setState({ kind: 'locating' });
    requestCurrentPosition(
      (position) => {
        const location: DeviceLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          at: new Date(position.timestamp || Date.now()).toISOString(),
        };
        setState({ kind: 'ready', location });
        onChange(location);
      },
      (error) => {
        const reason = error.code === error.PERMISSION_DENIED ? 'denied' : error.code === error.TIMEOUT ? 'timeout' : 'unavailable';
        setState({ kind: 'failed', reason });
        onChange(null);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2.5">
        <MapPin size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0">
          <p className="ui-row-title">{required ? t('locationTitleRequired') : t('locationTitle')}</p>
          <p className="ui-row-desc">{why}</p>
        </div>
      </div>
      {state.kind === 'ready' ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="ui-row-desc" role="status">
            {state.location.accuracy != null
              ? t('locationCaptured').replace('{meters}', String(Math.max(1, Math.round(state.location.accuracy))))
              : t('locationCapturedNoAccuracy')}
          </p>
          <button type="button" className="ui-pill" onClick={locate}>
            <RefreshCw size={14} aria-hidden="true" />{t('locationAgain')}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button type="button" className="ui-pill self-start" onClick={locate} disabled={state.kind === 'locating'}>
            {state.kind === 'locating'
              ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" />{t('locationLocating')}</>
              : <><MapPin size={14} aria-hidden="true" />{t('locationShare')}</>}
          </button>
          {state.kind === 'failed' && (
            <p className="text-xs font-semibold text-error" role="alert">{t(FAILURE_KEYS[state.reason])}</p>
          )}
        </div>
      )}
    </div>
  );
}
