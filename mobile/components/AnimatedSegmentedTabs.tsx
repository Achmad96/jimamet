import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Colors, { Fonts } from '@/constants/Colors';

type FeatherName = ComponentProps<typeof Feather>['name'];

export interface SegmentedTabItem<T extends string> {
  key: T;
  label: string;
  icon?: FeatherName;
}

interface AnimatedSegmentedTabsProps<T extends string> {
  items: readonly SegmentedTabItem<T>[];
  activeKey: T;
  onChange: (key: T) => void;
  style?: StyleProp<ViewStyle>;
  variant?: 'surface' | 'card';
}

const PAD = 4;

export function AnimatedSegmentedTabs<T extends string>({
  items,
  activeKey,
  onChange,
  style,
  variant = 'surface',
}: AnimatedSegmentedTabsProps<T>) {
  const [containerWidth, setContainerWidth] = useState(0);
  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.key === activeKey)
  );
  const translateX = useRef(new Animated.Value(0)).current;
  const hasMeasuredRef = useRef(false);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((val) => {
        reducedMotionRef.current = val;
      })
      .catch(() => {});
  }, []);

  const segmentWidth = containerWidth > PAD * 2 ? (containerWidth - PAD * 2) / items.length : 0;

  useEffect(() => {
    if (segmentWidth <= 0) return;
    const target = activeIndex * segmentWidth;
    if (!hasMeasuredRef.current || reducedMotionRef.current) {
      hasMeasuredRef.current = true;
      translateX.setValue(target);
      return;
    }
    Animated.spring(translateX, {
      toValue: target,
      damping: 20,
      stiffness: 240,
      mass: 0.8,
      useNativeDriver: true,
    }).start();
  }, [activeIndex, segmentWidth, translateX]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w !== containerWidth) {
      setContainerWidth(w);
    }
  };

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.container,
        variant === 'card' && styles.containerCard,
        style,
      ]}
    >
      {segmentWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.indicator,
            variant === 'card' && styles.indicatorTinted,
            {
              width: segmentWidth,
              transform: [{ translateX }],
            },
          ]}
        />
      )}

      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <TouchableOpacity
            key={item.key}
            style={styles.tab}
            onPress={() => onChange(item.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            activeOpacity={0.8}
          >
            {item.icon ? (
              <Feather
                name={item.icon}
                size={15}
                color={active ? Colors.primary : Colors.textMuted}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={[styles.tabText, active && styles.tabTextActive]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function AnimatedSwitchPanel({
  activeKey,
  children,
  style,
}: {
  activeKey: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const isFirstRef = useRef(true);

  useEffect(() => {
    if (isFirstRef.current) {
      isFirstRef.current = false;
      return;
    }

    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (cancelled || reduced) return;
        opacity.setValue(0);
        translateY.setValue(8);
        Animated.parallel([
          Animated.timing(opacity, {
            toValue: 1,
            duration: 210,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: 0,
            duration: 230,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeKey, opacity, translateY]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    position: 'relative',
    backgroundColor: Colors.surface,
    borderRadius: 10,
    padding: PAD,
  },
  containerCard: {
    backgroundColor: Colors.surfaceCard,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  indicator: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: 8,
    backgroundColor: Colors.surfaceCard,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  indicatorTinted: {
    backgroundColor: Colors.primaryLight,
    shadowOpacity: 0,
    elevation: 0,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 6,
    borderRadius: 8,
    zIndex: 1,
  },
  tabText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.textMuted,
  },
  tabTextActive: {
    fontFamily: Fonts.semiBold,
    color: Colors.primary,
  },
});
