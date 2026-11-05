import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

/**
 * Card payment for an AI plan: the Worker creates a Stripe Checkout Session from the plan's own
 * price (POST /api/billing/subscribe — the browser only ever sends a plan id) and the member is
 * sent to Stripe. Activation happens on the server, from Stripe's signed webhook, never here.
 * A plan without a Stripe price answers `card_unavailable`: the manual request flow stays.
 */

export class CardCheckoutUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CardCheckoutUnavailableError';
  }
}

const UNAVAILABLE = 'Não foi possível iniciar o pagamento. Tenta novamente.';

export async function startSubscriptionCheckout(planId: string, userId?: string): Promise<string> {
  const token = await freshAccessToken(userId);
  if (!token) throw new Error('Precisas de iniciar sessão.');
  const response = await fetch(platformUrl('/api/billing/subscribe'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan_id: planId }),
  });
  const body = await response.json().catch(() => ({})) as { url?: string; error?: string; code?: string };
  if (response.status === 401) throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  if (body.code === 'card_unavailable') throw new CardCheckoutUnavailableError(body.error || UNAVAILABLE);
  if (!response.ok || typeof body.url !== 'string' || !/^https:\/\/checkout\.stripe\.com\//.test(body.url)) {
    throw new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE);
  }
  return body.url;
}
