import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { invalidateScheduling } from '../../lib/bookings';
import { fillCopy } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import type { PanfiloQuote } from '../../lib/panfiloQuotes';
import { runConfirmedTool } from '../../lib/relocationClient';
import { SESSION_MINUTE_OPTIONS, formatServicePrice, formatSession, parsePriceInput } from '../../lib/serviceCatalog';
import { outcomeFailureText, toolFailureText } from '../ai/AssistantProposals';
import { FormError } from '../hub/FormError';
import { HubButton } from '../hub/HubPrimitives';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';
import { UiChips, UiField, UiRow } from '../ui/Surface';

/**
 * The one adjustment a member may ask of a specialist's quote (Modo PANFILO.ai): a target price in
 * the quote's own currency, another length, other times — no text. The dialog names the quote the
 * member is answering (its version and price) and is the member's own review of exactly what is sent:
 * the tool still prepares and signs the change on the server, which also refuses a second round. A
 * free quote has no price to lower, so that field is not offered.
 */
export function PanfiloAdjustDialog({ quote, onClose }: { quote: PanfiloQuote; onClose: () => void }) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const locale = localeTag(language);
  const [priceText, setPriceText] = useState('');
  const [minutes, setMinutes] = useState<number | null>(null);
  const [otherTimes, setOtherTimes] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const free = quote.price === 0;
  // Parsed once: what the field says and what is sent agree, and a text that is not a price is still no target.
  const targetPrice = priceText.trim() === '' ? null : parsePriceInput(priceText, 2);
  const priceInvalid = priceText.trim() !== '' && targetPrice === null;
  const hasTarget = targetPrice !== null || minutes !== null || otherTimes;
  const seen = `${fillCopy(t('panfiloQuoteRowVersion'), { n: String(quote.version) })} · ${formatServicePrice(quote.price, quote.currency, locale, t('serviceFree'))} · ${formatSession(quote.durationMinutes, locale)}`;

  const submit = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const args = {
        quote_id: quote.id,
        ...(targetPrice !== null ? { target_price: targetPrice } : {}),
        ...(minutes !== null ? { target_minutes: minutes } : {}),
        ...(otherTimes ? { other_times: true } : {}),
      };
      const outcome = await runConfirmedTool({ tool: 'ask_quote_adjustment', args, language }, async () => true, user?.id);
      if (outcome === null) return;
      if (outcome.status === 'ok') {
        if (user?.id) void invalidateScheduling(queryClient, user.id);
        onClose();
      } else {
        setFailure(outcomeFailureText(outcome, t));
      }
    } catch (err) {
      setFailure(toolFailureText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t('panfiloQuoteAdjustTitle')}
      onClose={onClose}
      footer={(
        <>
          <HubButton onClick={onClose} disabled={busy}>{t('cancel')}</HubButton>
          <HubButton variant="primary" onClick={() => void submit()} disabled={busy || !hasTarget || priceInvalid}>{t('panfiloQuoteAdjustButton')}</HubButton>
        </>
      )}
    >
      <div className="space-y-4">
        <p className="text-sm font-semibold text-foreground">{seen}</p>
        <p className="ui-row-desc">{t('panfiloQuoteAdjustDesc')}</p>

        {!free && (
          <UiField label={`${t('panfiloQuoteAdjustPrice')} (${quote.currency})`}>
            <input
              type="text"
              inputMode="decimal"
              value={priceText}
              disabled={busy}
              onChange={(event) => setPriceText(event.target.value)}
              className="ui-input"
            />
          </UiField>
        )}
        {priceInvalid && <FormError message={t('panfiloQuoteAdjustPriceInvalid')} />}

        <div>
          <p className="ui-row-desc mb-2">{t('panfiloQuoteAdjustMinutes')}</p>
          <UiChips
            mode="single"
            touch
            label={t('panfiloQuoteAdjustMinutes')}
            options={SESSION_MINUTE_OPTIONS.map(String)}
            selected={minutes === null ? [] : [String(minutes)]}
            onToggle={(value) => setMinutes(Number(value) === minutes ? null : Number(value))}
            renderLabel={(value) => formatSession(Number(value), locale)}
          />
        </div>

        <UiRow title={t('panfiloQuoteAdjustOtherTimes')}>
          <Switch checked={otherTimes} onChange={setOtherTimes} label={t('panfiloQuoteAdjustOtherTimes')} disabled={busy} />
        </UiRow>

        <p className="ui-row-desc">{t('panfiloQuoteAdjustOnce')}</p>
        <FormError message={failure} />
      </div>
    </Modal>
  );
}
