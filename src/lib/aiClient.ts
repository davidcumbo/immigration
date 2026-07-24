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
// Attaches the current Supabase access token so the server can authenticate
// the user and enforce per-user rate limits.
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
