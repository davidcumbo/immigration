import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import './reactionIcon.css';

export type ReactionKind = 'like' | 'repost' | 'save';

/**
 * The moment a reaction is taken (the owner, 2026-10-24: "motion nos botões de Gostar, repostar e
 * guardar … nos posts, Shorts e stories, de forma altamente profissional de acordo a cada coisa"):
 * a like pops with a ring that spreads and fades, a repost's arrows turn half round, a save drops
 * into place. It plays when the reaction turns ON — the viewer's tap — never for one already taken
 * when the post, Short or story appears, and never when it is undone. Transforms and opacity only.
 */
export function ReactionIcon({ kind, active, children }: { kind: ReactionKind; active: boolean; children: React.ReactNode }) {
  const [plays, setPlays] = useState(0);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) setPlays((count) => count + 1);
    wasActive.current = active;
  }, [active]);
  return (
    <span key={plays} className={cn('reaction-icon', plays > 0 && `reaction-icon--${kind}`)}>
      {children}
      {plays > 0 && kind === 'like' && <span className="reaction-icon-ring" aria-hidden="true" />}
    </span>
  );
}
