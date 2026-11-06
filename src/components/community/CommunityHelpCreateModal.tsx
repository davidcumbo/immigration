import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { CommunityModal } from './CommunityModal';
import { getCurrencies, type Currency } from '../../lib/financeClient';
import { useHelpChapters, useCreateHelpDraft, useUpdateHelpDraft, useSubmitHelpRequest } from '../../hooks/queries/useCommunityManagement';
import {
  calculateHelpSplit, fetchMyCommunityCountries, HELP_CATEGORIES,
  type HelpCategory, type HelpDraftInput, type HelpDraftResult, type HelpSplit, type MyCommunityCountry,
} from '../../lib/communityClient';
import { UiField } from '../ui/Surface';
import { FactRows, errorMessage, primaryButtonClass, secondaryButtonClass } from './CommunityShared';
import { formatMoney } from '../../lib/money';

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 5000;
const OBJECTIVE_MAX = 2000;
const CATEGORY_OTHER_MAX = 100;

export interface HelpDraftExisting {
  id: string;
  countryId: string;
  localChapterId: string | null;
  title: string;
  category: HelpCategory;
  categoryOther: string | null;
  description: string;
  objective: string;
  currency: string;
  targetAmount: number;
}

/**
 * Create/edit a Community Help draft, with a live 40/60 preview.
 *
 * The preview calls community_help_calculate_split() on the server — the
 * exact same function the confirmation RPC uses — so it can never drift from
 * what the backend will actually enforce. Nothing here computes or sends a
 * platform/beneficiary amount of its own; the server always recomputes the
 * split independently when a contribution is confirmed.
 */
