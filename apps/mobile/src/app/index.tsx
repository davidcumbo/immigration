import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../state/auth';
import { colors } from '../theme';

/** Gate: loading → spinner; signed in → tabs; otherwise → auth. */
export default function Index() {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (session) return <Redirect href="/(tabs)" />;
  return <Redirect href="/auth" />;
}
