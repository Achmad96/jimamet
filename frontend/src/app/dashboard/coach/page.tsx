"use client";

import { useState, useRef, useEffect, FormEvent } from "react";
import styles from "./coach.module.css";
import { apiListCoachSessions, apiGetCoachSession, apiCreateCoachSession, apiDeleteCoachSession, apiSendCoachMessage, apiCreateConsultation, apiSendChat, apiListConsultations, apiListChat, apiGetWsToken, getWsConsultationUrl } from "@/lib/api";

interface CoachSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface ChatMessage {
  id: string;
  session_id: string;
  sender: "user" | "ai";
  message: string;
  needs_consultation: boolean;
  sent_at: string;
}

interface Consultation {
  id: string;
  user_id: string;
  coach_message: string;
  status: "pending" | "completed" | "cancelled";
  handled_by?: string;
  created_at: string;
}

interface ConsultationChat {
  id: string;
  consultation_id: string;
  sender: "user" | "nutritionist";
  message: string;
  sent_at: string;
}

function formatTime(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatRelativeTime(iso: string) {
  try {
    const d = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.round(diffMs / 60000);
    const diffHours = Math.round(diffMins / 60);
    const diffDays = Math.round(diffHours / 24);

    if (diffMins < 60) return `${diffMins || 1}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return "Yesterday";
    return `${diffDays}d ago`;
  } catch {
    return "";
  }
}

const quickReplies = ["Analisis nutrisi hari ini", "Rekomendasi makan malam", "Tips diet sehat", "Saya punya keluhan kesehatan"];

const statusLabels: Record<string, { label: string; color: string }> = {
  pending: { label: "Menunggu", color: "#f59e0b" },
  completed: { label: "Selesai", color: "#22c55e" },
  cancelled: { label: "Dibatalkan", color: "#9ca3af" }
};

type ViewMode = "coach" | "consultation";

export default function NutriCoachPage() {
  // Coach AI state
  const [sessions, setSessions] = useState<CoachSession[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Consultation state
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [consultationsLoaded, setConsultationsLoaded] = useState(false);
  const [activeConsultation, setActiveConsultation] = useState<string | null>(null);
  const [consultationChats, setConsultationChats] = useState<ConsultationChat[]>([]);
  const [consultationInput, setConsultationInput] = useState("");
  const [consultationSending, setConsultationSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  // Shared state
  const [viewMode, setViewMode] = useState<ViewMode>("coach");
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [konsultasiStatus, setKonsultasiStatus] = useState<Record<string, "idle" | "loading" | "sent" | "error">>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsReconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsAttemptRef = useRef(0);
  const closingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const tempIdRef = useRef(0);
  const nextTempId = (prefix: string) => {
    tempIdRef.current += 1;
    return `${prefix}-${tempIdRef.current}`;
  };

  // ── Coach Sessions ──
  const selectSession = async (sessionId: string) => {
    setViewMode("coach");
    setActiveSession(sessionId);
    setActiveConsultation(null);
    setSidebarOpen(false);
    // Disconnect WebSocket when switching to AI chat
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
      setWsConnected(false);
    }
    try {
      const { ok, data } = await apiGetCoachSession(sessionId);
      if (ok) {
        setMessages(data.messages || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    let active = true;
    apiListCoachSessions()
      .then(async ({ ok, data }) => {
        if (!active || !ok || !Array.isArray(data)) return;
        setSessions(data);
        if (data.length > 0) {
          const firstId = data[0].id;
          setViewMode("coach");
          setActiveSession(firstId);
          const detail = await apiGetCoachSession(firstId);
          if (active && detail.ok) {
            setMessages(detail.data.messages || []);
          }
        }
      })
      .catch((e) => console.error(e));

    return () => {
      active = false;
      mountedRef.current = false;
      if (wsReconnectRef.current) clearTimeout(wsReconnectRef.current);
      if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping, consultationChats]);

  const handleNewSession = async () => {
    try {
      const { ok, data } = await apiCreateCoachSession("New Consultation");
      if (ok && data) {
        setSessions([data, ...sessions]);
        setActiveSession(data.id);
        setActiveConsultation(null);
        setViewMode("coach");
        setMessages([]);
        setSidebarOpen(false);
        if (wsRef.current) {
          wsRef.current.close();
          wsRef.current = null;
          setWsConnected(false);
        }
      } else {
        alert(data?.error || "Gagal membuat sesi baru. Periksa backend.");
      }
    } catch (e) {
      console.error(e);
      alert("Terjadi kesalahan jaringan.");
    }
  };

  const handleDeleteSession = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    if (!confirm("Hapus sesi konsultasi ini?")) return;
    try {
      const { ok } = await apiDeleteCoachSession(sessionId);
      if (ok) {
        setSessions(sessions.filter((s) => s.id !== sessionId));
        if (activeSession === sessionId) {
          setActiveSession(null);
          setMessages([]);
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  // ── Coach Chat ──
  const sendMessage = async (text: string) => {
    if (!text.trim() || !activeSession) return;

    const userMsg: ChatMessage = {
      id: nextTempId("temp"),
      session_id: activeSession,
      sender: "user",
      message: text,
      needs_consultation: false,
      sent_at: new Date().toISOString()
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsTyping(true);

    try {
      const res = await apiSendCoachMessage(activeSession, text);
      if (res.ok) {
        const aiMsg: ChatMessage = {
          id: nextTempId("temp-ai"),
          session_id: activeSession,
          sender: "ai",
          message: res.data.reply,
          needs_consultation: res.data.needs_consultation,
          sent_at: new Date().toISOString()
        };
        setMessages((prev) => [...prev, aiMsg]);

        if (res.data.session) {
          setSessions((prev) => prev.map((s) => (s.id === activeSession ? res.data.session : s)));
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: nextTempId("temp-err"),
            session_id: activeSession,
            sender: "ai",
            message: "Maaf, sistem AI sedang mengalami kendala. Silakan coba beberapa saat lagi.",
            needs_consultation: false,
            sent_at: new Date().toISOString()
          }
        ]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsTyping(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleKirimKonsultasi = async (msgId: string, contextMsgText: string) => {
    setKonsultasiStatus((prev) => ({ ...prev, [msgId]: "loading" }));
    const pesanCoachbot = `Pasien membutuhkan konsultasi terkait riwayat percakapan. Sistem NutriCoach AI menyarankan penanganan langsung dari ahli gizi untuk kondisi ini. Konteks: "${contextMsgText.substring(0, 50)}..."`;

    try {
      const { ok, data } = await apiCreateConsultation(pesanCoachbot);
      if (ok && data?.id) {
        await apiSendChat(data.id, "Halo Ahli Gizi, saya diarahkan oleh NutriCoach AI untuk berkonsultasi.", "user");

        // Tandai sebagai terkirim (menyembunyikan tombol)
        setKonsultasiStatus((prev) => ({ ...prev, [msgId]: "sent" }));

        // Tampilkan pesan penutup dari CoachBot
        const closingMsg: ChatMessage = {
          id: nextTempId("closing"),
          session_id: activeSession || "",
          sender: "ai",
          message: '✅ Permintaan konsultasimu sudah saya teruskan ke Ahli Gizi! 🩺\n\nSilakan cek menu **"Konsultasi Ahli Gizi"** di sidebar untuk melanjutkan percakapan dengan ahli gizi kami. Semoga lekas mendapat solusi terbaik! 💪',
          needs_consultation: false,
          sent_at: new Date().toISOString()
        };
        setMessages((prev) => [...prev, closingMsg]);

        await loadConsultations();

        // Tutup sesi ini setelah 3 detik agar user sempat membaca
        const sessionToClose = activeSession;
        if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
        closingTimerRef.current = setTimeout(async () => {
          if (!mountedRef.current || !sessionToClose) return;
          setActiveSession((curr) => (curr === sessionToClose ? null : curr));
          setMessages([]);
          setSessions((prev) => prev.filter((s) => s.id !== sessionToClose));
          await apiDeleteCoachSession(sessionToClose);
        }, 3000);
      } else {
        throw new Error("Failed to create consultation");
      }
    } catch {
      setKonsultasiStatus((prev) => ({ ...prev, [msgId]: "error" }));
      alert("Gagal mengirim permintaan konsultasi.");
    }
  };

  // ── Consultations (WebSocket real-time) ──
  const loadConsultations = async () => {
    try {
      const { ok, data } = await apiListConsultations();
      if (ok && Array.isArray(data)) {
        setConsultations(data);
        setConsultationsLoaded(true);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleShowConsultations = async () => {
    if (!consultationsLoaded) {
      await loadConsultations();
    }
  };

  const connectWebSocket = async (consultationId: string) => {
    if (wsReconnectRef.current) {
      clearTimeout(wsReconnectRef.current);
      wsReconnectRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
    }

    const wsToken = await apiGetWsToken();
    if (!mountedRef.current) return;
    const wsUrl = getWsConsultationUrl(consultationId, wsToken);
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      wsAttemptRef.current = 0;
      setWsConnected(true);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "chat_message") {
          const newMsg: ConsultationChat = {
            id: data.id || nextTempId("ws"),
            consultation_id: consultationId,
            sender: data.sender,
            message: data.message,
            sent_at: data.sent_at
          };
          setConsultationChats((prev) => {
            if (prev.some((m) => m.id === newMsg.id && newMsg.id !== "")) return prev;
            return [...prev, newMsg];
          });
        }
      } catch {}
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      setWsConnected(false);
      const delay = Math.min(2000 * Math.pow(2, wsAttemptRef.current), 30000);
      wsAttemptRef.current += 1;
      wsReconnectRef.current = setTimeout(() => {
        if (mountedRef.current) connectWebSocket(consultationId);
      }, delay);
    };

    ws.onerror = () => {
      setWsConnected(false);
    };

    wsRef.current = ws;
  };

  const selectConsultation = async (consultationId: string) => {
    setViewMode("consultation");
    setActiveConsultation(consultationId);
    setActiveSession(null);
    setSidebarOpen(false);

    // Load existing messages via REST API (history)
    try {
      const { ok, data } = await apiListChat(consultationId);
      if (ok && Array.isArray(data)) {
        setConsultationChats(data);
      }
    } catch (e) {
      console.error(e);
    }

    // Connect WebSocket for real-time updates
    connectWebSocket(consultationId);
  };

  const handleSendConsultationChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!consultationInput.trim() || !activeConsultation || consultationSending) return;

    setConsultationSending(true);
    const text = consultationInput.trim();
    setConsultationInput("");

    try {
      const { ok, data } = await apiSendChat(activeConsultation, text, "user");
      if (ok) {
        setConsultationChats((prev) => {
          const id = data?.id || nextTempId("local");
          if (prev.some((m) => m.id === id)) return prev;
          return [
            ...prev,
            {
              id,
              consultation_id: activeConsultation,
              sender: "user",
              message: data?.message || text,
              sent_at: data?.sent_at || new Date().toISOString(),
            },
          ];
        });
      } else {
        setConsultationInput(text);
        alert(data?.error || "Gagal mengirim pesan ke ahli gizi.");
      }
    } catch (e) {
      console.error(e);
      setConsultationInput(text);
      alert("Gagal terhubung ke server.");
    } finally {
      setConsultationSending(false);
    }
  };

  return (
    <div className={styles.layout}>
      {sidebarOpen && <div className={styles.sidebarOverlay} onClick={() => setSidebarOpen(false)} />}

      {/* Sidebar */}
      <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ""}`}>
        <div className={styles.sidebarHeader}>
          <h2>NutriCoach AI</h2>
          <button className={styles.newSessionBtn} onClick={handleNewSession}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Sesi Baru
          </button>
        </div>
        <div className={styles.sessionList}>
          {sessions.length === 0 ? (
            <div className={styles.emptySidebar}>Belum ada sesi AI</div>
          ) : (
            sessions.map((s) => (
              <div key={s.id} className={`${styles.sessionItem} ${viewMode === "coach" && activeSession === s.id ? styles.activeSession : ""}`} onClick={() => selectSession(s.id)}>
                <div className={styles.sessionItemContent}>
                  <div className={styles.sessionTitle}>{s.title}</div>
                  <div className={styles.sessionTime}>{formatRelativeTime(s.updated_at)}</div>
                </div>
                <button className={styles.deleteSessionBtn} onClick={(e) => handleDeleteSession(e, s.id)} title="Hapus sesi">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                </button>
              </div>
            ))
          )}
        </div>

        {/* Consultation Section — lazy loaded */}
        <div className={styles.sidebarDivider} onClick={handleShowConsultations} style={{ cursor: "pointer" }}>
          <span>🩺 Konsultasi Ahli Gizi {!consultationsLoaded && "(klik untuk muat)"}</span>
        </div>
        {consultationsLoaded && (
          <div className={styles.sessionList}>
            {consultations.length === 0 ? (
              <div className={styles.emptySidebar}>Belum ada konsultasi</div>
            ) : (
              consultations.map((c) => {
                const rawStatus = c.status || "pending";
                let st = statusLabels[rawStatus] || statusLabels.pending;

                if (c.handled_by && rawStatus === "pending") {
                  st = { label: `Terhubung dengan ${c.handled_by}`, color: "#3b82f6" };
                }

                return (
                  <div key={c.id} className={`${styles.sessionItem} ${viewMode === "consultation" && activeConsultation === c.id ? styles.activeSession : ""}`} onClick={() => selectConsultation(c.id)}>
                    <div className={styles.sessionItemContent}>
                      <div className={styles.sessionTitle}>🩺 Konsultasi</div>
                      <div className={styles.sessionTime}>
                        <span className={styles.statusBadge} style={{ color: st.color }}>
                          ● {st.label}
                        </span>
                        {" · "}
                        {formatRelativeTime(c.created_at)}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </aside>

      {/* Main Chat Area */}
      <main className={styles.main}>
        <header className={styles.chatHeader}>
          <button className={styles.menuBtn} onClick={() => setSidebarOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          {viewMode === "coach" ? (
            <>
              <div className={styles.aiAvatar}>
                <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </div>
              <div className={styles.headerInfo}>
                <h2>NutriCoach AI</h2>
                <span className={styles.onlineStatus}>Asisten nutrisi klinis</span>
              </div>
            </>
          ) : (
            <>
              <div className={styles.doctorAvatar}>🩺</div>
              <div className={styles.headerInfo}>
                <h2>
                  {(() => {
                    if (activeConsultation) {
                      const c = consultations.find((c) => c.id === activeConsultation);
                      if (c?.handled_by && c.status === "pending") return `Terhubung dengan ${c.handled_by}`;
                    }
                    return "Chat Ahli Gizi";
                  })()}
                </h2>
                <span className={styles.onlineStatus}>
                  <span className={wsConnected ? styles.onlineDot : styles.onlineDotRed}></span>
                  {wsConnected ? "Real-time" : "Offline"}
                </span>
              </div>
              <div className={styles.wsBadge} style={{ background: wsConnected ? "#e8f5e9" : "#fce4ec", color: wsConnected ? "#2e7d32" : "#c62828" }}>
                ● {wsConnected ? "WebSocket Terhubung" : "WebSocket Terputus"}
              </div>
            </>
          )}
        </header>

        <div className={styles.messagesContainer}>
          {/* ── COACH AI VIEW ── */}
          {viewMode === "coach" && (
            <>
              {!activeSession ? (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIcon} aria-hidden="true">
                    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" strokeWidth="1.75">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </div>
                  <h3>Selamat Datang di NutriCoach AI</h3>
                  <p>Mulai sesi baru untuk berkonsultasi tentang gizi dan kesehatan Anda.</p>
                  <button className={styles.startBtn} onClick={handleNewSession}>
                    Mulai Sesi Pertama
                  </button>
                </div>
              ) : (
                <>
                  {messages.length === 0 && (
                    <div className={styles.welcomeState}>
                      <p>Halo! Saya NutriCoach AI. Ada yang bisa saya bantu?</p>
                      <div className={styles.quickReplies}>
                        {quickReplies.map((q) => (
                          <button key={q} className={styles.quickBtn} onClick={() => sendMessage(q)}>
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {messages.map((msg, i) => (
                    <div key={msg.id || i} className={`${styles.msgRow} ${msg.sender === "user" ? styles.msgRowUser : styles.msgRowAi}`}>
                      <div className={`${styles.bubble} ${msg.sender === "user" ? styles.bubbleUser : styles.bubbleAi}`}>
                        <p>{msg.message}</p>
                        <span className={styles.msgTime}>{formatTime(msg.sent_at)}</span>

                        {msg.needs_consultation && konsultasiStatus[msg.id] !== "sent" && (
                          <button onClick={() => handleKirimKonsultasi(msg.id, msg.message)} disabled={konsultasiStatus[msg.id] === "loading"} className={styles.konsultasiBtn}>
                            🩺 {konsultasiStatus[msg.id] === "loading" ? "Mengirim..." : "Hubungi Ahli Gizi Sekarang"}
                          </button>
                        )}
                        {msg.needs_consultation && konsultasiStatus[msg.id] === "sent" && <div className={styles.konsultasiSent}>✅ Permintaan terkirim — cek sidebar &quot;Konsultasi Ahli Gizi&quot;</div>}
                      </div>
                    </div>
                  ))}

                  {isTyping && (
                    <div className={`${styles.msgRow} ${styles.msgRowAi}`} role="status" aria-live="polite">
                      <div className={`${styles.bubble} ${styles.bubbleAi}`}>
                        <div className={styles.typingIndicator}>
                          <div className={styles.typingDots} aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </div>
                          <span className={styles.typingText}>Menyusun jawaban...</span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* ── CONSULTATION VIEW ── */}
          {viewMode === "consultation" && (
            <>
              {!activeConsultation ? (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIcon}>🩺</div>
                  <h3>Konsultasi Ahli Gizi</h3>
                  <p>Pilih sesi konsultasi di sidebar untuk melihat percakapan.</p>
                </div>
              ) : (
                <>
                  {consultationChats.length === 0 && (
                    <div className={styles.welcomeState}>
                      <p>Menunggu balasan dari ahli gizi... 🩺</p>
                      <p style={{ fontSize: "0.85rem", color: "#999", marginTop: "0.5rem" }}>Pesan akan muncul otomatis secara real-time via WebSocket.</p>
                    </div>
                  )}

                  {consultationChats.map((msg, i) => (
                    <div key={msg.id || i} className={`${styles.msgRow} ${msg.sender === "user" ? styles.msgRowUser : styles.msgRowAi}`}>
                      <div className={`${styles.bubble} ${msg.sender === "user" ? styles.bubbleUser : styles.bubbleDoctor}`}>
                        {msg.sender === "nutritionist" && <div className={styles.senderLabel}>🩺 Ahli Gizi</div>}
                        <p>{msg.message}</p>
                        <span className={styles.msgTime}>{formatTime(msg.sent_at)}</span>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        {viewMode === "coach" && activeSession && (
          <form onSubmit={handleSubmit} className={styles.inputArea}>
            <input type="text" placeholder="Ketik pertanyaan tentang gizi..." value={input} onChange={(e) => setInput(e.target.value)} className={styles.inputField} disabled={isTyping} />
            <button type="submit" className={styles.sendBtn} disabled={!input.trim() || isTyping}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        )}

        {viewMode === "consultation" && activeConsultation && (
          <form onSubmit={handleSendConsultationChat} className={styles.inputArea}>
            {consultations.find((c) => c.id === activeConsultation)?.status === "completed" ? (
              <div style={{ width: "100%", padding: "12px", textAlign: "center", color: "#707a6c", fontSize: "14px", background: "#f5f7f5", borderRadius: "8px" }}>Konsultasi ini telah diselesaikan. Anda tidak dapat mengirim pesan lagi.</div>
            ) : (
              <>
                <input type="text" placeholder="Balas pesan ahli gizi..." value={consultationInput} onChange={(e) => setConsultationInput(e.target.value)} className={styles.inputField} disabled={consultationSending} />
                <button type="submit" className={styles.sendBtn} disabled={!consultationInput.trim() || consultationSending}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                </button>
              </>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
