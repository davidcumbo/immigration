/**
 * Sign in / sign up. Email + password only in v1 (Apple/Google native
 * sign-in is a follow-up, using the same Supabase Auth). The password
 * is never logged and never stored outside SecureStore's session.
 */

import { useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../state/auth';
import { isValidEmail, isValidPassword } from '../lib/validation';
import { PrimaryButton, Screen, TextField, Title } from '../components/ui';
import { colors, spacing } from '../theme';

export default function AuthScreen() {
  const { signIn, signUp } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const valid = isValidEmail(email) && isValidPassword(password);

  async function submit() {
    setBusy(true);
    setError(null);
    const err = mode === 'in' ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    router.replace(mode === 'up' ? '/onboarding' : '/(tabs)');
  }

  return (
    <Screen>
      <Title>HIMMIH TRIP</Title>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.xl }}>
        Partilha a tua mudança de país com quem já fez o mesmo caminho.
      </Text>
      <TextField placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <TextField placeholder="Palavra-passe (mín. 8 caracteres)" value={password} onChangeText={setPassword} secureTextEntry />
      {error ? <Text style={{ color: colors.error, marginBottom: spacing.md }}>{error}</Text> : null}
      <PrimaryButton title={busy ? 'Aguarda…' : mode === 'in' ? 'Entrar' : 'Criar conta'} onPress={submit} disabled={!valid || busy} />
      <Text onPress={() => setMode(mode === 'in' ? 'up' : 'in')} style={{ color: colors.accent, marginTop: spacing.xl, textAlign: 'center' }}>
        {mode === 'in' ? 'Ainda não tens conta? Criar conta' : 'Já tens conta? Entrar'}
      </Text>
    </Screen>
  );
}
