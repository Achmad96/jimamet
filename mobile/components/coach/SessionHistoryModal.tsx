import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Colors, { Fonts } from '@/constants/Colors';
import { PrimaryButton } from '@/components/PrimaryButton';
import { CoachSessionItem, formatRelativeTime } from './types';

interface SessionHistoryModalProps {
  visible: boolean;
  sessions: CoachSessionItem[];
  activeSessionId: string | null;
  deletingSessionId: string | null;
  creatingSession: boolean;
  onClose: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onCreateNewSession: () => void;
}

export function SessionHistoryModal({
  visible,
  sessions,
  activeSessionId,
  deletingSessionId,
  creatingSession,
  onClose,
  onSelectSession,
  onDeleteSession,
  onCreateNewSession,
}: SessionHistoryModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Tutup riwayat sesi"
        />
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleRow}>
              <View style={styles.modalIconCircle}>
                <Feather name="clock" size={16} color={Colors.primary} />
              </View>
              <Text style={styles.modalTitle}>Riwayat Sesi Chat AI</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel="Tutup modal riwayat"
            >
              <Feather name="x" size={20} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
            {sessions.length === 0 ? (
              <Text style={styles.emptySessionText}>Belum ada riwayat sesi.</Text>
            ) : (
              sessions.map((s) => {
                const isActive = s.id === activeSessionId;
                const isDeleting = deletingSessionId === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.sessionItem, isActive && styles.sessionItemActive]}
                    onPress={() => onSelectSession(s.id)}
                    activeOpacity={0.75}
                    disabled={isDeleting || creatingSession}
                    accessibilityRole="button"
                    accessibilityLabel={`Buka sesi ${s.title || 'Sesi NutriCoach'}`}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.sessionTitleRow}>
                        <Feather
                          name="message-circle"
                          size={14}
                          color={isActive ? Colors.primary : Colors.textMuted}
                        />
                        <Text
                          style={[styles.sessionItemTitle, isActive && styles.sessionItemTitleActive]}
                          numberOfLines={1}
                        >
                          {s.title || 'Sesi NutriCoach'}
                        </Text>
                      </View>
                      <Text style={styles.sessionItemTime}>
                        {formatRelativeTime(s.updated_at || s.created_at)}
                      </Text>
                    </View>

                    <TouchableOpacity
                      style={styles.deleteSessionBtn}
                      onPress={() => onDeleteSession(s.id)}
                      disabled={deletingSessionId !== null}
                      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Hapus sesi ${s.title || 'Sesi NutriCoach'}`}
                    >
                      {isDeleting ? (
                        <ActivityIndicator size="small" color={Colors.error} />
                      ) : (
                        <Feather name="trash-2" size={16} color={Colors.error} />
                      )}
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          <PrimaryButton
            label={creatingSession ? 'Membuat Sesi...' : 'Mulai Sesi Baru'}
            icon="plus-circle"
            onPress={onCreateNewSession}
            loading={creatingSession}
            style={styles.modalNewChatBtn}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17,20,17,0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: Colors.surfaceCard,
    borderRadius: 16,
    padding: 18,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontFamily: Fonts.semiBold,
    color: Colors.text,
  },
  closeBtn: {
    width: 44,
    height: 44,
    marginRight: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: {
    marginTop: 12,
    maxHeight: 360,
  },
  emptySessionText: {
    textAlign: 'center',
    color: Colors.textMuted,
    fontFamily: Fonts.regular,
    fontSize: 13,
    paddingVertical: 24,
  },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 6,
    minHeight: 54,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginBottom: 8,
  },
  sessionItemActive: {
    backgroundColor: Colors.primaryLight,
    borderColor: Colors.primaryUi,
  },
  sessionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sessionItemTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: Fonts.medium,
    color: Colors.text,
  },
  sessionItemTitleActive: {
    color: Colors.primary,
    fontFamily: Fonts.semiBold,
  },
  sessionItemTime: {
    fontSize: 11,
    fontFamily: Fonts.regular,
    color: Colors.textMuted,
  },
  deleteSessionBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalNewChatBtn: {
    marginTop: 12,
  },
});
