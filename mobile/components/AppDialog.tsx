import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Colors, { Fonts } from '@/constants/Colors';
import { AppModal } from '@/components/AppModal';

type FeatherName = ComponentProps<typeof Feather>['name'];

export type DialogTone = 'info' | 'success' | 'warning' | 'danger';

export interface DialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
}

export interface DialogConfig {
  title: string;
  message?: string;
  tone?: DialogTone;
  icon?: FeatherName;
  buttons?: DialogButton[];
}

type DialogListener = (config: DialogConfig) => void;

const listeners = new Set<DialogListener>();

export function showDialog(config: DialogConfig) {
  listeners.forEach((fn) => fn(config));
}

const TONE_META: Record<DialogTone, { icon: FeatherName; color: string; bg: string }> = {
  info: { icon: 'info', color: Colors.primary, bg: Colors.primaryLight },
  success: { icon: 'check-circle', color: Colors.primary, bg: Colors.primaryLight },
  warning: { icon: 'alert-triangle', color: Colors.warning, bg: Colors.warningContainer },
  danger: { icon: 'alert-circle', color: Colors.error, bg: Colors.errorContainer },
};

export function AppDialogProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<DialogConfig[]>([]);
  const [visible, setVisible] = useState(false);
  const closingRef = useRef(false);

  const current = queue[0] ?? null;

  useEffect(() => {
    const listener: DialogListener = (config) => {
      setQueue((prev) => [...prev, config]);
      if (!closingRef.current) {
        setVisible(true);
      }
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const dismiss = (afterClose?: () => void | Promise<void>) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setVisible(false);
    setTimeout(() => {
      closingRef.current = false;
      setQueue((prev) => {
        const next = prev.slice(1);
        if (next.length > 0) setVisible(true);
        return next;
      });
      if (afterClose) void afterClose();
    }, 160);
  };

  const buttons: DialogButton[] =
    current?.buttons && current.buttons.length > 0
      ? current.buttons
      : [{ text: 'OK', style: 'default' }];

  const hasDestructive = buttons.some((b) => b.style === 'destructive');
  const tone: DialogTone = current?.tone ?? (hasDestructive ? 'danger' : 'info');
  const meta = TONE_META[tone];
  const cancelBtn = buttons.find((b) => b.style === 'cancel');

  return (
    <>
      {children}
      <AppModal
        visible={visible && current !== null}
        onClose={() => dismiss(cancelBtn?.onPress)}
        dismissOnBackdrop={Boolean(cancelBtn) || buttons.length === 1}
        cardStyle={styles.dialogMaxWidth}
      >
        {current ? (
          <View style={styles.card}>
            <View style={[styles.iconCircle, { backgroundColor: meta.bg }]}>
              <Feather name={current.icon ?? meta.icon} size={22} color={meta.color} />
            </View>

            <Text style={styles.title}>{current.title}</Text>
            {current.message ? <Text style={styles.message}>{current.message}</Text> : null}

            <View style={[styles.actions, buttons.length > 2 && styles.actionsColumn]}>
              {buttons.map((btn, idx) => {
                const isCancel = btn.style === 'cancel';
                const isDestructive = btn.style === 'destructive';
                const isPrimary = !isCancel && !isDestructive;
                return (
                  <TouchableOpacity
                    key={`${btn.text}-${idx}`}
                    style={[
                      styles.btn,
                      buttons.length <= 2 && styles.btnFlex,
                      isCancel && styles.btnCancel,
                      isPrimary && styles.btnPrimary,
                      isDestructive && styles.btnDestructive,
                    ]}
                    onPress={() => dismiss(btn.onPress)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                  >
                    <Text
                      style={[
                        styles.btnText,
                        isCancel && styles.btnTextCancel,
                        (isPrimary || isDestructive) && styles.btnTextSolid,
                      ]}
                    >
                      {btn.text}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}
      </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  dialogMaxWidth: {
    maxWidth: 340,
  },
  card: {
    backgroundColor: Colors.surfaceCard,
    borderRadius: 18,
    padding: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 10,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  actions: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
  },
  actionsColumn: {
    flexDirection: 'column',
  },
  btn: {
    minHeight: 46,
    borderRadius: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnFlex: {
    flex: 1,
  },
  btnCancel: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  btnPrimary: {
    backgroundColor: Colors.primary,
  },
  btnDestructive: {
    backgroundColor: Colors.error,
  },
  btnText: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  btnTextCancel: {
    color: Colors.textSecondary,
  },
  btnTextSolid: {
    color: '#FFFFFF',
  },
});
