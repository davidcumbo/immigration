import { useCallback, useEffect, useState } from 'react';
import { Coins, Copy, Pencil, Plus } from 'lucide-react';
import { DashCard } from '../../dashboard/DashKit';
import { SecurityCodeGate } from '../console/SecurityCodeGate';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { CRYPTO_QR_ASSETS } from '../../lib/cryptoQr';
import { isCryptoAddress, isCryptoChainKind, type CryptoChainKind } from '../../lib/cryptoAddress';
import * as fin from '../../lib/financeClient';
import { cn } from '../../lib/utils';
import { CryptoQrFrame } from '../payments/CryptoQrFrame';

const REASONS: Record<string, string> = {
  locked: 'Código bloqueado por tentativas falhadas. Espera 15 minutos.',
  no_code: 'Define primeiro o código de segurança das criptomoedas.',
  invalid_code: 'Código de segurança incorreto.',
  invalid_address: 'Esse endereço não pertence à rede escolhida.',
  invalid_qr: 'Esse código QR não faz parte da aplicação.',
  invalid_asset: 'Símbolo ou nome inválido.',
  invalid_network: 'Nome da rede inválido.',
  duplicate: 'Já existe uma entrada com esse nome.',
  not_found: 'Registo não encontrado.',
};

function reasonText(reason: string | undefined): string {
  return (reason && REASONS[reason]) || 'Não foi possível guardar.';
}

/**
 * Finance tab: coins, networks, addresses and which bundled QR each network shows.
 * Every save asks for the crypto security code. The server checks the address again.
 */
