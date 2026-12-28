import { useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { createApiClient } from '../lib/api';
import { getAccessToken } from '../lib/supabase';
import { cleanText, isValidBio } from '../lib/validation';
import { PrimaryButton, Screen, TextField, Title } from '../components/ui';
import { colors, spacing } from '../theme';

const api = createApiClient({ getAccessToken });

export default function EditProfileScreen() {
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    try {
      await api.put('/api/account/profile', { name: cleanText(name), bio: cleanText(bio) });
      setSaved(true);
      setTimeout(() => router.back(), 800);
    } catch {
      setError('Não consegui guardar. Tenta quando houver rede.');
    }
  }

  return (
    <Screen>
      <Title>Editar perfil</Title>
      <TextField placeholder="Nome" value={name} onChangeText={setName} />
      <TextField placeholder="Bio (máx. 150 caracteres)" value={bio} onChangeText={setBio} multiline maxLength={150} />
      {!isValidBio(bio) ? <Text style={{ color: colors.error }}>A bio é demasiado longa.</Text> : null}
      {error ? <Text style={{ color: colors.error, marginBottom: spacing.md }}>{error}</Text> : null}
      {saved ? <Text style={{ color: colors.success, marginBottom: spacing.md }}>Guardado.</Text> : null}
      <PrimaryButton title="Guardar" onPress={save} disabled={!isValidBio(bio) || name.trim().length < 2} />
    </Screen>
  );
}
