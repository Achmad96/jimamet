import Link from "next/link";

interface SupervisionStats {
  total: number;
  pending: number;
  active: number;
  completed: number;
  cancelled: number;
}

export function NutritionistSupervisionModules({ stats }: { stats: SupervisionStats }) {
  return (
    <div className="mb-6 flex flex-col gap-6">
      {/* ── Live Queue Telemetry Strip ── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-surface-high bg-surface-lowest p-5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-outline">Menunggu</span>
          <div className="mt-2 font-mono text-3xl font-bold text-[#d9822b]">{stats.pending}</div>
          <p className="mt-1 text-xs text-on-surface-variant">Perlu diambil alih</p>
        </div>
        <div className="rounded-xl border border-surface-high bg-surface-lowest p-5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-outline">Sedang Ditangani</span>
          <div className="mt-2 font-mono text-3xl font-bold text-[#2b6f77]">{stats.active}</div>
          <p className="mt-1 text-xs text-on-surface-variant">Konsultasi berlangsung</p>
        </div>
        <div className="rounded-xl border border-surface-high bg-surface-lowest p-5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-outline">Selesai</span>
          <div className="mt-2 font-mono text-3xl font-bold text-primary">{stats.completed}</div>
          <p className="mt-1 text-xs text-on-surface-variant">Intervensi tuntas</p>
        </div>
        <div className="rounded-xl border border-surface-high bg-surface-lowest p-5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-outline">Total Rujukan</span>
          <div className="mt-2 font-mono text-3xl font-bold text-on-surface">{stats.total}</div>
          <p className="mt-1 text-xs text-on-surface-variant">Dibatalkan: {stats.cancelled}</p>
        </div>
      </div>

      {/* ── Clinical Modules ── */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-headline text-[17px] font-bold tracking-[-0.02em] text-on-surface">Modul Supervisi Klinis</h2>
        </div>
        <div className="grid grid-cols-2 gap-4 max-[768px]:grid-cols-1">
          <Link href="/ahli-gizi/pasien" className="flex items-start gap-4 rounded-xl border border-surface-high bg-surface-lowest p-6 transition-all hover:border-outline-variant hover:shadow-md">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-primary/8 text-primary">
              <span className="material-symbols-outlined text-[22px]">medical_services</span>
            </div>
            <div>
              <div className="mb-1 font-headline text-[15px] font-bold text-on-surface">Antrean Konsultasi & Medical Q&A</div>
              <div className="text-[13px] leading-[1.55] text-on-surface-variant">Tinjau eskalasi medis dari NutriCoach AI, inspeksi log asupan harian, dan berikan arahan gizi langsung.</div>
            </div>
          </Link>
          <Link href="/ahli-gizi/pasien?status=active" className="flex items-start gap-4 rounded-xl border border-surface-high bg-surface-lowest p-6 transition-all hover:border-outline-variant hover:shadow-md">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#2b6f77]/12 text-[#2b6f77]">
              <span className="material-symbols-outlined text-[22px]">clinical_notes</span>
            </div>
            <div>
              <div className="mb-1 font-headline text-[15px] font-bold text-on-surface">Sesi Sedang Ditangani ({stats.active})</div>
              <div className="text-[13px] leading-[1.55] text-on-surface-variant">Lanjutkan percakapan klinis aktif, perbarui catatan ahli gizi, atau selesaikan sesi konsultasi pasien.</div>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
