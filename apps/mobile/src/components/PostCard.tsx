/**
 * One feed post. Images load lazily (the list only renders what is on
 * screen) and at a compressed size; videos never autoplay — the user
 * taps to play, so a weak network is never spent on video the user
 * did not ask for.
 */

import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { colors, radius, spacing, typeScale } from '../theme';
import type { FeedPost } from '../lib/api';

export function PostCard({
  post,
  onLike,
}: {
  post: FeedPost;
  onLike: (post: FeedPost) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarLetter}>
            {post.authorName.slice(0, 1).toUpperCase()}
          </Text>
        </View>
        <View>
          <Text style={styles.author}>{post.authorName}</Text>
          <Text style={styles.date}>{new Date(post.createdAt).toLocaleDateString()}</Text>
        </View>
      </View>
      <Text style={styles.text}>{post.text}</Text>
      {post.imageUrl ? (
        <Image
          source={{ uri: post.imageUrl }}
          style={styles.image}
          resizeMode="cover"
          accessibilityLabel="Foto da publicação"
        />
      ) : null}
      <View style={styles.actions}>
        <Pressable
          onPress={() => onLike(post)}
          accessibilityRole="button"
          accessibilityLabel={post.likedByMe ? 'Já gostaste' : 'Gostar'}
          hitSlop={8}
        >
          <Text style={[styles.action, post.likedByMe ? styles.liked : undefined]}>
            {post.likedByMe ? '♥' : '♡'} {post.likesCount}
          </Text>
        </Pressable>
        <Link href={{ pathname: '/post/[id]', params: { id: post.id } }} asChild>
          <Pressable accessibilityRole="button" hitSlop={8}>
            <Text style={styles.action}>💬 {post.commentsCount}</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  avatarLetter: { color: colors.accent, fontSize: typeScale.cardTitle, fontWeight: '700' },
  author: { color: colors.foreground, fontSize: typeScale.bodySecondary, fontWeight: '600' },
  date: { color: colors.mutedForeground, fontSize: typeScale.meta },
  text: { color: colors.foreground, fontSize: typeScale.body, lineHeight: typeScale.body * 1.5, marginBottom: spacing.sm },
  image: { width: '100%', height: 220, borderRadius: radius.md, marginBottom: spacing.sm, backgroundColor: colors.surface2 },
  actions: { flexDirection: 'row', gap: spacing.xl },
  action: { color: colors.mutedForeground, fontSize: typeScale.bodySecondary },
  liked: { color: colors.hashtag },
});
