// The platform's own social currency, earned and spent in the Migrant Market.
//
// The stored currency id stays 'E' — it is the value already written on every
// priced market_items row, so renaming it would orphan existing listings. Only
// the name and symbol shown to people are PanfiloCoins / PpC.
//
// This is NOT the AI credit wallet, which is a separate purchased balance for
// AI usage and lives on /credits.
export const COIN_NAME = 'PanfiloCoins';
export const COIN_SYMBOL = 'PpC';

/** The id persisted on market rows. Display-only code should use COIN_SYMBOL. */
export const COIN_CURRENCY_ID = 'E';

export interface WalletMovement {
  id: string;
  item_name: string;
  price_paid: number;
  created_at: string;
  status: string | null;
  /** 'out' when the holder bought, 'in' when the holder sold. */
  direction: 'in' | 'out';
  counterparty: string | null;
}

export interface WalletOverview {
  balance: number;
  total_earned: number;
  total_spent: number;
  movements: WalletMovement[];
}

/**
 * The wallet, as the server sees it.
 *
 * One round trip, and the holder is derived from the session inside the RPC —
 * no wallet id crosses the wire, so there is nothing for a caller to swap. The
 * browser never computes a balance; it only renders the one it is given.
 */
export async function fetchWalletOverview(): Promise<WalletOverview> {
  const { supabase } = await import('./supabase');
  const { data, error } = await supabase.rpc('wallet_overview', { p_limit: 30 });
  if (error) throw error;
  const row = (data ?? {}) as Partial<WalletOverview>;
  return {
    balance: Number(row.balance ?? 0),
    total_earned: Number(row.total_earned ?? 0),
    total_spent: Number(row.total_spent ?? 0),
    movements: Array.isArray(row.movements) ? row.movements : [],
  };
}

/** Formats an amount as PanfiloCoins, e.g. "PpC 1250.00". */
export function formatCoins(value: number | null | undefined): string {
  return `${COIN_SYMBOL} ${Number(value ?? 0).toFixed(2)}`;
}
