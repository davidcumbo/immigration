/**
 * Create a simple post (text + one photo). Offline: the post is queued
 * in the outbox and published when the network comes back.
 */

import { useState } from 'react';
import { Image, Text } from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useSQLiteContext } from 'expo-sqlite';
import { buildOutboxItem, enqueue } from '../offline/outbox';
import { cleanText, isValidPostText } from '../lib/validation';
import { PrimaryButton, Screen, TextField } from '../components/ui';
import { colors, spacing } from '../theme';

export default function ComposeScreen() {
  const db = useSQLiteContext();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function pickPhoto() {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]) setPhoto(res.assets[0].uri);
  }

  async function publish() {
    const clean = cleanText(text);
    if (!isValidPostText(clean)) return;
    await enqueue(db, buildOutboxItem('post', { text: clean, photoUri: photo }));
    setDone(true);
  }

  if (done) {
    return (
      <Screen>
        <Text style={{ color: colors.foreground, fontSize: 18, marginBottom: spacing.md }}>
          O teu post vai ser publicado quando houver rede.
        </Text>
        <PrimaryButton title="Voltar ao feed" onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <TextField placeholder="Partilha a tua mudança de país…" value={text} onChangeText={setText} multiline numberOfLines={6} />
      {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: 200, borderRadius: 12, marginBottom: spacing.md }} /> : null}
      <PrimaryButton title={photo ? 'Trocar foto' : 'Adicionar foto'} onPress={pickPhoto} />
      <Text style={{ height: spacing.md }} />
      <PrimaryButton title="Publicar" onPress={publish} disabled={!isValidPostText(text)} />
    </Screen>
  );
}
