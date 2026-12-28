/**
 * My travel cases — read-only list. Cached in SQLite, readable offline.
 * Creating and managing cases stays on the web / Business.
 */

import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { EmptyState, Screen, Title } from '../components/ui';
import { colors, spacing, typeScale } from '../theme';

interface CaseRow { id: string; title: string; kind: string; status: string; next_step: string | null; updated_at: string }

export default function CasesScreen() {
  const db = useSQLiteContext();
  const [rows, setRows] = useState<CaseRow[]>([]);

  useEffect(() => {
    db.getAllAsync<CaseRow>('SELECT * FROM cases ORDER BY updated_at DESC LIMIT 50')
      .then(setRows)
      .catch(() => undefined);
  }, [db]);

  return (
    <Screen>
      <Title>Os meus casos</Title>
      {rows.length === 0 ? (
        <EmptyState title="Sem casos guardados" body="Os teus processos de viagem aparecem aqui. Criar e gerir casos faz-se no site." />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/cases/[id]', params: { id: item.id } }} asChild>
              <Pressable accessibilityRole="button" style={{ paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ color: colors.foreground, fontSize: typeScale.body, fontWeight: '600' }}>{item.title}</Text>
                <Text style={{ color: colors.mutedForeground }}>{item.kind} · {item.status}</Text>
              </Pressable>
            </Link>
          )}
        />
      )}
    </Screen>
  );
}
