import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { UiField } from '../ui/Surface';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { useAuth } from '../../lib/AuthContext';
import {
  COLLECTION_NAME_MAX,
  collectionNameLength,
  toSavedCollectionError,
  validateCollectionName,
  type SavedCollection,
} from '../../lib/savedCollections';
import { presentSavedItem } from '../../lib/savedItems';
import {
  useCreateCollection,
  useRenameCollection,
  useSavedItems,
  useSetCollectionCover,
  useShortPosterTokens,
} from '../../hooks/useSavedCollections';
import { SavedCover, SavedThumb } from './SavedMedia';
import './saved.css';

/** Above the Shorts viewer (z-[120]–[140]) and the save snackbar, below the toasts (z-[200]). */
export const SAVED_DIALOG_LAYER = 'z-[170]';

/**
 * The shared Modal, portalled to <body> with the presence boundary inside the portal — a dialog
 * rendered inside a card would otherwise be flattened by the no-card-in-card rule.
 */
export function SavedDialog({
  open,
  title,
  onClose,
  children,
  footer,
  flush,
  wide,
}: {
  open: boolean;
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  flush?: boolean;
  wide?: boolean;
}) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <Modal title={title} onClose={onClose} footer={footer} flush={flush} wide={wide} layer={SAVED_DIALOG_LAYER}>
          {children}
        </Modal>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** What to tell the person when a Guardados write fails. */
export function useSavedErrorText() {
  const { t } = useLanguage();
  return (error: unknown): string => {
    switch (toSavedCollectionError(error).code) {
      case 'LIMIT': return t('savedLimitReached');
      case 'DUPLICATE': return t('savedNameDuplicate');
      case 'LOCKED': return t('accountLockedApi');
      case 'RATE_LIMITED': return t('savedRateLimited');
      default: return t('savedActionFailed');
    }
  };
}

export function SavedConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  return (
    <SavedDialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="ui-pill ui-pill--keep-label flex-1 sm:flex-none">
            {t('cancel')}
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className="ui-pill ui-pill--primary ui-pill--keep-label flex-1 sm:flex-none">
            {busy && <Loader2 size={16} className="animate-spin" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="ui-row-title">{message}</p>
    </SavedDialog>
  );
}

export interface SavedOption {
  id: string;
  label: string;
  desc?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** An action list: rows with a hairline between them, no icons repeating the words. */
export function SavedOptionsSheet({
  open,
  title,
  options,
  onClose,
}: {
  open: boolean;
  title: string;
  options: SavedOption[];
  onClose: () => void;
}) {
  return (
    <SavedDialog open={open} title={title} onClose={onClose} flush>
      <div className="divide-y divide-border pb-[env(safe-area-inset-bottom)]">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={option.disabled}
            onClick={() => {
              onClose();
              option.onSelect();
            }}
            className="ui-row saved-sheet-row"
          >
            <span className="min-w-0">
              <span className="ui-row-title block">{option.label}</span>
              {option.desc && <span className="ui-row-desc block">{option.desc}</span>}
            </span>
          </button>
        ))}
      </div>
    </SavedDialog>
  );
}

/**
 * Create a collection, or edit one: its name, and its cover — one of its own items, or the
 * automatic mosaic of the four newest. Instagram's "Editar coleção", minus the delete (that is
 * in the page's options, behind its own confirmation).
 */
