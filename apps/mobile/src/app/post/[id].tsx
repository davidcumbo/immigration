import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { buildOutboxItem, enqueue } from '../../offline/outbox';
import { cleanText, isValidCommentText } from '../../lib/validation';
import { EmptyState, PrimaryButton, Screen, TextField, Title } from '../../components/ui';
import { colors, spacing } from '../../theme';

export default function PostDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState<string[]>([]);

  async function sendComment() {
    const text = cleanText(comment);
    if (!isValidCommentText(text) || typeof id !== 'string') return;
    await enqueue(db, buildOutboxItem('comment', { postId: id, text }));
    setSent((s) => [...s, text]);
    setComment('');
  }

  return (
    <Screen>
      <Title>Publicação</Title>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>
        Os comentários completos carregam no site; na app vês os mais recentes guardados.
      </Text>
      <FlatList
        data={sent}
        keyExtractor={(t, i) => `${i}-${t}`}
        renderItem={({ item }) => (
          <View style={{ backgroundColor: colors.surface, borderRadius: 12, padding: spacing.md, marginBottom: spacing.sm }}>
            <Text style={{ color: colors.foreground }}>{item}</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>A enviar quando houver rede…</Text>
          </View>
        )}
        ListEmptyComponent={<EmptyState title="Sem comentários guardados" body="Escreve o primeiro." />}
      />
      <TextField placeholder="Escreve um comentário…" value={comment} onChangeText={setComment} multiline />
      <PrimaryButton title="Comentar" onPress={sendComment} disabled={!isValidCommentText(comment)} />
    </Screen>
  );
}
