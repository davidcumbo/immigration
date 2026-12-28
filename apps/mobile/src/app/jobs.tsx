/**
 * Jobs — browse and apply only. Creating jobs is Business, on the web.
 * The list comes from the Worker; applying posts through the Worker.
 */

import { useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { createApiClient } from '../lib/api';
import { getAccessToken } from '../lib/supabase';
import { useOffline } from '../state/offline';
import { EmptyState, Screen, Title } from '../components/ui';
import { colors, spacing, typeScale } from '../theme';

const api = createApiClient({ getAccessToken });

export interface Job { id: string; title: string; company: string; country: string; area: string }

export default function JobsScreen() {
  const { online } = useOffline();
  const [country, setCountry] = useState('');
  const query = useQuery({
    queryKey: ['jobs', country],
    queryFn: () =>
      api.get<{ jobs: Job[] }>(`/api/jobs?country=${encodeURIComponent(country)}`),
    enabled: online,
  });
  const jobs = query.data?.jobs ?? [];

  return (
    <Screen>
      <Title>Empregos</Title>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>
        Ver vagas e candidatar-te. Criar vagas é no Business, no site.
      </Text>
      {['', 'Canadá', 'Portugal', 'EUA'].map((c) => (
        <Text key={c || 'all'} onPress={() => setCountry(c)} style={{ color: country === c ? colors.accent : colors.foreground, paddingVertical: spacing.sm }}>
          {country === c ? '● ' : '○ '}{c || 'Todos os países'}
        </Text>
      ))}
      {jobs.length === 0 ? (
        <EmptyState title={online ? 'Sem vagas' : 'Sem rede'} body={online ? 'Não há vagas para este filtro.' : 'As vagas precisam de rede para carregar.'} />
      ) : (
        <FlatList
          data={jobs}
          keyExtractor={(j) => j.id}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/jobs/[id]', params: { id: item.id } }} asChild>
              <Pressable accessibilityRole="button" style={{ paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ color: colors.foreground, fontSize: typeScale.body, fontWeight: '600' }}>{item.title}</Text>
                <Text style={{ color: colors.mutedForeground }}>{item.company} · {item.country} · {item.area}</Text>
              </Pressable>
            </Link>
          )}
        />
      )}
    </Screen>
  );
}
