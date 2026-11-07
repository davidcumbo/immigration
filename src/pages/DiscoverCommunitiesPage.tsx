import React from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useCommunitySuggestions } from '../hooks/useCommunitySuggestions';
import { PageHeader } from '../components/ui/PageHeader';
import { SuggestedCommunityCard } from '../components/CommunitySuggestions';
import { Skeleton } from '../components/ui/Skeleton';

export function DiscoverCommunitiesPage() {
  const { t } = useLanguage();
  const suggestions = useCommunitySuggestions();
  return (
    <div className="mx-auto min-h-screen w-full max-w-2xl bg-background px-4 pb-24 text-foreground">
      <PageHeader title={t('discoverCommunitiesTitle')} backTo="/" />
      <div className="my-6 flex items-center gap-4">
        <Users size={28} className="shrink-0 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{t('discoverCommunitiesDescription')}</p>
      </div>
      <h2 className="mb-3 text-lg font-bold">{t('communitySuggestionsTitle')}</h2>
      {suggestions.loading ? (
        <div aria-busy="true" aria-label={t('loading')} className="space-y-6 py-3">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="flex items-center gap-3"><Skeleton className="h-14 w-14 rounded-xl" /><Skeleton className="h-10 flex-1" /></div>)}
        </div>
      ) : suggestions.isError ? (
        <div role="status" className="py-10 text-center text-muted-foreground">
          <p>{t('communitySuggestionsLoadFailed')}</p>
          <button type="button" onClick={() => void suggestions.retry()} className="mt-4 rounded-lg bg-accent px-4 py-2 font-bold text-black hover:bg-accent-hover">{t('retry')}</button>
        </div>
      ) : suggestions.communities.length ? (
        <ul>{suggestions.communities.map((community) => <SuggestedCommunityCard key={community.id} community={community} compact
          onDismiss={suggestions.dismiss} onJoin={suggestions.join} busy={suggestions.busy}
          dismissingId={suggestions.dismissingId} joiningId={suggestions.joiningId} />)}</ul>
      ) : (
        <p role="status" className="py-12 text-center text-muted-foreground">{t('communitySuggestionsEmpty')}</p>
      )}
      <Link to="/community" className="mt-6 block text-center text-sm font-bold text-accent hover:text-accent-hover">{t('communityBrowseAll')}</Link>
    </div>
  );
}
