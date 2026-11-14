import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Coins, Copy, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { listCryptoAssets, listCryptoNetworks, type CryptoAsset, type CryptoNetwork } from '../../lib/financeClient';
import { cn } from '../../lib/utils';
import { CryptoQrFrame } from './CryptoQrFrame';

/** Same inset as PaymentMethodSheet: recessed field, red text and border only. */
const INSET = 'm-0 rounded-sm border bg-input px-3 py-2 text-xs font-semibold';

/** Same full-width choice as the card, transfer and crypto buttons on the payment sheet. */
const OPTION = 'flex min-h-11 w-full items-center gap-3 rounded-sm border border-border bg-input px-4 py-3 text-left text-foreground transition-all motion-safe:active:scale-95 hover:border-accent';

/**
 * Crypto → USDT/USDC → networks list → one network's page (name, large QR, warning, address).
 * Nothing here credits a balance.
 */
export function CryptoPayPanel({ onBack }: { onBack: () => void }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [assets, setAssets] = useState<CryptoAsset[] | null>(null);
  const [networks, setNetworks] = useState<CryptoNetwork[]>([]);
  const [failed, setFailed] = useState(false);
  const [symbol, setSymbol] = useState<string | null>(null);
  const [networkId, setNetworkId] = useState<string | null>(null);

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
  const selected = rows.find((row) => row.id === networkId) ?? null;

  const goBack = () => {
    if (selected) {
      setNetworkId(null);
      return;
    }
    if (asset) {
      setSymbol(null);
      return;
    }
    onBack();
  };

  const copy = (address: string) => {
    navigator.clipboard?.writeText(address)
      .then(() => addToast(t('payCryptoCopied'), 'success'))
      .catch(() => addToast(t('payCryptoCopyFailed'), 'error'));
  };

  return (
    <div className="screen-list space-y-3">
      <button type="button" onClick={goBack} className="ui-list-link inline-flex items-center gap-2">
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
            <button
              key={item.id}
              type="button"
              onClick={() => { setSymbol(item.symbol); setNetworkId(null); }}
              className={OPTION}
            >
              <Coins aria-hidden="true" size={18} className="shrink-0" />
              <span className="min-w-0 flex-1 text-sm font-bold">{item.symbol}</span>
              <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-muted-foreground" />
            </button>
          ))}
        </div>
      )}

      {asset !== null && selected === null && (
        <div role="group" aria-label={asset.symbol} className="space-y-3">
          <p className="m-0 text-sm font-bold text-foreground">{asset.symbol}</p>
          {rows.length === 0 && <p className={cn(INSET, 'border-border text-muted-foreground')}>{t('payCryptoNoNetworks')}</p>}
          {rows.map((row) => (
            <button key={row.id} type="button" onClick={() => setNetworkId(row.id)} className={OPTION}>
              <span className="min-w-0 flex-1 text-sm font-bold">{row.name}</span>
              <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-muted-foreground" />
            </button>
          ))}
        </div>
      )}

      {asset !== null && selected !== null && (
        <div className="space-y-3">
          <p className="m-0 text-sm font-bold text-foreground">{asset.symbol} / {selected.name}</p>
          <div className="flex justify-center py-2">
            <CryptoQrFrame asset={selected.qr_asset} label={`${asset.symbol} / ${selected.name}`} size="lg" />
          </div>
          <p className={cn(INSET, 'border-error text-error')}>{t('payCryptoWrongNetwork').replace('{symbol}', asset.symbol)}</p>
          <div className="ui-card ui-card--flush">
            <div className="ui-list-row ui-list-row--top">
              <span className="ui-list-main">
                <span className="ui-list-desc">{t('payCryptoCopy')}</span>
                <span className="ui-list-title font-mono">{selected.address}</span>
              </span>
              <button
                type="button"
                onClick={() => copy(selected.address)}
                className="ui-control"
                title={t('payCryptoCopy')}
                aria-label={t('payCryptoCopy')}
              >
                <Copy size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
