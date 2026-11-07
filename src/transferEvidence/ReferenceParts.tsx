import { parseTransferReference } from '../lib/paymentReferences';
import './transferEvidence.css';

/**
 * A bank-transfer reference as STAFF read it (the owner, 2026-11-07: "a referência com cores diferentes dentro dela e
 * cada cor indica uma coisa"): one selectable string, each part in its colour — the prefix (product) in the text
 * colour and bold, the code in the platform blue, the complete name in violet, the date and time in teal, the location
 * in green, the location following the time with no hyphen as in the reference itself — with a title on each part, and a legend once per queue. The forms issued before are coloured by the same
 * rules for the parts they have; a string that is not a reference is shown plain. Members keep the plain mono
 * reference. Every colour clears AA on the dark card and, in its light shade, on the light one (transferEvidence.css).
 */
export interface ReferenceWords {
  prefix: string;
  code: string;
  name: string;
  time: string;
  place: string;
  prefixTitle: string;
  codeTitle: string;
  nameTitle: string;
  timeTitle: string;
  placeTitle: string;
}

type Part = { kind: 'prefix' | 'code' | 'name' | 'time' | 'place'; text: string };

/** The reference's parts in the order they are written, hyphens left out (the renderer puts them back). */
export function referenceParts(reference: string): Part[] | null {
  const parsed = parseTransferReference(reference);
  if (!parsed) return null;
  const text = reference.trim().toUpperCase();
  const stamp = text.split('-').find((piece) => /^[0-9]{14}/.test(piece));
  const parts: Part[] = [{ kind: 'prefix', text: parsed.prefix }];
  if (stamp) {
    parts.push({ kind: 'code', text: parsed.code });
    if (parsed.name) parts.push({ kind: 'name', text: parsed.name });
    parts.push({ kind: 'time', text: stamp.slice(0, 14) });
    if (stamp.length > 14) parts.push({ kind: 'place', text: stamp.slice(14) });
  } else {
    if (parsed.name) parts.push({ kind: 'name', text: parsed.name });
    parts.push({ kind: 'code', text: parsed.code });
  }
  return parts;
}

const TITLE: Record<Part['kind'], keyof ReferenceWords> = { prefix: 'prefixTitle', code: 'codeTitle', name: 'nameTitle', time: 'timeTitle', place: 'placeTitle' };

export function ReferenceParts({ reference, words, className }: { reference: string | null | undefined; words: ReferenceWords; className?: string }) {
  if (!reference) return null;
  const parts = referenceParts(reference);
  if (!parts) return <span className={`te-ref${className ? ` ${className}` : ''}`}>{reference}</span>;
  return (
    <span className={`te-ref${className ? ` ${className}` : ''}`} data-testid="reference-parts">
      {parts.map((part, index) => (
        <span key={part.kind}>
          {index > 0 && !(part.kind === 'place' && parts[index - 1].kind === 'time') && <span className="te-ref-sep">-</span>}
          <span className={`te-ref-${part.kind}`} title={words[TITLE[part.kind]]}>{part.text}</span>
        </span>
      ))}
    </span>
  );
}

/** "Prefixo · Código · Nome · Data e hora · Localização", each word in its colour — once per queue. */
export function ReferenceLegend({ words }: { words: ReferenceWords }) {
  const items: Array<[Part['kind'], string]> = [['prefix', words.prefix], ['code', words.code], ['name', words.name], ['time', words.time], ['place', words.place]];
  return (
    <p className="te-ref-legend" data-testid="reference-legend">
      {items.map(([kind, label], index) => (
        <span key={kind}>
          {index > 0 && <span className="te-ref-sep"> · </span>}
          <span className={`te-ref-${kind}`} title={words[TITLE[kind]]}>{label}</span>
        </span>
      ))}
    </p>
  );
}
