import { useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { commentApi, describeSocialNotice } from '../../lib/socialApi';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';

/** Same ceiling as public.comments and the Worker comment route. */
const COMMENT_MAX = 5000;

/**
 * The comment control under a Conteúdo card. It is one field: the input is the
 * comment button. The count sits inside it until there is text to send.
 * The thread is not loaded with the page. A comment goes through the Worker.
 */
export function GroupContentComment({
  postId,
  count,
  onPosted,
}: {
  postId: string;
  count: number;
  avatarUrl?: string | null;
  onPosted?: () => void;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [text, setText] = useState('');
  const [shown, setShown] = useState(() => Math.max(0, count || 0));
  const [sending, setSending] = useState(false);
  const ready = text.trim().length > 0;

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
        className="ui-input group-content-comment rounded-full pr-14"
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
      ) : (
        <span className="pointer-events-none absolute right-3.5 top-1/2 flex -translate-y-1/2 items-center gap-1 text-muted-foreground">
          <MessageCircle size={15} aria-hidden="true" />
          <span className="text-xs font-bold tabular-nums">{shown}</span>
        </span>
      )}
    </form>
  );
}
