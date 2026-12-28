/**
 * Onboarding — 3 steps only: country of origin, destination country,
 * goal (live / work / study). Nothing else is asked up front.
 */

import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { PrimaryButton, Screen, TextField, Title } from '../components/ui';
import { colors, spacing } from '../theme';

const GOALS = ['Viver', 'Trabalhar', 'Estudar'];

export default function OnboardingScreen() {
  const [step, setStep] = useState(0);
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [goal, setGoal] = useState('');

  function next() {
    if (step < 2) setStep(step + 1);
    else router.replace('/(tabs)');
  }

  return (
    <Screen>
      <Title>Começar ({step + 1} de 3)</Title>
      {step === 0 ? (
        <>
          <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>De que país vens?</Text>
          <TextField placeholder="Ex.: Angola" value={origin} onChangeText={setOrigin} />
        </>
      ) : step === 1 ? (
        <>
          <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>Para que país queres ir?</Text>
          <TextField placeholder="Ex.: Canadá" value={destination} onChangeText={setDestination} />
        </>
      ) : (
        <>
          <Text style={{ color: colors.mutedForeground, marginBottom: spacing.md }}>Qual é o teu objetivo?</Text>
          <View style={{ gap: spacing.md }}>
            {GOALS.map((g) => (
              <Text key={g} onPress={() => setGoal(g)} style={{ color: goal === g ? colors.accent : colors.foreground, fontSize: 18, paddingVertical: spacing.sm }}>
                {goal === g ? '● ' : '○ '}{g}
              </Text>
            ))}
          </View>
        </>
      )}
      <View style={{ height: spacing.xl }} />
      <PrimaryButton
        title={step < 2 ? 'Continuar' : 'Entrar no HIMMIH'}
        onPress={next}
        disabled={step === 0 ? origin.trim().length < 2 : step === 1 ? destination.trim().length < 2 : goal.length === 0}
      />
    </Screen>
  );
}
