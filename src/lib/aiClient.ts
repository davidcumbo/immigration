import { supabase } from './supabase';

export interface GenerateParams {
  model?: string;
  contents: any;
  config?: any;
}

export interface GenerateResult {
  text?: string;
  error?: string;
}

// Single entry point for the authenticated Gemini proxy (POST /api/generate).
// Kept ONLY for vision-dependent calls (document/photo image analysis) that a
// text-only chat model cannot perform. Attaches the current Supabase access
// token so the server can authenticate the user and enforce per-user rate limits.
export async function generateAI(params: GenerateParams): Promise<GenerateResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  if (!token) {
    throw new Error('Precisas de iniciar sessão para usar o assistente de IA.');
  }

  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  if (response.status === 429) {
    const info = await response.json().catch(() => ({}));
    const secs = info?.retry_after ? ` (${info.retry_after}s)` : '';
    throw new Error(`Limite de pedidos de IA atingido. Tenta novamente em instantes${secs}.`);
  }

  if (response.status === 401) {
    throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  }

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || 'Erro na resposta do servidor de IA.');
  }

  return await response.json();
}

// --- Cloudflare Workers AI (GLM-4.7-Flash) chat proxy (POST /api/chat) ---
// Used for all text-only AI features: the general support chatbot, the Journey
// interview-simulation chat, document generation, and interview prep.

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequestOptions {
  /** Overrides the backend's default platform-assistant system prompt for this call. */
  system?: string;
  temperature?: number;
  maxTokens?: number;
  /** Requests strict JSON output (OpenAI-compatible `response_format: json_object`). */
  jsonMode?: boolean;
  signal?: AbortSignal;
}

async function chatAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Precisas de iniciar sessão para usar o assistente de IA.');
  }
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function throwChatError(response: Response): Promise<never> {
  if (response.status === 429) {
    const info = await response.json().catch(() => ({}));
    const mins = info?.retry_after ? ` (${Math.max(1, Math.round(info.retry_after / 60))} min)` : '';
    throw new Error(`Limite de mensagens de IA atingido. Tenta novamente em instantes${mins}.`);
  }
  if (response.status === 401) {
    throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  }
  const errData = await response.json().catch(() => ({}));
  throw new Error(errData.error || 'O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.');
}

// Non-streaming one-shot completion — used for document generation, interview
// prep, and any other single-turn (non-conversational) GLM call.
export async function generateWithAI(prompt: string, options: ChatRequestOptions = {}): Promise<string> {
  const headers = await chatAuthHeaders();
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers,
    signal: options.signal,
    body: JSON.stringify({
      messages: [{ role: 'user', content: prompt }],
      system: options.system,
      stream: false,
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      json: options.jsonMode,
    }),
  });

  if (!response.ok) await throwChatError(response);
  const data = await response.json();
  return data.text || '';
}

// Streaming multi-turn chat. Calls onToken as each chunk of text streams in
// from the model, and resolves with the full assembled response text.
export async function streamChat(
  messages: ChatMessage[],
  onToken: (token: string) => void,
  options: ChatRequestOptions = {}
): Promise<string> {
  const headers = await chatAuthHeaders();
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers,
    signal: options.signal,
    body: JSON.stringify({
      messages,
      system: options.system,
      stream: true,
      temperature: options.temperature,
      max_tokens: options.maxTokens,
    }),
  });

  if (!response.ok || !response.body) await throwChatError(response);

  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let full = '';
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        const token = parsed.choices?.[0]?.delta?.content ?? '';
        if (token) {
          full += token;
          onToken(token);
        }
      } catch {
        // Ignore partial/malformed SSE chunks — they complete on the next read.
      }
    }
  }

  return full;
}
