import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ExternalLink, MapPin, X } from 'lucide-react';
import { openStreetMapHref } from '../lib/paymentReferences';
import { mediaSrc } from '../lib/platform';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { safeExternalHref } from '../lib/safeUrl';
import '../dashboard/dashboard.css';
import '../dashboard/people.css';
import './transferEvidence.css';

/**
 * The two evidence blocks staff read — where a member was and their photo — as the admin's user page has always drawn
 * them (the dashboard kit's people panels, src/dashboard/people.css): the compliance GPS fix and photo on that page
 * (AdminUserDetail.tsx) and the bank-transfer location and selfie in every payment queue of the three apps use these
 * same two pieces. They need a `.dash-people` ancestor. React and CSS only; each app brings its words.
 */

/**
 * Where the member was: the point, the lines under it (precision, time, network) and "Ver no mapa", which opens
 * OpenStreetMap at that point — through openSafeExternalUrl (a new tab with no opener on the web, the in-app browser
 * sheet in the native app), the link itself being the fallback. No point: the empty text and no button.
 */
export function EvidenceLocationPanel({ label, point, decimals = 4, details = [], mapLabel, emptyText }: {
  label: string;
  point: { latitude: number; longitude: number } | null;
  decimals?: number;
  details?: ReactNode[];
  mapLabel: string;
  emptyText: ReactNode;
}) {
  return (
    <div className="people-panel">
      <p className="people-panel-label"><MapPin size={13} aria-hidden="true" /> {label}</p>
      {point ? (
        <>
          <p className="people-value people-mono">{point.latitude.toFixed(decimals)}, {point.longitude.toFixed(decimals)}</p>
          {details.filter(Boolean).map((line, index) => <p key={index} className="dash-card-desc">{line}</p>)}
          <a
            href={safeExternalHref(openStreetMapHref(point.latitude, point.longitude))}
            target="_blank"
            rel="noopener noreferrer"
            className="dash-btn"
            data-testid="evidence-map"
            onClick={(event) => { if (openSafeExternalUrl(openStreetMapHref(point.latitude, point.longitude))) event.preventDefault(); }}
          >
            <ExternalLink size={13} aria-hidden="true" /> {mapLabel}
          </a>
        </>
      ) : <p className="dash-card-desc">{emptyText}</p>}
    </div>
  );
}

/** The member's photo, enlarged on a click; `actions` under it (the selfie's deletion), or `emptyText` when there is none. */
export function EvidencePhotoPanel({ label, src, alt, emptyText, enlargeLabel, closeLabel, details = [], actions }: {
  label: string;
  src: string | null;
  alt: string;
  emptyText: ReactNode;
  enlargeLabel: string;
  closeLabel: string;
  details?: ReactNode[];
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className="people-panel">
      <p className="people-panel-label"><Camera size={13} aria-hidden="true" /> {label}</p>
      {src ? (
        <button type="button" className="te-photo" onClick={() => setOpen(true)} aria-label={enlargeLabel}>
          <img src={mediaSrc(src)} alt={alt} className="people-evidence" />
        </button>
      ) : <p className="dash-card-desc">{emptyText}</p>}
      {details.filter(Boolean).map((line, index) => <p key={index} className="dash-card-desc">{line}</p>)}
      {actions}
      {open && src && typeof document !== 'undefined' && createPortal(
        <div className="te-lightbox" role="dialog" aria-modal="true" aria-label={enlargeLabel} onClick={() => setOpen(false)}>
          <img src={mediaSrc(src)} alt={alt} onClick={(event) => event.stopPropagation()} />
          <button type="button" className="te-lightbox-close" onClick={() => setOpen(false)} aria-label={closeLabel}><X size={20} aria-hidden="true" /></button>
        </div>,
        document.body,
      )}
    </div>
  );
}
