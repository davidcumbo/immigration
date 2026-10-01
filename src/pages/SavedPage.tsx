import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Bookmark, Plus } from 'lucide-react';
import { UiEmptyState, UiSectionLabel } from '../components/ui/Surface';
import { Skeleton } from '../components/ui/Skeleton';
import { SavedCover, formatSavedCount } from '../components/saved/SavedMedia';
import { CollectionEditorDialog } from '../components/saved/SavedDialogs';
import { useLanguage } from '../lib/LanguageContext';
import { MAX_SAVED_COLLECTIONS, canCreateCollection } from '../lib/savedCollections';
import type { SavedItemView } from '../lib/savedItems';
import { useSavedCollections, useSavedSummary, useSavedViewsByIds } from '../hooks/useSavedCollections';
import '../components/saved/saved.css';

/** Back to where the person came from, or to their profile when the page was opened directly. */
function useGoBack(fallback: string) {
  const navigate = useNavigate();
  return () => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
    else navigate(fallback);
  };
}

function CollectionTile({ name, count, cover, onOpen }: {
  name: string;
  count: number;
  cover: React.ReactNode;
  onOpen: () => void;
}) {
  const { t } = useLanguage();
  return (
    <button type="button" className="saved-collection" onClick={onOpen}>
      {cover}
      <span className="saved-collection-meta">
        <span className="ui-row-title block truncate">{name}</span>
        <span className="ui-row-desc block">{formatSavedCount(t, count)}</span>
      </span>
    </button>
  );
}

/**
 * Guardados — /saved. Instagram's Saved screen: "Todos os guardados" first, then each
 * collection with its cover or a mosaic of its four newest items, then "Nova coleção" while the
 * person has fewer than 20.
 */
export function SavedPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const goBack = useGoBack('/profile');
  const collectionsQuery = useSavedCollections();
  const summaryQuery = useSavedSummary();
  const collections = collectionsQuery.data ?? [];
  const summary = summaryQuery.data;
  const [creating, setCreating] = useState(false);

  const previewIds = useMemo(
    () => [
      ...(summary?.previewIds ?? []),
      ...collections.flatMap((c) => (c.coverSavedItemId ? [c.coverSavedItemId] : c.previewIds)),
    ],
    [summary, collections],
  );
  const { viewsById, tokens } = useSavedViewsByIds(previewIds);
  const pick = (ids: string[]) => ids.map((id) => viewsById.get(id)).filter((v): v is SavedItemView => !!v);

  const loading = collectionsQuery.isLoading || summaryQuery.isLoading;
  const failed = collectionsQuery.isError || summaryQuery.isError;
  const empty = !loading && !failed && (summary?.count ?? 0) === 0 && collections.length === 0;
  const canCreate = canCreateCollection(collections);

  return (
    <div className="ui-shell ui-shell--wide">
      <header className="ui-bar">
        <button type="button" className="ui-control" onClick={goBack} aria-label={t('back')}>
          <ArrowLeft size={20} />
        </button>
        <h1>{t('savedPageTitle')}</h1>
        <button
          type="button"
          className="ui-control"
          onClick={() => setCreating(true)}
          disabled={loading || failed || !canCreate}
          aria-label={t('savedNewCollection')}
          title={canCreate ? t('savedNewCollection') : t('savedLimitReached')}
        >
          <Plus size={20} />
        </button>
      </header>

      {failed ? (
        <UiEmptyState
          icon={<Bookmark size={26} />}
          title={t('savedLoadFailed')}
          action={
            <button
              type="button"
              className="ui-pill ui-pill--keep-label"
              onClick={() => { void collectionsQuery.refetch(); void summaryQuery.refetch(); }}
            >
              {t('retry')}
            </button>
          }
        />
      ) : loading ? (
        <>
          <UiSectionLabel>{t('savedCollectionsLabel')}</UiSectionLabel>
          <section className="ui-card ui-card--padded">
            <div className="saved-collections" aria-busy="true">
              {[0, 1, 2, 3].map((index) => (
                <span key={index} className="saved-collection">
                  <span className="saved-cover animate-pulse" />
                  <span className="saved-collection-meta block">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="mt-1.5 h-3 w-1/3" />
                  </span>
                </span>
              ))}
            </div>
          </section>
        </>
      ) : empty ? (
        <UiEmptyState icon={<Bookmark size={26} />} title={t('savedEmptyTitle')} desc={t('savedEmptyDesc')} />
      ) : (
        <>
          <UiSectionLabel>{t('savedCollectionsLabel')}</UiSectionLabel>
          <section className="ui-card ui-card--padded">
            <div className="saved-collections">
              <CollectionTile
                name={t('savedAllItems')}
                count={summary?.count ?? 0}
                cover={<SavedCover views={pick(summary?.previewIds ?? [])} tokens={tokens} />}
                onOpen={() => navigate('/saved/all')}
              />
              {collections.map((collection) => (
                <CollectionTile
                  key={collection.id}
                  name={collection.name}
                  count={collection.itemCount}
                  cover={
                    <SavedCover
                      views={pick(collection.previewIds)}
                      cover={collection.coverSavedItemId ? viewsById.get(collection.coverSavedItemId) : undefined}
                      tokens={tokens}
                    />
                  }
                  onOpen={() => navigate(`/saved/${collection.id}`)}
                />
              ))}
              {canCreate && (
                <button type="button" className="saved-collection" onClick={() => setCreating(true)}>
                  <span className="saved-cover saved-cover--placeholder"><Plus size={28} /></span>
                  <span className="saved-collection-meta">
                    <span className="ui-row-title block truncate">{t('savedNewCollection')}</span>
                  </span>
                </button>
              )}
            </div>
            <p className="saved-hint">
              {canCreate
                ? t('savedCollectionsCount')
                  .replace('{count}', String(collections.length))
                  .replace('{max}', String(MAX_SAVED_COLLECTIONS))
                : t('savedLimitReached')}
            </p>
          </section>
        </>
      )}

      <CollectionEditorDialog
        open={creating}
        collection={null}
        collections={collections}
        onClose={() => setCreating(false)}
        onCreated={(created) => navigate(`/saved/${created.id}`, { state: { addItems: (summary?.count ?? 0) > 0 } })}
      />
    </div>
  );
}

export default SavedPage;
