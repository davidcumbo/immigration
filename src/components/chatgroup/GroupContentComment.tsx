import { useEffect, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { commentApi, describeSocialNotice } from '../../lib/socialApi';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { formatCount } from '../../lib/formatCount';

/** Same ceiling as public.comments and the Worker comment route. */
const COMMENT_MAX = 5000;

/**
 * The comment control under a Conteúdo / feed card. It is one field: the input
 * is the comment button. On the feed, `onOpen` makes the right ~40% open the
 * thread until there is text to send; the icon and count stay in the corner.
 * In a group there is no open control — only write and send. Comments go
 * through the Worker.
 */
export function GroupContentComment({
  postId,
  count,
  onPosted,
  onOpen,
}: {
  postId: string;
  count: number;
  avatarUrl?: string | null;
  onPosted?: () => void;
  /** Opens the thread from the right side of the field. Omit in a group. */
  onOpen?: () => void;
}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [text, setText] = useState('');
  const [shown, setShown] = useState(() => Math.max(0, count || 0));
  const [sending, setSending] = useState(false);
  const ready = text.trim().length > 0;
  const canOpen = typeof onOpen === 'function';

  useEffect(() => {
    setShown(Math.max(0, count || 0));
  }, [count]);

  const submit = async () => {
    const content = text.trim();
    if (!content || sending) return;
    const id = crypto.randomUUID();
    setSending(true);
    setText('');
    setShown((n) => n + 1);
    try {
      await commentApi.createOnPost(id, postId, null, content);
      onPosted?.();
    } catch (err) {
      setText(content);
      setShown((n) => Math.max(0, n - 1));
      const notice = describeSocialNotice(
        err,
        t('errorGeneric') || 'Não foi possível publicar o comentário. Tente novamente.',
        t('accountLockedApi'),
      );
      addToast(notice.message, 'error', undefined, notice.title);
    } finally {
      setSending(false);
    }
  };

  const countMark = (
    <>
      <MessageCircle size={15} aria-hidden="true" />
      <span className="text-xs font-normal tabular-nums">{formatCount(shown, language)}</span>
    </>
  );

  return (
    <form
      className="relative"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        type="text"
        value={text}
        maxLength={COMMENT_MAX}
        onChange={(event) => setText(event.target.value)}
        placeholder={t('writeComment')}
        aria-label={t('writeComment')}
        className={
          ready || !canOpen
            ? 'ui-input group-content-comment pr-14'
            : 'ui-input group-content-comment pr-[40%]'
        }
      />
      {ready ? (
        <button
          type="submit"
          disabled={sending}
          aria-label={t('send')}
          className="absolute right-1 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-accent text-black disabled:opacity-50"
        >
          <Send size={15} />
        </button>
      ) : canOpen ? (
        <button
          type="button"
          onClick={() => onOpen?.()}
          aria-label={t('comments') || 'Comentários'}
          className="group-content-comment-open absolute inset-y-0 right-0 z-[1] flex w-[40%] items-center justify-end gap-1 pr-3 text-muted-foreground"
        >
          {countMark}
        </button>
      ) : (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1.5 top-1/2 flex h-6 -translate-y-1/2 items-center gap-1 px-1.5 text-muted-foreground"
        >
          {countMark}
        </span>
      )}
    </form>
  );
}