export function CollectionEditorDialog({
  open,
  collection,
  collections,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** Null to create. */
  collection: SavedCollection | null;
  collections: SavedCollection[];
  onClose: () => void;
  onCreated?: (collection: SavedCollection) => void;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { session } = useAuth();
  const errorText = useSavedErrorText();
  const create = useCreateCollection();
  const rename = useRenameCollection();
  const setCover = useSetCollectionCover();
  const [name, setName] = useState('');
  const [cover, setCoverChoice] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const editing = !!collection;

  useEffect(() => {
    if (!open) return;
    setName(collection?.name ?? '');
    setCoverChoice(collection?.coverSavedItemId ?? null);
    setTouched(false);
  }, [open, collection?.id, collection?.name, collection?.coverSavedItemId]);

  // The cover can only be one of the collection's own items: its first page is plenty to choose from.
  const items = useSavedItems(open ? collection?.id ?? '' : '', 'all');
  const coverViews = useMemo(
    () => (items.data?.pages[0]?.rows ?? []).map((row) => presentSavedItem(row, session?.user?.id)).filter((v) => v.available),
    [items.data, session?.user?.id],
  );
  const tokens = useShortPosterTokens(useMemo(
    () => coverViews.filter((v) => v.type === 'short' && v.targetId).map((v) => v.targetId as string),
    [coverViews],
  ));

  const check = validateCollectionName(name, collections, collection?.id);
  const busy = create.isPending || rename.isPending || setCover.isPending;
  const problemText = check.problem === 'empty'
    ? t('savedNameEmpty')
    : check.problem === 'tooLong'
      ? t('savedNameTooLong')
      : check.problem === 'duplicate'
        ? t('savedNameDuplicate')
        : '';

  const submit = async () => {
    setTouched(true);
    if (check.problem || busy) return;
    try {
      if (!collection) {
        const created = await create.mutateAsync(check.name);
        onClose();
        onCreated?.(created);
        return;
      }
      if (check.name !== collection.name) {
        await rename.mutateAsync({ collectionId: collection.id, name: check.name });
      }
      if (cover !== collection.coverSavedItemId) {
        await setCover.mutateAsync({ collectionId: collection.id, savedItemId: cover });
      }
      onClose();
    } catch (error) {
      addToast(errorText(error), 'error');
    }
  };

  return (
    <SavedDialog
      open={open}
      title={editing ? t('savedEditCollection') : t('savedNewCollection')}
      onClose={onClose}
      flush
      footer={
        <>
          <button type="button" onClick={onClose} className="ui-pill ui-pill--keep-label flex-1 sm:flex-none">
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="saved-collection-editor"
            disabled={busy || (touched && !!check.problem)}
            className="ui-pill ui-pill--primary ui-pill--keep-label flex-1 sm:flex-none"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            {editing ? t('save') : t('savedCreate')}
          </button>
        </>
      }
    >
      <form
        id="saved-collection-editor"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <UiField label={t('savedCollectionName')}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setTouched(true)}
            placeholder={t('savedCollectionNamePlaceholder')}
            maxLength={COLLECTION_NAME_MAX}
            autoFocus={!editing}
            enterKeyHint="done"
            aria-invalid={touched && !!check.problem}
          />
        </UiField>
        <p className="ui-card-hint saved-name-hint" aria-live="polite">
          {touched && problemText ? problemText : `${collectionNameLength(check.name)}/${COLLECTION_NAME_MAX}`}
        </p>

        {editing && coverViews.length > 0 && (
          <div className="border-t border-border pt-[13px]">
            {/* `--inline` zeroes the label's own top padding (a `pt-0` beside it would be dead). */}
            <p className="ui-field-label ui-field-label--inline px-4 pb-2">{t('savedCover')}</p>
            <div className="saved-cover-picker" role="group" aria-label={t('savedCover')}>
              <button
                type="button"
                className="saved-cover-option"
                aria-pressed={cover === null}
                aria-label={t('savedCoverAuto')}
                onClick={() => setCoverChoice(null)}
              >
                <SavedCover views={coverViews.slice(0, 4)} tokens={tokens} mini />
              </button>
              {coverViews.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  className="saved-cover-option"
                  aria-pressed={cover === view.id}
                  aria-label={view.title || view.text || t('savedCover')}
                  onClick={() => setCoverChoice(view.id)}
                >
                  <SavedThumb view={view} tokens={tokens} />
                </button>
              ))}
            </div>
            <p className="ui-card-hint">{t('savedCoverHint')}</p>
          </div>
        )}
      </form>
    </SavedDialog>
  );
}
