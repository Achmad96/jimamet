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
              <Feather name="clock" size={18} color="#0d631b" />
              <Text style={styles.modalTitle}>Riwayat Sesi Chat AI</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Tutup modal riwayat"
            >
              <Feather name="x" size={20} color="#40493d" />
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
                    activeOpacity={0.7}
                    disabled={isDeleting || creatingSession}
                    accessibilityRole="button"
                    accessibilityLabel={`Buka sesi ${s.title || 'Sesi NutriCoach'}`}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.sessionTitleRow}>
                        <Feather name="message-square" size={13} color={isActive ? '#0d631b' : '#525b50'} />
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
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Hapus sesi ${s.title || 'Sesi NutriCoach'}`}
                    >
                      {isDeleting ? (
                        <ActivityIndicator size="small" color="#c62828" />
                      ) : (
                        <Feather name="trash-2" size={16} color="#c62828" />
                      )}
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          <TouchableOpacity
            style={[styles.modalNewChatBtn, creatingSession && { opacity: 0.6 }]}
            onPress={onCreateNewSession}
            disabled={creatingSession}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Mulai sesi chat baru"
          >
            {creatingSession ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Feather name="plus-circle" size={16} color="#fff" />
            )}
            <Text style={styles.modalNewChatText}>
              {creatingSession ? 'Membuat Sesi...' : 'Mulai Sesi Baru'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 18,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  closeBtn: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: {
    marginTop: 10,
    maxHeight: 360,
  },
  emptySessionText: {
    textAlign: 'center',
    color: '#525b50',
    fontSize: 13,
    paddingVertical: 24,
  },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#f0f0f0',
    marginBottom: 8,
  },
  sessionItemActive: {
    backgroundColor: 'rgba(13,99,27,0.05)',
    borderColor: '#0d631b',
  },
  sessionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sessionItemTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  sessionItemTitleActive: {
    color: '#0d631b',
    fontWeight: '700',
  },
  sessionItemTime: {
    fontSize: 11,
    color: '#525b50',
  },
  deleteSessionBtn: {
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalNewChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0d631b',
    minHeight: 46,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 12,
  },
  modalNewChatText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
});
