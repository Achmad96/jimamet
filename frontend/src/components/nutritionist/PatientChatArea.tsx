import { FormEvent, RefObject, useState, useEffect, useMemo } from "react";
import { ChatMsg } from "./PatientDetailClient";
import { canEditMessage, formatTime, groupMessagesByDate } from "@/lib/coach-utils";
import { MessageStatusIcon } from "@/components/chat/MessageStatusIcon";
import { ChatBubbleMenu, ChatInlineEditor } from "@/components/chat/MessageBubbleControls";

interface PatientChatAreaProps {
  patientName: string;
  handledBy?: string;
  coachMessage?: string;
  chatMsgs: ChatMsg[];
  chatInput: string;
  chatSending: boolean;
  consultationStatus: string;
  chatEndRef: RefObject<HTMLDivElement | null>;
  infoPanelOpen: boolean;
  onOpenInfoPanel: () => void;
  onChatInputChange: (val: string) => void;
  onEditMsg: (id: string, newText: string) => Promise<boolean>;
  onDeleteMsg: (id: string) => void;
  onTangani: () => void;
  onComplete: () => void;
  onCancel: () => void;
  onSend: (e: FormEvent) => void;
}

export function PatientChatArea({
  patientName,
  handledBy,
  coachMessage,
  chatMsgs,
  chatInput,
  chatSending,
  consultationStatus,
  chatEndRef,
  infoPanelOpen,
  onOpenInfoPanel,
  onChatInputChange,
  onEditMsg,
  onDeleteMsg,
  onTangani,
  onComplete,
  onCancel,
  onSend
}: PatientChatAreaProps) {
  const isClosed = consultationStatus === "completed" || consultationStatus === "cancelled";
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const dateGroups = useMemo(() => groupMessagesByDate(chatMsgs, nowMs), [chatMsgs, nowMs]);

  return (
    <main className="flex flex-1 flex-col bg-surface min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-high bg-surface-lowest px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          {!infoPanelOpen && (
            <button
              type="button"
              onClick={onOpenInfoPanel}
              title="Tampilkan informasi pasien"
              aria-label="Tampilkan informasi pasien"
              className="hidden min-[1101px]:inline-flex items-center gap-1.5 rounded-lg border border-surface-high bg-surface-low px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant hover:bg-surface-high hover:text-on-surface cursor-pointer transition-colors shrink-0"
            >
              <svg className="w-3.5 h-3.5 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
                <polyline points="14 9 17 12 14 15" />
              </svg>
              <span>Info Pasien</span>
            </button>
          )}

          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary">
            <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <div className="min-w-0">
            <h3 className="font-headline text-[15px] font-bold text-on-surface truncate">
              Konsultasi: {patientName}
            </h3>
            <span className="mt-0.5 block font-mono text-[11px] text-outline truncate">
              {handledBy ? `Penanggung jawab: ${handledBy}` : "Sesi Konsultasi Klinis"}
            </span>
          </div>
        </div>

        {/* Session Actions (UI/UX separated cleanly from navigation) */}
        {!isClosed && (
          <div className="flex items-center gap-2 shrink-0">
            {consultationStatus === "pending" && (
              <button
                type="button"
                onClick={onTangani}
                className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary shadow-2xs transition-colors hover:bg-primary-container"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                Tangani Sesi
              </button>
            )}
            {consultationStatus === "active" && (
              <button
                type="button"
                onClick={onComplete}
                className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary shadow-2xs transition-colors hover:bg-primary-container"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
                Selesaikan Sesi
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg border border-error/25 bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-error transition-colors hover:bg-error-container/60"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
              Batalkan
            </button>
          </div>
        )}
      </header>

      {coachMessage && (
        <div className="border-b border-surface-high bg-primary-fixed/35 px-5 py-3 text-xs text-on-surface">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary block mb-0.5">Ringkasan Eskalasi NutriCoach AI</span>
          <p className="text-on-surface-variant leading-relaxed">{coachMessage}</p>
        </div>
      )}

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-6">
        {chatMsgs.length === 0 && (
          <div className="flex flex-1 items-center justify-center text-[13px] text-outline">
            <p>Belum ada pesan percakapan dengan pasien ini.</p>
          </div>
        )}

        {dateGroups.map((group) => (
          <div key={group.key} className="flex flex-col gap-3">
            <div className="my-1 flex justify-center">
              <span className="rounded-full border border-surface-high bg-surface-lowest px-3.5 py-1 font-mono text-[11px] font-medium text-on-surface-variant shadow-2xs">
                {group.label}
              </span>
            </div>

            {group.items.map((msg) => {
              const isOutgoing = msg.sender === "nutritionist";
              const isReady = msg.status !== "pending" && msg.status !== "failed";
              const canModify = isOutgoing && !isClosed && isReady;
              const canEdit = canModify && canEditMessage(msg.sent_at, nowMs);
              const isEditing = editingId === msg.id;

              return (
                <div key={msg.id} className={`flex ${isOutgoing ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`group relative max-w-[70%] px-4 py-3 text-[13px] leading-[1.55] ${
                      isOutgoing
                        ? "rounded-[12px_12px_2px_12px] bg-primary text-on-primary"
                        : "rounded-[12px_12px_12px_2px] border border-surface-high bg-surface-lowest text-on-surface"
                    }`}
                  >
                    {canModify && !isEditing && (
                      <ChatBubbleMenu
                        canEdit={canEdit}
                        canDelete={canModify}
                        onStartEdit={() => setEditingId(msg.id)}
                        onDelete={() => onDeleteMsg(msg.id)}
                      />
                    )}

                    {isEditing ? (
                      <ChatInlineEditor
                        initialText={msg.message}
                        onSave={(newText) => onEditMsg(msg.id, newText)}
                        onCancel={() => setEditingId(null)}
                      />
                    ) : (
                      <p className={`whitespace-pre-wrap ${canModify ? "pr-6" : ""}`}>{msg.message}</p>
                    )}

                    <div className="mt-1.5 flex items-center justify-end gap-1.5">
                      {msg.edited_at && (
                        <span className="font-mono text-[10px] opacity-60 italic">Diedit</span>
                      )}
                      <span className="font-mono text-[10px] opacity-65">{formatTime(msg.sent_at)}</span>
                      {isOutgoing && <MessageStatusIcon status={msg.status || "sent"} />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        <div ref={chatEndRef} />
      </div>

      {consultationStatus === "pending" ? (
        <div className="flex flex-col items-center gap-2 border-t border-surface-high bg-surface-lowest p-4.5">
          <p className="text-xs text-on-surface-variant">Ambil alih sesi ini untuk mengaktifkan percakapan dan status &ldquo;Sedang Ditangani&rdquo;.</p>
          <button onClick={onTangani} className="cursor-pointer rounded-md bg-primary px-6 py-2.5 text-[13px] font-semibold text-on-primary transition-colors hover:bg-primary-container">
            Ambil Alih & Tangani Pasien
          </button>
        </div>
      ) : isClosed ? (
        <div className="border-t border-surface-high bg-surface-lowest px-5 py-3.5 text-center text-xs font-medium text-on-surface-variant">
          {consultationStatus === "completed"
            ? "Sesi konsultasi telah diselesaikan. Catatan klinis dapat dilihat langsung oleh pasien."
            : "Sesi konsultasi ini telah dibatalkan."}
        </div>
      ) : (
        <form className="flex gap-2.5 border-t border-surface-high bg-surface-lowest px-5 py-3.5" onSubmit={onSend}>
          <input
            type="text"
            value={chatInput}
            onChange={(e) => onChatInputChange(e.target.value)}
            placeholder="Ketik arahan klinis untuk pasien..."
            className="flex-1 rounded-md border border-outline-variant bg-surface-low px-3.5 py-2.5 text-[13px] text-on-surface outline-none transition-colors focus:border-primary focus:bg-surface-lowest"
            disabled={chatSending}
          />
          <button
            type="submit"
            className="cursor-pointer rounded-md bg-primary px-5 py-2.5 text-[13px] font-semibold text-on-primary transition-colors hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-45"
            disabled={chatSending || !chatInput.trim()}>
            {chatSending ? "..." : "Kirim"}
          </button>
        </form>
      )}
    </main>
  );
}
