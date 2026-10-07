import { CircleAlert, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';

/**
 * Under a directory read a page at a time (hooks/useDirectoryList.ts): the failure, in red with
 * "Tentar novamente" (it repeats only the page that failed), and "Ver mais" while there are more.
 * Takes the hook's result as it is: `<DirectoryFooter {...directory} />`.
 */
export function DirectoryFooter({ isLoading, isError, hasMore, isFetchingMore, loadMore, retry }: {
  isLoading: boolean;
  isError: boolean;
  hasMore: boolean;
  isFetchingMore: boolean;
  loadMore: () => void;
  retry: () => void;
}) {
  const { t } = useLanguage();
  if (isLoading) return null;
  return (
    <>
      {isError && (
        <div role="alert" className="mt-6 flex flex-col items-center gap-3 text-center">
          <p className="flex items-center gap-2 text-sm font-semibold text-error">
            <CircleAlert size={16} className="shrink-0" aria-hidden="true" />
            {t('directoryLoadError') || 'Não foi possível carregar a lista.'}
          </p>
          <button type="button" onClick={retry} className="ui-pill ui-pill--keep-label">{t('retry') || 'Tentar novamente'}</button>
        </div>
      )}
      {hasMore && !isError && (
        <div className="mt-6">
          <button type="button" onClick={loadMore} disabled={isFetchingMore} className="ui-pill ui-pill--keep-label w-full">
            {isFetchingMore && <Loader2 size={14} className="animate-spin shrink-0" aria-hidden="true" />}
            {t('seeMore') || 'Ver mais'}
          </button>
        </div>
      )}
    </>
  );
}
