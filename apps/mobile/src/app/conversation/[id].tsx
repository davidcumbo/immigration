/**
 * One conversation. Messages are cached in SQLite; a message written
 * offline is queued in the outbox and sent on reconnect.
 */

import { useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { buildOutboxItem, enqueue } from '../../offline/outbox';
import { cleanText, isValidMessageText } from '../../lib/validation';
import { EmptyState, PrimaryButton, Screen, TextField } from '../../components/ui';
import { colors, spacing } from '../../theme';

interface Row { id: string; author_id: string; text: string; created_at: string; pending: number }

export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const [messages, setMessages] = useState<Row[]>([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (typeof id !== 'string') return;
    db.getAllAsync<Row>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 100', id)
      .then(setMessages)
      .catch(() => undefined);
  }, [db, id]);

  async function send() {
    const text = cleanText(draft);
    if (!isValidMessageText(text) || typeof id !== 'string') return;
    const localId = `local-${Date.now()}`;
    await db.runAsync(
      'INSERT INTO messages (id, conversation_id, author_id, text, created_at, pending) VALUES (?, ?, ?, ?, ?, 1)',
      localId, id, 'me', text, new Date().toISOString(),
    );
    await enqueue(db, buildOutboxItem('message', { conversationId: id, text, clientId: localId }));
    setMessages((m) => [...m, { id: localId, author_id: 'me', text, created_at: new Date().toISOString(), pending: 1 }]);
    setDraft('');
  }

  return (
    <Screen>
      {messages.length === 0 ? (
        <EmptyState title="Sem mensagens guardadas" body="As mensagens desta conversa aparecem aqui quando houver rede." />
      ) : (
        <FlatList
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => (
            <View style={{ alignSelf: item.author_id === 'me' ? 'flex-end' : 'flex-start', backgroundColor: item.author_id === 'me' ? colors.accentSoft : colors.surface2, borderRadius: 12, padding: spacing.md, marginBottom: spacing.sm, maxWidth: '85%' }}>
              <Text style={{ color: colors.foreground }}>{item.text}</Text>
              {item.pending === 1 ? <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>A enviar…</Text> : null}
            </View>
          )}
        />
      )}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <TextField placeholder="Escreve uma mensagem…" value={draft} onChangeText={setDraft} multiline />
        <PrimaryButton title="Enviar" onPress={send} disabled={!isValidMessageText(draft)} />
      </KeyboardAvoidingView>
    </Screen>
  );
}
