import { FormEvent, RefObject, useState, useEffect, useMemo } from "react";
import { ChatMsg } from "./PatientDetailClient";
import { canEditMessage, formatTime, groupMessagesByDate } from "@/lib/coach-utils";
import { MessageStatusIcon } from "@/components/chat/MessageStatusIcon";
import { ChatBubbleMenu, ChatInlineEditor } from "@/components/chat/MessageBubbleControls";

interface PatientChatAreaProps {
  patientName: string;
  handledBy?: string;
  coachMessage?: string;
  wsConnected: boolean;
  chatMsgs: ChatMsg[];
  chatInput: string;
  chatSending: boolean;
  consultationStatus: string;
  chatEndRef: RefObject<HTMLDivElement | null>;
  onChatInputChange: (val: string) => void;
  onEditMsg: (id: string, newText: string) => Promise<boolean>;
  onDeleteMsg: (id: string) => void;
  onTangani: () => void;
  onSend: (e: FormEvent) => void;
}

export function PatientChatArea({
  patientName,
  handledBy,
  coachMessage,
  wsConnected,
  chatMsgs,
  chatInput,
  chatSending,
  consultationStatus,
  chatEndRef,
  onChatInputChange,
  onEditMsg,
  onDeleteMsg,
  onTangani,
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
      <header className="flex items-center justify-between gap-3 border-b border-surface-high bg-surface-lowest px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary">
            <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <div className="min-w-0">
            <h3 className="font-headline text-[15px] font-bold text-on-surface truncate">Konsultasi: {patientName}</h3>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-outline">
              <span className="inline-flex items-center gap-1.5">
                <span className={`inline-block h-1.5 w-1.5 rounded-full ${wsConnected ? "bg-macro-fiber" : "bg-error"}`} />
                {wsConnected ? "WebSocket Real-time Aktif" : "Offline"}
              </span>
              {handledBy && <span className="truncate">· Penanggung jawab: {handledBy}</span>}
            </span>
          </div>
        </div>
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
