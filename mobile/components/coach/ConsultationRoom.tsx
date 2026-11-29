import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { apiListChat, apiSendChat, getWsConsultationUrl } from '@/lib/api';
import {
  ConsultationItem,
  ConsultationChatMessage,
  formatTime,
  getConsultationStatusMeta,
} from './types';

interface ConsultationRoomProps {
  consultation: ConsultationItem;
  onBack: () => void;
  onRefreshStatus: () => Promise<void>;
}

export function ConsultationRoom({
  consultation,
  onBack,
  onRefreshStatus,
}: ConsultationRoomProps) {
  const [chats, setChats] = useState<ConsultationChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const statusMeta = getConsultationStatusMeta(consultation);

  const fetchHistory = async (scroll = false) => {
    setError(null);
    try {
      const { ok, data } = await apiListChat(consultation.id);
      if (ok && Array.isArray(data)) {
        setChats(data);
        if (scroll) {
          setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
        }
      } else {
        setError((data as { error?: string })?.error || 'Gagal memuat pesan konsultasi.');
      }
    } catch {
      setError('Gagal terhubung ke server untuk memuat pesan.');
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([fetchHistory(true), onRefreshStatus()]).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [consultation.id]);

  // WebSocket real-time connection with exponential-backoff reconnect
  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = async () => {
      try {
        const wsUrl = await getWsConsultationUrl(consultation.id);
        if (cancelled) return;
        const ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          attempt = 0;
          if (!cancelled) {
            setWsConnected(true);
            onRefreshStatus();
          }
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'chat_message') {
              setChats((prev) => {
                if (prev.some((m) => m.id === data.id && data.id !== '')) return prev;
                return [
                  ...prev,
                  {
                    id: data.id || `ws-${Date.now()}`,
                    sender: data.sender,
                    message: data.message,
                    sent_at: data.sent_at || new Date().toISOString(),
                  },
                ];
              });
              setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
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

        wsRef.current = ws;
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
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
    };
  }, [consultation.id]);

  // Fallback polling every 4s while WS disconnected, plus periodic status refresh every 12s
  useEffect(() => {
    let ticks = 0;
    const timer = setInterval(async () => {
      ticks += 1;
      if (!wsConnected) {
        try {
          const { ok, data } = await apiListChat(consultation.id);
          if (ok && Array.isArray(data)) {
            setChats((prev) => {
              const lastPrev = prev[prev.length - 1]?.id;
              const lastNext = data[data.length - 1]?.id;
              return data.length !== prev.length || lastPrev !== lastNext ? data : prev;
            });
          }
        } catch {}
      }
      if (ticks % 3 === 0) {
        onRefreshStatus();
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [consultation.id, wsConnected, onRefreshStatus]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchHistory(false), onRefreshStatus()]);
    setRefreshing(false);
  };

  const handleSend = async () => {
    if (!input.trim() || sending || statusMeta.isClosed) return;
    const textToSend = input.trim();
    setInput('');
    setSending(true);

    try {
      const { ok, data } = await apiSendChat(consultation.id, textToSend);
      if (ok) {
        const realId = data?.id || `local-${Date.now()}`;
        setChats((prev) => {
          if (prev.some((m) => m.id === realId)) return prev;
          return [
            ...prev,
            {
              id: realId,
              sender: 'user',
              message: data?.message || textToSend,
              sent_at: data?.sent_at || new Date().toISOString(),
            },
          ];
        });
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
      } else {
        setInput(textToSend);
        onRefreshStatus();
        Alert.alert('Error', data?.error || 'Gagal mengirim pesan ke ahli gizi.');
      }
    } catch {
      setInput(textToSend);
      Alert.alert('Koneksi Error', 'Terjadi gangguan jaringan.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.roomHeader}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Kembali ke daftar konsultasi"
        >
          <Feather name="arrow-left" size={18} color="#1a1c1c" />
          <Text style={styles.backBtnText}>Kembali</Text>
        </TouchableOpacity>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <View style={[styles.roomBadge, { backgroundColor: statusMeta.bg }]}>
            <Text style={[styles.roomBadgeText, { color: statusMeta.color }]}>
              {statusMeta.label}
            </Text>
          </View>
          {consultation.handled_by ? (
            <Text style={styles.roomDoctorSub}>{consultation.handled_by}</Text>
          ) : null}
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.chatScroll}
        contentContainerStyle={styles.chatContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#0d631b']}
            tintColor="#0d631b"
          />
        }
      >
        <View style={styles.initialCaseBox}>
          <View style={styles.initialCaseTop}>
            <Feather name="clipboard" size={14} color="#2e7d32" />
            <Text style={styles.initialCaseTitle}>Catatan Rujukan Awal</Text>
          </View>
          <Text style={styles.initialCaseMsg}>{consultation.coach_message}</Text>
        </View>

        {error && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                setLoading(true);
                fetchHistory(true).finally(() => setLoading(false));
              }}
              accessibilityRole="button"
              activeOpacity={0.8}
            >
              <Text style={styles.retryBtnText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        )}

        {loading ? (
          <View style={{ paddingVertical: 20, alignItems: 'center' }}>
            <ActivityIndicator size="small" color="#0d631b" />
          </View>
        ) : chats.length > 0 ? (
          chats.map((msg, index) => {
            const isUser = msg.sender === 'user';
            return (
              <View
                key={msg.id || index}
                style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowAi]}
              >
                {!isUser && (
                  <View style={styles.avatarDoctor}>
                    <Feather name="user-check" size={15} color="#0d631b" />
                  </View>
                )}

                <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleDoctor]}>
                  {!isUser && (
                    <Text style={styles.bubbleDoctorAuthor}>
                      {consultation.handled_by || 'Ahli Gizi Klinis'}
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
        ) : !error ? (
          <View style={styles.waitingDoctorBox}>
            <Text style={styles.waitingDoctorTitle}>Menunggu Balasan Ahli Gizi</Text>
            <Text style={styles.waitingDoctorSubtitle}>
              Tim Ahli Gizi kami sedang meninjau data nutrisi dan keluhan Anda. Pesan balasan akan muncul otomatis.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {statusMeta.isClosed ? (
        <View style={[styles.closedNotice, consultation.status === 'cancelled' && styles.cancelledNotice]}>
          <Feather
            name={consultation.status === 'cancelled' ? 'x-circle' : 'check-circle'}
            size={15}
            color={consultation.status === 'cancelled' ? '#525b50' : '#2e7d32'}
          />
          <Text
            style={[
              styles.closedNoticeText,
              consultation.status === 'cancelled' && styles.cancelledNoticeText,
            ]}
          >
            {consultation.status === 'cancelled'
              ? 'Konsultasi ini telah dibatalkan.'
              : 'Konsultasi ini telah diselesaikan oleh Ahli Gizi.'}
          </Text>
        </View>
      ) : (
        <View style={styles.inputBar}>
          <TextInput
            style={styles.textInput}
            placeholder="Balas pesan ahli gizi..."
            placeholderTextColor="#525b50"
            value={input}
            onChangeText={setInput}
            multiline
          />
          <TouchableOpacity
            style={[styles.sendButton, (!input.trim() || sending) && styles.sendButtonDisabled]}
            onPress={handleSend}
            disabled={!input.trim() || sending}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Kirim pesan ke ahli gizi"
          >
            <Feather name="send" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
    minHeight: 40,
    gap: 6,
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a1c1c',
  },
  roomBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  roomBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  roomDoctorSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0d631b',
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    padding: 16,
    paddingBottom: 16,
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
  initialCaseTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1b6d24',
  },
  initialCaseMsg: {
    fontSize: 12,
    color: '#1b6d24',
    lineHeight: 17,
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
  bubbleUser: {
    backgroundColor: '#0d631b',
    borderBottomRightRadius: 4,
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
  bubbleDoctorAuthor: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1b6d24',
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
  waitingDoctorBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#ffdad6',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    color: '#8c1d18',
  },
  retryBtn: {
    backgroundColor: '#ba1a1a',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  waitingDoctorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1c1c',
  },
  waitingDoctorSubtitle: {
    fontSize: 12,
    color: '#525b50',
    textAlign: 'center',
    paddingHorizontal: 24,
    lineHeight: 18,
  },
  closedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 14,
    backgroundColor: '#e8f5e9',
    borderTopWidth: 1,
    borderTopColor: '#c8e6c9',
  },
  cancelledNotice: {
    backgroundColor: '#f3f3f3',
    borderTopColor: '#e0e0e0',
  },
  closedNoticeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1b6d24',
  },
  cancelledNoticeText: {
    color: '#525b50',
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
});
