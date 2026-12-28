import { useState } from 'react';
import { FlatList, Text } from 'react-native';
import { createApiClient } from '../lib/api';
import { getAccessToken } from '../lib/supabase';
import { cleanText } from '../lib/validation';
import { EmptyState, PrimaryButton, Screen, TextField } from '../components/ui';
import { colors, spacing } from '../theme';

const api = createApiClient({ getAccessToken });

interface SearchResult { id: string; title: string; subtitle: string }

export default function SearchScreen() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searched, setSearched] = useState(false);

  async function search() {
    const q = cleanText(query);
    if (q.length < 2) return;
    try {
      const res = await api.get<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}`);
      setResults(res.results ?? []);
    } catch {
      setResults([]);
    }
    setSearched(true);
  }

  return (
    <Screen>
      <TextField placeholder="Pessoas, países, empregos, alojamento…" value={query} onChangeText={setQuery} returnKeyType="search" onSubmitEditing={search} />
      <PrimaryButton title="Pesquisar" onPress={search} disabled={cleanText(query).length < 2} />
      <FlatList
        data={results}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => (
          <Text style={{ color: colors.foreground, paddingVertical: spacing.sm }}>
            {item.title} — <Text style={{ color: colors.mutedForeground }}>{item.subtitle}</Text>
          </Text>
        )}
        ListEmptyComponent={searched ? <EmptyState title="Nada encontrado" body="Tenta outra palavra." /> : undefined}
      />
    </Screen>
  );
}
