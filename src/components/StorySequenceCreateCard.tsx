import { useState } from 'react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { CreateCirclePlus } from './ui/CreateCirclePlus';
import { StoryComposer } from './StoryComposer';
import './storySequenceCreate.css';

/**
 * End-of-strip invite: same language as the events create card (dashed tile + accent
 * circle with a thick +), sized to snap with Turismo / profile story thumbs.
 * Opens the story composer so the member can publish a viral photo sequence.
 */
export function StorySequenceCreateCard({
  className,
  compact = false,
  guide = 'story-sequence-create',
}: {
  className?: string;
  /** Profile filmstrip footprint (smaller thumbs under the toolbar). */
  compact?: boolean;
  guide?: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={cn('story-sequence-create-card', compact && 'story-sequence-create-card--compact', className)}
        data-testid="story-sequence-create-card"
        data-guide={guide}
        onClick={() => setOpen(true)}
      >
        <span className="story-sequence-create-card-icon" aria-hidden="true">
          <CreateCirclePlus size={compact ? 26 : 40} />
        </span>
        {!compact && (
          <span className="story-sequence-create-card-copy">
            <span className="story-sequence-create-card-title">{t('storySequenceCreateTitle')}</span>
            <span className="story-sequence-create-card-desc">{t('storySequenceCreateDesc')}</span>
          </span>
        )}
        {compact && (
          <span className="sr-only">{t('storySequenceCreateTitle')}</span>
        )}
      </button>
      {open ? <StoryComposer open onClose={() => setOpen(false)} /> : null}
    </>
  );
}
