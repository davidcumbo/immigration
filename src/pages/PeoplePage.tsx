import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search, Users } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { usePeopleSuggestions } from '../hooks/usePeopleSuggestions';
import { PageHeader } from '../components/ui/PageHeader';
import { SuggestedPersonCard } from '../components/PeopleSuggestions';
import { Skeleton } from '../components/ui/Skeleton';

export function PeoplePage() {
  const { t } = useLanguage();
  const { people, loading, dismiss, dismissingId } = usePeopleSuggestions();
  return (
    <div className="mx-auto min-h-screen w-full max-w-2xl bg-background px-4 pb-24 text-foreground">
      <PageHeader title={t('peopleDiscoverTitle')} backTo="/" />
      <Link to="/search" className="my-6 flex items-center gap-4 rounded-xl p-3 hover:bg-surface-2">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-muted-foreground"><Search size={24} /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{t('peopleFindMore')}</span>
          <span className="block text-sm text-muted-foreground">{t('peopleFindMoreDescription')}</span>
        </span>
        <ChevronRight size={20} className="shrink-0 text-muted-foreground" />
      </Link>
      <h2 className="mb-3 text-lg font-bold">{t('peopleSuggestionsTitle')}</h2>
      {loading ? (
        <div aria-busy="true" aria-label={t('loading')} className="space-y-6 py-3">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="flex items-center gap-3"><Skeleton className="h-14 w-14 rounded-full" /><Skeleton className="h-10 flex-1" /></div>)}
        </div>
      ) : people.length ? (
        <ul>{people.map((person) => <SuggestedPersonCard key={person.id} person={person} compact onDismiss={dismiss} dismissingId={dismissingId} />)}</ul>
      ) : (
        <div className="py-12 text-center text-muted-foreground" role="status">
          <Users size={32} className="mx-auto mb-3" /><p>{t('peopleSuggestionsEmpty')}</p>
        </div>
      )}
    </div>
  );
}
