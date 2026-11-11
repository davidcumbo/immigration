/** What the Panfilo.ai for business page reads (business_panfilo_status, the member's conversation). */

export interface PanfiloUsageWindow {
  used: number;
  limit: number;
  remaining: number;
  percent: number;
  resets_at: string | null;
}

/** The organization's allowance (business_ai_usage_state): the platform's caps of its plan, then its credits. */
export interface PanfiloUsage {
  plan: {
    code: string;
    name: string;
    session_window_hours: number;
    session_limit: number;
    weekly_limit: number;
    weekly_advanced_limit: number;
  } | null;
  session: PanfiloUsageWindow;
  week: PanfiloUsageWindow;
  advanced: PanfiloUsageWindow;
  credits: { balance: number };
}

export interface CreditPack {
  code: string;
  name: string;
  credits: number;
  price_cents: number;
  currency: string;
}

export interface CreditRequest {
  id: string;
  pack_name: string;
  credits: number;
  amount_cents: number;
  currency: string;
  reference: string;
  created_at: string;
}

export interface PanfiloStatus {
  /** The switch is on (or the member is HIMMIH staff). */
  enabled: boolean;
  /** The member's role may use it. */
  can_use: boolean;
  /** The organization's plan includes it (always true while plans are off). */
  planned: boolean;
  usage: PanfiloUsage | null;
  can_buy: boolean;
  packs: CreditPack[];
  pending_request: CreditRequest | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Open confirmation cards stored with this answer (reload / retry). */
  proposals?: PanfiloProposal[];
}

export interface PanfiloConversation {
  id: string;
  kind: string;
  messages: ChatMessage[];
}

export interface PanfiloPageData {
  status: PanfiloStatus;
  conversation: PanfiloConversation | null;
  /** The Worker can run Panfilo.ai at all. */
  available: boolean;
}

/** A change Panfilo.ai proposed in this conversation, waiting for the member on a card. */
export interface PanfiloProposal {
  tool: string;
  summary: string;
  args: Record<string, unknown>;
  token: string;
  expiresAt: number;
  target?: string;
}

/** The allowance refusal (HTTP 429), in the shape the server sends it. */
export interface PanfiloLimit {
  type: 'session' | 'week' | 'advanced' | 'credits';
  resetsAt: string | null;
  planName: string | null;
  cost: number;
  balance: number;
}