export function CommunityHelpCreateModal({
  onClose, onSaved, existing,
}: {
  onClose: () => void;
  onSaved: () => void;
  existing?: HelpDraftExisting | null;
}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [countries, setCountries] = useState<MyCommunityCountry[]>([]);
  const [countriesLoaded, setCountriesLoaded] = useState(false);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [countryId, setCountryId] = useState(existing?.countryId ?? '');
  const [chapterId, setChapterId] = useState(existing?.localChapterId ?? '');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [category, setCategory] = useState<HelpCategory>(existing?.category ?? 'medical');
  const [categoryOther, setCategoryOther] = useState(existing?.categoryOther ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [objective, setObjective] = useState(existing?.objective ?? '');
  const [currency, setCurrency] = useState(existing?.currency ?? '');
  const [targetAmount, setTargetAmount] = useState(existing ? String(existing.targetAmount) : '');
  const [split, setSplit] = useState<HelpSplit | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(existing?.id ?? null);
  const [submitting, setSubmitting] = useState(false);

  const chaptersQuery = useHelpChapters(countryId || null);
  const createDraft = useCreateHelpDraft();
  const updateDraft = useUpdateHelpDraft();
  const submitRequest = useSubmitHelpRequest();

  useEffect(() => {
    fetchMyCommunityCountries().then((rows) => {
      setCountries(rows);
      setCountriesLoaded(true);
      // A member with exactly one in-person community never has to pick it —
      // one less step, and there is nothing else it could meaningfully be.
      if (!existing && rows.length === 1) setCountryId(rows[0].id);
    });
    getCurrencies().then((rows) => setCurrencies(rows.filter((c) => c.is_active)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const amount = parseFloat(targetAmount);
    if (!amount || amount <= 0) { setSplit(null); setSplitError(null); return; }
    const handle = window.setTimeout(() => {
      calculateHelpSplit(amount)
        .then((result) => { setSplit(result); setSplitError(null); })
        .catch(() => { setSplit(null); setSplitError(t('cmHelpInvalidAmount')); });
    }, 350);
    return () => window.clearTimeout(handle);
  }, [targetAmount, t]);

  const chapters = chaptersQuery.data ?? [];
  const parsedTarget = parseFloat(targetAmount);
  const canSave = !!countryId && !!title.trim() && !!description.trim() && !!objective.trim()
    && !!currency && parsedTarget > 0 && (category !== 'other' || !!categoryOther.trim());

  const buildInput = (): HelpDraftInput => ({
    countryId,
    localChapterId: chapterId || null,
    title: title.trim(),
    category,
    categoryOther: category === 'other' ? categoryOther.trim() : null,
    description: description.trim(),
    objective: objective.trim(),
    currency,
    targetAmount: parsedTarget,
  });

  const saveDraft = async (): Promise<HelpDraftResult | null> => {
    try {
      const result = draftId
        ? await updateDraft.mutateAsync({ requestId: draftId, input: buildInput() })
        : await createDraft.mutateAsync(buildInput());
      setDraftId(result.id);
      return result;
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
      return null;
    }
  };

  const handleSaveDraft = async () => {
    const result = await saveDraft();
    if (result) {
      addToast(t('cmHelpDraftSaved'), 'success');
      onSaved();
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    const result = await saveDraft();
    if (!result) { setSubmitting(false); return; }
    try {
      await submitRequest.mutateAsync(result.id);
      addToast(t('cmHelpSubmitted'), 'success');
      onSaved();
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const busy = createDraft.isPending || updateDraft.isPending || submitRequest.isPending || submitting;

  if (countriesLoaded && countries.length === 0 && !existing) {
    return (
      <CommunityModal
        title={t('cmHelpCreateTitle')}
        onClose={onClose}
        footer={<button type="button" onClick={onClose} className={secondaryButtonClass}>{t('close')}</button>}
      >
        <p className="ui-row-desc">{t('cmHelpNoInPersonCommunity')}</p>
      </CommunityModal>
    );
  }

  return (
    <CommunityModal
      title={t('cmHelpCreateTitle')}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>{t('cancel')}</button>
          <button type="button" disabled={busy || !canSave} onClick={handleSaveDraft} className={secondaryButtonClass}>
            {t('cmHelpSaveDraft')}
          </button>
          <button type="button" disabled={busy || !canSave} onClick={handleSubmit} className={primaryButtonClass}>
            {t('cmHelpSubmitForReview')}
          </button>
        </>
      }
    >
      <div className="ui-list-page !pt-0">
        <section className="ui-card">
          <p className="ui-row-desc px-4 pb-3 pt-3">{t('cmHelpCreateIntro')}</p>
          <UiField label={t('country')}>
            {/* Only the member's own in-person communities — never a free
                "any country" list, and never freely typed. */}
            <select
              value={countryId}
              onChange={(e) => { setCountryId(e.target.value); setChapterId(''); }}
            >
              <option value="">{t('cmHelpSelectCountry')}</option>
              {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </UiField>
          {countryId && (
            <UiField label={t('city')}>
              <select value={chapterId} onChange={(e) => setChapterId(e.target.value)}>
                <option value="">{t('cmHelpNationalScope')}</option>
                {chapters.map((c) => <option key={c.id} value={c.id}>{c.city}</option>)}
              </select>
            </UiField>
          )}
          {countryId && <p className="ui-row-desc px-4 pb-3">{t('cmHelpCityHint')}</p>}
        </section>

        <section className="ui-card">
          <UiField label={t('cmHelpFieldTitle')}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))}
              maxLength={TITLE_MAX}
            />
          </UiField>
          <UiField label={t('cmHelpFieldCategory')}>
            <select value={category} onChange={(e) => setCategory(e.target.value as HelpCategory)}>
              {HELP_CATEGORIES.map((c) => <option key={c} value={c}>{t(`cmHelpCategory_${c}`)}</option>)}
            </select>
          </UiField>
          {category === 'other' && (
            <UiField label={t('cmHelpFieldCategoryOther')}>
              <input
                value={categoryOther}
                onChange={(e) => setCategoryOther(e.target.value.slice(0, CATEGORY_OTHER_MAX))}
                maxLength={CATEGORY_OTHER_MAX}
              />
            </UiField>
          )}
          <UiField label={t('cmHelpFieldDescription')}>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, DESCRIPTION_MAX))}
              maxLength={DESCRIPTION_MAX}
            />
          </UiField>
          <UiField label={t('cmHelpFieldObjective')}>
            <textarea
              rows={2}
              value={objective}
              onChange={(e) => setObjective(e.target.value.slice(0, OBJECTIVE_MAX))}
              maxLength={OBJECTIVE_MAX}
            />
          </UiField>
        </section>

        <section className="ui-card">
          <UiField label={t('cmHelpFieldCurrency')}>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="">—</option>
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>)}
            </select>
          </UiField>
          <UiField label={t('cmHelpFieldTarget')}>
            <input
              type="number"
              min={0}
              step="0.01"
              value={targetAmount}
              onChange={(e) => setTargetAmount(e.target.value)}
            />
          </UiField>
          {splitError && <p role="alert" className="px-4 pb-3 text-xs font-semibold text-error">{splitError}</p>}
        </section>

        {split && currency && parsedTarget > 0 && (
          <section className="ui-card">
            <FactRows
              rows={[
                { label: t('cmHelpSplitTarget'), value: formatMoney(parsedTarget, currency, language) },
                { label: `${t('cmHelpSplitPlatform')} (${(split.platform_fee_bps / 100).toFixed(0)}%)`, value: formatMoney(split.platform_amount, currency, language) },
                { label: t('cmHelpSplitBeneficiary'), value: formatMoney(split.beneficiary_amount, currency, language), accent: true },
              ]}
            />
            <p className="ui-row-desc px-4 pb-3">{t('cmHelpSplitNote')}</p>
          </section>
        )}
      </div>
    </CommunityModal>
  );
}
