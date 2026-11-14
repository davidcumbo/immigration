/**
 * QR pictures ship inside the app. A network may name one of these keys.
 * Anything else — a URL, a path, a look-alike key — is not an image.
 */
export const CRYPTO_QR_FILES = {
  'usdt-bep20': '/crypto-qr/usdt-bep20.jpg',
  'usdt-arbitrum': '/crypto-qr/usdt-arbitrum.jpg',
  'usdt-solana': '/crypto-qr/usdt-solana.jpg',
  'usdt-trc20': '/crypto-qr/usdt-trc20.jpg',
  'usdt-erc20': '/crypto-qr/usdt-erc20.jpg',
  'usdc-base': '/crypto-qr/usdc-base.jpg',
  'usdc-erc20': '/crypto-qr/usdc-erc20.jpg',
  'usdc-sonic': '/crypto-qr/usdc-sonic.jpg',
  'usdc-bep20': '/crypto-qr/usdc-bep20.jpg',
  'usdc-arbitrum': '/crypto-qr/usdc-arbitrum.jpg',
  'usdc-solana': '/crypto-qr/usdc-solana.jpg',
  'usdc-sui': '/crypto-qr/usdc-sui.jpg',
  'usdc-polygon': '/crypto-qr/usdc-polygon.jpg',
} as const;

export type CryptoQrAsset = keyof typeof CRYPTO_QR_FILES;

export const CRYPTO_QR_ASSETS = Object.keys(CRYPTO_QR_FILES) as CryptoQrAsset[];

/** Same-origin picture for a known key, or null. Never builds a URL from the key. */
export function cryptoQrSrc(asset: string | null | undefined): string | null {
  if (!asset || !Object.prototype.hasOwnProperty.call(CRYPTO_QR_FILES, asset)) return null;
  return CRYPTO_QR_FILES[asset as CryptoQrAsset];
}
