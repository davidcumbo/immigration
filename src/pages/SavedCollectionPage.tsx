import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, ChevronRight, Loader2, MoreHorizontal, Package, ShoppingCart, X } from 'lucide-react';
import { UiEmptyState, UiSectionLabel } from '../components/ui/Surface';
import { SavedGridSkeleton, SavedItemsGrid } from '../components/saved/SavedItemsGrid';
import {
  CollectionEditorDialog,
  SavedConfirmDialog,
  SavedDialog,
  SavedOptionsSheet,
  useSavedErrorText,
  type SavedOption,
} from '../components/saved/SavedDialogs';
import { SaveToCollectionSheet } from '../components/saved/SaveToCollectionSheet';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useAuth } from '../lib/AuthContext';
import { openMessages } from '../lib/desktopMessages';
import { MARKET_PURCHASES_ROUTE, canCreateCollection, findCartCollection } from '../lib/savedCollections';
import {
  SAVED_FILTERS,
  isSavedFilter,
  presentSavedItem,
  type SavedFilter,
  type SavedItemView,
} from '../lib/savedItems';
import {
  shortIdsOf,
  useAddToCollection,
  useCollectionMemberIds,
  useDeleteCollection,
  useRemoveFromCollection,
  useSavedCollections,
  useSavedItems,
  useSavedSummary,
  useShortPosterTokens,
  useUnsaveItems,
} from '../hooks/useSavedCollections';
import { useGoBack } from '../hooks/useGoBack';
import { formatSavedCount } from '../components/saved/SavedMedia';
import '../components/saved/saved.css';

const FILTER_LABEL_KEY: Record<SavedFilter, string> = {
  all: 'savedFilterAll',
  posts: 'savedFilterPosts',
  videos: 'savedFilterVideos',
  products: 'savedFilterProducts',
  jobs: 'savedFilterJobs',
  stays: 'savedFilterStays',
  messages: 'savedFilterMessages',
  destinations: 'savedFilterDestinations',
};

/** One scope's items as drawable tiles, with Short posters. */
function useSavedGrid(scope: string, filter: SavedFilter) {
  const { session } = useAuth();
  const viewerId = session?.user?.id;
  const query = useSavedItems(scope, filter);
  const views = useMemo(
    () => (query.data?.pages ?? []).flatMap((page) => page.rows).map((row) => presentSavedItem(row, viewerId)),
    [query.data, viewerId],
  );
  const tokens = useShortPosterTokens(useMemo(() => shortIdsOf(views), [views]));
  return { query, views, tokens };
}

/**
 * "Adicionar itens" — pick from all saved items into this collection. What is already in it is
 * shown ticked and cannot be picked again.
 */
function AddItemsDialog({ open, collectionId, collectionName, onClose }: {
  open: boolean;
  collectionId: string;
  collectionName: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const errorText = useSavedErrorText();
  const add = useAddToCollection();
  const { query, views, tokens } = useSavedGrid(open ? 'all' : '', 'all');
  const members = useCollectionMemberIds(open ? collectionId : null);
  const memberIds = useMemo(() => new Set(members.data ?? []), [members.data]);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (open) setPicked(new Set());
  }, [open]);

  const toggle = (view: SavedItemView) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(view.id)) next.delete(view.id);
      else next.add(view.id);
      return next;
    });
  };

  const submit = async () => {
    try {
      await add.mutateAsync({ collectionId, savedItemIds: Array.from(picked) });
      addToast(t('savedAddedTo').replace('{name}', collectionName), 'success');
      onClose();
    } catch (error) {
      addToast(errorText(error), 'error');
    }
  };

  return (
    <SavedDialog
      open={open}
      title={t('savedAddItems')}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} className="ui-pill ui-pill--keep-label flex-1 sm:flex-none">
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={picked.size === 0 || add.isPending}
            className="ui-pill ui-pill--primary ui-pill--keep-label flex-1 sm:flex-none"
          >
            {add.isPending && <Loader2 size={16} className="animate-spin" />}
            {picked.size > 0 ? `${t('savedAddItems')} (${picked.size})` : t('savedAddItems')}
          </button>
        </>
      }
    >
      {query.isLoading || members.isLoading ? (
        <SavedGridSkeleton />
      ) : views.length === 0 ? (
        <p className="ui-row-desc py-8 text-center">{t('savedEmptyTitle')}</p>
      ) : (
        <SavedItemsGrid
          views={views}
          tokens={tokens}
          selecting
          selectedIds={picked}
          disabledIds={memberIds}
          hasMore={!!query.hasNextPage}
          loadingMore={query.isFetchingNextPage}
          onLoadMore={() => { if (!query.isFetchingNextPage) void query.fetchNextPage(); }}
          onOpen={toggle}
          onToggle={toggle}
        />
      )}
    </SavedDialog>
  );
}

