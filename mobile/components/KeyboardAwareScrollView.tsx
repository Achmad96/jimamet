import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  type KeyboardEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

interface KeyboardAwareScrollViewProps extends ScrollViewProps {
  children: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  extraScrollHeight?: number;
  keyboardVerticalOffset?: number;
}

type ScrollViewRef = ComponentRef<typeof ScrollView>;

const focusHandlers = new Set<() => void>();

export function notifyKeyboardInputFocused() {
  focusHandlers.forEach((fn) => fn());
}

export const KeyboardAwareScrollView = forwardRef<ScrollViewRef, KeyboardAwareScrollViewProps>(
  function KeyboardAwareScrollView(
    {
      children,
      containerStyle,
      contentContainerStyle,
      extraScrollHeight = 28,
      keyboardVerticalOffset = 0,
      onScroll,
      scrollEventThrottle = 16,
      keyboardShouldPersistTaps = 'handled',
      ...rest
    },
    forwardedRef
  ) {
    const innerRef = useRef<ScrollViewRef | null>(null);
    const scrollYRef = useRef(0);
    const keyboardTopRef = useRef<number | null>(null);
    const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useImperativeHandle(forwardedRef, () => innerRef.current as ScrollViewRef);

    const scrollFocusedInputIntoView = useCallback(
      (keyboardTop: number) => {
        const focused = TextInput.State.currentlyFocusedInput?.();
        if (!focused || typeof focused.measureInWindow !== 'function') return;

        focused.measureInWindow((_x, y, _width, height) => {
          if (!Number.isFinite(y) || !Number.isFinite(height)) return;
          const inputBottom = y + height + extraScrollHeight;
          if (inputBottom > keyboardTop) {
            const delta = inputBottom - keyboardTop;
            innerRef.current?.scrollTo({
              y: Math.max(0, scrollYRef.current + delta),
              animated: true,
            });
          } else if (y < 72 && scrollYRef.current > 0) {
            innerRef.current?.scrollTo({
              y: Math.max(0, scrollYRef.current - (72 - y)),
              animated: true,
            });
          }
        });
      },
      [extraScrollHeight]
    );

    const scheduleScrollCheck = useCallback(
      (keyboardTop: number) => {
        if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = setTimeout(() => {
          scrollFocusedInputIntoView(keyboardTop);
        }, Platform.OS === 'android' ? 120 : 60);
      },
      [scrollFocusedInputIntoView]
    );

    useEffect(() => {
      const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
      const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

      const onShow = (e: KeyboardEvent) => {
        const top = e.endCoordinates?.screenY;
        if (typeof top === 'number' && top > 0) {
          keyboardTopRef.current = top;
          scheduleScrollCheck(top);
        }
      };

      const onHide = () => {
        keyboardTopRef.current = null;
      };

      const onInputFocus = () => {
        if (keyboardTopRef.current !== null) {
          scheduleScrollCheck(keyboardTopRef.current);
        }
      };

      focusHandlers.add(onInputFocus);
      const subShow = Keyboard.addListener(showEvent, onShow);
      const subHide = Keyboard.addListener(hideEvent, onHide);
      return () => {
        focusHandlers.delete(onInputFocus);
        subShow.remove();
        subHide.remove();
        if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      };
    }, [scheduleScrollCheck]);

    const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollYRef.current = e.nativeEvent.contentOffset.y;
      onScroll?.(e);
    };

    const handleTouchEnd = () => {
      if (keyboardTopRef.current !== null) {
        scheduleScrollCheck(keyboardTopRef.current);
      }
    };

    return (
      <KeyboardAvoidingView
        style={[{ flex: 1 }, containerStyle]}
        behavior="padding"
        keyboardVerticalOffset={keyboardVerticalOffset}
      >
        <ScrollView
          ref={innerRef}
          keyboardShouldPersistTaps={keyboardShouldPersistTaps}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          scrollEventThrottle={scrollEventThrottle}
          onScroll={handleScroll}
          onTouchEnd={handleTouchEnd}
          contentContainerStyle={contentContainerStyle}
          {...rest}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }
);
