import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Animated,
  AccessibilityInfo,
  Keyboard,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import {
  apiListCoachSessions,
  apiCreateCoachSession,
  apiGetCoachSession,
  apiDeleteCoachSession,
  apiSendCoachMessage,
  apiCreateConsultation,
  apiDeleteConsultation,
  apiListConsultations,
  apiSendChat,
} from '@/lib/api';
import {
  CoachSessionItem,
  MessageItem,
  ConsultationItem,
  buildReferralMessage,
  formatConsultationPreview,
  formatDateTimeWib,
  formatTime,
  getConsultationStatusMeta,
} from '@/components/coach/types';
import { SessionHistoryModal } from '@/components/coach/SessionHistoryModal';
import { ConsultationRoom } from '@/components/coach/ConsultationRoom';

const quickReplies = [
  'Analisis nutrisi hari ini',
  'Rekomendasi makan malam',
  'Tips diet sehat',
  'Saya punya keluhan kesehatan',
];

function createWelcomeMessage(): MessageItem {
  return {
    id: 'welcome',
    sender: 'ai',
    message:
      'Halo! Saya NutriCoach AI, asisten nutrisi klinis Anda. Bagaimana saya bisa membantu pola makan atau kesehatan Anda hari ini?',
    sent_at: new Date().toISOString(),
  };
}

function renderFormattedText(text: string, isUser: boolean) {
  const parts = text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g);
  return (
    <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextAi]}>
      {parts.map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <Text key={index} style={{ fontWeight: '700' }}>
              {part.slice(2, -2)}
            </Text>
          );
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return (
            <Text key={index} style={{ fontStyle: 'italic' }}>
              {part.slice(1, -1)}
            </Text>
          );
        }
        // Clean stray unclosed bold markers from older truncated replies
        return part.replace(/\*\*/g, '');
      })}
    </Text>
  );
}

function TypingBubble() {
  const dots = useRef([new Animated.Value(0.35), new Animated.Value(0.35), new Animated.Value(0.35)]).current;

  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    let active = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!active || reduced) return;
        anim = Animated.loop(
          Animated.stagger(
            160,
            dots.map((val) =>
              Animated.sequence([
                Animated.timing(val, { toValue: 1, duration: 320, useNativeDriver: true }),
                Animated.timing(val, { toValue: 0.35, duration: 320, useNativeDriver: true }),
              ])
            )
          )
        );
        anim.start();
      })
      .catch(() => {});

    return () => {
      active = false;
      anim?.stop();
    };
  }, [dots]);

  return (
    <View style={[styles.messageRow, styles.messageRowAi]} accessibilityLiveRegion="polite">
      <View style={styles.avatarAi}>
        <Feather name="activity" size={16} color="#0d631b" />
      </View>
      <View style={[styles.bubble, styles.bubbleAi, styles.typingBubble]}>
        <Text style={styles.bubbleAuthor}>NutriCoach AI</Text>
        <View style={styles.typingRow}>
          <View style={styles.typingDots}>
            {dots.map((opacity, idx) => (
              <Animated.View key={idx} style={[styles.typingDot, { opacity }]} />
            ))}
          </View>
          <Text style={styles.typingText}>Menyusun jawaban...</Text>
        </View>
      </View>
    </View>
  );
}

