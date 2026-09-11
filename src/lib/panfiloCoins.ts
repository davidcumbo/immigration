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
