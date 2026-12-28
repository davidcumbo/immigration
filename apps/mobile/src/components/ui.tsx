/**
 * Shared UI primitives — one look everywhere, from the theme tokens.
 * Touch targets are at least 48pt; text never goes below 12pt meta.
 * iOS and Android share these components; platform differences live in
 * `Platform.select` below, never in duplicated screens.
 */

import { Platform, Pressable, StyleSheet, Text, TextInput as RNTextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { colors, radius, spacing, touchTarget, typeScale } from '../theme';

export function Screen({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.screen, style]}>{children}</View>;
}

export function Title({ children }: { children: React.ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Body({ children }: { children: React.ReactNode }) {
  return <Text style={styles.body}>{children}</Text>;
}

export function Meta({ children }: { children: React.ReactNode }) {
  return <Text style={styles.meta}>{children}</Text>;
}

export function PrimaryButton({
  title,
  onPress,
  disabled,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        disabled ? styles.buttonDisabled : undefined,
        pressed ? styles.buttonPressed : undefined,
      ]}
      accessibilityRole="button"
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

export function TextField(props: TextInputProps) {
  return (
    <RNTextInput
      {...props}
      placeholderTextColor={colors.mutedForeground}
      style={[styles.input, props.style]}
      autoCapitalize="none"
      autoCorrect={false}
    />
  );
}

export function OfflineBanner({ pendingCount }: { pendingCount: number }) {
  if (pendingCount === 0) return null;
  return (
    <View style={styles.offlineBanner}>
      <Text style={styles.offlineText}>
        {pendingCount === 1
          ? '1 ação por enviar — envia-se quando houver rede.'
          : `${pendingCount} ações por enviar — enviam-se quando houver rede.`}
      </Text>
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
    paddingTop: Platform.OS === 'ios' ? spacing.lg : spacing.md,
  },
  title: {
    color: colors.foreground,
    fontSize: typeScale.sectionTitle,
    fontWeight: '700',
    lineHeight: typeScale.sectionTitle * 1.2,
    marginBottom: spacing.sm,
  },
  body: {
    color: colors.foreground,
    fontSize: typeScale.body,
    lineHeight: typeScale.body * 1.5,
  },
  meta: {
    color: colors.mutedForeground,
    fontSize: typeScale.meta,
    lineHeight: typeScale.meta * 1.4,
  },
  button: {
    minHeight: touchTarget,
    backgroundColor: colors.cta,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.8 },
  buttonText: {
    color: colors.ctaForeground,
    fontSize: typeScale.button,
    fontWeight: '600',
  },
  input: {
    minHeight: touchTarget,
    backgroundColor: colors.input,
    color: colors.foreground,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: typeScale.input,
    marginBottom: spacing.md,
  },
  offlineBanner: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  offlineText: { color: colors.accent, fontSize: typeScale.bodySecondary },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  emptyTitle: {
    color: colors.foreground,
    fontSize: typeScale.cardTitle,
    fontWeight: '600',
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  emptyBody: { color: colors.mutedForeground, fontSize: typeScale.bodySecondary, textAlign: 'center' },
});
