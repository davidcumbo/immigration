export type CryptoChainKind = 'evm' | 'solana' | 'sui' | 'tron';

const ADDRESS: Record<CryptoChainKind, RegExp> = {
  evm: /^0x[0-9a-fA-F]{40}$/,
  solana: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  sui: /^0x[0-9a-fA-F]{64}$/,
  tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
};

export function isCryptoChainKind(value: string): value is CryptoChainKind {
  return value === 'evm' || value === 'solana' || value === 'sui' || value === 'tron';
}

/** Exact charset and length for the chain. Spaces, symbols and look-alike letters fail. */
export function isCryptoAddress(kind: string, address: string): boolean {
  if (!isCryptoChainKind(kind)) return false;
  return ADDRESS[kind].test(address);
}
