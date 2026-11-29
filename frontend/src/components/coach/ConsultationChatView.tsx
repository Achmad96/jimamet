"use client";

import { useState, useEffect, useRef, FormEvent, useCallback } from "react";
import styles from "@/app/dashboard/coach/coach.module.css";
import { apiListChat, apiSendChat, apiGetWsToken, getWsConsultationUrl } from "@/lib/api";
import { Consultation, ConsultationChat, formatTime, getConsultationStatusMeta } from "./types";

interface ConsultationChatViewProps {
  consultation: Consultation;
  onRefreshConsultations: () => Promise<void>;
  onWsStatusChange: (connected: boolean) => void;
}

export function ConsultationChatView({
  consultation,
  onRefreshConsultations,
  onWsStatusChange,
}: ConsultationChatViewProps) {
  const [chats, setChats] = useState<ConsultationChat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const tempIdRef = useRef(0);
  const statusMeta = getConsultationStatusMeta(consultation);

  const nextId = (prefix: string) => {
    tempIdRef.current += 1;
    return `${prefix}-${tempIdRef.current}`;
  };

  const fetchChats = useCallback(async () => {
    setError(null);
    try {
      const { ok, data } = await apiListChat(consultation.id);
      if (ok && Array.isArray(data)) {
        setChats(data);
      } else {
        setError((data as { error?: string })?.error || "Gagal memuat pesan konsultasi.");
      }
    } catch {
      setError("Gagal terhubung ke server untuk memuat pesan konsultasi.");
    }
  }, [consultation.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setChats([]);
    Promise.all([fetchChats(), onRefreshConsultations()]).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [consultation.id, fetchChats, onRefreshConsultations]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chats]);

  // WebSocket real-time connection with try/catch and exponential backoff reconnect
  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const scheduleReconnect = () => {
      if (cancelled) return;
      const delay = Math.min(2000 * Math.pow(2, attempt), 30000);
      attempt += 1;
      reconnectTimer = setTimeout(connect, delay);
    };

    const connect = async () => {
      try {
        const wsToken = await apiGetWsToken();
        if (cancelled) return;
        const ws = new WebSocket(getWsConsultationUrl(consultation.id, wsToken));

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          attempt = 0;
          setWsConnected(true);
          onWsStatusChange(true);
          onRefreshConsultations();
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === "chat_message") {
              const newMsg: ConsultationChat = {
                id: data.id || nextId("ws"),
                sender: data.sender,
                message: data.message,
                sent_at: data.sent_at || new Date().toISOString(),
              };
              setChats((prev) => {
                if (prev.some((m) => m.id === newMsg.id && newMsg.id !== "")) return prev;
                return [...prev, newMsg];
              });
            }
          } catch {}
        };

        ws.onclose = () => {
          if (cancelled) return;
          setWsConnected(false);
          onWsStatusChange(false);
          scheduleReconnect();
        };

        ws.onerror = () => {
          if (!cancelled) {
            setWsConnected(false);
            onWsStatusChange(false);
          }
        };

        wsRef.current = ws;
      } catch {
        if (cancelled) return;
        setWsConnected(false);
        onWsStatusChange(false);
        scheduleReconnect();
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
      setWsConnected(false);
      onWsStatusChange(false);
    };
  }, [consultation.id, onRefreshConsultations, onWsStatusChange]);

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
        onRefreshConsultations();
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [consultation.id, wsConnected, onRefreshConsultations]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending || statusMeta.isClosed) return;

    setSending(true);
    setInput("");
    try {
      const { ok, data } = await apiSendChat(consultation.id, text);
      if (ok) {
        setChats((prev) => {
          const id = data?.id || nextId("local");
          if (prev.some((m) => m.id === id)) return prev;
          return [
            ...prev,
            {
              id,
              sender: "user",
              message: data?.message || text,
              sent_at: data?.sent_at || new Date().toISOString(),
            },
          ];
        });
      } else {
        setInput(text);
        onRefreshConsultations();
        alert(data?.error || "Gagal mengirim pesan ke ahli gizi.");
      }
    } catch {
      setInput(text);
      alert("Gagal terhubung ke server.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div className={styles.messagesContainer}>
        {error && (
          <div className={styles.errorBanner} role="alert">
            <span>{error}</span>
            <button type="button" className={styles.retryBtn} onClick={fetchChats}>
              Coba Lagi
            </button>
          </div>
        )}

        {loading ? (
          <div className={styles.loadingState}>Memuat percakapan konsultasi...</div>
        ) : chats.length === 0 && !error ? (
          <div className={styles.welcomeState}>
            <p>Menunggu balasan dari ahli gizi.</p>
            <p className={styles.welcomeSub}>Pesan akan muncul otomatis saat ahli gizi membalas.</p>
          </div>
        ) : (
          chats.map((msg, i) => (
            <div
              key={msg.id || i}
              className={`${styles.msgRow} ${msg.sender === "user" ? styles.msgRowUser : styles.msgRowAi}`}
            >
              <div className={`${styles.bubble} ${msg.sender === "user" ? styles.bubbleUser : styles.bubbleDoctor}`}>
                {msg.sender === "nutritionist" && (
                  <div className={styles.senderLabel}>{consultation.handled_by || "Ahli Gizi"}</div>
                )}
                <p>{msg.message}</p>
                <span className={styles.msgTime}>{formatTime(msg.sent_at)}</span>
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {statusMeta.isClosed ? (
        <div className={styles.inputArea}>
          <div className={styles.closedNotice}>
            {consultation.status === "cancelled"
              ? "Konsultasi ini telah dibatalkan. Anda tidak dapat mengirim pesan lagi."
              : "Konsultasi ini telah diselesaikan. Anda tidak dapat mengirim pesan lagi."}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSend} className={styles.inputArea}>
          <input
            type="text"
            placeholder="Balas pesan ahli gizi..."
            aria-label="Balas pesan ahli gizi"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className={styles.inputField}
            disabled={sending}
          />
          <button
            type="submit"
            className={styles.sendBtn}
            disabled={!input.trim() || sending}
            aria-label="Kirim pesan ke ahli gizi"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        </form>
      )}
    </>
  );
}
