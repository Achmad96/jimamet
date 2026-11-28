import Link from "next/link";

interface PatientDetailHeaderProps {
  consultationStatus: string;
  onTangani: () => void;
  onComplete: () => void;
  onCancel: () => void;
}

const statusMeta: Record<string, { label: string; className: string }> = {
  pending: { label: "Menunggu", className: "bg-[#d9822b]/15 text-[#d9822b]" },
  active: { label: "Ditangani", className: "bg-[#2b6f77]/15 text-[#2b6f77]" },
  completed: { label: "Selesai", className: "bg-primary-fixed text-primary" },
  cancelled: { label: "Dibatalkan", className: "bg-surface-high text-outline" }
};

export function PatientDetailHeader({
  consultationStatus,
  onTangani,
  onComplete,
  onCancel
}: PatientDetailHeaderProps) {
  const badge = statusMeta[consultationStatus] || statusMeta.pending;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-high p-4">
      <Link href="/ahli-gizi/pasien" className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface no-underline">
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
        Daftar Pasien
      </Link>
      <div className="flex items-center gap-1.5">
        {consultationStatus === "pending" && (
          <>
            <button onClick={onTangani} className="cursor-pointer rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-on-primary hover:bg-primary-container">
              Tangani
            </button>
            <button onClick={onCancel} className="cursor-pointer rounded-md border border-surface-high bg-surface-lowest px-2 py-1 text-xs font-semibold text-on-surface-variant hover:bg-error-container hover:text-error">
              Batalkan
            </button>
          </>
        )}
        {consultationStatus === "active" && (
          <>
            <button onClick={onComplete} className="cursor-pointer rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-on-primary hover:bg-primary-container">
              Selesaikan
            </button>
            <button onClick={onCancel} className="cursor-pointer rounded-md border border-surface-high bg-surface-lowest px-2 py-1 text-xs font-semibold text-on-surface-variant hover:bg-error-container hover:text-error">
              Batalkan
            </button>
          </>
        )}
        <span className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${badge.className}`}>
          {badge.label}
        </span>
      </div>
    </div>
  );
}
