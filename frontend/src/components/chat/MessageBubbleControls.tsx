"use client";

import { useState, useEffect, useRef } from "react";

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

interface ChatBubbleMenuProps {
  canEdit: boolean;
  canDelete: boolean;
  onStartEdit: () => void;
  onDelete: () => void;
}

export function ChatBubbleMenu({
  canEdit,
  canDelete,
  onStartEdit,
  onDelete,
}: ChatBubbleMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  if (!canEdit && !canDelete) return null;

  return (
    <div ref={menuRef} className="absolute top-1.5 right-1.5 z-20">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Opsi pesan"
        aria-label="Opsi pesan"
        aria-expanded={open}
        className={`flex h-6 w-6 items-center justify-center rounded-full border-none bg-transparent text-inherit transition-all cursor-pointer hover:bg-white/15 ${
          open ? "opacity-100 bg-white/15" : "opacity-65 sm:opacity-0 sm:group-hover:opacity-100"
        }`}
      >
        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 w-36 overflow-hidden rounded-lg border border-surface-high bg-surface-lowest py-1 text-on-surface shadow-lg z-30">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onStartEdit();
              }}
              className="flex w-full items-center gap-2 border-none bg-transparent px-3 py-2 text-left text-xs font-medium text-on-surface hover:bg-surface-low cursor-pointer transition-colors"
            >
              <svg className="w-3.5 h-3.5 text-primary shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
              Edit Pesan
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
              className="flex w-full items-center gap-2 border-none bg-transparent px-3 py-2 text-left text-xs font-medium text-error hover:bg-error-container/50 cursor-pointer transition-colors"
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
              Hapus Pesan
            </button>
          )}
        </div>
      )}
    </div>
  );
}
