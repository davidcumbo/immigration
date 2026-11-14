/**
 * QR pictures ship inside the app. A network may name one of these keys.
 * Anything else — a URL, a path, a look-alike key — is not an image.
 */
export const CRYPTO_QR_FILES = {
  'usdt-bep20': '/pay-qr/usdt-bep20.jpg',
  'usdt-arbitrum': '/pay-qr/usdt-arbitrum.jpg',
  'usdt-solana': '/pay-qr/usdt-solana.jpg',
  'usdt-trc20': '/pay-qr/usdt-trc20.jpg',
  'usdt-erc20': '/pay-qr/usdt-erc20.jpg',
  'usdc-base': '/pay-qr/usdc-base.jpg',
  'usdc-erc20': '/pay-qr/usdc-erc20.jpg',
  'usdc-sonic': '/pay-qr/usdc-sonic.jpg',
  'usdc-bep20': '/pay-qr/usdc-bep20.jpg',
  'usdc-arbitrum': '/pay-qr/usdc-arbitrum.jpg',
  'usdc-solana': '/pay-qr/usdc-solana.jpg',
  'usdc-sui': '/pay-qr/usdc-sui.jpg',
  'usdc-polygon': '/pay-qr/usdc-polygon.jpg',
} as const;

export type CryptoQrAsset = keyof typeof CRYPTO_QR_FILES;

export const CRYPTO_QR_ASSETS = Object.keys(CRYPTO_QR_FILES) as CryptoQrAsset[];

/** Same-origin picture for a known key, or null. Never builds a URL from the key. */
export function cryptoQrSrc(asset: string | null | undefined): string | null {
  if (!asset || !Object.prototype.hasOwnProperty.call(CRYPTO_QR_FILES, asset)) return null;
  return CRYPTO_QR_FILES[asset as CryptoQrAsset];
}
