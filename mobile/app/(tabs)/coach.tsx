import React, { useState, useEffect, useRef } from 'react';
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
  Modal,
  RefreshControl,
  Animated,
  AccessibilityInfo,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';
import {
  apiListCoachSessions,
  apiCreateCoachSession,
  apiGetCoachSession,
  apiDeleteCoachSession,
  apiSendCoachMessage,
  apiCreateConsultation,
  apiListConsultations,
  apiListChat,
  apiSendChat,
  getWsConsultationUrl,
} from '@/lib/api';

interface CoachSessionItem {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface MessageItem {
  id: string;
  sender: 'user' | 'ai';
  message: string;
  needs_consultation?: boolean;
  sent_at?: string;
}

interface ConsultationItem {
  id: string;
  coach_message: string;
  status: 'pending' | 'completed' | 'cancelled';
  handled_by?: string;
  created_at: string;
}

interface ConsultationChatMessage {
  id: string;
  consultation_id: string;
  sender: 'user' | 'nutritionist';
  message: string;
  sent_at: string;
}

const quickReplies = [
  'Analisis nutrisi hari ini',
  'Rekomendasi makan malam',
  'Tips diet sehat',
  'Saya punya keluhan kesehatan',
];

function formatTime(iso?: string) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function createWelcomeMessage(): MessageItem {
  return {
    id: 'welcome',
    sender: 'ai',
    message:
      'Halo! Saya NutriCoach AI, asisten nutrisi klinis Anda. Bagaimana saya bisa membantu pola makan atau kesehatan Anda hari ini?',
    sent_at: new Date().toISOString(),
  };
}

function formatRelativeTime(iso?: string) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    const now = new Date();
    const diffMs = Math.max(0, now.getTime() - d.getTime());
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Baru saja';
    if (diffMins < 60) return `${diffMins}m lalu`;
    if (diffHours < 24) return `${diffHours}j lalu`;
    if (diffDays === 1) return 'Kemarin';
    return `${diffDays}h lalu`;
  } catch {
    return '';
  }
}

function renderFormattedText(text: string, isUser: boolean) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextAi]}>
      {parts.map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <Text key={index} style={{ fontWeight: '700' }}>
              {part.slice(2, -2)}
            </Text>
          );
        }
        return part;
      })}
    </Text>
  );
}

