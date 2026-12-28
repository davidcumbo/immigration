import { FlatList, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { createApiClient } from '../lib/api';
import { getAccessToken } from '../lib/supabase';
import { useOffline } from '../state/offline';
import { EmptyState, Screen, Title } from '../components/ui';
import { colors, spacing, typeScale } from '../theme';

const api = createApiClient({ getAccessToken });

export default function NotificationsScreen() {
  const { online } = useOffline();
  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.notifications(),
    enabled: online,
  });
  const items = query.data?.notifications ?? [];

  return (
    <Screen>
      <Title>Notificações</Title>
      {items.length === 0 ? (
        <EmptyState title={online ? 'Sem notificações' : 'Sem rede'} body={online ? 'Quando houver novidades, aparecem aqui.' : 'As notificações guardadas aparecem quando houver rede.'} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => (
            <Text style={{ color: item.read ? colors.mutedForeground : colors.foreground, fontSize: typeScale.body, paddingVertical: spacing.sm }}>
              {item.title} — {item.body}
            </Text>
          )}
        />
      )}
    </Screen>
  );
}
