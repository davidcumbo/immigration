import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  COLLECTION_NAME_MAX,
  canCreateCollection,
  validateCollectionName,
  type SavedCollection,
} from '../../lib/savedCollections';
import type { SavedItemRef, SavedItemView } from '../../lib/savedItems';
import {
  useAddToCollection,
  useCreateCollection,
  useRemoveFromCollection,
  useSaveIntoCollection,
  useSavedCollections,
  useSavedEntry,
  useSavedViewsByIds,
} from '../../hooks/useSavedCollections';
import { SavedDialog, useSavedErrorText } from './SavedDialogs';
import { SavedCover, formatSavedCount } from './SavedMedia';
import './saved.css';

/**
 * "Guardar em" — Instagram's collection chooser.
 *
 * With `item`, each row toggles that one thing in or out of a collection and the sheet stays open
 * (a thing can live in several). With `savedItemIds` (a selection on the Saved page), a row adds
 * all of them and closes. Either way "Nova coleção" creates one inline and puts the item(s) in it.
 */
export function SaveToCollectionSheet({
  open,
  onClose,
  item,
  savedItemIds,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  item?: SavedItemRef | null;
  savedItemIds?: string[];
  onDone?: () => void;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const errorText = useSavedErrorText();
  const bulk = !!savedItemIds;

  const collectionsQuery = useSavedCollections({ enabled: open });
  const collections = collectionsQuery.data ?? [];
  const entry = useSavedEntry(open && !bulk && item ? item : null);
  const members = useMemo(() => new Set(entry.data?.collectionIds ?? []), [entry.data]);

  const previewIds = useMemo(
    () => (open ? collections.flatMap((c) => (c.coverSavedItemId ? [c.coverSavedItemId] : c.previewIds)) : []),
    [open, collections],
  );
  const { viewsById, tokens } = useSavedViewsByIds(previewIds);

  const saveInto = useSaveIntoCollection();
  const remove = useRemoveFromCollection();
  const add = useAddToCollection();
  const create = useCreateCollection();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (open) return;
    setComposing(false);
    setNewName('');
    setPendingId(null);
  }, [open]);

  const canCreate = canCreateCollection(collections);

  const putInto = async (collection: SavedCollection) => {
    if (bulk && savedItemIds) {
      await add.mutateAsync({ collectionId: collection.id, savedItemIds });
      addToast(t('savedAddedTo').replace('{name}', collection.name), 'success');
      onDone?.();
      onClose();
      return;
    }
    if (!item) return;
    if (members.has(collection.id) && entry.data) {
      await remove.mutateAsync({ collectionId: collection.id, savedItemIds: [entry.data.savedItemId] });
      addToast(t('savedRemovedFrom').replace('{name}', collection.name), 'success');
    } else {
      await saveInto.mutateAsync({ ref: item, collectionId: collection.id });
      addToast(t('savedAddedTo').replace('{name}', collection.name), 'success');
    }
  };

  const choose = async (collection: SavedCollection) => {
    if (pendingId) return;
    setPendingId(collection.id);
    try {
      await putInto(collection);
    } catch (error) {
      addToast(errorText(error), 'error');
    } finally {
      setPendingId(null);
    }
  };

  const createAndChoose = async () => {
    if (pendingId) return;
    const check = validateCollectionName(newName, collections);
    if (check.problem) {
      addToast(
        check.problem === 'empty' ? t('savedNameEmpty') : check.problem === 'tooLong' ? t('savedNameTooLong') : t('savedNameDuplicate'),
        'error',
      );
      return;
    }
    setPendingId('new');
    try {
      const created = await create.mutateAsync(check.name);
      setComposing(false);
      setNewName('');
      await putInto(created);
    } catch (error) {
      addToast(errorText(error), 'error');
    } finally {
      setPendingId(null);
    }
  };

  return (
    <SavedDialog open={open} title={t('savedSaveTo')} onClose={onClose} flush>
      <div className="divide-y divide-border pb-[env(safe-area-inset-bottom)]">
        {composing ? (
          <form
            className="saved-sheet-form"
            onSubmit={(event) => {
              event.preventDefault();
              void createAndChoose();
            }}
          >
            <input
              className="ui-input"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder={t('savedCollectionNamePlaceholder')}
              aria-label={t('savedCollectionName')}
              maxLength={COLLECTION_NAME_MAX}
              enterKeyHint="done"
              autoFocus
            />
            <button type="submit" disabled={pendingId !== null} className="ui-pill ui-pill--primary ui-pill--keep-label">
              {pendingId === 'new' && <Loader2 size={16} className="animate-spin" />}
              {t('savedCreate')}
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={!canCreate || collectionsQuery.isLoading}
            onClick={() => setComposing(true)}
            className="ui-row ui-row--media saved-sheet-row"
          >
            <span className="ui-row-thumb"><Plus size={18} /></span>
            <span className="min-w-0">
              <span className="ui-row-title block">{t('savedNewCollection')}</span>
              {!canCreate && <span className="ui-row-desc block">{t('savedLimitReached')}</span>}
            </span>
            <span />
          </button>
        )}

        {collectionsQuery.isLoading || (!bulk && entry.isLoading) ? (
          <div className="saved-more"><Loader2 size={20} className="animate-spin" /></div>
        ) : (
          collections.map((collection) => {
            const isMember = !bulk && members.has(collection.id);
            const cover = collection.coverSavedItemId ? viewsById.get(collection.coverSavedItemId) : undefined;
            const mosaic = collection.previewIds.map((id) => viewsById.get(id)).filter((v): v is SavedItemView => !!v);
            return (
              <button
                key={collection.id}
                type="button"
                onClick={() => void choose(collection)}
                aria-pressed={bulk ? undefined : isMember}
                className="ui-row ui-row--media saved-sheet-row"
              >
                <span className="ui-row-thumb">
                  <SavedCover views={mosaic} cover={cover} tokens={tokens} mini />
                </span>
                <span className="min-w-0">
                  <span className="ui-row-title block truncate">{collection.name}</span>
                  <span className="ui-row-desc block">{formatSavedCount(t, collection.itemCount)}</span>
                </span>
                <span className="saved-sheet-state" aria-hidden="true">
                  {pendingId === collection.id
                    ? <Loader2 size={18} className="animate-spin" />
                    : isMember ? <Check size={20} strokeWidth={2.5} /> : null}
                </span>
              </button>
            );
          })
        )}
      </div>
    </SavedDialog>
  );
}
