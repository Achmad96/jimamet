"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import styles from "../ahli-gizi.module.css";
import { apiGetMe, apiListConsultations, apiDeleteConsultation } from "@/lib/api";
import {
  type Consultation,
  classifyConsultation,
  formatConsultationPreview,
  formatDateTimeWib,
  getConsultationStatusMeta,
} from "@/components/coach/types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";

type FilterTab = "semua" | "waiting" | "active" | "completed" | "cancelled";

export default function KonsultasiPage() {
  const router = useRouter();
  const [items, setItems] = useState<Consultation[]>([]);
  const [doctorName, setDoctorName] = useState("");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>("semua");
  const [error, setError] = useState("");
  const reqIdRef = useRef(0);

  const fetchData = useCallback(async (silent = false) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const [meRes, listRes] = await Promise.all([apiGetMe(), apiListConsultations()]);
      if (reqId !== reqIdRef.current) return;
      if (meRes.ok && meRes.data) {
        setDoctorName((meRes.data.full_name || meRes.data.username || "").trim());
      }
      if (listRes.ok && Array.isArray(listRes.data)) {
        setItems(listRes.data);
        if (silent) setError("");
      } else if (!silent) {
        setError(listRes.data?.error || "Gagal memuat data konsultasi.");
      }
    } catch {
      if (!silent && reqId === reqIdRef.current) {
        setError("Tidak dapat terhubung ke server.");
      }
    } finally {
      if (!silent && reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      void fetchData(false);
    });
    return () => {
      cancelAnimationFrame(rafId);
      reqIdRef.current += 1;
    };
  }, [fetchData]);

  useAutoRefresh(() => {
    void fetchData(true);
  }, 12000);

  const handleDeleteKonsultasi = async (id: string) => {
    if (deletingId) return;
    if (!window.confirm("Hapus data konsultasi ini beserta seluruh riwayat obrolannya?")) return;

    setDeletingId(id);
    try {
      const { ok, data } = await apiDeleteConsultation(id);
      if (ok) {
        setItems((prev) => prev.filter((i) => i.id !== id));
        window.dispatchEvent(new Event("ag-badges-refresh"));
      } else {
        alert(data?.error || "Gagal menghapus konsultasi.");
      }
    } catch {
      alert("Gagal terhubung ke server saat menghapus konsultasi.");
    } finally {
      setDeletingId(null);
    }
  };

  const countWaiting = items.filter((i) => classifyConsultation(i) === "waiting").length;
  const countActive = items.filter((i) => classifyConsultation(i) === "active").length;
  const countCompleted = items.filter((i) => classifyConsultation(i) === "completed").length;
  const countCancelled = items.filter((i) => classifyConsultation(i) === "cancelled").length;

  const filterTabs: ReadonlyArray<{ key: FilterTab; label: string }> = [
    { key: "semua", label: `Semua (${items.length})` },
    { key: "waiting", label: `Menunggu (${countWaiting})` },
    { key: "active", label: `Ditangani (${countActive})` },
    { key: "completed", label: `Selesai (${countCompleted})` },
    ...(countCancelled > 0 || filter === "cancelled"
      ? ([{ key: "cancelled", label: `Dibatalkan (${countCancelled})` }] as const)
      : []),
  ];

  const displayed = items.filter((i) =>
    filter === "semua" ? true : classifyConsultation(i) === filter
  );

  return (
    <div>
      <div className={styles.pageHeader}>
        <div className={styles.pageHeaderRow}>
          <div>
            <h1>Konsultasi Pasien</h1>
            <p>Daftar rujukan pasien dari NutriCoach AI untuk konsultasi langsung.</p>
          </div>
          <button type="button" onClick={() => void fetchData(false)} className={styles.btnSecondary}>
            <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
              refresh
            </span>
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <span>{error}</span>
          <button type="button" className={styles.retryBtn} onClick={() => void fetchData(false)}>
            Coba Lagi
          </button>
        </div>
      )}

      <div className={styles.statGrid}>
        {[
          { label: "Total Masuk", count: items.length, color: "#0d631b" },
          { label: "Menunggu", count: countWaiting, color: "#b45309" },
          { label: "Ditangani", count: countActive, color: "#1565c0" },
          { label: "Selesai", count: countCompleted, color: "#1b6d24" },
        ].map(({ label, count, color }) => (
          <div key={label} className={styles.statCard}>
            <div className={styles.statLabel}>{label}</div>
            <div className={styles.statValue} style={{ color }}>
              {loading ? "-" : count}
            </div>
          </div>
        ))}
      </div>

      <div className={styles.filterBar} role="tablist" aria-label="Filter status konsultasi">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filter === tab.key}
            onClick={() => setFilter(tab.key)}
            className={`${styles.filterBtn} ${filter === tab.key ? styles.filterBtnActive : ""}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className={styles.card}>
          <div className={styles.emptyBox}>Memuat data konsultasi...</div>
        </div>
      ) : displayed.length === 0 ? (
        <div className={styles.card}>
          <div className={styles.emptyBox}>
            <span className="material-symbols-outlined" style={{ fontSize: 40, display: "block", marginBottom: 8 }} aria-hidden="true">
              inbox
            </span>
            <p>Belum ada permintaan konsultasi pada filter ini.</p>
          </div>
        </div>
      ) : (
        <div className={styles.card}>
          <div className={styles.sectionHeader} style={{ marginBottom: 12 }}>
            <h2>Daftar Konsultasi ({displayed.length})</h2>
          </div>
          <div className={styles.listWrap}>
            {displayed.map((item) => {
              const badge = getConsultationStatusMeta(item, "ahli_gizi");
              const handler = (item.handled_by || "").trim();
              const ownedByOtherDoctor = Boolean(handler && doctorName && handler !== doctorName);
              const isDeleting = deletingId === item.id;
              return (
                <div key={item.id} className={styles.listRow}>
                  <button
                    type="button"
                    className={styles.listRowMain}
                    onClick={() => router.push(`/ahli-gizi/pasien/${item.id}`)}
                    disabled={isDeleting}
                  >
                    <div className={styles.rowAvatar}>
                      {item.full_name?.[0]?.toUpperCase() ?? "?"}
                    </div>

                    <div className={styles.rowBody}>
                      <div className={styles.rowHeader}>
                        <span className={styles.rowName}>{item.full_name || "Pasien"}</span>
                        <span className={styles.rowDate}>{formatDateTimeWib(item.created_at)}</span>
                      </div>
                      <div className={styles.rowPreview}>
                        {formatConsultationPreview(item.coach_message)}
                      </div>
                      <span
                        className={styles.statusPill}
                        style={{ background: badge.bg, color: badge.color }}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </button>

                  <div className={styles.rowActions}>
                    {!ownedByOtherDoctor && (
                      <button
                        type="button"
                        className={styles.deleteIconBtn}
                        onClick={() => handleDeleteKonsultasi(item.id)}
                        disabled={deletingId !== null}
                        title="Hapus konsultasi"
                        aria-label={`Hapus konsultasi ${item.full_name || "pasien"}`}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 20 }} aria-hidden="true">
                          delete
                        </span>
                      </button>
                    )}
                    <span className={`material-symbols-outlined ${styles.chevronIcon}`} aria-hidden="true">
                      chevron_right
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
