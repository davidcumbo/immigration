import { useEffect, useState } from 'react';
import { ArrowLeft, Coins, Copy, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { listCryptoAssets, listCryptoNetworks, type CryptoAsset, type CryptoNetwork } from '../../lib/financeClient';
import { cn } from '../../lib/utils';
import { CryptoQrFrame } from './CryptoQrFrame';

/** Same inset as PaymentMethodSheet: recessed field, red text and border only. */
const INSET = 'm-0 rounded-sm border bg-input px-3 py-2 text-xs font-semibold';

/** Same full-width choice as the card, transfer and crypto buttons on the payment sheet. */
const OPTION = 'flex min-h-11 w-full items-start gap-3 rounded-sm border border-border bg-input px-4 py-3 text-left text-foreground transition-all motion-safe:active:scale-95 hover:border-accent';

/**
 * USDT and USDC, then the networks of the one the member picks.
 * The address and the QR come from the finance tables. Nothing here credits a balance.
 */
export function CryptoPayPanel({ onBack }: { onBack: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [assets, setAssets] = useState<CryptoAsset[] | null>(null);
  const [networks, setNetworks] = useState<CryptoNetwork[]>([]);
  const [failed, setFailed] = useState(false);
  const [symbol, setSymbol] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void Promise.all([listCryptoAssets(), listCryptoNetworks()])
      .then(([nextAssets, nextNetworks]) => {
        if (gone) return;
        setAssets(nextAssets.filter((asset) => asset.is_active));
        setNetworks(nextNetworks.filter((network) => network.is_active));
      })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, []);

  const asset = assets?.find((item) => item.symbol === symbol) ?? null;
  const rows = asset ? networks.filter((network) => network.asset_id === asset.id) : [];

  const copy = (address: string) => {
    navigator.clipboard?.writeText(address)
      .then(() => addToast(t('payCryptoCopied'), 'success'))
      .catch(() => addToast(t('payCryptoCopyFailed'), 'error'));
  };

  return (
    <div className="screen-list space-y-3">
      <button type="button" onClick={asset ? () => setSymbol(null) : onBack} className="ui-list-link inline-flex items-center gap-2">
        <ArrowLeft size={16} aria-hidden="true" />
        {t('payCryptoBack')}
      </button>

      {failed && <p role="alert" className={cn(INSET, 'border-error text-error')}>{t('payCryptoFailed')}</p>}
      {!failed && assets === null && (
        <div className="flex justify-center py-6"><Loader2 className="animate-spin text-accent" size={18} /></div>
      )}

      {assets !== null && asset === null && (
        <div role="group" aria-label={t('payCryptoPick')} className="space-y-3">
          <p className="m-0 text-sm font-bold text-foreground">{t('payCryptoPick')}</p>
          {assets.length === 0 && <p className={cn(INSET, 'border-border text-muted-foreground')}>{t('payCryptoEmpty')}</p>}
          {assets.map((item) => (
            <button key={item.id} type="button" onClick={() => setSymbol(item.symbol)} className={OPTION}>
              <Coins aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
              <span className="text-sm font-bold">{item.symbol}</span>
            </button>
          ))}
        </div>
      )}

      {asset !== null && (
        <div className="space-y-3">
          <p className={cn(INSET, 'border-error text-error')}>{t('payCryptoWrongNetwork').replace('{symbol}', asset.symbol)}</p>
          {rows.length === 0 && <p className={cn(INSET, 'border-border text-muted-foreground')}>{t('payCryptoNoNetworks')}</p>}
          {rows.length > 0 && (
            <div className="ui-card ui-card--flush">
              {rows.map((network) => (
                <div key={network.id} className="ui-list-row ui-list-row--top">
                  <CryptoQrFrame asset={network.qr_asset} label={`${asset.symbol} / ${network.name}`} />
                  <span className="ui-list-main">
                    <span className="ui-list-desc">{asset.symbol} / {network.name}</span>
                    <span className="ui-list-title font-mono">{network.address}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => copy(network.address)}
                    className="ui-control"
                    title={t('payCryptoCopy')}
                    aria-label={t('payCryptoCopy')}
                  >
                    <Copy size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
