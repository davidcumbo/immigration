/**
 * Feed (Início). Worker-first + offline cache:
 * - Online: fetch a page from GET /api/home/page, cache it in SQLite.
 * - Offline: read the cached page from SQLite — the feed still opens.
 * - A like is queued in the outbox when offline and flushed on reconnect.
 * - FlatList with a page size of 10: only what is on screen is rendered.
 */

import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createApiClient, type FeedPost } from '../../lib/api';
import { getAccessToken } from '../../lib/supabase';
import { buildOutboxItem, enqueue } from '../../offline/outbox';
import { cacheFeedPosts, readCachedFeed } from '../../offline/sync';
import { useOffline } from '../../state/offline';
import { PostCard } from '../../components/PostCard';
import { EmptyState, OfflineBanner, Screen, Title } from '../../components/ui';
import { colors, spacing } from '../../theme';

const api = createApiClient({ getAccessToken });

export default function FeedScreen() {
  const db = useSQLiteContext();
  const { online, pendingCount } = useOffline();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);

  const query = useQuery({
    queryKey: ['home-feed', page],
    queryFn: async () => {
      if (!online) {
        const rows = await readCachedFeed(db);
        return {
          posts: rows.map((r) => ({
            id: r.id,
            authorId: r.author_id,
            authorName: r.author_name,
            authorAvatarUrl: r.author_avatar_url,
            text: r.text,
            imageUrl: r.image_url,
            videoUrl: r.video_url,
            likesCount: r.likes_count,
            commentsCount: r.comments_count,
            createdAt: r.created_at,
            likedByMe: r.liked_by_me === 1,
          })) as FeedPost[],
          nextPage: null as number | null,
        };
      }
      const res = await api.homePage(page);
      await cacheFeedPosts(db, res.posts);
      return res;
    },
  });

  const like = useCallback(
    async (post: FeedPost) => {
      if (online) {
        try {
          await api.post('/api/posts/like', { postId: post.id });
        } catch {
          await enqueue(db, buildOutboxItem('like', { postId: post.id }));
        }
      } else {
        await enqueue(db, buildOutboxItem('like', { postId: post.id }));
      }
      queryClient.setQueryData<{ posts: FeedPost[]; nextPage: number | null }>(
        ['home-feed', page],
        (old) =>
          old
            ? {
                ...old,
                posts: old.posts.map((p) =>
                  p.id === post.id
                    ? { ...p, likedByMe: !p.likedByMe, likesCount: p.likesCount + (p.likedByMe ? -1 : 1) }
                    : p,
                ),
              }
            : old,
      );
    },
    [db, online, page, queryClient],
  );

  const posts = query.data?.posts ?? [];

  return (
    <Screen>
      <Title>HIMMIH TRIP</Title>
      <OfflineBanner pendingCount={pendingCount} />
      {!online ? <Text style={{ color: colors.mutedForeground, marginBottom: spacing.sm }}>Estás offline — a ver o feed guardado.</Text> : null}
      <View style={{ flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md }}>
        <Pressable onPress={() => router.push('/search')} accessibilityRole="button">
          <Text style={{ color: colors.accent }}>🔍 Pesquisar</Text>
        </Pressable>
        <Link href="/compose" asChild>
          <Pressable accessibilityRole="button">
            <Text style={{ color: colors.accent }}>＋ Criar post</Text>
          </Pressable>
        </Link>
      </View>
      {query.isLoading ? (
        <Text style={{ color: colors.mutedForeground }}>A carregar o feed…</Text>
      ) : posts.length === 0 ? (
        <EmptyState title="Ainda não há posts" body="Quando houver rede, o feed aparece aqui. Os posts que já viste ficam guardados no telemóvel." />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => <PostCard post={item} onLike={like} />}
          onEndReached={() => {
            if (query.data?.nextPage !== null && query.data?.nextPage !== undefined) {
              setPage(query.data.nextPage);
            }
          }}
          onEndReachedThreshold={0.5}
          refreshControl={
            <RefreshControl
              refreshing={query.isFetching}
              onRefresh={() => {
                void query.refetch();
              }}
              tintColor={colors.accent}
            />
          }
        />
      )}
    </Screen>
  );
}
