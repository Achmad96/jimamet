"use client";

import { useState } from "react";

interface ChatInlineEditorProps {
  initialText: string;
  onSave: (newText: string) => Promise<boolean> | boolean;
  onCancel: () => void;
}

export function ChatInlineEditor({ initialText, onSave, onCancel }: ChatInlineEditorProps) {
  const [draft, setDraft] = useState(initialText);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const trimmed = draft.trim();
    if (!trimmed || saving) return;
    if (trimmed === initialText.trim()) {
      onCancel();
      return;
    }
    setSaving(true);
    try {
      const ok = await onSave(trimmed);
      if (ok) {
        onCancel();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 min-w-52">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSave();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        rows={2}
        autoFocus
        disabled={saving}
        className="w-full rounded-md border border-white/25 bg-black/20 px-2.5 py-1.5 text-[13px] text-inherit placeholder:text-white/50 outline-none focus:border-white/60 resize-none"
      />
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded px-2 py-1 text-[11px] font-medium bg-white/10 hover:bg-white/20 text-inherit border-none cursor-pointer transition-colors disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!draft.trim() || saving}
          className="rounded px-2.5 py-1 text-[11px] font-semibold bg-white text-primary hover:bg-white/90 border-none cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "Menyimpan..." : "Simpan"}
        </button>
      </div>
    </div>
  );
}

interface ChatBubbleActionsProps {
  canEdit: boolean;
  canDelete: boolean;
  onStartEdit: () => void;
  onDelete: () => void;
}

export function ChatBubbleActions({
  canEdit,
  canDelete,
  onStartEdit,
  onDelete,
}: ChatBubbleActionsProps) {
  if (!canEdit && !canDelete) return null;

  return (
    <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
      {canEdit && (
        <button
          type="button"
          onClick={onStartEdit}
          title="Edit pesan (maks. 15 menit)"
          aria-label="Edit pesan"
          className="flex items-center justify-center rounded p-1 text-inherit opacity-65 hover:opacity-100 hover:bg-white/10 bg-transparent border-none cursor-pointer transition-all"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
          </svg>
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          onClick={onDelete}
          title="Hapus pesan"
          aria-label="Hapus pesan"
          className="flex items-center justify-center rounded p-1 text-inherit opacity-65 hover:opacity-100 hover:bg-white/10 bg-transparent border-none cursor-pointer transition-all"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
        </button>
      )}
    </div>
  );
}
