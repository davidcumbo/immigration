import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useSQLiteContext } from 'expo-sqlite';
import { EmptyState, PrimaryButton, Screen, Title } from '../../components/ui';
import { colors, spacing } from '../../theme';

export default function CaseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const [row, setRow] = useState<{ title: string; kind: string; status: string; next_step: string | null } | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (typeof id !== 'string') return;
    db.getFirstAsync<{ title: string; kind: string; status: string; next_step: string | null }>(
      'SELECT title, kind, status, next_step FROM cases WHERE id = ?', id,
    )
      .then((r) => setRow(r))
      .catch(() => undefined);
  }, [db, id]);

  async function sendDocument() {
    const res = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0].uri);
  }

  if (!row) {
    return <Screen><EmptyState title="Caso não encontrado" body="Pode ainda não estar guardado neste telemóvel." /></Screen>;
  }

  return (
    <Screen>
      <Title>{row.title}</Title>
      <Text style={{ color: colors.foreground }}>{row.kind} · {row.status}</Text>
      {row.next_step ? <Text style={{ color: colors.mutedForeground, marginTop: spacing.md }}>Próximo passo: {row.next_step}</Text> : null}
      {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: 220, borderRadius: 12, marginVertical: spacing.md }} /> : null}
      <View style={{ height: spacing.xl }} />
      <PrimaryButton title={photo ? 'Enviar outro documento' : 'Enviar documento por foto'} onPress={sendDocument} />
      <Text style={{ color: colors.mutedForeground, marginTop: spacing.md }}>
        O documento é enviado quando houver rede. Gerir o caso faz-se no site.
      </Text>
    </Screen>
  );
}