function TypingBubble() {
  const dots = useRef([new Animated.Value(0.35), new Animated.Value(0.35), new Animated.Value(0.35)]).current;

  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    let active = true;

    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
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
    }).catch(() => {});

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
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [switchingSession, setSwitchingSession] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [referringId, setReferringId] = useState<string | null>(null);
  const scrollRef = useRef<any>(null);

  // Consultation Chat Room state (Pasien ↔ Ahli Gizi)
  const [selectedConsultation, setSelectedConsultation] = useState<ConsultationItem | null>(null);
  const [consultationChats, setConsultationChats] = useState<ConsultationChatMessage[]>([]);
  const [consultationInput, setConsultationInput] = useState('');
  const [consultationLoading, setConsultationLoading] = useState(false);
  const [consultationSending, setConsultationSending] = useState(false);
  const consulScrollRef = useRef<any>(null);

  const loadAllData = async (currentSessionId?: string | null) => {
    try {
      const sessionRes = await apiListCoachSessions();

      if (sessionRes.ok && Array.isArray(sessionRes.data)) {
        setSessions(sessionRes.data);
        const targetId = currentSessionId ?? sessionId;
        if (sessionRes.data.length > 0 && !targetId) {
          const first = sessionRes.data[0];
          setSessionId(first.id);
          const detail = await apiGetCoachSession(first.id);
          if (detail.ok && Array.isArray(detail.data?.messages) && detail.data.messages.length > 0) {
            setMessages(detail.data.messages);
          } else {
            setMessages([createWelcomeMessage()]);
          }
        } else if (sessionRes.data.length === 0) {
          setSessionId(null);
          setMessages([createWelcomeMessage()]);
        }
      }
    } catch (e) {
      console.warn('Init coach error:', e);
    }
  };

  useEffect(() => {
    if (viewMode === 'consultation') {
      apiListConsultations().then((res) => {
        if (res.ok && Array.isArray(res.data)) {
          setConsultations(res.data);
        }
      }).catch(() => {});
    }
  }, [viewMode]);

  useEffect(() => {
    async function init() {
      await loadAllData();
      setLoading(false);
    }
    init();
  }, []);

  const consulWsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  // WebSocket realtime connection with exponential-backoff auto-reconnect
  useEffect(() => {
    if (!selectedConsultation) {
      if (consulWsRef.current) {
        consulWsRef.current.close();
        consulWsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = async () => {
      try {
        const wsUrl = await getWsConsultationUrl(selectedConsultation.id);
        if (cancelled) return;
        const ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          attempt = 0;
          if (!cancelled) setWsConnected(true);
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'chat_message') {
              setConsultationChats((prev) => {
                if (prev.some((m) => m.id === data.id && data.id !== '')) return prev;
                return [
                  ...prev,
                  {
                    id: data.id || `ws-${Date.now()}`,
                    consultation_id: selectedConsultation.id,
                    sender: data.sender,
                    message: data.message,
                    sent_at: data.sent_at || new Date().toISOString(),
                  },
                ];
              });
              setTimeout(() => {
                consulScrollRef.current?.scrollToEnd({ animated: true });
              }, 100);
            }
          } catch {}
        };

        ws.onclose = () => {
          if (cancelled) return;
          setWsConnected(false);
          const delay = Math.min(2000 * Math.pow(2, attempt), 30000);
          attempt += 1;
          reconnectTimer = setTimeout(connect, delay);
        };

        ws.onerror = () => {
          if (!cancelled) setWsConnected(false);
        };

        consulWsRef.current = ws;
      } catch {
        if (cancelled) return;
        setWsConnected(false);
        const delay = Math.min(2000 * Math.pow(2, attempt), 30000);
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (consulWsRef.current) {
        consulWsRef.current.close();
        consulWsRef.current = null;
      }
      setWsConnected(false);
    };
  }, [selectedConsultation?.id]);

  // Fallback polling 4 detik HANYA saat WebSocket terputus
  useEffect(() => {
    if (!selectedConsultation || wsConnected) return;

    const timer = setInterval(async () => {
      try {
        const { ok, data } = await apiListChat(selectedConsultation.id);
        if (ok && Array.isArray(data)) {
          setConsultationChats((prev) => {
            if (data.length !== prev.length) return data;
            return prev;
          });
        }
      } catch {}
    }, 4000);

    return () => clearInterval(timer);
  }, [selectedConsultation, wsConnected]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAllData();
    if (sessionId) {
      const detail = await apiGetCoachSession(sessionId);
      if (detail.ok && Array.isArray(detail.data?.messages)) {
        setMessages(detail.data.messages.length > 0 ? detail.data.messages : [createWelcomeMessage()]);
      }
    }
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

    // Avoid spamming duplicate empty sessions when current session has no messages yet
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
    if (id === sessionId) return;
    setSwitchingSession(true);
    setSessionId(id);
    try {
      const detail = await apiGetCoachSession(id);
      if (detail.ok && Array.isArray(detail.data?.messages)) {
        setMessages(detail.data.messages.length > 0 ? detail.data.messages : [createWelcomeMessage()]);
      } else {
        Alert.alert('Error', detail.data?.error || 'Gagal memuat sesi percakapan.');
      }
    } catch {
      Alert.alert('Error', 'Gagal memuat sesi percakapan.');
    } finally {
      setSwitchingSession(false);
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
            const remaining = sessions.filter((s) => s.id !== id);
            setSessions(remaining);
            if (sessionId === id) {
              if (remaining.length > 0) {
                await selectSession(remaining[0].id);
              } else {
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

    try {
      let activeId: string;
      if (sessionId) {
        activeId = sessionId;
      } else {
        const created = await apiCreateCoachSession('Sesi NutriCoach');
        if (!created.ok || !created.data?.id) {
          throw new Error(created.data?.error || 'Gagal membuat sesi chat.');
        }
        activeId = String(created.data.id);
        setSessionId(activeId);
        setSessions((prev) => [created.data, ...prev]);
      }

      const { ok, data } = await apiSendCoachMessage(activeId, textToSend);
      const replyText = data?.reply || data?.message;
      if (ok && replyText) {
        const aiMsg: MessageItem = {
          id: String(Date.now() + 1),
          sender: 'ai',
          message: replyText,
          needs_consultation: data.needs_consultation,
          sent_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, aiMsg]);
        if (data.session?.id) {
          setSessions((prev) => [data.session, ...prev.filter((s) => s.id !== data.session.id)]);
        } else {
          apiListCoachSessions()
            .then((res) => {
              if (res.ok && Array.isArray(res.data)) setSessions(res.data);
            })
            .catch(() => {});
        }
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        if (!customText) setInput(textToSend);
        Alert.alert('Error', data?.error || 'NutriCoach tidak merespons.');
      }
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
      if (!customText) setInput(textToSend);
      Alert.alert('Koneksi Error', err?.message || 'Gagal mengirim pesan ke server AI.');
    } finally {
      setSending(false);
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  };

  const handleReferToNutritionist = async (msgId: string, aiMessage: string) => {
    if (referringId) return;
    try {
      setReferringId(msgId);
      const pesanRujukan = `Pasien membutuhkan konsultasi terkait riwayat percakapan NutriCoach AI. Konteks: "${aiMessage.substring(0, 70)}..."`;
      const res = await apiCreateConsultation(pesanRujukan);
      if (res.ok && res.data?.id) {
        const consulId = res.data.id;
        // Kirim salam pembuka otomatis dari pasien
        await apiSendChat(
          consulId,
          'Halo Ahli Gizi, saya diarahkan oleh NutriCoach AI untuk berkonsultasi mengenai kondisi nutrisi saya.',
          'user'
        );

        // Ambil update konsultasi
        const consulRes = await apiListConsultations();
        if (consulRes.ok && Array.isArray(consulRes.data)) {
          setConsultations(consulRes.data);
          const targetConsul = consulRes.data.find((c: any) => c.id === consulId) || res.data;
          setViewMode('consultation');
          handleOpenConsultation(targetConsul);
        }

        Alert.alert(
          'Konsultasi Terhubung!',
          'Permintaan Anda telah diteruskan ke Ahli Gizi klinis dan ruang obrolan langsung telah dibuka.'
        );
      } else {
        Alert.alert('Error', 'Gagal membuat permintaan konsultasi.');
      }
    } catch {
      Alert.alert('Error', 'Gagal mengajukan rujukan konsultasi.');
    } finally {
      setReferringId(null);
    }
  };

  // Open Direct Consultation Chat Room
  const handleOpenConsultation = async (consul: ConsultationItem) => {
    setSelectedConsultation(consul);
    setConsultationLoading(true);
    setConsultationChats([]);

    try {
      const { ok, data } = await apiListChat(consul.id);
      if (ok && Array.isArray(data)) {
        setConsultationChats(data);
      }
    } catch {
      console.warn('Failed to load consultation chats');
    } finally {
      setConsultationLoading(false);
      setTimeout(() => {
        consulScrollRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  };

  // Send Direct Message to Nutritionist
  const handleSendConsultationMessage = async () => {
    if (!consultationInput.trim() || !selectedConsultation || consultationSending) return;

    const textToSend = consultationInput.trim();
    const consulId = selectedConsultation.id;
    setConsultationInput('');
    setConsultationSending(true);

    try {
      const { ok, data } = await apiSendChat(consulId, textToSend, 'user');
      if (ok) {
        const realId = data?.id || `local-${Date.now()}`;
        setConsultationChats((prev) => {
          if (prev.some((m) => m.id === realId)) return prev;
          return [
            ...prev,
            {
              id: realId,
              consultation_id: consulId,
              sender: 'user',
              message: data?.message || textToSend,
              sent_at: data?.sent_at || new Date().toISOString(),
            },
          ];
        });
        setTimeout(() => {
          consulScrollRef.current?.scrollToEnd({ animated: true });
        }, 100);
      } else {
        setConsultationInput(textToSend);
        Alert.alert('Error', data?.error || 'Gagal mengirim pesan ke ahli gizi.');
      }
    } catch {
      setConsultationInput(textToSend);
      Alert.alert('Koneksi Error', 'Terjadi gangguan jaringan.');
    } finally {
      setConsultationSending(false);
    }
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
      keyboardVerticalOffset={Platform.OS === 'ios' ? 70 : 0}
    >
      {/* ── Header ── */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <Text style={styles.headerTitle}>NutriCoach AI</Text>

          {/* Action Buttons: Riwayat & Chat Baru */}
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
              setSelectedConsultation(null);
            }}
            activeOpacity={0.8}
          >
            <Text style={[styles.modeTabText, viewMode === 'coach' && styles.modeTabTextActive]}>Chat AI</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeTab, viewMode === 'consultation' && styles.modeTabActive]}
            onPress={() => setViewMode('consultation')}
            activeOpacity={0.8}
          >
            <Text style={[styles.modeTabText, viewMode === 'consultation' && styles.modeTabTextActive]}>
              Konsultasi Ahli Gizi ({consultations.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ═══════════════════════════════════════════ */}
      {/* TAB 1: CHAT AI                              */}
      {/* ═══════════════════════════════════════════ */}
      {viewMode === 'coach' ? (
        <>
          <ScrollView
            ref={scrollRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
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
                            <Feather name="alert-triangle" size={16} color="#d97706" />
                            <Text style={styles.referralTitle}>Rujukan Ahli Gizi Diperlukan</Text>
                          </View>
                          <Text style={styles.referralText}>
                            Berdasarkan analisis keluhan klinis Anda, disarankan konsultasi langsung dengan Ahli Gizi.
                          </Text>
                          <TouchableOpacity
                            style={[styles.referButton, referringId !== null && styles.referButtonDisabled]}
                            onPress={() => handleReferToNutritionist(item.id, item.message)}
                            activeOpacity={0.85}
                            disabled={referringId !== null}
                            accessibilityRole="button"
                            accessibilityLabel="Hubungkan ke Ahli Gizi"
                          >
                            {referringId === item.id ? (
                              <ActivityIndicator size="small" color="#fff" />
                            ) : (
                              <Feather name="user-check" size={15} color="#fff" />
                            )}
                            <Text style={styles.referButtonText}>
                              {referringId === item.id ? 'Menghubungkan...' : 'Hubungkan ke Ahli Gizi'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {/* Timestamp */}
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

          {/* Quick Replies Chips */}
          <View style={styles.quickRepliesContainer}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRepliesScroll}>
              {quickReplies.map((reply) => (
                <TouchableOpacity
                  key={reply}
                  style={[styles.quickReplyChip, sending && { opacity: 0.5 }]}
                  onPress={() => handleSend(reply)}
                  activeOpacity={0.8}
                  disabled={sending}
                >
                  <Text style={styles.quickReplyText}>{reply}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Input Bar */}
          <View style={styles.inputBar}>
            <TextInput
              style={styles.textInput}
              placeholder="Tanyakan pola makan, kalori, atau diet..."
              placeholderTextColor="#707a6c"
              value={input}
              onChangeText={setInput}
              multiline
            />
            <TouchableOpacity
              style={[styles.sendButton, (!input.trim() || sending) && styles.sendButtonDisabled]}
              onPress={() => handleSend()}
              disabled={!input.trim() || sending}
              activeOpacity={0.85}
            >
              <Feather name="send" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </>
      ) : (
        /* ═══════════════════════════════════════════ */
        /* TAB 2: KONSULTASI AHLI GIZI (INTERAKTIF)   */
        /* ═══════════════════════════════════════════ */
        selectedConsultation ? (
          /* Sub-view: Chat Room Pasien ↔ Ahli Gizi */
          <View style={{ flex: 1 }}>
            {/* Room Header with Back Button */}
            <View style={styles.roomHeader}>
              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => setSelectedConsultation(null)}
                activeOpacity={0.8}
              >
                <Feather name="arrow-left" size={18} color="#1a1c1c" />
                <Text style={styles.backBtnText}>Kembali</Text>
              </TouchableOpacity>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <View style={styles.roomBadge}>
                  <Text style={[styles.roomBadgeText, { color: selectedConsultation.status === 'completed' ? '#2e7d32' : '#ff9800' }]}>
                    {selectedConsultation.status === 'completed' ? 'Selesai' : 'Sedang Berlangsung'}
                  </Text>
                </View>
                {selectedConsultation.handled_by ? (
                  <Text style={styles.roomDoctorSub}>🩺 {selectedConsultation.handled_by}</Text>
                ) : null}
              </View>
            </View>

            <ScrollView
              ref={consulScrollRef}
              style={styles.chatScroll}
              contentContainerStyle={styles.chatContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Initial Referral Case Box */}
              <View style={styles.initialCaseBox}>
                <View style={styles.initialCaseTop}>
                  <Text style={styles.initialCaseEmoji}>🩺</Text>
                  <Text style={styles.initialCaseTitle}>Catatan Rujukan Awal</Text>
                </View>
                <Text style={styles.initialCaseMsg}>{selectedConsultation.coach_message}</Text>
              </View>

              {consultationLoading ? (
                <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color="#0d631b" />
                </View>
              ) : consultationChats.length > 0 ? (
                consultationChats.map((msg, index) => {
                  const isUser = msg.sender === 'user';
                  return (
                    <View
                      key={msg.id || index}
                      style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowAi]}
                    >
                      {!isUser && (
                        <View style={styles.avatarDoctor}>
                          <Text style={{ fontSize: 13 }}>🩺</Text>
                        </View>
                      )}

                      <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleDoctor]}>
                        {!isUser && (
                          <Text style={styles.bubbleDoctorAuthor}>
                            {selectedConsultation.handled_by || 'Ahli Gizi Klinis'}
                          </Text>
                        )}
                        <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextAi]}>
                          {msg.message}
                        </Text>
                        <Text style={[styles.bubbleTime, isUser ? styles.bubbleTimeUser : styles.bubbleTimeAi]}>
                          {formatTime(msg.sent_at)}
                        </Text>
                      </View>
                    </View>
                  );
                })
              ) : (
                <View style={styles.waitingDoctorBox}>
                  <Text style={styles.waitingDoctorTitle}>Menunggu Balasan Ahli Gizi 🩺</Text>
                  <Text style={styles.waitingDoctorSubtitle}>
                    Tim Ahli Gizi kami sedang meninjau data nutrisi dan keluhan Anda. Pesan balasan akan muncul secara otomatis.
                  </Text>
                </View>
              )}
            </ScrollView>

            {/* Consultation Reply Bar */}
            {selectedConsultation.status === 'completed' ? (
              <View style={styles.completedNotice}>
                <Feather name="check-circle" size={15} color="#2e7d32" />
                <Text style={styles.completedNoticeText}>Konsultasi ini telah diselesaikan oleh Ahli Gizi.</Text>
              </View>
            ) : (
              <View style={styles.inputBar}>
                <TextInput
                  style={styles.textInput}
                  placeholder="Balas pesan ahli gizi..."
                  placeholderTextColor="#707a6c"
                  value={consultationInput}
                  onChangeText={setConsultationInput}
                  multiline
                />
                <TouchableOpacity
                  style={[styles.sendButton, (!consultationInput.trim() || consultationSending) && styles.sendButtonDisabled]}
                  onPress={handleSendConsultationMessage}
                  disabled={!consultationInput.trim() || consultationSending}
                  activeOpacity={0.85}
                >
                  <Feather name="send" size={18} color="#fff" />
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          /* Consultation Cards List */
          <ScrollView
            style={styles.chatScroll}
            contentContainerStyle={styles.consultationContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={['#0d631b']}
                tintColor="#0d631b"
              />
            }
          >
            {consultations.length > 0 ? (
              consultations.map((c) => {
                const statusColor = c.status === 'completed' ? '#2e7d32' : c.status === 'pending' ? '#ff9800' : '#707a6c';
                const statusLabel = c.status === 'completed' ? 'Selesai' : c.status === 'pending' ? 'Menunggu Balasan' : 'Dibatalkan';

                return (
                  <TouchableOpacity
                    key={c.id}
                    style={styles.consultationCard}
                    onPress={() => handleOpenConsultation(c)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.consultationTop}>
                      <Text style={styles.consultationDate}>
                        {new Date(c.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </Text>
                      <View style={[styles.statusBadge, { backgroundColor: `${statusColor}15` }]}>
                        <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
                      </View>
                    </View>

                    {c.handled_by ? (
                      <View style={styles.handledByBadge}>
                        <Feather name="user-check" size={13} color="#0d631b" />
                        <Text style={styles.handledByText}>Ditangani oleh: {c.handled_by}</Text>
                      </View>
                    ) : null}

                    <Text style={styles.consultationMsg} numberOfLines={3}>{c.coach_message}</Text>

                    <View style={styles.consultationCardFooter}>
                      <Text style={styles.openChatHint}>Ketuk untuk buka obrolan</Text>
                      <Feather name="chevron-right" size={15} color="#0d631b" />
                    </View>
                  </TouchableOpacity>
                );
              })
            ) : (
              <View style={styles.emptyConsultationCard}>
                <Feather name="user-check" size={36} color="#707a6c" />
                <Text style={styles.emptyConsultationTitle}>Belum Ada Rujukan Konsultasi</Text>
                <Text style={styles.emptyConsultationSubtitle}>
                  Jika hasil chat Anda memerlukan tindak lanjut medis, tombol rujukan ke Ahli Gizi akan muncul di sini.
                </Text>
              </View>
            )}
          </ScrollView>
        )
      )}

      {/* ═══════════════════════════════════════════ */}
      {/* MODAL: RIWAYAT SESI CHAT AI (DRAWER-STYLE) */}
      {/* ═══════════════════════════════════════════ */}
      <Modal
        visible={historyModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setHistoryModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setHistoryModalVisible(false)}
          />
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Feather name="clock" size={18} color="#0d631b" />
                <Text style={styles.modalTitle}>Riwayat Sesi Chat AI</Text>
              </View>
              <TouchableOpacity
                onPress={() => setHistoryModalVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Feather name="x" size={20} color="#707a6c" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              {sessions.length === 0 ? (
                <Text style={styles.emptySessionText}>Belum ada riwayat sesi.</Text>
              ) : (
                sessions.map((s) => {
                  const isActive = s.id === sessionId;
                  const isDeleting = deletingSessionId === s.id;
                  return (
                    <TouchableOpacity
                      key={s.id}
                      style={[styles.sessionItem, isActive && styles.sessionItemActive]}
                      onPress={() => selectSession(s.id)}
                      activeOpacity={0.7}
                      disabled={isDeleting || creatingSession}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={styles.sessionTitleRow}>
                          <Feather name="message-square" size={13} color={isActive ? '#0d631b' : '#707a6c'} />
                          <Text style={[styles.sessionItemTitle, isActive && styles.sessionItemTitleActive]} numberOfLines={1}>
                            {s.title || 'Sesi NutriCoach'}
                          </Text>
                        </View>
                        <Text style={styles.sessionItemTime}>
                          {formatRelativeTime(s.updated_at || s.created_at)}
                        </Text>
                      </View>

                      <TouchableOpacity
                        style={styles.deleteSessionBtn}
                        onPress={() => handleDeleteSession(s.id)}
                        disabled={deletingSessionId !== null}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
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
              onPress={() => createNewSession(false)}
              disabled={creatingSession}
              activeOpacity={0.8}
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
    minHeight: 40,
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
    color: '#707a6c',
  },
  modeTabTextActive: {
    color: '#0d631b',
  },

  /* Chat Messages */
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
  avatarDoctor: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#e8f5e9',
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
  bubbleDoctor: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#2e7d32',
    borderBottomLeftRadius: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  bubbleAuthor: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0d631b',
  },
  bubbleDoctorAuthor: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2e7d32',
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
    color: 'rgba(255,255,255,0.7)',
  },
  bubbleTimeAi: {
    color: '#707a6c',
  },

  /* Referral Alert Box */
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
  referButtonDisabled: {
    opacity: 0.6,
  },
  referButtonText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
    textAlign: 'center',
  },

  /* Quick Replies */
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
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: '#e8e8e8',
  },
  quickReplyText: {
    fontSize: 12,
    color: '#40493d',
    fontWeight: '500',
  },

  /* Input Bar */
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
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#0d631b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },

  /* Consultation Tab: Room */
  roomHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  roomBadge: {
    backgroundColor: '#f3f3f3',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  roomBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  initialCaseBox: {
    backgroundColor: '#e8f5e9',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    gap: 6,
  },
  initialCaseTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  initialCaseEmoji: {
    fontSize: 16,
  },
  initialCaseTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2e7d32',
  },
  initialCaseMsg: {
    fontSize: 12,
    color: '#1b6d24',
    lineHeight: 17,
  },
  waitingDoctorBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  waitingDoctorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  waitingDoctorSubtitle: {
    fontSize: 12,
    color: '#707a6c',
    textAlign: 'center',
    paddingHorizontal: 24,
    lineHeight: 18,
  },
  completedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 14,
    backgroundColor: '#e8f5e9',
    borderTopWidth: 1,
    borderTopColor: '#c8e6c9',
  },
  completedNoticeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2e7d32',
  },

  /* Consultation Tab: List */
  consultationContent: {
    padding: 16,
    gap: 12,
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
  consultationTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  consultationDate: {
    fontSize: 12,
    fontWeight: '500',
    color: '#707a6c',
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
  consultationMsg: {
    fontSize: 13,
    color: '#1a1c1c',
    lineHeight: 18,
  },
  consultationCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f3f3f3',
  },
  openChatHint: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0d631b',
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
    color: '#707a6c',
    textAlign: 'center',
  },

  /* Header buttons & session items */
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
  sessionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  handledByBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(13,99,27,0.06)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  handledByText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0d631b',
  },
  roomDoctorSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0d631b',
  },

  /* Session History Modal */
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
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  modalScroll: {
    marginTop: 10,
    maxHeight: 360,
  },
  emptySessionText: {
    textAlign: 'center',
    color: '#707a6c',
    fontSize: 13,
    paddingVertical: 24,
  },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#f0f0f0',
    marginBottom: 8,
  },
  sessionItemActive: {
    backgroundColor: 'rgba(13,99,27,0.05)',
    borderColor: '#0d631b',
  },
  sessionItemTitle: {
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
    color: '#707a6c',
  },
  deleteSessionBtn: {
    padding: 6,
  },
  modalNewChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0d631b',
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
