import { useState } from 'react';
import { Loader2, MapPin, RefreshCw } from 'lucide-react';
import { useBusinessT } from './i18n';

export interface CapturedLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  at: string;
}

type State =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'ready'; location: CapturedLocation }
  | { kind: 'failed'; reason: 'denied' | 'unavailable' | 'timeout' | 'unsupported' };

/**
 * The device's current location, asked for only when the person presses the button (never on
 * page load) and sent once with the new organization. HIMMIH staff see it while verifying the
 * organization; members of the organization never do.
 */
export function LocationCapture({ required, onChange }: { required: boolean; onChange(location: CapturedLocation | null): void }) {
  const { t } = useBusinessT();
  const [state, setState] = useState<State>({ kind: 'idle' });

  function locate() {
    if (!('geolocation' in navigator)) {
      setState({ kind: 'failed', reason: 'unsupported' });
      onChange(null);
      return;
    }
    setState({ kind: 'locating' });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const location: CapturedLocation = {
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
    <div className="flex flex-col gap-3" data-testid="business-location">
      <div className="flex items-start gap-3">
        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-biz-accent-text" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-biz-text">{required ? t('location.titleRequired') : t('location.title')}</p>
          <p className="text-xs text-biz-muted">{t('location.why')}</p>
        </div>
      </div>
      {state.kind === 'ready' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-biz-border px-3 py-2">
          <p className="text-sm font-semibold text-biz-text" role="status">
            {state.location.accuracy != null
              ? t('location.captured', { meters: Math.max(1, Math.round(state.location.accuracy)) })
              : t('location.capturedNoAccuracy')}
          </p>
          <button type="button" className="biz-btn" onClick={locate}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />{t('location.again')}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button type="button" className="biz-btn-primary self-start" onClick={locate} disabled={state.kind === 'locating'}>
            {state.kind === 'locating'
              ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t('location.locating')}</>
              : <><MapPin className="h-4 w-4" aria-hidden="true" />{t('location.share')}</>}
          </button>
          {state.kind === 'failed' && <p className="text-xs font-semibold text-biz-danger" role="alert">{t(`location.failed.${state.reason}`)}</p>}
        </div>
      )}
    </div>
  );
}
