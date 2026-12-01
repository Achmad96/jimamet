"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import styles from "./coach.module.css";
import {
  apiListCoachSessions,
  apiGetCoachSession,
  apiCreateCoachSession,
  apiDeleteCoachSession,
  apiSendCoachMessage,
  apiCreateConsultation,
  apiDeleteConsultation,
  apiSendChat,
  apiListConsultations,
} from "@/lib/api";
import { CoachSidebar } from "@/components/coach/CoachSidebar";
import { CoachChatView } from "@/components/coach/CoachChatView";
import { ConsultationChatView } from "@/components/coach/ConsultationChatView";
import { ChatMessage, CoachSession, Consultation, ViewMode, buildReferralMessage } from "@/components/coach/types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";

export default function NutriCoachPage() {
  const [sessions, setSessions] = useState<CoachSession[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [activeConsultationId, setActiveConsultationId] = useState<string | null>(null);
  const [deletingConsultationId, setDeletingConsultationId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>("coach");
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [konsultasiStatus, setKonsultasiStatus] = useState<Record<string, "loading" | "sent">>({});
  const [referredConsultationIds, setReferredConsultationIds] = useState<Record<string, string>>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeSessionRef = useRef<string | null>(null);
  const tempIdRef = useRef(0);

  const nextTempId = (prefix: string) => {
    tempIdRef.current += 1;
    return `${prefix}-${tempIdRef.current}`;
  };

  const loadConsultations = useCallback(async () => {
    try {
      const { ok, data } = await apiListConsultations();
      if (ok && Array.isArray(data)) {
        setConsultations(data);
      }
    } catch {}
  }, []);

  const selectSession = useCallback(async (sessionId: string) => {
    activeSessionRef.current = sessionId;
    setViewMode("coach");
    setActiveSession(sessionId);
    setActiveConsultationId(null);
    setSidebarOpen(false);
    try {
      const { ok, data } = await apiGetCoachSession(sessionId);
      if (ok && activeSessionRef.current === sessionId) {
        setMessages(Array.isArray(data?.messages) ? data.messages : []);
      }
    } catch {}
  }, []);

  const loadInitialData = useCallback(async (isCancelled?: () => boolean) => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const [sessRes, consulRes] = await Promise.all([
        apiListCoachSessions(),
        apiListConsultations(),
      ]);
      if (isCancelled?.()) return;

      if (consulRes.ok && Array.isArray(consulRes.data)) {
        setConsultations(consulRes.data);
      }

      if (sessRes.ok && Array.isArray(sessRes.data)) {
        setSessions(sessRes.data);
        if (sessRes.data.length > 0) {
          const firstId = sessRes.data[0].id;
          activeSessionRef.current = firstId;
          setViewMode("coach");
          setActiveSession(firstId);
          const detail = await apiGetCoachSession(firstId);
          if (!isCancelled?.() && detail.ok && activeSessionRef.current === firstId) {
            setMessages(Array.isArray(detail.data?.messages) ? detail.data.messages : []);
          }
        }
      } else {
        setLoadError(sessRes.data?.error || "Gagal memuat sesi NutriCoach.");
      }
    } catch {
      if (!isCancelled?.()) {
        setLoadError("Gagal terhubung ke server. Periksa koneksi Anda lalu coba lagi.");
      }
    } finally {
      if (!isCancelled?.()) setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      void loadInitialData(() => cancelled);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [loadInitialData]);

  const hasOpenConsultation = consultations.some((c) => c.status === "pending");
  useAutoRefresh(
    () => {
      void loadConsultations();
    },
    12000,
    hasOpenConsultation
  );

  useEffect(() => {
    if (viewMode === "coach") {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isTyping, viewMode]);

  const handleNewSession = async () => {
    try {
      const { ok, data } = await apiCreateCoachSession("Sesi NutriCoach");
      if (ok && data?.id) {
        activeSessionRef.current = data.id;
        setSessions((prev) => [data, ...prev]);
        setActiveSession(data.id);
        setActiveConsultationId(null);
        setViewMode("coach");
        setMessages([]);
        setSidebarOpen(false);
      } else {
        alert(data?.error || "Gagal membuat sesi baru.");
      }
    } catch {
      alert("Terjadi kesalahan jaringan.");
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (deletingSessionId) return;
    if (!window.confirm("Hapus sesi konsultasi ini?")) return;

    setDeletingSessionId(sessionId);
    try {
      const { ok, data } = await apiDeleteCoachSession(sessionId);
      if (!ok) {
        alert(data?.error || "Gagal menghapus sesi.");
        return;
      }
      const remaining = sessions.filter((s) => s.id !== sessionId);
      setSessions(remaining);
      if (activeSessionRef.current === sessionId) {
        if (remaining.length > 0) {
          await selectSession(remaining[0].id);
        } else {
          activeSessionRef.current = null;
          setActiveSession(null);
          setMessages([]);
        }
      }
    } catch {
      alert("Gagal terhubung ke server saat menghapus sesi.");
    } finally {
      setDeletingSessionId(null);
    }
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !activeSession || isTyping) return;

    const targetSession = activeSession;
    const userMsg: ChatMessage = {
      id: nextTempId("temp"),
      sender: "user",
      message: trimmed,
      needs_consultation: false,
      sent_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsTyping(true);

    try {
      const res = await apiSendCoachMessage(targetSession, trimmed);
      if (activeSessionRef.current !== targetSession) return;

      if (res.ok && res.data?.reply) {
        const aiMsg: ChatMessage = {
          id: nextTempId("temp-ai"),
          sender: "ai",
          message: res.data.reply,
          needs_consultation: Boolean(res.data.needs_consultation),
          sent_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, aiMsg]);
        if (res.data.session?.id) {
          setSessions((prev) => [res.data.session, ...prev.filter((s) => s.id !== targetSession)]);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: nextTempId("temp-err"),
            sender: "ai",
            message: res.data?.error || "Maaf, sistem AI sedang mengalami kendala. Silakan coba beberapa saat lagi.",
            needs_consultation: false,
            sent_at: new Date().toISOString(),
          },
        ]);
      }
    } catch {
      if (activeSessionRef.current === targetSession) {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== userMsg.id),
          {
            id: nextTempId("temp-err"),
            sender: "ai",
            message: "Gagal terhubung ke server. Periksa koneksi internet Anda lalu coba kirim ulang.",
            needs_consultation: false,
            sent_at: new Date().toISOString(),
          },
        ]);
        setInput((curr) => curr || trimmed);
      }
    } finally {
      setIsTyping(false);
    }
  };

  const handleKirimKonsultasi = async (msgId: string, contextMsgText: string) => {
    if (konsultasiStatus[msgId] === "loading" || konsultasiStatus[msgId] === "sent") return;
    setKonsultasiStatus((prev) => ({ ...prev, [msgId]: "loading" }));
    const msgIndex = messages.findIndex((m) => m.id === msgId);
    let userComplaint: string | undefined;
    for (let i = msgIndex - 1; i >= 0; i -= 1) {
      if (messages[i].sender === "user") {
        userComplaint = messages[i].message;
        break;
      }
    }
    const pesanCoachbot = buildReferralMessage(userComplaint, contextMsgText);

    try {
      const { ok, data } = await apiCreateConsultation(pesanCoachbot);
      if (!ok || !data?.id) {
        throw new Error(data?.error || "Failed to create consultation");
      }

      // Mark sent right after creation so a failing greeting never triggers duplicate consultations
      const createdId = String(data.id);
      setKonsultasiStatus((prev) => ({ ...prev, [msgId]: "sent" }));
      setReferredConsultationIds((prev) => ({ ...prev, [msgId]: createdId }));

      apiSendChat(createdId, "Halo Ahli Gizi, saya diarahkan oleh NutriCoach AI untuk berkonsultasi.").catch(() => {});

      const closingMsg: ChatMessage = {
        id: nextTempId("closing"),
        sender: "ai",
        message: 'Permintaan konsultasi Anda sudah diteruskan ke Ahli Gizi. Klik **"Buka Ruang Konsultasi"** atau pilih dari sidebar untuk melanjutkan percakapan.',
        needs_consultation: false,
        sent_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, closingMsg]);
      await loadConsultations();
    } catch {
      setKonsultasiStatus((prev) => {
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
      alert("Gagal mengirim permintaan konsultasi.");
    }
  };

  const handleSelectConsultation = useCallback((consultationId: string) => {
    activeSessionRef.current = null;
    setViewMode("consultation");
    setActiveConsultationId(consultationId);
    setActiveSession(null);
    setSidebarOpen(false);
  }, []);

  const handleDeleteConsultation = async (consultationId: string) => {
    if (deletingConsultationId) return;
    if (!window.confirm("Hapus riwayat konsultasi ini?")) return;

    setDeletingConsultationId(consultationId);
    try {
      const { ok, data } = await apiDeleteConsultation(consultationId);
      if (!ok) {
        alert(data?.error || "Gagal menghapus riwayat konsultasi.");
        return;
      }
      setConsultations((prev) => prev.filter((c) => c.id !== consultationId));
      if (activeConsultationId === consultationId) {
        setActiveConsultationId(null);
      }
    } catch {
      alert("Gagal terhubung ke server saat menghapus konsultasi.");
    } finally {
      setDeletingConsultationId(null);
    }
  };

  const selectedConsultation = consultations.find((c) => c.id === activeConsultationId) || null;
  const consultationTitle =
    selectedConsultation?.handled_by && selectedConsultation.status === "pending"
      ? `Terhubung dengan ${selectedConsultation.handled_by}`
      : "Chat Ahli Gizi";

  return (
    <div className={styles.layout}>
      <CoachSidebar
        open={sidebarOpen}
        viewMode={viewMode}
        sessions={sessions}
        activeSession={activeSession}
        deletingSessionId={deletingSessionId}
        consultations={consultations}
        activeConsultation={activeConsultationId}
        deletingConsultationId={deletingConsultationId}
        onClose={() => setSidebarOpen(false)}
        onNewSession={handleNewSession}
        onSelectSession={selectSession}
        onDeleteSession={handleDeleteSession}
        onRefreshConsultations={loadConsultations}
        onSelectConsultation={handleSelectConsultation}
        onDeleteConsultation={handleDeleteConsultation}
      />

      <main className={styles.main}>
        <header className={styles.chatHeader}>
          <button
            type="button"
            className={styles.menuBtn}
            onClick={() => setSidebarOpen(true)}
            aria-label="Buka daftar sesi"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          {viewMode === "coach" ? (
            <>
              <div className={styles.aiAvatar} aria-hidden="true">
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
              <div className={styles.doctorAvatar} aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="8.5" cy="7" r="4" />
                  <polyline points="17 11 19 13 23 9" />
                </svg>
              </div>
              <div className={styles.headerInfo}>
                <h2>{consultationTitle}</h2>
                <span className={styles.onlineStatus}>
                  <span className={wsConnected ? styles.onlineDot : styles.onlineDotRed} />
                  {wsConnected ? "Real-time" : "Sinkronisasi Berkala"}
                </span>
              </div>
              <div
                className={styles.wsBadge}
                style={{
                  background: wsConnected ? "#e8f5e9" : "#fff8e1",
                  color: wsConnected ? "#1b6d24" : "#b45309",
                }}
              >
                {wsConnected ? "WebSocket Terhubung" : "Sinkronisasi Berkala"}
              </div>
            </>
          )}
        </header>

        {loadError && (
          <div className={styles.errorBanner} role="alert">
            <span>{loadError}</span>
            <button type="button" className={styles.retryBtn} onClick={() => loadInitialData()}>
              Coba Lagi
            </button>
          </div>
        )}

        {initialLoading ? (
          <div className={styles.loadingState}>Memuat sesi NutriCoach...</div>
        ) : viewMode === "coach" ? (
          <CoachChatView
            activeSession={activeSession}
            messages={messages}
            input={input}
            isTyping={isTyping}
            konsultasiStatus={konsultasiStatus}
            referredConsultationIds={referredConsultationIds}
            messagesEndRef={messagesEndRef}
            onInputChange={setInput}
            onSendMessage={sendMessage}
            onNewSession={handleNewSession}
            onRefer={handleKirimKonsultasi}
            onOpenConsultation={handleSelectConsultation}
          />
        ) : selectedConsultation ? (
          <ConsultationChatView
            key={selectedConsultation.id}
            consultation={selectedConsultation}
            onRefreshConsultations={loadConsultations}
            onWsStatusChange={setWsConnected}
          />
        ) : (
          <div className={styles.messagesContainer}>
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon} aria-hidden="true">
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#1b6d24" strokeWidth="1.75">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="8.5" cy="7" r="4" />
                  <polyline points="17 11 19 13 23 9" />
                </svg>
              </div>
              <h3>Konsultasi Ahli Gizi</h3>
              <p>Pilih sesi konsultasi di sidebar untuk melihat percakapan.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
