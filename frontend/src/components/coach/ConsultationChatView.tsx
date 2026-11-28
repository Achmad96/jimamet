import { useState, useEffect, useMemo } from "react";
import {
  Consultation,
  ConsultationChat,
  canEditMessage,
  formatTime,
  getEffectiveConsultationStatus,
  groupMessagesByDate,
} from "@/lib/coach-utils";
import { MessageStatusIcon } from "@/components/chat/MessageStatusIcon";
import { ChatBubbleMenu, ChatInlineEditor } from "@/components/chat/MessageBubbleControls";

interface ConsultationChatViewProps {
  activeConsultationId: string | null;
  activeConsultation: Consultation | null;
  consultationChats: ConsultationChat[];
  onEditChat: (msgId: string, newText: string) => Promise<boolean>;
  onDeleteChat: (msgId: string) => void;
}

export function ConsultationChatView({
  activeConsultationId,
  activeConsultation,
  consultationChats,
  onEditChat,
  onDeleteChat,
}: ConsultationChatViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const dateGroups = useMemo(
    () => groupMessagesByDate(consultationChats, nowMs),
    [consultationChats, nowMs]
  );

  if (!activeConsultationId) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-on-surface-variant text-center p-6">
        <div className="w-13 h-13 rounded-lg bg-surface-lowest border border-surface-high text-primary flex items-center justify-center mb-4">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
          </svg>
        </div>
        <h3 className="font-headline text-lg font-bold m-0 mb-1.5 text-on-surface">Konsultasi Ahli Gizi</h3>
        <p className="text-[13px] max-w-90 leading-relaxed">Pilih sesi konsultasi di sidebar kiri untuk membuka riwayat pesan dan catatan klinis.</p>
      </div>
    );
  }

  const effStatus = activeConsultation ? getEffectiveConsultationStatus(activeConsultation) : "pending";
  const isClosed = effStatus === "completed" || effStatus === "cancelled";
  const clinicalNotes = activeConsultation?.nutritionist_notes?.trim();

  return (
    <>
      {/* ── Status Banner ── */}
      {activeConsultation && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs leading-relaxed ${
            effStatus === "active"
              ? "border-[#2b6f77]/30 bg-[#2b6f77]/8 text-on-surface"
              : effStatus === "completed"
                ? "border-primary/25 bg-primary-fixed/45 text-on-surface"
                : effStatus === "cancelled"
                  ? "border-surface-high bg-surface-low text-on-surface-variant"
                  : "border-[#d9822b]/30 bg-[#d9822b]/8 text-on-surface"
          }`}>
          {effStatus === "pending" && (
            <span>
              <strong className="font-semibold text-[#d9822b]">Menunggu Penanganan:</strong> Permintaan konsultasi Anda sudah masuk antrean dan menunggu diambil alih oleh Ahli Gizi.
            </span>
          )}
          {effStatus === "active" && (
            <span>
              <strong className="font-semibold text-[#2b6f77]">Sedang Ditangani:</strong>{" "}
              {activeConsultation.handled_by ? `${activeConsultation.handled_by} sedang menangani sesi Anda.` : "Ahli Gizi sedang menangani sesi Anda."} Anda dapat berdiskusi secara langsung melalui chat di bawah.
            </span>
          )}
          {effStatus === "completed" && (
            <span>
              <strong className="font-semibold text-primary">Sesi Selesai:</strong> Konsultasi ini telah diselesaikan oleh Ahli Gizi.
            </span>
          )}
          {effStatus === "cancelled" && (
            <span>
              <strong className="font-semibold">Sesi Dibatalkan:</strong> Tiket konsultasi ini telah dibatalkan.
            </span>
          )}
        </div>
      )}

      {/* ── Clinical Notes Card (Catatan Klinis Ahli Gizi) ── */}
      {clinicalNotes && (
        <div className="rounded-lg border border-primary/25 bg-surface-lowest p-4 shadow-xs">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
              Catatan Klinis Ahli Gizi
            </span>
            {activeConsultation?.handled_by && (
              <span className="font-mono text-[10px] text-outline">{activeConsultation.handled_by}</span>
            )}
          </div>
          <p className="m-0 whitespace-pre-wrap text-[13px] leading-relaxed text-on-surface">{clinicalNotes}</p>
        </div>
      )}

      {consultationChats.length === 0 && (
        <div className="text-center my-4 mx-auto max-w-135 text-on-surface-variant text-[13px]">
          <p>Menunggu respons dari Ahli Gizi yang bertugas...</p>
          <p className="text-xs text-outline mt-1.5">Pesan dan pembaruan status disinkronisasikan secara langsung melalui WebSocket.</p>
        </div>
      )}

      {dateGroups.map((group) => (
        <div key={group.key} className="flex flex-col gap-3">
          <div className="my-1 flex justify-center">
            <span className="rounded-full border border-surface-high bg-surface-lowest px-3.5 py-1 font-mono text-[11px] font-medium text-on-surface-variant shadow-2xs">
              {group.label}
            </span>
          </div>

          {group.items.map((msg, i) => {
            const isOutgoing = msg.sender === "user";
            const isReady = msg.status !== "pending" && msg.status !== "failed";
            const canModify = isOutgoing && !isClosed && isReady;
            const canEdit = canModify && canEditMessage(msg.sent_at, nowMs);
            const isEditing = editingId === msg.id;

            return (
              <div key={msg.id || i} className={`flex w-full ${isOutgoing ? "justify-end" : "justify-start"}`}>
                <div
                  className={`group relative max-w-[75%] sm:max-w-[72%] py-3.5 px-4.5 rounded-lg text-sm leading-relaxed ${
                    isOutgoing
                      ? "bg-primary text-on-primary rounded-br-sm"
                      : "bg-surface-lowest text-on-surface rounded-bl-sm border border-surface-high border-l-3 border-l-macro-fat"
                  }`}
                >
                  {canModify && !isEditing && (
                    <ChatBubbleMenu
                      canEdit={canEdit}
                      canDelete={canModify}
                      onStartEdit={() => setEditingId(msg.id)}
                      onDelete={() => onDeleteChat(msg.id)}
                    />
                  )}

                  {msg.sender === "nutritionist" && (
                    <div className="font-mono text-[10px] font-semibold tracking-wider text-macro-fat mb-1.5">
                      AHLI GIZI KLINIS
                    </div>
                  )}

                  {isEditing ? (
                    <ChatInlineEditor
                      initialText={msg.message}
                      onSave={(newText) => onEditChat(msg.id, newText)}
                      onCancel={() => setEditingId(null)}
                    />
                  ) : (
                    <p className={`m-0 whitespace-pre-wrap ${canModify ? "pr-6" : ""}`}>{msg.message}</p>
                  )}

                  <div className="mt-2 flex items-center justify-end gap-1.5">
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
    </>
  );
}
