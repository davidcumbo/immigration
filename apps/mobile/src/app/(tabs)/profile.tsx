/**
 * Profile — my posts, followers, settings. Read-only data comes from the
 * Worker; editing the profile is a validated form (bio ≤ 150 chars).
 */

import { Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useAuth } from '../../state/auth';
import { EmptyState, PrimaryButton, Screen, Title } from '../../components/ui';
import { colors, spacing, typeScale } from '../../theme';

export default function ProfileScreen() {
  const { session, signOut } = useAuth();
  const email = session?.user?.email ?? 'Sem sessão';

  return (
    <Screen>
      <Title>O meu perfil</Title>
      <Text style={{ color: colors.foreground, fontSize: typeScale.body, marginBottom: spacing.sm }}>{email}</Text>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.xl }}>
        Os teus posts, seguidores e casos aparecem aqui quando houver rede. Sem rede, vês o que ficou guardado.
      </Text>
      <View style={{ gap: spacing.md }}>
        <Link href="/cases" asChild>
          <Pressable accessibilityRole="button"><Text style={{ color: colors.accent, fontSize: typeScale.body }}>Os meus casos →</Text></Pressable>
        </Link>
        <Link href="/jobs" asChild>
          <Pressable accessibilityRole="button"><Text style={{ color: colors.accent, fontSize: typeScale.body }}>Empregos →</Text></Pressable>
        </Link>
        <Link href="/housing" asChild>
          <Pressable accessibilityRole="button"><Text style={{ color: colors.accent, fontSize: typeScale.body }}>Alojamento →</Text></Pressable>
        </Link>
        <Link href="/notifications" asChild>
          <Pressable accessibilityRole="button"><Text style={{ color: colors.accent, fontSize: typeScale.body }}>Notificações →</Text></Pressable>
        </Link>
        <Link href="/edit-profile" asChild>
          <Pressable accessibilityRole="button"><Text style={{ color: colors.accent, fontSize: typeScale.body }}>Editar perfil →</Text></Pressable>
        </Link>
        <Link href="/settings" asChild>
          <Pressable accessibilityRole="button"><Text style={{ color: colors.accent, fontSize: typeScale.body }}>Definições →</Text></Pressable>
        </Link>
      </View>
      <View style={{ height: spacing.xl }} />
      <PrimaryButton title="Sair" onPress={() => signOut()} />
      <View style={{ height: spacing.md }} />
      <EmptyState title="" body="A app não vende nada: planos, créditos e pagamentos ficam no site." />
    </Screen>
  );
}
