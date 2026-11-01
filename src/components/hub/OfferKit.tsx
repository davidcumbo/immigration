import type { ReactNode } from 'react';
import { DashCard, DashGrid, DashPage } from '../../dashboard/DashKit';
import { Switch } from '../ui/Switch';
import { HubLoadError } from './HubLoadError';
import '../../dashboard/hub-offer.css';

/**
 * The few pieces the specialist's Serviços, quote composer, Finanças and Análises screens share, on top
 * of the dashboard kit: the card that says a screen could not be read, and the form parts of the two
 * dialogs (a titled group of fields, a labelled field, a switch with its hint).
 */

/** A whole screen whose data could not be read: the Hub's failure line (red reason, the way to ask again) in a card of its own. */
export function OfferFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <DashPage className="hubd-offer-page">
      <DashGrid>
        <DashCard span={12}>
          <HubLoadError onRetry={onRetry} />
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}

/** A group of fields in a dialog, titled unless a heading inside it already names it; `disabled` closes every control in it at once. */
export function OfferSection({ title, disabled, className, children }: { title?: string; disabled?: boolean; className?: string; children: ReactNode }) {
  return (
    <fieldset className={className ? `hubd-offer-section ${className}` : 'hubd-offer-section'} disabled={disabled}>
      {title && <legend className="hubd-offer-legend">{title}</legend>}
      <div className="hubd-offer-stack">{children}</div>
    </fieldset>
  );
}

/** A field with its label above it: the label wraps the control, so a tap on the words focuses it. */
export function OfferField({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="dash-field">
      <span className="dash-field-label">{label}</span>
      {children}
    </label>
  );
}

/** An on/off choice with a line of help under its title; the title is also the switch's name for a screen reader. */
export function OfferSwitch({ title, desc, checked, onChange }: { title: string; desc?: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className="hubd-offer-switch">
      <div className="dash-min0">
        <p className="hubd-offer-switch-title">{title}</p>
        {desc && <p className="hubd-offer-hint">{desc}</p>}
      </div>
      <span className="dash-switch">
        <Switch checked={checked} label={title} onChange={onChange} />
      </span>
    </div>
  );
}
