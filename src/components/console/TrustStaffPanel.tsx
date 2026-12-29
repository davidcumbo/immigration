import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { freshAccessToken } from '../../lib/freshAccessToken';
import { platformUrl } from '../../lib/platform';
import { DashCard } from '../../dashboard/DashKit';

type QueueRow = { id: string; content_type: string; content_id: string; reason: string; status: string };
type AppealRow = { user_id: string; reason: string; status: string };
type FrozenTopic = { id: string; name: string; group_id: string };

async function staffFetch(path: string, init?: RequestInit): Promise<Response | null> {
  const token = await freshAccessToken();
  if (!token) return null;
  return fetch(platformUrl(path), {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
}

export function TrustStaffPanel() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [frozen, setFrozen] = useState<FrozenTopic[]>([]);
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const [contentType, setContentType] = useState<'post' | 'story' | 'short'>('post');
  const [contentId, setContentId] = useState('');

  const reload = useCallback(async () => {
    const response = await staffFetch('/api/trust/staff-board');
    if (!response?.ok) return;
    const body = await response.json() as { queue?: QueueRow[]; appeals?: AppealRow[]; frozen_topics?: FrozenTopic[] };
    setQueue(Array.isArray(body.queue) ? body.queue : []);
    setAppeals(Array.isArray(body.appeals) ? body.appeals : []);
    setFrozen(Array.isArray(body.frozen_topics) ? body.frozen_topics : []);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const strike = async () => {
    const response = await staffFetch('/api/trust/staff-strike', {
      method: 'POST',
      body: JSON.stringify({ userId: userId.trim(), reason: reason.trim() }),
    });
    addToast(response?.ok ? t('staffTrustStrikeSaved') : t('staffTrustStrikeFailed'), response?.ok ? 'success' : 'error');
    if (response?.ok) {
      setReason('');
      void reload();
    }
  };

  const shadowban = async (type = contentType, id = contentId.trim(), why = reason.trim()) => {
    const response = await staffFetch('/api/trust/staff-shadowban', {
      method: 'POST',
      body: JSON.stringify({ contentType: type, contentId: id, reason: why }),
    });
    addToast(response?.ok ? t('staffTrustShadowbanSaved') : t('staffTrustShadowbanFailed'), response?.ok ? 'success' : 'error');
    if (response?.ok) void reload();
  };

  const unfreeze = async (topicId: string) => {
    const response = await staffFetch('/api/trust/staff-unfreeze', {
      method: 'POST',
      body: JSON.stringify({ topicId }),
    });
    addToast(response?.ok ? t('staffTrustUnfreezeSaved') : t('staffTrustUnfreezeFailed'), response?.ok ? 'success' : 'error');
    if (response?.ok) void reload();
  };

  const decide = async (appealUserId: string, accept: boolean) => {
    const response = await staffFetch('/api/trust/staff-appeal', {
      method: 'POST',
      body: JSON.stringify({ userId: appealUserId, accept, note: reason.trim() }),
    });
    addToast(response?.ok ? t('staffTrustAppealSaved') : t('staffTrustAppealFailed'), response?.ok ? 'success' : 'error');
    if (response?.ok) void reload();
  };

  return (
    <DashCard>
      <h2 className="ui-row-title">{t('staffTrustTitle')}</h2>
      <p className="ui-row-desc">{t('staffTrustQueue')}</p>
      <ul className="space-y-2">
        {queue.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-foreground">
                {row.content_type} · {row.reason}
              </p>
              {row.content_type === 'service' && (
                <p className="text-xs text-muted-foreground">{t('staffTrustServiceReview')}</p>
              )}
              {row.content_type === 'article' && (
                <p className="text-xs text-muted-foreground">{t('staffTrustArticleReview')}</p>
              )}
            </div>
            {(row.content_type === 'post' || row.content_type === 'story' || row.content_type === 'short') && (
              <button
                type="button"
                className="ui-pill"
                onClick={() => void shadowban(row.content_type as 'post' | 'story' | 'short', row.content_id, row.reason)}
              >
                {t('staffTrustShadowban')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="ui-row-desc">{t('staffTrustFrozen')}</p>
      <ul className="space-y-2">
        {frozen.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">{row.name}</p>
            <button type="button" className="ui-pill" onClick={() => void unfreeze(row.id)}>{t('staffTrustUnfreeze')}</button>
          </li>
        ))}
      </ul>
      <p className="ui-row-desc">{t('staffTrustAppeals')}</p>
      <ul className="space-y-2">
        {appeals.map((row) => (
          <li key={row.user_id} className="space-y-1">
            <p className="text-xs font-semibold text-foreground">{row.reason}</p>
            <div className="flex gap-2">
              <button type="button" className="ui-pill" onClick={() => void decide(row.user_id, true)}>{t('staffTrustAccept')}</button>
              <button type="button" className="ui-pill" onClick={() => void decide(row.user_id, false)}>{t('staffTrustReject')}</button>
            </div>
          </li>
        ))}
      </ul>
      <label className="block text-xs font-semibold text-muted-foreground">
        {t('staffTrustAccount')}
        <input className="mt-1 w-full rounded-md bg-input px-3 py-2 text-sm text-foreground" value={userId} onChange={(e) => setUserId(e.target.value)} />
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">
        {t('staffTrustReason')}
        <input className="mt-1 w-full rounded-md bg-input px-3 py-2 text-sm text-foreground" value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <button type="button" className="ui-pill ui-pill--primary" onClick={() => void strike()}>{t('staffTrustStrike')}</button>
      <label className="block text-xs font-semibold text-muted-foreground">
        {t('staffTrustContentType')}
        <select className="mt-1 w-full rounded-md bg-input px-3 py-2 text-sm text-foreground" value={contentType} onChange={(e) => setContentType(e.target.value as 'post' | 'story' | 'short')}>
          <option value="post">post</option>
          <option value="story">story</option>
          <option value="short">short</option>
        </select>
      </label>
      <label className="block text-xs font-semibold text-muted-foreground">
        {t('staffTrustContentId')}
        <input className="mt-1 w-full rounded-md bg-input px-3 py-2 text-sm text-foreground" value={contentId} onChange={(e) => setContentId(e.target.value)} />
      </label>
      <button type="button" className="ui-pill" onClick={() => void shadowban()}>{t('staffTrustShadowban')}</button>
    </DashCard>
  );
}
