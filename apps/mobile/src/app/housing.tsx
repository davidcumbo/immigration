import { useState } from 'react';
import { FlatList, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { createApiClient } from '../lib/api';
import { getAccessToken } from '../lib/supabase';
import { useOffline } from '../state/offline';
import { EmptyState, Screen, Title } from '../components/ui';
import { colors, spacing, typeScale } from '../theme';

const api = createApiClient({ getAccessToken });

interface Listing { id: string; title: string; city: string; price: string }

export default function HousingScreen() {
  const { online } = useOffline();
  const [city, setCity] = useState('');
  const query = useQuery({
    queryKey: ['housing', city],
    queryFn: () => api.get<{ listings: Listing[] }>(`/api/housing?city=${encodeURIComponent(city)}`),
    enabled: online,
  });
  const listings = query.data?.listings ?? [];

  return (
    <Screen>
      <Title>Alojamento</Title>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>Ver casas e quartos. Publicar anúncios faz-se no site.</Text>
      {['', 'Toronto', 'Lisboa', 'Nova Iorque'].map((c) => (
        <Text key={c || 'all'} onPress={() => setCity(c)} style={{ color: city === c ? colors.accent : colors.foreground, paddingVertical: spacing.sm }}>
          {city === c ? '● ' : '○ '}{c || 'Todas as cidades'}
        </Text>
      ))}
      {listings.length === 0 ? (
        <EmptyState title={online ? 'Sem alojamento' : 'Sem rede'} body={online ? 'Não há anúncios para este filtro.' : 'O alojamento precisa de rede para carregar.'} />
      ) : (
        <FlatList
          data={listings}
          keyExtractor={(l) => l.id}
          renderItem={({ item }) => (
            <Text style={{ color: colors.foreground, fontSize: typeScale.body, paddingVertical: spacing.md }}>
              {item.title} — {item.city} · {item.price}
            </Text>
          )}
        />
      )}
    </Screen>
  );
}
