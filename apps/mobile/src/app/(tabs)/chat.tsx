/**
 * Chat — direct messages + group / community conversations by country.
 * Conversations and messages are cached in SQLite and readable offline;
 * a message written offline is queued in the outbox and sent on reconnect.
 */

import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { EmptyState, OfflineBanner, Screen, Title } from '../../components/ui';
import { useOffline } from '../../state/offline';
import { colors, spacing, typeScale } from '../../theme';

interface ConversationRow {
  id: string;
  title: string;
  kind: string;
  last_message: string | null;
  updated_at: string;
}

export default function ChatScreen() {
  const db = useSQLiteContext();
  const { pendingCount } = useOffline();
  const [rows, setRows] = useState<ConversationRow[]>([]);

  useEffect(() => {
    db.getAllAsync<ConversationRow>(
      'SELECT * FROM conversations ORDER BY updated_at DESC LIMIT 50',
    )
      .then(setRows)
      .catch(() => undefined);
  }, [db]);

  return (
    <Screen>
      <Title>Chat</Title>
      <OfflineBanner pendingCount={pendingCount} />
      {rows.length === 0 ? (
        <EmptyState title="Ainda sem conversas" body="As tuas conversas diretas e os teus grupos aparecem aqui. Sem rede, continuas a ler as que já tens guardadas." />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/conversation/[id]', params: { id: item.id } }} asChild>
              <Pressable accessibilityRole="button" style={{ paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ color: colors.foreground, fontSize: typeScale.body, fontWeight: '600' }}>{item.title}</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: typeScale.bodySecondary }} numberOfLines={1}>
                  {item.last_message ?? 'Sem mensagens ainda.'}
                </Text>
              </Pressable>
            </Link>
          )}
        />
      )}
      <View style={{ height: spacing.md }} />
    </Screen>
  );
}
