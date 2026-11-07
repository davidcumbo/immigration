import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import '../dashboard/dashboard.css';
import './transferEvidence.css';

/**
 * One request of a staff queue as a compact row that opens in place (the owner, 2026-11-07: "os pedidos devem estar
 * em forma de lista e o admin pode expandir"): the whole head is the control (a button with aria-expanded, the kit's
 * `dash-row`, the chevron of the Panfilo.ai inbox), the primary actions sit beside it, and the body — the transfer
 * evidence — opens under it with a height animation in the platform's ease (instant under reduced motion), drawn the
 * first time it opens and kept after, so the list never jumps. Rows open independently: staff compare requests side by
 * side. Shared by the six staff queues of the three apps; each brings its own words. React and CSS only.
 */
export function EvidenceRow({ head, reference, mark, chips, actions, label, children, testId }: {
  /** The collapsed line: name, e-mail, what and amount, date. */
  head: ReactNode;
  /** The reference, coloured part by part (ReferenceParts), under the head. */
  reference?: ReactNode;
  /** An avatar or icon in front of the words. */
  mark?: ReactNode;
  /** The small state chips (selfie, location). */
  chips?: ReactNode;
  /** The primary actions (activate / confirm / reject, chat), outside the control. */
  actions?: ReactNode;
  /** What the control opens, for screen readers ("Prova da transferência"). */
  label: string;
  children: ReactNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const panelId = useId();
  return (
    <li className="dash te-item" data-testid={testId} data-open={open ? 'true' : 'false'}>
      <div className="te-item-head">
        <button
          type="button"
          className="dash-row te-item-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => { setDrawn(true); setOpen((value) => !value); }}
        >
          <ChevronDown className="te-item-chevron" size={16} aria-hidden="true" />
          <span className="te-sr">{label}</span>
          {mark}
          <span className="dash-row-main">{head}{reference}</span>
          {chips && <span className="te-item-chips">{chips}</span>}
        </button>
        {actions && <span className="dash-row-actions te-item-actions">{actions}</span>}
      </div>
      <div id={panelId} className="te-item-body" aria-hidden={!open}>
        <div className="te-item-body-inner">{drawn && children}</div>
      </div>
    </li>
  );
}
