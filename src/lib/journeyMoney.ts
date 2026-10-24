/**
 * The Painel de Viagem's money is kept in ONE currency, the plan's own (journey_profiles.budget_currency):
 * the initial budget, every income and every expense are entered in it, and the balance is their sum.
 * Every place that shows one of those amounts — the Controlo Financeiro tab, the low-balance alert on
 * the Início tab — reads it in that currency, never in a fixed one.
 */

/** The plan's currency as an ISO 4217 code, or USD (what a new plan starts with) when it has none. */
export function journeyCurrency(value: unknown): string {
  const code = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z]{3}$/.test(code) ? code.toUpperCase() : 'USD';
}

/** An amount of the journey, in the plan's currency. A code the runtime does not know is written out instead of failing. */
export function formatJourneyMoney(amount: number, currency: unknown, locale = 'pt-BR'): string {
  const code = journeyCurrency(currency);
  const value = Number.isFinite(amount) ? amount : 0;
  try {
    return value.toLocaleString(locale, { style: 'currency', currency: code });
  } catch {
    return `${value.toFixed(2)} ${code}`;
  }
}
