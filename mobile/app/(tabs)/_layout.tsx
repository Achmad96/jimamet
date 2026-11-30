import type { ComponentProps } from 'react';
import { StyleSheet, Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';

type FeatherName = ComponentProps<typeof Feather>['name'];

function tabIcon(name: FeatherName) {
  return ({ color }: { color: unknown }) => (
    <Feather name={name} size={21} color={typeof color === 'string' ? color : undefined} />
  );
}

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: Platform.OS === 'android',
        tabBarActiveTintColor: '#0d631b',
        tabBarInactiveTintColor: '#525b50',
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabBarLabel,
        tabBarItemStyle: styles.tabBarItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Dashboard',
          tabBarIcon: tabIcon('grid'),
        }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: 'Scan AI',
          tabBarLabel: 'Scan AI',
          tabBarIcon: tabIcon('camera'),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'Histori',
          tabBarLabel: 'Histori',
          tabBarIcon: tabIcon('clock'),
        }}
      />
      <Tabs.Screen
        name="coach"
        options={{
          title: 'NutriCoach',
          tabBarLabel: 'NutriCoach',
          tabBarIcon: tabIcon('message-square'),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profil',
          tabBarLabel: 'Profil',
          tabBarIcon: tabIcon('user'),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: '#ffffff',
    borderTopColor: '#e8eae8',
    borderTopWidth: 1,
    height: Platform.OS === 'ios' ? 84 : 64,
    paddingBottom: Platform.OS === 'ios' ? 24 : 8,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 4,
  },
  tabBarItem: {
    paddingVertical: 2,
  },
  tabBarLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
});
