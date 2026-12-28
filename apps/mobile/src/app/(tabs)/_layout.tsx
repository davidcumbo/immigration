/**
 * Bottom tabs — the app's main navigation (5 tabs, as approved).
 * iOS and Android share this layout: the tab bar sits above the home
 * indicator / gesture bar on both, and the Android hardware back button
 * is handled by the navigator (back goes to the previous tab/screen,
 * never out of the app by accident).
 */

import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors } from '../../theme';

function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text style={{ color: focused ? colors.accent : colors.mutedForeground, fontSize: 12, fontWeight: focused ? '700' : '400' }}>
      {label}
    </Text>
  );
}

function TabIcon({ icon, focused }: { icon: string; focused: boolean }) {
  return <Text style={{ fontSize: 22, color: focused ? colors.accent : colors.mutedForeground }}>{icon}</Text>;
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 64, paddingBottom: 8, paddingTop: 6 },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.mutedForeground,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Início', tabBarIcon: ({ focused }) => <TabIcon icon="⌂" focused={focused} />, tabBarLabel: ({ focused }) => <TabLabel label="Início" focused={focused} /> }} />
      <Tabs.Screen name="shorts" options={{ title: 'Shorts', tabBarIcon: ({ focused }) => <TabIcon icon="▶" focused={focused} />, tabBarLabel: ({ focused }) => <TabLabel label="Shorts" focused={focused} /> }} />
      <Tabs.Screen name="panfilo" options={{ title: 'Panfilo', tabBarIcon: ({ focused }) => <TabIcon icon="✦" focused={focused} />, tabBarLabel: ({ focused }) => <TabLabel label="Panfilo" focused={focused} /> }} />
      <Tabs.Screen name="chat" options={{ title: 'Chat', tabBarIcon: ({ focused }) => <TabIcon icon="✉" focused={focused} />, tabBarLabel: ({ focused }) => <TabLabel label="Chat" focused={focused} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Perfil', tabBarIcon: ({ focused }) => <TabIcon icon="●" focused={focused} />, tabBarLabel: ({ focused }) => <TabLabel label="Perfil" focused={focused} /> }} />
    </Tabs>
  );
}
