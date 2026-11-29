"use client";

import { FormEvent, RefObject } from "react";
import styles from "@/app/dashboard/coach/coach.module.css";
import { ChatMessage, QUICK_REPLIES, formatTime } from "./types";

interface CoachChatViewProps {
  activeSession: string | null;
  messages: ChatMessage[];
  input: string;
  isTyping: boolean;
  konsultasiStatus: Record<string, "loading" | "sent">;
  referredConsultationIds: Record<string, string>;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  onInputChange: (val: string) => void;
  onSendMessage: (text: string) => void;
  onNewSession: () => void;
  onRefer: (msgId: string, text: string) => void;
  onOpenConsultation: (consultationId: string) => void;
}

function renderFormattedText(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part.replace(/\*\*/g, "");
  });
}

export function CoachChatView({
  activeSession,
  messages,
  input,
  isTyping,
  konsultasiStatus,
  referredConsultationIds,
  messagesEndRef,
  onInputChange,
  onSendMessage,
  onNewSession,
  onRefer,
  onOpenConsultation,
}: CoachChatViewProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSendMessage(input);
  };

  return (
    <>
      <div className={styles.messagesContainer}>
        {!activeSession ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon} aria-hidden="true">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" strokeWidth="1.75">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
            <h3>Selamat Datang di NutriCoach AI</h3>
            <p>Mulai sesi baru untuk berkonsultasi tentang gizi dan kesehatan Anda.</p>
            <button type="button" className={styles.startBtn} onClick={onNewSession}>
              Mulai Sesi Pertama
            </button>
          </div>
        ) : (
          <>
            {messages.length === 0 && (
              <div className={styles.welcomeState}>
                <p>Halo! Saya NutriCoach AI. Ada yang bisa saya bantu?</p>
                <div className={styles.quickReplies}>
                  {QUICK_REPLIES.map((q) => (
                    <button key={q} type="button" className={styles.quickBtn} onClick={() => onSendMessage(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, i) => {
              const status = konsultasiStatus[msg.id];
              const createdConsulId = referredConsultationIds[msg.id];
              return (
                <div
                  key={msg.id || i}
                  className={`${styles.msgRow} ${msg.sender === "user" ? styles.msgRowUser : styles.msgRowAi}`}
                >
                  <div className={`${styles.bubble} ${msg.sender === "user" ? styles.bubbleUser : styles.bubbleAi}`}>
                    <p>{renderFormattedText(msg.message)}</p>
                    <span className={styles.msgTime}>{formatTime(msg.sent_at)}</span>

                    {msg.needs_consultation && status !== "sent" && (
                      <button
                        type="button"
                        onClick={() => onRefer(msg.id, msg.message)}
                        disabled={status === "loading"}
                        className={styles.konsultasiBtn}
                      >
                        {status === "loading" ? "Mengirim rujukan..." : "Hubungi Ahli Gizi Sekarang"}
                      </button>
                    )}

                    {msg.needs_consultation && status === "sent" && (
                      <div className={styles.konsultasiSentRow}>
                        <span className={styles.konsultasiSent}>Permintaan terkirim ke Ahli Gizi.</span>
                        {createdConsulId && (
                          <button
                            type="button"
                            className={styles.openConsulBtn}
                            onClick={() => onOpenConsultation(createdConsulId)}
                          >
                            Buka Ruang Konsultasi
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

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
        <div ref={messagesEndRef} />
      </div>

      {activeSession && (
        <form onSubmit={handleSubmit} className={styles.inputArea}>
          <input
            type="text"
            placeholder="Ketik pertanyaan tentang gizi..."
            aria-label="Ketik pertanyaan untuk NutriCoach AI"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            className={styles.inputField}
            disabled={isTyping}
          />
          <button
            type="submit"
            className={styles.sendBtn}
            disabled={!input.trim() || isTyping}
            aria-label="Kirim pesan ke NutriCoach AI"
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