export default function CoachScreen() {
  const [viewMode, setViewMode] = useState<'coach' | 'consultation'>('coach');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<CoachSessionItem[]>([]);
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [consultations, setConsultations] = useState<ConsultationItem[]>([]);
  const [consultationError, setConsultationError] = useState<string | null>(null);
  const [deletingConsultationId, setDeletingConsultationId] = useState<string | null>(null);
  const [selectedConsultationId, setSelectedConsultationId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [switchingSession, setSwitchingSession] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [referringId, setReferringId] = useState<string | null>(null);
  const [referredIds, setReferredIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const activeSessionRef = useRef<string | null>(null);
  const sessionsRef = useRef<CoachSessionItem[]>([]);
  sessionsRef.current = sessions;

  const selectedConsultation =
    consultations.find((c) => c.id === selectedConsultationId) || null;

  const loadConsultations = useCallback(async () => {
    try {
      const res = await apiListConsultations();
      if (res.ok && Array.isArray(res.data)) {
        setConsultations(res.data);
        setConsultationError(null);
      } else {
        setConsultationError(res.data?.error || 'Gagal memuat daftar konsultasi Ahli Gizi.');
      }
    } catch {
      setConsultationError('Tidak dapat terhubung ke server untuk memuat konsultasi.');
    }
  }, []);

  const loadSessions = useCallback(async (currentSessionId?: string | null) => {
    try {
      const sessionRes = await apiListCoachSessions();
      if (sessionRes.ok && Array.isArray(sessionRes.data)) {
        setSessions(sessionRes.data);
        const targetId = currentSessionId ?? activeSessionRef.current;
        if (sessionRes.data.length > 0 && !targetId) {
          const first = sessionRes.data[0];
          activeSessionRef.current = first.id;
          setSessionId(first.id);
          const detail = await apiGetCoachSession(first.id);
          if (activeSessionRef.current !== first.id) return;
          if (detail.ok && Array.isArray(detail.data?.messages) && detail.data.messages.length > 0) {
            setMessages(detail.data.messages);
          } else {
            setMessages([createWelcomeMessage()]);
          }
        } else if (sessionRes.data.length === 0) {
          activeSessionRef.current = null;
          setSessionId(null);
          setMessages([createWelcomeMessage()]);
        }
      }
    } catch (e) {
      console.warn('Init coach error:', e);
    }
  }, [sessionId]);

  useEffect(() => {
    let active = true;
    Promise.all([loadSessions(null), loadConsultations()]).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep consultation count and status fresh whenever returning from another tab
  useFocusEffect(
    useCallback(() => {
      loadConsultations();
    }, [loadConsultations])
  );

  useEffect(() => {
    if (viewMode === 'consultation') {
      loadConsultations();
    }
  }, [viewMode, loadConsultations]);

  useEffect(() => {
    if (viewMode !== 'coach') return;
    const event = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const sub = Keyboard.addListener(event, () => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
    return () => sub.remove();
  }, [viewMode]);

  const onRefreshChat = async () => {
    setRefreshing(true);
    await Promise.all([loadSessions(), loadConsultations()]);
    if (sessionId) {
      const detail = await apiGetCoachSession(sessionId);
      if (detail.ok && Array.isArray(detail.data?.messages)) {
        setMessages(detail.data.messages.length > 0 ? detail.data.messages : [createWelcomeMessage()]);
      }
    }
    setRefreshing(false);
  };

  const onRefreshConsultations = async () => {
    setRefreshing(true);
    await loadConsultations();
    setRefreshing(false);
  };

  const openHistoryModal = () => {
    setHistoryModalVisible(true);
    apiListCoachSessions()
      .then((res) => {
        if (res.ok && Array.isArray(res.data)) setSessions(res.data);
      })
      .catch(() => {});
  };

  const hasUserMessages = messages.some((m) => m.sender === 'user');

  const createNewSession = async (confirm = true) => {
    if (creatingSession || sending) return;

    if (sessionId && !hasUserMessages) {
      setHistoryModalVisible(false);
      setMessages([createWelcomeMessage()]);
      return;
    }

    const doCreate = async () => {
      if (creatingSession) return;
      try {
        setCreatingSession(true);
        const created = await apiCreateCoachSession('Sesi NutriCoach');
        if (created.ok && created.data?.id) {
          const newSess = created.data;
          activeSessionRef.current = newSess.id;
          setSessionId(newSess.id);
          setSessions((prev) => [newSess, ...prev.filter((s) => s.id !== newSess.id)]);
          setMessages([createWelcomeMessage()]);
          setHistoryModalVisible(false);
        } else {
          Alert.alert('Error', created.data?.error || 'Gagal membuat sesi baru.');
        }
      } catch {
        Alert.alert('Error', 'Gagal membuat sesi baru.');
      } finally {
        setCreatingSession(false);
      }
    };

    if (confirm && hasUserMessages) {
      Alert.alert(
        'Mulai Sesi Baru?',
        'Riwayat percakapan saat ini akan disimpan dan sesi baru yang bersih akan dimulai.',
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Sesi Baru', onPress: doCreate },
        ]
      );
    } else {
      await doCreate();
    }
  };

  const selectSession = async (id: string) => {
    setHistoryModalVisible(false);
    if (id === activeSessionRef.current) return;
    activeSessionRef.current = id;
    setSwitchingSession(true);
    setSessionId(id);
    try {
      const detail = await apiGetCoachSession(id);
      if (activeSessionRef.current !== id) return;
      if (detail.ok && Array.isArray(detail.data?.messages)) {
        setMessages(detail.data.messages.length > 0 ? detail.data.messages : [createWelcomeMessage()]);
      } else {
        Alert.alert('Error', detail.data?.error || 'Gagal memuat sesi percakapan.');
      }
    } catch {
      if (activeSessionRef.current === id) {
        Alert.alert('Error', 'Gagal memuat sesi percakapan.');
      }
    } finally {
      if (activeSessionRef.current === id) setSwitchingSession(false);
    }
  };

  const handleDeleteSession = (id: string) => {
    if (deletingSessionId) return;
    Alert.alert('Hapus Sesi?', 'Riwayat chat sesi ini akan dihapus permanen.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setDeletingSessionId(id);
          try {
            const { ok } = await apiDeleteCoachSession(id);
            if (!ok) {
              Alert.alert('Error', 'Gagal menghapus sesi.');
              return;
            }
            const remaining = sessionsRef.current.filter((s) => s.id !== id);
            setSessions(remaining);
            if (activeSessionRef.current === id) {
              if (remaining.length > 0) {
                await selectSession(remaining[0].id);
              } else {
                activeSessionRef.current = null;
                setSessionId(null);
                setMessages([createWelcomeMessage()]);
                setHistoryModalVisible(false);
              }
            }
          } catch {
            Alert.alert('Error', 'Gagal menghapus sesi.');
          } finally {
            setDeletingSessionId(null);
          }
        },
      },
    ]);
  };

  const handleSend = async (customText?: string) => {
    const textToSend = (customText ?? input).trim();
    if (!textToSend || sending || creatingSession) return;

    const userMsg: MessageItem = {
      id: String(Date.now()),
      sender: 'user',
      message: textToSend,
      sent_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput('');
    setSending(true);

    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 100);

    let activeId = activeSessionRef.current;
    try {
      if (!activeId) {
        const created = await apiCreateCoachSession('Sesi NutriCoach');
        if (!created.ok || !created.data?.id) {
          throw new Error(created.data?.error || 'Gagal membuat sesi chat.');
        }
        activeId = String(created.data.id);
        activeSessionRef.current = activeId;
        setSessionId(activeId);
        setSessions((prev) => [created.data, ...prev]);
      }

      const { ok, data } = await apiSendCoachMessage(activeId, textToSend);
      if (data?.session?.id) {
        setSessions((prev) => [data.session, ...prev.filter((s) => s.id !== data.session.id)]);
      }
      if (activeSessionRef.current !== activeId) return;

      const replyText = data?.reply;
      if (ok && replyText) {
        const aiMsg: MessageItem = {
          id: String(Date.now() + 1),
          sender: 'ai',
          message: replyText,
          needs_consultation: data.needs_consultation,
          sent_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, aiMsg]);
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        if (!customText) setInput(textToSend);
        Alert.alert('Error', data?.error || 'NutriCoach tidak merespons.');
      }
    } catch (err: any) {
      if (!activeId || activeSessionRef.current === activeId) {
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        if (!customText) setInput(textToSend);
        Alert.alert('Koneksi Error', err?.message || 'Gagal mengirim pesan ke server AI.');
      }
    } finally {
      setSending(false);
      if (!activeId || activeSessionRef.current === activeId) {
        setTimeout(() => {
          scrollRef.current?.scrollToEnd({ animated: true });
        }, 100);
      }
    }
  };

  const handleReferToNutritionist = async (msgId: string, aiMessage: string) => {
    if (referringId || referredIds[msgId]) return;
    try {
      setReferringId(msgId);
      const msgIndex = messages.findIndex((m) => m.id === msgId);
      let userComplaint: string | undefined;
      for (let i = msgIndex - 1; i >= 0; i -= 1) {
        if (messages[i].sender === 'user') {
          userComplaint = messages[i].message;
          break;
        }
      }
      const pesanRujukan = buildReferralMessage(userComplaint, aiMessage);
      const res = await apiCreateConsultation(pesanRujukan);
      if (res.ok && res.data?.id) {
        const consulId = res.data.id;
        setReferredIds((prev) => ({ ...prev, [msgId]: true }));

        await apiSendChat(
          consulId,
          'Halo Ahli Gizi, saya diarahkan oleh NutriCoach AI untuk berkonsultasi mengenai kondisi nutrisi saya.'
        ).catch(() => {});

        const consulRes = await apiListConsultations();
        if (consulRes.ok && Array.isArray(consulRes.data)) {
          setConsultations(consulRes.data);
        } else {
          setConsultations((prev) => [res.data, ...prev]);
        }

        setViewMode('consultation');
        setSelectedConsultationId(consulId);

        Alert.alert(
          'Konsultasi Terhubung!',
          'Permintaan Anda telah diteruskan ke Ahli Gizi klinis dan ruang obrolan langsung telah dibuka.'
        );
      } else {
        Alert.alert('Error', res.data?.error || 'Gagal membuat permintaan konsultasi.');
      }
    } catch {
      Alert.alert('Error', 'Gagal mengajukan rujukan konsultasi.');
    } finally {
      setReferringId(null);
    }
  };

  const handleDeleteConsultation = (consultationId: string) => {
    if (deletingConsultationId) return;
    Alert.alert('Hapus Riwayat Konsultasi?', 'Riwayat konsultasi ini akan dihapus permanen.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setDeletingConsultationId(consultationId);
          try {
            const { ok, data } = await apiDeleteConsultation(consultationId);
            if (!ok) {
              Alert.alert('Error', data?.error || 'Gagal menghapus riwayat konsultasi.');
              return;
            }
            setConsultations((prev) => prev.filter((c) => c.id !== consultationId));
            if (selectedConsultationId === consultationId) {
              setSelectedConsultationId(null);
            }
          } catch {
            Alert.alert('Error', 'Gagal terhubung ke server saat menghapus konsultasi.');
          } finally {
            setDeletingConsultationId(null);
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#0d631b" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <Text style={styles.headerTitle}>NutriCoach AI</Text>

          {viewMode === 'coach' && (
            <View style={styles.headerActions}>
              <TouchableOpacity
                style={styles.historyBtn}
                onPress={openHistoryModal}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Riwayat sesi chat"
              >
                <Feather name="clock" size={14} color="#40493d" />
                <Text style={styles.historyBtnText}>Riwayat</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.newChatBtn, creatingSession && { opacity: 0.6 }]}
                onPress={() => createNewSession(true)}
                activeOpacity={0.8}
                disabled={creatingSession}
                accessibilityRole="button"
                accessibilityLabel="Mulai chat baru"
              >
                <Feather name="plus-circle" size={14} color="#0d631b" />
                <Text style={styles.newChatBtnText}>Chat Baru</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <Text style={styles.headerSubtitle}>Konsultasi gizi berbasis AI klinis & rujukan ahli gizi.</Text>

        {/* View Mode Switcher */}
        <View style={styles.modeTabs}>
          <TouchableOpacity
            style={[styles.modeTab, viewMode === 'coach' && styles.modeTabActive]}
            onPress={() => {
              setViewMode('coach');
              setSelectedConsultationId(null);
            }}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: viewMode === 'coach' }}
          >
            <Text style={[styles.modeTabText, viewMode === 'coach' && styles.modeTabTextActive]}>Chat AI</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeTab, viewMode === 'consultation' && styles.modeTabActive]}
            onPress={() => setViewMode('consultation')}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: viewMode === 'consultation' }}
          >
            <Text style={[styles.modeTabText, viewMode === 'consultation' && styles.modeTabTextActive]}>
              Konsultasi Ahli Gizi ({consultations.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {viewMode === 'coach' ? (
        <>
          <ScrollView
            ref={scrollRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefreshChat}
                colors={['#0d631b']}
                tintColor="#0d631b"
              />
            }
          >
            {switchingSession ? (
              <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                <ActivityIndicator size="small" color="#0d631b" />
              </View>
            ) : (
              messages.map((item) => {
                const isUser = item.sender === 'user';
                const alreadyReferred = Boolean(referredIds[item.id]);
                const isReferring = referringId === item.id;
                return (
                  <View
                    key={item.id}
                    style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowAi]}
                  >
                    {!isUser && (
                      <View style={styles.avatarAi}>
                        <Feather name="activity" size={16} color="#0d631b" />
                      </View>
                    )}

                    <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleAi]}>
                      {!isUser && <Text style={styles.bubbleAuthor}>NutriCoach AI</Text>}
                      {renderFormattedText(item.message, isUser)}

                      {item.needs_consultation && !isUser && (
                        <View style={styles.referralCard}>
                          <View style={styles.referralTop}>
                            <Feather name="alert-triangle" size={16} color="#b45309" />
                            <Text style={styles.referralTitle}>Rujukan Ahli Gizi Diperlukan</Text>
                          </View>
                          <Text style={styles.referralText}>
                            Berdasarkan analisis keluhan klinis Anda, disarankan konsultasi langsung dengan Ahli Gizi.
                          </Text>
                          <TouchableOpacity
                            style={[
                              styles.referButton,
                              alreadyReferred && styles.referButtonDone,
                              (referringId !== null || alreadyReferred) && styles.referButtonDisabled,
                            ]}
                            onPress={() => handleReferToNutritionist(item.id, item.message)}
                            activeOpacity={0.85}
                            disabled={referringId !== null || alreadyReferred}
                            accessibilityRole="button"
                            accessibilityLabel={
                              alreadyReferred ? 'Sudah dirujuk ke Ahli Gizi' : 'Hubungkan ke Ahli Gizi'
                            }
                          >
                            {isReferring ? (
                              <ActivityIndicator size="small" color="#fff" />
                            ) : (
                              <Feather
                                name={alreadyReferred ? 'check-circle' : 'user-check'}
                                size={15}
                                color={alreadyReferred ? '#1b6d24' : '#fff'}
                              />
                            )}
                            <Text
                              style={[
                                styles.referButtonText,
                                alreadyReferred && styles.referButtonTextDone,
                              ]}
                            >
                              {isReferring
                                ? 'Menghubungkan...'
                                : alreadyReferred
                                ? 'Sudah Dirujuk ke Ahli Gizi'
                                : 'Hubungkan ke Ahli Gizi'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      <Text style={[styles.bubbleTime, isUser ? styles.bubbleTimeUser : styles.bubbleTimeAi]}>
                        {formatTime(item.sent_at)}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}

            {sending && <TypingBubble />}
          </ScrollView>

          {!input.trim() && (
            <View style={styles.quickRepliesContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.quickRepliesScroll}
              >
                {quickReplies.map((reply) => (
                  <TouchableOpacity
                    key={reply}
                    style={[styles.quickReplyChip, sending && { opacity: 0.5 }]}
                    onPress={() => handleSend(reply)}
                    activeOpacity={0.8}
                    disabled={sending}
                    hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  >
                    <Text style={styles.quickReplyText}>{reply}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={styles.inputBar}>
            <TextInput
              style={styles.textInput}
              placeholder="Tanyakan pola makan, kalori, atau diet..."
              placeholderTextColor="#525b50"
              value={input}
              onChangeText={setInput}
              autoCapitalize="sentences"
              maxLength={4000}
              multiline
            />
            <TouchableOpacity
              style={[styles.sendButton, (!input.trim() || sending) && styles.sendButtonDisabled]}
              onPress={() => handleSend()}
              disabled={!input.trim() || sending}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Kirim pesan ke NutriCoach AI"
            >
              <Feather name="send" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </>
      ) : selectedConsultation ? (
        <ConsultationRoom
          key={selectedConsultation.id}
          consultation={selectedConsultation}
          onBack={() => setSelectedConsultationId(null)}
          onRefreshStatus={loadConsultations}
        />
      ) : (
        <ScrollView
          style={styles.chatScroll}
          contentContainerStyle={styles.consultationContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefreshConsultations}
              colors={['#0d631b']}
              tintColor="#0d631b"
            />
          }
        >
          {consultationError && (
            <View style={styles.consultationErrorBanner} accessibilityRole="alert">
              <Text style={styles.consultationErrorText}>{consultationError}</Text>
              <TouchableOpacity
                style={styles.consultationRetryBtn}
                onPress={loadConsultations}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Coba muat ulang daftar konsultasi"
              >
                <Text style={styles.consultationRetryText}>Coba Lagi</Text>
              </TouchableOpacity>
            </View>
          )}

          {consultations.length > 0 ? (
            consultations.map((c) => {
              const statusMeta = getConsultationStatusMeta(c);
              const isDeleting = deletingConsultationId === c.id;
              return (
                <View key={c.id} style={styles.consultationCard}>
                  <TouchableOpacity
                    style={styles.consultationCardBody}
                    onPress={() => setSelectedConsultationId(c.id)}
                    activeOpacity={0.8}
                    disabled={isDeleting}
                    accessibilityRole="button"
                    accessibilityLabel={`Buka konsultasi ${statusMeta.label}`}
                  >
                    <View style={styles.consultationTop}>
                      <Text style={styles.consultationDate}>{formatDateTimeWib(c.created_at)}</Text>
                      <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                        <Text style={[styles.statusText, { color: statusMeta.color }]}>
                          {statusMeta.label}
                        </Text>
                      </View>
                    </View>

                    {c.handled_by ? (
                      <View style={styles.handledByBadge}>
                        <Feather name="user-check" size={13} color="#40493d" />
                        <Text style={styles.handledByText}>Ditangani oleh: {c.handled_by}</Text>
                      </View>
                    ) : null}

                    <Text style={styles.consultationMsg} numberOfLines={3}>
                      {formatConsultationPreview(c.coach_message)}
                    </Text>

                    {c.nutritionist_notes?.trim() ? (
                      <View style={styles.notesPreviewBox}>
                        <Feather name="file-text" size={13} color="#1565c0" />
                        <Text style={styles.notesPreviewText} numberOfLines={2}>
                          Catatan Ahli Gizi: {c.nutritionist_notes.trim()}
                        </Text>
                      </View>
                    ) : null}
                  </TouchableOpacity>

                  <View style={styles.consultationCardFooter}>
                    <TouchableOpacity
                      style={styles.openChatBtn}
                      onPress={() => setSelectedConsultationId(c.id)}
                      activeOpacity={0.8}
                      disabled={isDeleting}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.openChatHint,
                          statusMeta.isClosed && styles.openChatHintClosed,
                        ]}
                      >
                        {statusMeta.isClosed ? 'Lihat ringkasan & riwayat' : 'Lanjutkan obrolan'}
                      </Text>
                      <Feather
                        name="chevron-right"
                        size={15}
                        color={statusMeta.isClosed ? '#525b50' : '#0d631b'}
                      />
                    </TouchableOpacity>

                    {statusMeta.isClosed && (
                      <TouchableOpacity
                        style={styles.deleteConsultBtn}
                        onPress={() => handleDeleteConsultation(c.id)}
                        disabled={deletingConsultationId !== null}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Hapus riwayat konsultasi"
                      >
                        {isDeleting ? (
                          <ActivityIndicator size="small" color="#ba1a1a" />
                        ) : (
                          <Feather name="trash-2" size={16} color="#ba1a1a" />
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          ) : !consultationError ? (
            <View style={styles.emptyConsultationCard}>
              <Feather name="user-check" size={36} color="#525b50" />
              <Text style={styles.emptyConsultationTitle}>Belum Ada Rujukan Konsultasi</Text>
              <Text style={styles.emptyConsultationSubtitle}>
                Jika hasil chat Anda memerlukan tindak lanjut medis, tombol rujukan ke Ahli Gizi akan muncul di sini.
              </Text>
            </View>
          ) : null}
        </ScrollView>
      )}

      <SessionHistoryModal
        visible={historyModalVisible}
        sessions={sessions}
        activeSessionId={sessionId}
        deletingSessionId={deletingSessionId}
        creatingSession={creatingSession}
        onClose={() => setHistoryModalVisible(false)}
        onSelectSession={selectSession}
        onDeleteSession={handleDeleteSession}
        onCreateNewSession={() => createNewSession(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9f9f9',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f9f9f9',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
    gap: 8,
  },
  headerTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#1a1c1c',
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 13,
    color: '#40493d',
  },
  historyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f3f3f3',
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 10,
  },
  historyBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#40493d',
  },
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(46,125,50,0.08)',
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 10,
  },
  newChatBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0d631b',
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#eeeeee',
    borderRadius: 10,
    padding: 3,
  },
  modeTab: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  modeTabActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 2,
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#525b50',
  },
  modeTabTextActive: {
    color: '#0d631b',
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    padding: 16,
    paddingBottom: 16,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 14,
    maxWidth: '85%',
  },
  messageRowUser: {
    alignSelf: 'flex-end',
    justifyContent: 'flex-end',
  },
  messageRowAi: {
    alignSelf: 'flex-start',
    justifyContent: 'flex-start',
  },
  avatarAi: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#cbffc2',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginTop: 2,
  },
  bubble: {
    flexShrink: 1,
    borderRadius: 16,
    padding: 14,
    gap: 4,
  },
  typingBubble: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 6,
  },
  typingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  typingDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0d631b',
  },
  typingText: {
    flexShrink: 1,
    fontSize: 13,
    color: '#40493d',
    fontWeight: '500',
  },
  bubbleUser: {
    backgroundColor: '#0d631b',
    borderBottomRightRadius: 4,
  },
  bubbleAi: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderBottomLeftRadius: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  bubbleAuthor: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0d631b',
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  bubbleTextUser: {
    color: '#ffffff',
  },
  bubbleTextAi: {
    color: '#1a1c1c',
  },
  bubbleTime: {
    fontSize: 10,
    marginTop: 2,
    alignSelf: 'flex-end',
  },
  bubbleTimeUser: {
    color: 'rgba(255,255,255,0.75)',
  },
  bubbleTimeAi: {
    color: '#525b50',
  },
  referralCard: {
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    gap: 8,
  },
  referralTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  referralTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
  },
  referralText: {
    fontSize: 12,
    color: '#78350f',
    lineHeight: 17,
  },
  referButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0d631b',
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    borderRadius: 10,
  },
  referButtonDone: {
    backgroundColor: '#e8f5e9',
    borderWidth: 1,
    borderColor: '#c8e6c9',
  },
  referButtonDisabled: {
    opacity: 0.75,
  },
  referButtonText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
    textAlign: 'center',
  },
  referButtonTextDone: {
    color: '#1b6d24',
  },
  quickRepliesContainer: {
    paddingVertical: 8,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#f3f3f3',
  },
  quickRepliesScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  quickReplyChip: {
    backgroundColor: '#f3f3f3',
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: '#e8e8e8',
  },
  quickReplyText: {
    fontSize: 12,
    color: '#40493d',
    fontWeight: '500',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    paddingHorizontal: 16,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e8e8e8',
    gap: 10,
  },
  textInput: {
    flex: 1,
    backgroundColor: '#f9f9f9',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1a1c1c',
    maxHeight: 100,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#0d631b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },
  consultationContent: {
    padding: 16,
    gap: 12,
  },
  consultationErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  consultationErrorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: '#991b1b',
  },
  consultationRetryBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#991b1b',
    backgroundColor: '#ffffff',
  },
  consultationRetryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991b1b',
  },
  consultationCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  consultationCardBody: {
    gap: 10,
  },
  consultationTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  consultationDate: {
    fontSize: 12,
    fontWeight: '500',
    color: '#525b50',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  handledByBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  handledByText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#40493d',
  },
  consultationMsg: {
    fontSize: 13,
    color: '#1a1c1c',
    lineHeight: 19,
  },
  notesPreviewBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  notesPreviewText: {
    flex: 1,
    fontSize: 12,
    color: '#1e3a8a',
    lineHeight: 17,
  },
  consultationCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f3f3f3',
  },
  openChatBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  openChatHint: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0d631b',
  },
  openChatHintClosed: {
    color: '#525b50',
  },
  deleteConsultBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#fef2f2',
  },
  emptyConsultationCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyConsultationTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  emptyConsultationSubtitle: {
    fontSize: 13,
    color: '#525b50',
    textAlign: 'center',
  },
});
