import { useState } from 'react';
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { createApiClient } from '../../lib/api';
import { getAccessToken } from '../../lib/supabase';
import { PrimaryButton, Screen, Title } from '../../components/ui';
import { colors, spacing } from '../../theme';

const api = createApiClient({ getAccessToken });

export default function JobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    if (typeof id !== 'string') return;
    try {
      await api.post('/api/jobs/apply', { jobId: id });
      setApplied(true);
    } catch {
      setError('Não consegui enviar a candidatura. Tenta quando houver rede.');
    }
  }

  return (
    <Screen>
      <Title>Vaga</Title>
      <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>
        O detalhe completo desta vaga carrega do servidor. A candidatura é enviada através do Worker.
      </Text>
      {error ? <Text style={{ color: colors.error, marginBottom: spacing.md }}>{error}</Text> : null}
      {applied ? (
        <Text style={{ color: colors.success }}>Candidatura enviada. Boa sorte!</Text>
      ) : (
        <PrimaryButton title="Candidatar-me" onPress={apply} />
      )}
    </Screen>
  );
}
