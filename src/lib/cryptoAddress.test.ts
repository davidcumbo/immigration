import { describe, expect, it } from 'vitest';
import { isCryptoAddress } from './cryptoAddress';
import { cryptoQrSrc } from './cryptoQr';

const EVM = '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb';

describe('crypto address shape', () => {
  it('accepts the USDT addresses on their own chains', () => {
    expect(isCryptoAddress('evm', EVM)).toBe(true);
    expect(isCryptoAddress('solana', 'AY75D8P4YjxRntCLFwKYrxPhhN2D5q7PVhYSKBT1t4Lr')).toBe(true);
    expect(isCryptoAddress('tron', 'TWmNB8FnVyyWVjUSxkog3ug7HEMyumkkoa')).toBe(true);
    expect(isCryptoAddress('sui', '0x3531397dc64b891fe2afa7574d9594ef81e60bcb2ae195b78ec39e10e4ecd98b')).toBe(true);
    expect(isCryptoAddress('evm', '0x34e9a833200b6b51c0ded54bcf59b467bd26c80d')).toBe(true);
  });

  it('rejects a swapped chain, a URL, and extra characters', () => {
    expect(isCryptoAddress('tron', EVM)).toBe(false);
    expect(isCryptoAddress('evm', 'https://evil.example/0x' + 'a'.repeat(40))).toBe(false);
    expect(isCryptoAddress('evm', `${EVM} `)).toBe(false);
    expect(isCryptoAddress('solana', '0OIl' + 'a'.repeat(32))).toBe(false);
    expect(isCryptoAddress('btc', EVM)).toBe(false);
    expect(isCryptoAddress('evm', '0x3531397dc64b891fe2afa7574d9594ef81e60bcb2ae195b78ec39e10e4ecd98b')).toBe(false);
    expect(isCryptoAddress('sui', EVM)).toBe(false);
  });
});

describe('crypto QR files', () => {
  it('returns only the bundled picture for a known key', () => {
    expect(cryptoQrSrc('usdt-bep20')).toBe('/crypto-qr/usdt-bep20.jpg');
    expect(cryptoQrSrc('usdc-base')).toBe('/crypto-qr/usdc-base.jpg');
    expect(cryptoQrSrc('usdc-erc20')).toBe('/crypto-qr/usdc-erc20.jpg');
    expect(cryptoQrSrc('usdc-sonic')).toBe('/crypto-qr/usdc-sonic.jpg');
    expect(cryptoQrSrc('usdc-bep20')).toBe('/crypto-qr/usdc-bep20.jpg');
    expect(cryptoQrSrc('usdc-arbitrum')).toBe('/crypto-qr/usdc-arbitrum.jpg');
    expect(cryptoQrSrc('usdc-solana')).toBe('/crypto-qr/usdc-solana.jpg');
    expect(cryptoQrSrc('usdc-sui')).toBe('/crypto-qr/usdc-sui.jpg');
    expect(cryptoQrSrc('usdc-polygon')).toBe('/crypto-qr/usdc-polygon.jpg');
    expect(cryptoQrSrc('https://evil.example/qr.png')).toBeNull();
    expect(cryptoQrSrc('../usdt-bep20')).toBeNull();
    expect(cryptoQrSrc(null)).toBeNull();
  });
});
