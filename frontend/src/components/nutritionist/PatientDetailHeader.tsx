import Link from "next/link";

interface PatientDetailHeaderProps {
  consultationStatus: string;
  onClosePanel?: () => void;
}

const statusMeta: Record<string, { label: string; dot: string; className: string }> = {
  pending: {
    label: "Menunggu",
    dot: "bg-[#d9822b]",
    className: "bg-[#d9822b]/12 text-[#b46519] border border-[#d9822b]/25",
  },
  active: {
    label: "Ditangani",
    dot: "bg-[#2b6f77]",
    className: "bg-[#2b6f77]/12 text-[#2b6f77] border border-[#2b6f77]/25",
  },
  completed: {
    label: "Selesai",
    dot: "bg-primary",
    className: "bg-primary-fixed text-primary border border-primary/20",
  },
  cancelled: {
    label: "Dibatalkan",
    dot: "bg-outline",
    className: "bg-surface-high text-outline border border-outline-variant",
  },
};

export function PatientDetailHeader({
  consultationStatus,
  onClosePanel,
}: PatientDetailHeaderProps) {
  const badge = statusMeta[consultationStatus] || statusMeta.pending;

  return (
    <div className="flex items-center justify-between gap-2 border-b border-surface-high px-4 py-3.5">
      <Link
        href="/ahli-gizi/pasien"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface no-underline shrink-0"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
        <span>Daftar Pasien</span>
      </Link>

      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${badge.className}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
          {badge.label}
        </span>

        {onClosePanel && (
          <button
            type="button"
            onClick={onClosePanel}
            title="Tutup panel informasi pasien"
            aria-label="Tutup panel informasi pasien"
            className="hidden min-[1101px]:flex h-7 w-7 items-center justify-center rounded-md border border-surface-high bg-surface-low text-on-surface-variant hover:bg-surface-high hover:text-on-surface cursor-pointer transition-colors"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
              <polyline points="15 9 12 12 15 15" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
