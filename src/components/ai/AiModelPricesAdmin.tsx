import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  creditsForTokens,
  getMeteringSettingsForAdmin,
  getModelPricesForAdmin,
  TYPICAL_TURN_TOKENS,
  updateMeteringSettings,
  upsertModelPrice,
  type AiModelPrice,
} from '../../lib/aiUsageClient';

interface PriceDraft {
  input: string;
  output: string;
  active: boolean;
}

const MAX_USD_PER_MTOK = 1000;
const MAX_CREDIT_VALUE_USD = 1;

function parsePrice(value: string): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= MAX_USD_PER_MTOK ? n : null;
}

/**
 * Admin > Créditos > Tarifas de IA — the two inputs of token metering: what one credit
 * covers, and each model's provider price. Only the v2 assistant is billed from these; the
 * preview column shows what a typical turn costs, recomputed live from the drafts.
 */
export function AiModelPricesAdmin() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [prices, setPrices] = useState<AiModelPrice[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PriceDraft>>({});
  const [creditValueDraft, setCreditValueDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [rows, settings] = await Promise.all([getModelPricesForAdmin(), getMeteringSettingsForAdmin()]);
      setPrices(rows);
      setDrafts(Object.fromEntries(rows.map((row) => [
        row.model_id,
        { input: String(row.input_usd_per_mtok), output: String(row.output_usd_per_mtok), active: row.is_active },
      ])));
      setCreditValueDraft(settings ? String(settings.credit_value_usd) : '');
    } catch (error: any) {
      addToast(error?.message || t('aiMeteringLoadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, t]);

  useEffect(() => { void load(); }, [load]);

  const creditValue = Number(creditValueDraft);
  const creditValueValid = Number.isFinite(creditValue) && creditValue > 0 && creditValue <= MAX_CREDIT_VALUE_USD;

  const saveCreditValue = async () => {
    if (!creditValueValid) {
      addToast(t('aiMeteringInvalid'), 'error');
      return;
    }
    setSaving('credit-value');
    try {
      await updateMeteringSettings({ creditValueUsd: creditValue });
      addToast(t('aiMeteringSaved'), 'success');
      await load();
    } catch (error: any) {
      addToast(error?.message || t('aiMeteringInvalid'), 'error');
    } finally {
      setSaving(null);
    }
  };

  const savePrice = async (price: AiModelPrice) => {
    const draft = drafts[price.model_id];
    const input = draft ? parsePrice(draft.input) : null;
    const output = draft ? parsePrice(draft.output) : null;
    if (!draft || input === null || output === null) {
      addToast(t('aiMeteringInvalid'), 'error');
      return;
    }
    setSaving(price.model_id);
    try {
      await upsertModelPrice({
        modelId: price.model_id,
        label: price.label,
        inputUsdPerMtok: input,
        outputUsdPerMtok: output,
        isActive: draft.active,
      });
      addToast(t('aiMeteringSaved'), 'success');
      await load();
    } catch (error: any) {
      addToast(error?.message || t('aiMeteringInvalid'), 'error');
    } finally {
      setSaving(null);
    }
  };

  const updateDraft = (modelId: string, patch: Partial<PriceDraft>) => {
    setDrafts((current) => ({ ...current, [modelId]: { ...current[modelId], ...patch } }));
  };

  if (loading) {
    return (
      <div className="bg-background border border-border rounded-sm p-6 flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 size={14} className="animate-spin" /> {t('loading')}
      </div>
    );
  }

  const inputClass = 'w-28 px-3 py-2 bg-surface border border-border rounded-sm text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40';

  return (
    <div className="space-y-6">
      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-6 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">{t('aiMeteringTitle')}</h3>
          <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('aiMeteringHint')}</p>
        </div>
        <div className="p-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">{t('aiCreditValueLabel')}</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.0001"
              min="0"
              value={creditValueDraft}
              onChange={(e) => setCreditValueDraft(e.target.value)}
              className={inputClass}
            />
          </label>
          <button
            type="button"
            onClick={saveCreditValue}
            disabled={saving !== null || !creditValueValid}
            className="px-4 py-2 bg-cta text-cta-foreground text-xs font-semibold rounded-sm flex items-center gap-2 disabled:opacity-50"
          >
            {saving === 'credit-value' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {t('save')}
          </button>
        </div>
      </div>

      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-6 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">{t('aiModelPricesTitle')}</h3>
          <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('aiModelPricesHint')}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                <th className="px-6 py-4">{t('aiModelColumn')}</th>
                <th className="px-6 py-4">{t('aiModelInputPrice')}</th>
                <th className="px-6 py-4">{t('aiModelOutputPrice')}</th>
                <th className="px-6 py-4">{t('aiTypicalTurnCost')}</th>
                <th className="px-6 py-4">{t('status')}</th>
                <th className="px-6 py-4 text-right">{t('actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {prices.map((price) => {
                const draft = drafts[price.model_id];
                const input = draft ? parsePrice(draft.input) : null;
                const output = draft ? parsePrice(draft.output) : null;
                const preview = input !== null && output !== null && creditValueValid
                  ? creditsForTokens(
                      { input_usd_per_mtok: input, output_usd_per_mtok: output },
                      creditValue,
                      TYPICAL_TURN_TOKENS.input,
                      TYPICAL_TURN_TOKENS.output,
                    )
                  : null;
                return (
                  <tr key={price.model_id}>
                    <td className="px-6 py-4">
                      <div className="text-xs font-bold text-foreground">{price.label}</div>
                      <div className="text-xs text-muted-foreground break-all">{price.model_id}</div>
                    </td>
                    <td className="px-6 py-4">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.0001"
                        min="0"
                        value={draft?.input ?? ''}
                        onChange={(e) => updateDraft(price.model_id, { input: e.target.value })}
                        className={inputClass}
                        aria-label={`${t('aiModelInputPrice')} — ${price.label}`}
                      />
                    </td>
                    <td className="px-6 py-4">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.0001"
                        min="0"
                        value={draft?.output ?? ''}
                        onChange={(e) => updateDraft(price.model_id, { output: e.target.value })}
                        className={inputClass}
                        aria-label={`${t('aiModelOutputPrice')} — ${price.label}`}
                      />
                    </td>
                    <td className="px-6 py-4 text-xs text-muted-foreground whitespace-nowrap">
                      {preview === null ? '—' : `${preview} ${t('creditsUnit')}`}
                    </td>
                    <td className="px-6 py-4">
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={draft?.active ?? false}
                          onChange={(e) => updateDraft(price.model_id, { active: e.target.checked })}
                        />
                        {draft?.active ? t('aiModelActive') : t('aiModelInactive')}
                      </label>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => savePrice(price)}
                        disabled={saving !== null || input === null || output === null}
                        className="px-3 py-2 bg-cta text-cta-foreground text-xs font-semibold rounded-sm inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        {saving === price.model_id ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        {t('save')}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {prices.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-muted-foreground">{t('aiModelPricesEmpty')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
