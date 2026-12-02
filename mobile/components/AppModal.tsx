import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

interface AppModalProps {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissOnBackdrop?: boolean;
  cardStyle?: StyleProp<ViewStyle>;
  backdropAccessibilityLabel?: string;
}

export function AppModal({
  visible,
  onClose,
  children,
  dismissOnBackdrop = true,
  cardStyle,
  backdropAccessibilityLabel = 'Tutup pop-up',
}: AppModalProps) {
  const [mounted, setMounted] = useState(visible);
  const mountedRef = useRef(visible);
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.94)).current;
  const cardTranslateY = useRef(new Animated.Value(18)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let active = true;

    const runAnimation = async () => {
      let reduced = false;
      try {
        reduced = await AccessibilityInfo.isReduceMotionEnabled();
      } catch {}
      if (!active) return;

      if (visible) {
        mountedRef.current = true;
        setMounted(true);
        if (reduced) {
          backdropOpacity.setValue(1);
          cardOpacity.setValue(1);
          cardScale.setValue(1);
          cardTranslateY.setValue(0);
          return;
        }
        backdropOpacity.setValue(0);
        cardOpacity.setValue(0);
        cardScale.setValue(0.94);
        cardTranslateY.setValue(18);
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: 200,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(cardOpacity, {
            toValue: 1,
            duration: 200,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.spring(cardScale, {
            toValue: 1,
            damping: 20,
            stiffness: 260,
            mass: 0.75,
            useNativeDriver: true,
          }),
          Animated.spring(cardTranslateY, {
            toValue: 0,
            damping: 20,
            stiffness: 260,
            mass: 0.75,
            useNativeDriver: true,
          }),
        ]).start();
      } else if (mountedRef.current) {
        if (reduced) {
          mountedRef.current = false;
          setMounted(false);
          return;
        }
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: 150,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(cardOpacity, {
            toValue: 0,
            duration: 140,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(cardScale, {
            toValue: 0.95,
            duration: 140,
            useNativeDriver: true,
          }),
          Animated.timing(cardTranslateY, {
            toValue: 10,
            duration: 140,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished && active) {
            mountedRef.current = false;
            setMounted(false);
          }
        });
      }
    };

    void runAnimation();
    return () => {
      active = false;
    };
  }, [visible, backdropOpacity, cardOpacity, cardScale, cardTranslateY]);

  if (!mounted) return null;

  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={dismissOnBackdrop ? onClose : undefined}
            accessibilityRole="button"
            accessibilityLabel={backdropAccessibilityLabel}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.cardWrap,
            cardStyle,
            {
              opacity: cardOpacity,
              transform: [{ scale: cardScale }, { translateY: cardTranslateY }],
            },
          ]}
        >
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdrop: {
    backgroundColor: 'rgba(17, 20, 17, 0.5)',
  },
  cardWrap: {
    width: '100%',
    maxWidth: 400,
  },
});
