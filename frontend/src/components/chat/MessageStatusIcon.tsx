import { MessageStatus } from "@/lib/coach-utils";

interface MessageStatusIconProps {
  status?: MessageStatus;
}

const statusMeta: Record<MessageStatus, { label: string }> = {
  pending: { label: "Mengirim..." },
  sent: { label: "Terkirim" },
  delivered: { label: "Diterima penerima" },
  read: { label: "Dibaca" },
  failed: { label: "Gagal mengirim" },
};

export function MessageStatusIcon({ status = "sent" }: MessageStatusIconProps) {
  const { label } = statusMeta[status] || statusMeta.sent;

  if (status === "pending") {
    return (
      <span className="inline-flex items-center opacity-70" title={label} aria-label={label}>
        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 14" />
        </svg>
      </span>
    );
  }

  if (status === "failed") {
    return (
      <span className="inline-flex items-center text-red-300" title={label} aria-label={label}>
        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </span>
    );
  }

  if (status === "sent") {
    return (
      <span className="inline-flex items-center opacity-70" title={label} aria-label={label}>
        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="4 12.5 9.5 18 20 6.5" />
        </svg>
      </span>
    );
  }

  const isRead = status === "read";
  return (
    <span
      className={`inline-flex items-center ${isRead ? "text-[#53bdeb] opacity-100" : "opacity-75"}`}
      title={label}
      aria-label={label}
    >
      <svg className="w-4 h-3.5" viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="2 12.5 7.5 18 17.5 6.5" />
        <polyline points="9.5 12.5 15 18 25.5 6.5" />
      </svg>
    </span>
  );
}
