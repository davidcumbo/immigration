/**
 * Panfilo.ai — the immigration assistant, in the app.
 * New questions need a network (the brain lives in the immigration-ai
 * Worker). Past conversations are cached in SQLite and readable offline.
 */

import { useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { createApiClient } from '../../lib/api';
import { getAccessToken } from '../../lib/supabase';
import { cleanText, isValidMessageText } from '../../lib/validation';
import { useOffline } from '../../state/offline';
import { EmptyState, PrimaryButton, Screen, TextField, Title } from '../../components/ui';
import { colors, spacing, typeScale } from '../../theme';

const api = createApiClient({ getAccessToken });

const SUGGESTED = [
  'Que documentos preciso para o visto?',
  'Quanto custa mudar-me para o Canadá?',
  'Quanto tempo demora o processo?',
  'Preciso de prova de fundos?',
];

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export default function PanfiloScreen() {
  const db = useSQLiteContext();
  const { online } = useOffline();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    db.getAllAsync<{ id: string; role: string; text: string; created_at: string }>(
      'SELECT * FROM panfilo_messages ORDER BY created_at ASC LIMIT 50',
    )
      .then((rows) =>
        setMessages(
          rows.map((r) => ({
            id: r.id,
            role: r.role === 'assistant' ? 'assistant' : 'user',
            text: r.text,
            createdAt: r.created_at,
          })),
        ),
      )
      .catch(() => undefined);
  }, [db]);

  async function ask(question: string) {
    const text = cleanText(question);
    if (!isValidMessageText(text)) return;
    if (!online) {
      setError('Precisas de rede para perguntar ao Panfilo. As conversas anteriores estão guardadas abaixo.');
      return;
    }
    setError(null);
    setSending(true);
    const userMsg: ChatMessage = { id: `local-${Date.now()}`, role: 'user', text, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, userMsg]);
    setDraft('');
    try {
      const res = await api.post<{ answer: string }>('/api/panfilo/chat', { message: text });
      const answer: ChatMessage = { id: `local-${Date.now()}-a`, role: 'assistant', text: res.answer, createdAt: new Date().toISOString() };
      setMessages((m) => [...m, answer]);
      const now = Date.now();
      await db.runAsync('INSERT INTO panfilo_messages (id, role, text, created_at) VALUES (?, ?, ?, ?)', userMsg.id, 'user', text, userMsg.createdAt);
      await db.runAsync('INSERT INTO panfilo_messages (id, role, text, created_at) VALUES (?, ?, ?, ?)', answer.id, 'assistant', res.answer, answer.createdAt);
      void now;
    } catch {
      setError('Não consegui falar com o Panfilo. Tenta outra vez quando houver rede.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Screen>
      <Title>Panfilo.ai</Title>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>
        Pergunta sobre vistos, documentos, custos e prazos.
      </Text>
      {error ? <Text style={{ color: colors.error, marginBottom: spacing.sm }}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
        {SUGGESTED.map((q) => (
          <Text key={q} onPress={() => ask(q)} style={{ color: colors.accent, borderWidth: 1, borderColor: colors.accent, borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: typeScale.bodySecondary }}>
            {q}
          </Text>
        ))}
      </View>
      {messages.length === 0 ? (
        <EmptyState title="Ainda sem conversa" body="Pergunta ao Panfilo. As tuas conversas ficam guardadas no telemóvel e podes lê-las sem rede." />
      ) : (
        <FlatList
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => (
            <View style={{ alignSelf: item.role === 'user' ? 'flex-end' : 'flex-start', backgroundColor: item.role === 'user' ? colors.accentSoft : colors.surface2, borderRadius: 12, padding: spacing.md, marginBottom: spacing.sm, maxWidth: '85%' }}>
              <Text style={{ color: colors.foreground }}>{item.text}</Text>
            </View>
          )}
        />
      )}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <TextField placeholder="Escreve a tua pergunta…" value={draft} onChangeText={setDraft} multiline />
        <PrimaryButton title={sending ? 'A perguntar…' : 'Perguntar'} onPress={() => ask(draft)} disabled={sending || !isValidMessageText(draft)} />
      </KeyboardAvoidingView>
    </Screen>
  );
}