type PageDialog = 'options' | 'edit' | 'delete' | 'unsave' | 'add-items' | 'add-to' | 'create' | null;

/**
 * /saved/all and /saved/:collectionId — the items themselves: filter chips, the grid, and
 * the grid's select mode (long-press a tile, or Opções › Selecionar) to add a selection to a
 * collection, take it out of this one, or un-save it.
 *
 * /saved/cart is the market's cart button: it resolves to the person's "Carrinho" collection
 * (the one `kind = 'cart'`, created by the first product saved), and says the cart is empty
 * when there is none yet instead of "this collection no longer exists".
 */
export function SavedCollectionPage() {
  const { collectionId: routeId } = useParams<{ collectionId?: string }>();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const errorText = useSavedErrorText();
  const isAll = !routeId;
  const isCart = routeId === 'cart';

  const collectionsQuery = useSavedCollections();
  const summaryQuery = useSavedSummary();
  const collections = collectionsQuery.data ?? [];
  const collection = isAll
    ? null
    : isCart
      ? findCartCollection(collections)
      : collections.find((c) => c.id === routeId) ?? null;
  const collectionId = collection?.id ?? (isCart ? undefined : routeId);
  const missing = !isAll && collectionsQuery.isSuccess && !collection;
  // The cart holds products only (owner's rule): no type chips, and the grid is always the
  // products filter — whichever route reached it, /saved/cart or /saved/<its id>.
  const isCartCollection = isCart || collection?.kind === 'cart';

  // `?filter=jobs` opens straight on one kind (HIMMIH Talent's "Saved jobs" links here).
  const [filter, setFilter] = useState<SavedFilter>(() => {
    const requested = new URLSearchParams(location.search).get('filter');
    return isSavedFilter(requested) ? requested : 'all';
  });
  const activeFilter: SavedFilter = isCartCollection ? 'products' : filter;
  // The cart's id is known only once the collections are: until then the grid waits ('').
  const { query, views, tokens } = useSavedGrid(missing ? '' : isCart ? collection?.id ?? '' : collectionId ?? 'all', activeFilter);

  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<PageDialog>(null);

  const removeFrom = useRemoveFromCollection();
  const unsave = useUnsaveItems();
  const remove = useDeleteCollection();

  // Leaving select mode, or changing what is shown, drops the selection.
  useEffect(() => {
    setSelecting(false);
    setSelected(new Set());
  }, [collectionId, filter]);

  // Straight after creating a collection, offer to fill it (the Saved page passes this).
  useEffect(() => {
    const state = location.state as { addItems?: boolean } | null;
    if (!state?.addItems || !collection) return;
    setDialog('add-items');
    navigate(location.pathname, { replace: true, state: null });
  }, [collection, location.state, location.pathname, navigate]);

  const goBack = useGoBack('/saved');

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const toggle = (view: SavedItemView) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(view.id)) next.delete(view.id);
      else next.add(view.id);
      return next;
    });
  };

  const startSelecting = (view?: SavedItemView) => {
    setSelecting(true);
    setSelected(view ? new Set([view.id]) : new Set());
  };

  const open = (view: SavedItemView) => {
    // Something no longer available can only be tidied away, so a tap selects it.
    if (!view.available || !view.destination) {
      startSelecting(view);
      return;
    }
    if (view.destination.startsWith('/messages')) openMessages(navigate, view.destination);
    else navigate(view.destination);
  };

  const selectedIds = Array.from(selected);
  const title = selecting
    ? t('savedSelectedCount').replace('{count}', String(selected.size))
    : isAll
      ? t('savedAllItems')
      : collection?.name ?? '';

  const removeSelectedFromCollection = async () => {
    if (!collection || selectedIds.length === 0) return;
    try {
      await removeFrom.mutateAsync({ collectionId: collection.id, savedItemIds: selectedIds });
      addToast(t('savedRemovedFrom').replace('{name}', collection.name), 'success');
      stopSelecting();
    } catch (error) {
      addToast(errorText(error), 'error');
    }
  };

  const unsaveSelected = async () => {
    try {
      await unsave.mutateAsync(selectedIds);
      setDialog(null);
      stopSelecting();
    } catch (error) {
      addToast(errorText(error), 'error');
    }
  };

  const deleteThisCollection = async () => {
    if (!collection) return;
    try {
      await remove.mutateAsync(collection.id);
      setDialog(null);
      navigate('/saved', { replace: true });
    } catch (error) {
      addToast(errorText(error), 'error');
    }
  };

  const options: SavedOption[] = [
    { id: 'select', label: t('savedSelect'), disabled: views.length === 0, onSelect: () => startSelecting() },
    ...(isAll
      ? [{
          id: 'create',
          label: t('savedNewCollection'),
          desc: canCreateCollection(collections) ? undefined : t('savedLimitReached'),
          disabled: !canCreateCollection(collections),
          onSelect: () => setDialog('create'),
        }]
      : [
          // The cart is filled by the market, never by hand: no "Adicionar itens" there.
          ...(isCartCollection ? [] : [{ id: 'add', label: t('savedAddItems'), onSelect: () => setDialog('add-items') }]),
          { id: 'edit', label: t('savedEditCollection'), onSelect: () => setDialog('edit') },
          { id: 'delete', label: t('savedDeleteCollection'), onSelect: () => setDialog('delete') },
        ]),
  ];

  const loading = query.isLoading || (!isAll && collectionsQuery.isLoading) || (isCart && !missing && !collection);

  // The group's label, iOS-style: how many things are in it, or which kind is being shown.
  const total = isAll ? summaryQuery.data?.count : collection?.itemCount;
  const sectionLabel = !isCartCollection && filter !== 'all'
    ? t(FILTER_LABEL_KEY[filter])
    : total !== undefined
      ? formatSavedCount(t, total)
      : t('savedFilterAll');

  return (
    <div className="ui-shell ui-shell--wide">
      <header className="ui-bar">
        {selecting ? (
          <button type="button" className="ui-control" onClick={stopSelecting} aria-label={t('cancel')}>
            <X size={20} />
          </button>
        ) : (
          <button type="button" className="ui-control" onClick={goBack} aria-label={t('back')}>
            <ArrowLeft size={20} />
          </button>
        )}
        <h1>{title}</h1>
        {selecting || missing ? (
          <span className="ui-control-spacer" aria-hidden="true" />
        ) : (
          <button type="button" className="ui-control" onClick={() => setDialog('options')} aria-label={t('savedOptions')}>
            <MoreHorizontal size={20} />
          </button>
        )}
      </header>

      {/* The buyer's orders live inside the cart (the owner, 2026-10-29), not as a tab of the market:
          one row at the top of the cart, empty or not, that opens them. */}
      {(isCart || isCartCollection) && !selecting && (
        <Link to={MARKET_PURCHASES_ROUTE} className="ui-card ui-row cart-purchases-link mb-[14px] transition-colors hover:bg-foreground/5">
          <span className="flex min-w-0 items-center gap-3">
            <Package size={18} aria-hidden="true" className="shrink-0 text-muted-foreground" />
            <span className="ui-row-title truncate">{t('myPurchases')}</span>
          </span>
          <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground" />
        </Link>
      )}

      {missing && isCart ? (
        <UiEmptyState
          icon={<ShoppingCart size={26} />}
          title={t('marketCartEmptyTitle')}
          desc={t('marketCartEmptyDesc')}
          action={
            <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" onClick={() => navigate('/market')}>
              {t('goToMarket')}
            </button>
          }
        />
      ) : missing ? (
        <UiEmptyState
          icon={<Bookmark size={26} />}
          title={t('savedCollectionNotFound')}
          action={
            <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => navigate('/saved', { replace: true })}>
              {t('savedPageTitle')}
            </button>
          }
        />
      ) : isCart && collectionsQuery.isError ? (
        // The cart is found through the collections list; when that read fails there is nothing
        // to show but the failure and a retry (the grid is not even asked yet).
        <UiEmptyState
          icon={<Bookmark size={26} />}
          title={t('savedLoadFailed')}
          action={
            <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => void collectionsQuery.refetch()}>
              {t('retry')}
            </button>
          }
        />
      ) : (
        <>
          {!isCartCollection && (
            <div className="saved-filters" role="toolbar" aria-label={t('savedFilterAll')}>
              {SAVED_FILTERS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={filter === value ? 'ui-chip ui-chip--on' : 'ui-chip'}
                >
                  {t(FILTER_LABEL_KEY[value])}
                </button>
              ))}
            </div>
          )}

          {query.isError ? (
            <UiEmptyState
              icon={<Bookmark size={26} />}
              title={t('savedLoadFailed')}
              action={
                <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => void query.refetch()}>
                  {t('retry')}
                </button>
              }
            />
          ) : loading ? (
            <>
              <UiSectionLabel>{sectionLabel}</UiSectionLabel>
              <section className="ui-card"><SavedGridSkeleton /></section>
            </>
          ) : views.length === 0 ? (
            isCartCollection ? (
              <UiEmptyState
                icon={<ShoppingCart size={26} />}
                title={t('marketCartEmptyTitle')}
                desc={t('marketCartEmptyDesc')}
                action={
                  <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" onClick={() => navigate('/market')}>
                    {t('goToMarket')}
                  </button>
                }
              />
            ) : filter !== 'all' ? (
              <UiEmptyState icon={<Bookmark size={26} />} title={t('savedFilterEmpty')} />
            ) : isAll ? (
              <UiEmptyState icon={<Bookmark size={26} />} title={t('savedEmptyTitle')} desc={t('savedEmptyDesc')} />
            ) : (
              <UiEmptyState
                icon={<Bookmark size={26} />}
                title={t('savedCollectionEmptyTitle')}
                desc={t('savedCollectionEmptyDesc')}
                action={
                  <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" onClick={() => setDialog('add-items')}>
                    {t('savedAddItems')}
                  </button>
                }
              />
            )
          ) : (
            <>
              <UiSectionLabel>{sectionLabel}</UiSectionLabel>
              <section className="ui-card">
                <SavedItemsGrid
                  views={views}
                  tokens={tokens}
                  selecting={selecting}
                  selectedIds={selected}
                  hasMore={!!query.hasNextPage}
                  loadingMore={query.isFetchingNextPage}
                  onLoadMore={() => { if (!query.isFetchingNextPage) void query.fetchNextPage(); }}
                  onOpen={open}
                  onToggle={toggle}
                  onLongPress={startSelecting}
                />
              </section>
            </>
          )}

          {selecting && (
            <div className="saved-selectbar ui-liquid" role="toolbar" aria-label={title}>
              {isAll ? (
                <button
                  type="button"
                  className="saved-selectbar-action"
                  disabled={selected.size === 0}
                  onClick={() => setDialog('add-to')}
                >
                  {t('savedAddToCollection')}
                </button>
              ) : (
                <button
                  type="button"
                  className="saved-selectbar-action"
                  disabled={selected.size === 0 || removeFrom.isPending}
                  onClick={() => void removeSelectedFromCollection()}
                >
                  {t('savedRemoveFromCollection')}
                </button>
              )}
              <button
                type="button"
                className="saved-selectbar-action"
                disabled={selected.size === 0}
                onClick={() => setDialog('unsave')}
              >
                {t('savedUnsave')}
              </button>
            </div>
          )}
        </>
      )}

      <SavedOptionsSheet open={dialog === 'options'} title={t('savedOptions')} options={options} onClose={() => setDialog(null)} />

      <CollectionEditorDialog
        open={dialog === 'edit' || dialog === 'create'}
        collection={dialog === 'edit' ? collection : null}
        collections={collections}
        onClose={() => setDialog(null)}
        onCreated={(created) => navigate(`/saved/${created.id}`, { state: { addItems: true } })}
      />

      {collection && (
        <AddItemsDialog
          open={dialog === 'add-items'}
          collectionId={collection.id}
          collectionName={collection.name}
          onClose={() => setDialog(null)}
        />
      )}

      <SaveToCollectionSheet
        open={dialog === 'add-to'}
        savedItemIds={selectedIds}
        onClose={() => setDialog(null)}
        onDone={stopSelecting}
      />

      <SavedConfirmDialog
        open={dialog === 'unsave'}
        title={t('savedUnsave')}
        message={t('savedUnsaveConfirm').replace('{count}', String(selected.size))}
        confirmLabel={t('savedUnsave')}
        busy={unsave.isPending}
        onConfirm={() => void unsaveSelected()}
        onClose={() => setDialog(null)}
      />

      {collection && (
        <SavedConfirmDialog
          open={dialog === 'delete'}
          title={t('savedDeleteCollection')}
          message={t('savedDeleteCollectionConfirm').replace('{name}', collection.name)}
          confirmLabel={t('delete')}
          busy={remove.isPending}
          onConfirm={() => void deleteThisCollection()}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

export default SavedCollectionPage;
