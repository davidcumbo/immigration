import { Text, View } from 'react-native';
import { useAuth } from '../state/auth';
import { APP_VERSION } from '../config';
import { PrimaryButton, Screen, Title } from '../components/ui';
import { colors, spacing } from '../theme';

export default function SettingsScreen() {
  const { signOut } = useAuth();
  return (
    <Screen>
      <Title>Definições</Title>
      <Text style={{ color: colors.foreground, marginBottom: spacing.sm }}>Idioma: Português</Text>
      <Text style={{ color: colors.foreground, marginBottom: spacing.sm }}>Notificações: ligadas</Text>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.xl }}>
        Sobre, ajuda, termos e privacidade abrem no site, só para ler.
      </Text>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.xl }}>Versão {APP_VERSION}</Text>
      <View style={{ gap: spacing.md }}>
        <PrimaryButton title="Sair da conta" onPress={() => signOut()} />
      </View>
    </Screen>
  );
}
