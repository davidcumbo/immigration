import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { TurismoStories } from '../components/TurismoStories';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { UiSectionLabel } from '../components/ui/Surface';

/**
 * Turismo is stories only. The interactive journey / teia / experience system
 * was removed; legacy `?journey=` links fall through to the stories view.
 */
export function TurismoPage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  // `?compose=1` opens the story composer straight away — the "+" on the feed's
  // stories gallery, which has nowhere of its own to post from.
  const [isPosting, setIsPosting] = React.useState(searchParams.get('compose') === '1');

  return (
    <div className="ui-page">
      <div className="ui-shell ui-shell--wide">
        <PageHeader
          backTo="/"
          title={t('turismo')}
          right={(
            <button
              type="button"
              onClick={() => setIsPosting(true)}
              data-guide="turismo-create"
              className="ui-control ui-control--primary"
              aria-label={t('newPostBtn')}
            >
              <Plus size={20} strokeWidth={2.5} />
            </button>
          )}
        />

        <UiSectionLabel>{t('storiesTab')}</UiSectionLabel>
        <TurismoStories
          isPostingExternal={isPosting}
          onClosePosting={() => setIsPosting(false)}
        />
      </div>
    </div>
  );
}
