import { useEffect, useRef, type ComponentProps } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
} from 'react-native';
import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors, { Fonts } from '@/constants/Colors';

type FeatherName = ComponentProps<typeof Feather>['name'];

function AnimatedTabButton(props: Record<string, any>) {
  const { children, style, onPressIn, onPressOut, ...rest } = props;
  const pressScale = useRef(new Animated.Value(1)).current;
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((val) => {
        reducedMotionRef.current = val;
      })
      .catch(() => {});
  }, []);

  const handlePressIn = (e: GestureResponderEvent) => {
    if (!reducedMotionRef.current) {
      Animated.spring(pressScale, {
        toValue: 0.9,
        damping: 18,
        stiffness: 320,
        mass: 0.6,
        useNativeDriver: true,
      }).start();
    }
    onPressIn?.(e);
  };

  const handlePressOut = (e: GestureResponderEvent) => {
    if (!reducedMotionRef.current) {
      Animated.spring(pressScale, {
        toValue: 1,
        damping: 14,
        stiffness: 260,
        mass: 0.65,
        useNativeDriver: true,
      }).start();
    }
    onPressOut?.(e);
  };

  return (
    <Pressable
      {...rest}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={style}
    >
      <Animated.View style={[styles.tabButtonInner, { transform: [{ scale: pressScale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

function AnimatedTabIcon({
  name,
  color,
  focused,
}: {
  name: FeatherName;
  color: unknown;
  focused: boolean;
}) {
  const progress = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(progress, {
      toValue: focused ? 1 : 0,
      damping: 16,
      stiffness: 220,
      mass: 0.7,
      useNativeDriver: true,
    }).start();
  }, [focused, progress]);

  const iconScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.12],
  });

  const iconTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -2],
  });

  return (
    <Animated.View style={styles.iconWrap}>
      <Animated.View style={{ transform: [{ scale: iconScale }, { translateY: iconTranslateY }] }}>
        <Feather name={name} size={21} color={typeof color === 'string' ? color : undefined} />
      </Animated.View>
      <Animated.View
        style={[
          styles.activeDot,
          {
            opacity: progress,
            transform: [{ scaleX: progress }],
          },
        ]}
      />
    </Animated.View>
  );
}

function tabIcon(name: FeatherName) {
  return ({ color, focused }: { color: unknown; focused: boolean }) => (
    <AnimatedTabIcon name={name} color={color} focused={focused} />
  );
}

function AnimatedScanFab({ focused }: { focused: boolean }) {
  const scale = useRef(new Animated.Value(focused ? 1.06 : 1)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: focused ? 1.07 : 1,
      damping: 14,
      stiffness: 220,
      mass: 0.75,
      useNativeDriver: true,
    }).start();
  }, [focused, scale]);

  return (
    <Animated.View
      style={[
        styles.scanFabRing,
        focused && styles.scanFabRingFocused,
        { transform: [{ scale }] },
      ]}
    >
      <LinearGradient
        colors={Colors.primaryGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.scanFabCircle}
      >
        <Feather name="camera" size={23} color="#FFFFFF" />
      </LinearGradient>
    </Animated.View>
  );
}

function scanFabIcon({ focused }: { focused: boolean }) {
  return <AnimatedScanFab focused={focused} />;
}

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'ios' ? 20 : 8);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        animation: 'none',
        tabBarButton: (props) => <AnimatedTabButton {...props} />,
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
  tabButtonInner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
