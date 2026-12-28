/**
 * Shorts — watch only. Videos never autoplay and never preload: the user
 * taps to play one short at a time, so a weak network is never spent on
 * video nobody asked for. Creation stays on the web.
 */

import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useVideoPlayer, VideoView } from 'expo-video';
import { createApiClient } from '../../lib/api';
import { getAccessToken } from '../../lib/supabase';
import { useOffline } from '../../state/offline';
import { EmptyState, Screen, Title } from '../../components/ui';
import { colors, spacing, typeScale } from '../../theme';

const api = createApiClient({ getAccessToken });

function ShortItem({ videoUrl, caption, authorName, likesCount }: { videoUrl: string; caption: string; authorName: string; likesCount: number }) {
  const [playing, setPlaying] = useState(false);
  const player = useVideoPlayer(videoUrl, (p) => {
    p.loop = true;
  });
  return (
    <View style={{ marginBottom: spacing.xl }}>
      {playing ? (
        <VideoView player={player} style={{ width: '100%', height: 420, borderRadius: 12, backgroundColor: colors.surface2 }} />
      ) : (
        <Pressable
          onPress={() => {
            setPlaying(true);
            player.play();
          }}
          accessibilityRole="button"
          accessibilityLabel={`Ver vídeo de ${authorName}`}
          style={{ width: '100%', height: 420, borderRadius: 12, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontSize: 48, color: colors.accent }}>▶</Text>
          <Text style={{ color: colors.mutedForeground, marginTop: spacing.sm }}>Toca para ver (só gasta dados se vires)</Text>
        </Pressable>
      )}
      <Text style={{ color: colors.foreground, fontSize: typeScale.body, marginTop: spacing.sm }}>{caption}</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: typeScale.meta }}>
        {authorName} · ♥ {likesCount}
      </Text>
    </View>
  );
}

export default function ShortsScreen() {
  const { online } = useOffline();
  const query = useQuery({
    queryKey: ['shorts-viral'],
    queryFn: () => api.viralShorts(),
    enabled: online,
  });

  const shorts = query.data?.shorts ?? [];
  return (
    <Screen>
      <Title>Shorts</Title>
      {!online ? (
        <EmptyState title="Sem rede" body="Os Shorts precisam de rede para ver. O resto da app continua a funcionar offline." />
      ) : query.isLoading ? (
        <Text style={{ color: colors.mutedForeground }}>A carregar…</Text>
      ) : shorts.length === 0 ? (
        <EmptyState title="Ainda não há Shorts" body="Volta mais tarde." />
      ) : (
        <FlatList
          data={shorts}
          keyExtractor={(s) => s.id}
          renderItem={({ item }) => (
            <ShortItem videoUrl={item.videoUrl} caption={item.caption} authorName={item.authorName} likesCount={item.likesCount} />
          )}
        />
      )}
    </Screen>
  );
}