export function CryptoWalletsSection({ canManage }: { canManage: boolean }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [assets, setAssets] = useState<fin.CryptoAsset[]>([]);
  const [networks, setNetworks] = useState<fin.CryptoNetwork[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [assetForm, setAssetForm] = useState<{ id: string | null; symbol: string; name: string } | null>(null);
  const [networkForm, setNetworkForm] = useState<{
    id: string | null; assetId: string; name: string; chainKind: CryptoChainKind; address: string; qrAsset: string;
  } | null>(null);
  const [addressError, setAddressError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextAssets, nextNetworks] = await Promise.all([fin.listCryptoAssets(), fin.listCryptoNetworks()]);
      setAssets(nextAssets);
      setNetworks(nextNetworks);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveAsset = async (code: string) => {
    if (!assetForm) return { ok: false, reason: 'invalid_asset' };
    setSaving(true);
    try {
      const result = await fin.upsertCryptoAsset({ ...assetForm, securityCode: code });
      if (!result.ok) { addToast(reasonText(result.reason), 'error'); return result; }
      addToast(t('finCryptoSaved') || 'Criptomoeda guardada.', 'success');
      setAssetForm(null);
      await load();
      return result;
    } finally { setSaving(false); }
  };

  const saveNetwork = async (code: string) => {
    if (!networkForm) return { ok: false, reason: 'invalid_network' };
    if (!isCryptoAddress(networkForm.chainKind, networkForm.address.trim())) {
      setAddressError(true);
      return { ok: false, reason: 'invalid_address' };
    }
    setAddressError(false);
    setSaving(true);
    try {
      const result = await fin.upsertCryptoNetwork({
        id: networkForm.id,
        assetId: networkForm.assetId,
        name: networkForm.name,
        chainKind: networkForm.chainKind,
        address: networkForm.address.trim(),
        qrAsset: networkForm.qrAsset || null,
        securityCode: code,
      });
      if (!result.ok) { addToast(reasonText(result.reason), 'error'); return result; }
      addToast(t('finCryptoNetworkSaved') || 'Rede guardada.', 'success');
      setNetworkForm(null);
      await load();
      return result;
    } finally { setSaving(false); }
  };

  const toggleAsset = async (asset: fin.CryptoAsset, code: string) => {
    setSaving(true);
    try {
      const result = await fin.setCryptoAssetActive(asset.id, !asset.is_active, code);
      if (result.ok) await load();
      else addToast(reasonText(result.reason), 'error');
      return result;
    } finally { setSaving(false); }
  };

  const toggleNetwork = async (network: fin.CryptoNetwork, code: string) => {
    setSaving(true);
    try {
      const result = await fin.setCryptoNetworkActive(network.id, !network.is_active, code);
      if (result.ok) await load();
      else addToast(reasonText(result.reason), 'error');
      return result;
    } finally { setSaving(false); }
  };

  if (loading) return null;

  return (
    <>
      <DashCard
        span={12}
        index={0}
        title={<span className="inline-flex items-center gap-2"><Coins size={16} aria-hidden="true" />{t('finCrypto') || 'Criptomoedas'}</span>}
        description={t('finCryptoHint') || 'Moedas, redes, endereços e o código QR de cada rede. Cada alteração pede o código de segurança.'}
        action={canManage && (
          <span className="flex gap-2">
            <button type="button" className="dash-btn dash-btn--ink" onClick={() => setAssetForm({ id: null, symbol: '', name: '' })}>
              <Plus size={14} aria-hidden="true" /> {t('finCryptoAdd') || 'Moeda'}
            </button>
            <button
              type="button"
              className="dash-btn"
              disabled={assets.length === 0}
              onClick={() => setNetworkForm({
                id: null, assetId: assets[0]?.id ?? '', name: '', chainKind: 'evm', address: '', qrAsset: '',
              })}
            >
              <Plus size={14} aria-hidden="true" /> {t('finCryptoAddNetwork') || 'Rede'}
            </button>
          </span>
        )}
      >
        {assets.length === 0 ? (
          <p className="dash-empty">{t('finCryptoEmpty') || 'Nenhuma criptomoeda.'}</p>
        ) : (
          <ul className="dash-rows">
            {assets.map((asset) => (
              <li key={asset.id}>
                <div className="dash-row dash-row--wrap fin-row--top">
                  <div className={cn('dash-row-main', !asset.is_active && 'fin-off')}>
                    <span className="dash-row-title">{asset.symbol}</span>
                    <span className="dash-row-desc">{asset.name}</span>
                  </div>
                  {canManage && (
                    <div className="dash-row-actions">
                      <button type="button" className="dash-btn" onClick={() => setAssetForm({ id: asset.id, symbol: asset.symbol, name: asset.name })}>
                        <Pencil size={14} aria-hidden="true" /> {t('finEdit') || 'Editar'}
                      </button>
                      <GateButton
                        label={asset.is_active ? (t('finDeactivate') || 'Desativar') : (t('finActivate') || 'Ativar')}
                        saving={saving}
                        onConfirm={(code) => toggleAsset(asset, code)}
                      />
                    </div>
                  )}
                </div>
                <ul className="dash-rows">
                  {networks.filter((network) => network.asset_id === asset.id).map((network) => (
                    <li key={network.id} className="dash-row dash-row--wrap">
                      <CryptoQrFrame asset={network.qr_asset} label={`${asset.symbol} / ${network.name}`} />
                      <div className={cn('dash-row-main', !network.is_active && 'fin-off')}>
                        <span className="dash-row-title">{asset.symbol} / {network.name}</span>
                        <span className="flex items-start gap-2">
                          <span className="fin-mono min-w-0 break-all">{network.address}</span>
                          <button
                            type="button"
                            className="dash-btn shrink-0"
                            aria-label={t('payCryptoCopy') || 'Copiar endereço'}
                            onClick={() => {
                              navigator.clipboard?.writeText(network.address)
                                .then(() => addToast(t('payCryptoCopied') || 'Endereço copiado.', 'success'))
                                .catch(() => addToast(t('payCryptoCopyFailed') || 'Não foi possível copiar o endereço.', 'error'));
                            }}
                          >
                            <Copy size={14} aria-hidden="true" /> {t('payCryptoCopy') || 'Copiar endereço'}
                          </button>
                        </span>
                      </div>
                      {canManage && (
                        <div className="dash-row-actions">
                          <button
                            type="button"
                            className="dash-btn"
                            onClick={() => setNetworkForm({
                              id: network.id,
                              assetId: network.asset_id,
                              name: network.name,
                              chainKind: isCryptoChainKind(network.chain_kind) ? network.chain_kind : 'evm',
                              address: network.address,
                              qrAsset: network.qr_asset ?? '',
                            })}
                          >
                            <Pencil size={14} aria-hidden="true" /> {t('finEdit') || 'Editar'}
                          </button>
                          <GateButton
                            label={network.is_active ? (t('finDeactivate') || 'Desativar') : (t('finActivate') || 'Ativar')}
                            saving={saving}
                            onConfirm={(code) => toggleNetwork(network, code)}
                          />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </DashCard>

      {assetForm && canManage && (
        <DashCard span={12} index={1} title={assetForm.id ? (t('finCryptoEdit') || 'Editar moeda') : (t('finCryptoAdd') || 'Moeda')}>
          <div className="dash-form">
            <label className="dash-field">
              <span className="dash-field-label">{t('finCryptoSymbol') || 'Símbolo'}</span>
              <input value={assetForm.symbol} onChange={(e) => setAssetForm({ ...assetForm, symbol: e.target.value.toUpperCase() })} className="dash-input" maxLength={12} />
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCryptoName') || 'Nome'}</span>
              <input value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className="dash-input" maxLength={40} />
            </label>
            <div className="dash-field dash-field--wide">
              <SecurityCodeGate securityKey="financial_crypto" confirmLabel={t('finCryptoSave') || 'Guardar'} busy={saving} onConfirm={saveAsset} />
            </div>
            <button type="button" className="dash-btn" onClick={() => setAssetForm(null)}>{t('cancel') || 'Cancelar'}</button>
          </div>
        </DashCard>
      )}

      {networkForm && canManage && (
        <DashCard span={12} index={2} title={networkForm.id ? (t('finCryptoEditNetwork') || 'Editar rede') : (t('finCryptoAddNetwork') || 'Rede')}>
          <div className="dash-form">
            <label className="dash-field">
              <span className="dash-field-label">{t('finCrypto') || 'Criptomoedas'}</span>
              <select value={networkForm.assetId} onChange={(e) => setNetworkForm({ ...networkForm, assetId: e.target.value })} className="dash-input">
                {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.symbol}</option>)}
              </select>
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCryptoNetwork') || 'Rede'}</span>
              <input value={networkForm.name} onChange={(e) => setNetworkForm({ ...networkForm, name: e.target.value })} className="dash-input" maxLength={64} />
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCryptoChain') || 'Tipo de endereço'}</span>
              <select
                value={networkForm.chainKind}
                onChange={(e) => setNetworkForm({ ...networkForm, chainKind: e.target.value as CryptoChainKind })}
                className="dash-input"
              >
                <option value="evm">EVM (Base, Ethereum, Sonic, Arbitrum, BNB, Polygon)</option>
                <option value="solana">Solana</option>
                <option value="sui">Sui</option>
                <option value="tron">Tron</option>
              </select>
            </label>
            <label className="dash-field dash-field--wide">
              <span className="dash-field-label">{t('finCryptoAddress') || 'Endereço'}</span>
              <input
                value={networkForm.address}
                onChange={(e) => { setAddressError(false); setNetworkForm({ ...networkForm, address: e.target.value }); }}
                className="dash-input"
                spellCheck={false}
                autoComplete="off"
              />
              {addressError && <span className="text-xs font-semibold text-error">{REASONS.invalid_address}</span>}
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCryptoQr') || 'Código QR'}</span>
              <select value={networkForm.qrAsset} onChange={(e) => setNetworkForm({ ...networkForm, qrAsset: e.target.value })} className="dash-input">
                <option value="">{t('finCryptoQrLater') || 'Sem imagem'}</option>
                {CRYPTO_QR_ASSETS.map((key) => <option key={key} value={key}>{key}</option>)}
              </select>
            </label>
            <CryptoQrFrame asset={networkForm.qrAsset || null} label={t('finCryptoQr') || 'Código QR'} />
            <div className="dash-field dash-field--wide">
              <SecurityCodeGate securityKey="financial_crypto" confirmLabel={t('finCryptoSave') || 'Guardar'} busy={saving} onConfirm={saveNetwork} />
            </div>
            <button type="button" className="dash-btn" onClick={() => { setNetworkForm(null); setAddressError(false); }}>{t('cancel') || 'Cancelar'}</button>
          </div>
        </DashCard>
      )}
    </>
  );
}

function GateButton({
  label, saving, onConfirm,
}: {
  label: string;
  saving: boolean;
  onConfirm: (code: string) => Promise<fin.SecureActionResult>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="dash-btn" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{label}</button>
      {open && (
        <SecurityCodeGate
          securityKey="financial_crypto"
          confirmLabel={label}
          busy={saving}
          onConfirm={async (code) => {
            const result = await onConfirm(code);
            if (result.ok) setOpen(false);
            return result;
          }}
        />
      )}
    </>
  );
}
