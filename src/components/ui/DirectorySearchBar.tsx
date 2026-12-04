import type React from 'react';
import { Search } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { SEARCH_MAX_QUERY_LENGTH } from '../../lib/searchClient';
import { Avatar } from '../Avatar';
import './directorySearch.css';

/**
 * A directory's search (specialists, services), drawn as the comment composer (CommentSection): the reader's avatar, the field, the round
 * blue control. The list follows the typing; the control (or the keyboard's search key) hands the focus
 * to the results, which puts a phone's keyboard away. The text is cut at the search index's limit.
 */
export function DirectorySearchBar({ value, onChange, onSubmit, label, onKeyDown, autoFocus, className }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  label: string;
  /** A page's own key handling (it still submits on Enter). */
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  autoFocus?: boolean;
  className?: string;
}) {
  const { t } = useLanguage();
  const { session } = useAuth();
  return (
    <div role="search" className={className ? `directory-search ${className}` : 'directory-search'} data-guide="directory-search">
      <div className="directory-search-avatar" aria-hidden="true">
        <Avatar src={session?.user.user_metadata.avatar_url} userId={session?.user.id} className="w-full h-full" />
      </div>
      <input
        type="text"
        enterKeyHint="search"
        maxLength={SEARCH_MAX_QUERY_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, SEARCH_MAX_QUERY_LENGTH))}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.key === 'Enter' && !event.defaultPrevented) onSubmit();
        }}
        autoFocus={autoFocus}
        placeholder={label}
        aria-label={label}
        className="ui-input min-w-0 flex-1"
      />
      <button
        type="button"
        onClick={onSubmit}
        disabled={!value.trim()}
        aria-label={t('search')}
        className="ui-control ui-control--primary disabled:cursor-not-allowed"
      >
        <Search size={18} />
      </button>
    </div>
  );
}
