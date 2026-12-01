import type { ComponentProps } from 'react';
import { StyleSheet, Platform, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors, { Fonts } from '@/constants/Colors';

type FeatherName = ComponentProps<typeof Feather>['name'];

function tabIcon(name: FeatherName) {
  return ({ color, focused }: { color: unknown; focused: boolean }) => (
    <View style={styles.iconWrap}>
      <Feather name={name} size={21} color={typeof color === 'string' ? color : undefined} />
      {focused ? <View style={styles.activeDot} /> : null}
    </View>
  );
}

function scanFabIcon({ focused }: { focused: boolean }) {
  return (
    <View style={[styles.scanFabRing, focused && styles.scanFabRingFocused]}>
      <LinearGradient
        colors={Colors.primaryGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.scanFabCircle}
      >
        <Feather name="camera" size={23} color="#FFFFFF" />
      </LinearGradient>
    </View>
  );
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'ios' ? 20 : 8);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: Platform.OS === 'android',
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarStyle: [
          styles.tabBar,
          {
            height: 60 + bottomPad,
            paddingBottom: bottomPad,
          },
        ],
        tabBarLabelStyle: styles.tabBarLabel,
        tabBarItemStyle: styles.tabBarItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarLabel: 'Dashboard',
          tabBarIcon: tabIcon('home'),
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
        name="scan"
        options={{
          title: 'Scan AI',
          tabBarLabel: 'Scan AI',
          tabBarIcon: scanFabIcon,
          tabBarLabelStyle: [styles.tabBarLabel, styles.scanTabLabel],
        }}
      />
      <Tabs.Screen
        name="coach"
        options={{
          title: 'NutriCoach',
          tabBarLabel: 'NutriCoach',
          tabBarIcon: tabIcon('message-circle'),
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
    backgroundColor: Colors.surfaceCard,
    borderTopColor: Colors.border,
    borderTopWidth: 1,
    paddingTop: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 8,
  },
  tabBarItem: {
    paddingVertical: 2,
  },
  tabBarLabel: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    marginTop: 2,
  },
  scanTabLabel: {
    fontFamily: Fonts.semiBold,
    marginTop: 4,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  activeDot: {
    width: 14,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.primaryAccent,
  },
  scanFabRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.surfaceCard,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -24,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 6,
  },
  scanFabRingFocused: {
    borderWidth: 2,
    borderColor: Colors.primarySoft,
  },
  scanFabCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
