/**
 * Settings › Account › Delete account. The most irreversible action on the platform, so the
 * sheet asks for the word to be typed before the button works; the Worker then confirms the
 * session with Supabase Auth and the database does the rest (worker/account/delete.ts). The
 * control itself is a destructive action, grey (AGENTS.md: red is for errors and warnings — the
 * warning line in the sheet is the one red thing here).
 */
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAccountExitHold, isHeld } from '../../hooks/useAccountExitHold';
import { deleteMyAccount } from '../../lib/accountClient';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { UiRow } from '../ui/Surface';
import { ExitHoldNotice } from './ExitHoldNotice';
import './deleteAccount.css';

export function DeleteAccountRow() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <UiRow title={t('settingsDeleteAccount')} desc={t('deleteAccountDesc')}>
        <button type="button" className="ui-chip" onClick={() => setOpen(true)}>{t('settingsDeleteAccount')}</button>
      </UiRow>
      {open && <DeleteAccountSheet onClose={() => setOpen(false)} />}
    </>
  );
}

export function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const { signOut } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const inputId = useId();
  const word = t('deleteAccountWord');
  const confirmed = typed.trim().toUpperCase() === word.toUpperCase();
  // A specialist's confirmed services hold the account until the last one ends: said before the word is typed, and the button waits.
  const holdQuery = useAccountExitHold();
  const hold = isHeld(holdQuery.data) ? holdQuery.data : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const handleDelete = async () => {
    if (!confirmed || busy || hold) return;
    setBusy(true);
    const outcome = await deleteMyAccount();
    if (outcome === 'deleted') {
      addToast(t('deleteAccountDone'), 'success');
      // The server session no longer exists; this ends the local one and empties every cache.
      await signOut().catch(() => undefined);
      navigate('/', { replace: true });
      return;
    }
    setBusy(false);
    if (outcome === 'blocked') {
      // A service was confirmed after the sheet opened: the database refused and nothing changed. Read the numbers again.
      void holdQuery.refetch();
      addToast(t('accountExitHeldGeneric'), 'error');
      return;
    }
    addToast(outcome === 'unavailable' ? t('deleteAccountUnavailable') : t('deleteAccountFailed'), 'error');
  };

  return (
    <div className="delete-account" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <button type="button" className="delete-account-backdrop" aria-label={t('cancel')} onClick={() => !busy && onClose()} />
      <div className="delete-account-sheet ui-card">
        <h2 id={titleId} className="delete-account-title">{t('deleteAccountTitle')}</h2>
        <p className="delete-account-body text-error">{t('deleteAccountBody')}</p>
        {hold && <ExitHoldNotice hold={hold} />}
        <label htmlFor={inputId} className="delete-account-label">
          {t('deleteAccountTypeWord')} <strong>{word}</strong>
        </label>
        <input
          id={inputId}
          className="delete-account-input"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          disabled={busy}
        />
        <div className="delete-account-actions">
          <button type="button" className="delete-account-cancel" onClick={onClose} disabled={busy}>{t('cancel')}</button>
          <button type="button" className="delete-account-confirm" onClick={handleDelete} disabled={!confirmed || busy || hold !== null}>
            {t('deleteAccountConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
