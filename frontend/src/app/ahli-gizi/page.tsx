"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./ahli-gizi.module.css";
import { apiGetMe, apiListConsultations, apiListFoodRequests } from "@/lib/api";
import {
  type Consultation,
  classifyConsultation,
  formatConsultationPreview,
  formatDateTimeWib,
} from "@/components/coach/types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";

export default function AhliGiziDashboard() {
  const router = useRouter();
  const [user, setUser] = useState<{ full_name?: string } | null>(null);
  const [items, setItems] = useState<Consultation[]>([]);
  const [pendingFoods, setPendingFoods] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [today, setToday] = useState("");
  const reqIdRef = useRef(0);

  const loadOverview = useCallback(async (silent = false) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const [meRes, listRes, foodRes] = await Promise.all([
        apiGetMe(),
        apiListConsultations(),
        apiListFoodRequests(undefined, true).catch(() => ({ ok: false, data: null })),
      ]);
      if (reqId !== reqIdRef.current) return;
      if (meRes.ok && meRes.data) setUser(meRes.data);
      if (foodRes.ok && foodRes.data?.counts) {
        setPendingFoods(Number(foodRes.data.counts.pending) || 0);
      }
      if (listRes.ok && Array.isArray(listRes.data)) {
        setItems(listRes.data);
        if (silent) setError("");
      } else if (!silent) {
        setError(listRes.data?.error || "Gagal memuat ringkasan konsultasi.");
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
      void loadOverview(false);
      setToday(
        new Date().toLocaleDateString("id-ID", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Asia/Jakarta",
        })
      );
    });
    return () => {
      reqIdRef.current += 1;
      cancelAnimationFrame(rafId);
    };
  }, [loadOverview]);

  useAutoRefresh(() => {
    void loadOverview(true);
  }, 12000);

  let firstName = "Ahli Gizi";
  if (user?.full_name) {
    const parts = user.full_name.trim().split(/\s+/);
    firstName = parts.length > 1 && parts[0].toLowerCase().includes("dr") ? `${parts[0]} ${parts[1]}` : parts[0];
  }

  const waitingItems = items.filter((i) => classifyConsultation(i) === "waiting");
  const countActive = items.filter((i) => classifyConsultation(i) === "active").length;

  return (
    <div>
      <div className={styles.pageHeader}>
        <div className={styles.pageHeaderRow}>
          <div>
            <h1>Halo, {firstName}!</h1>
            <p>Ringkasan antrean konsultasi pasien Jimamet hari ini.</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {today && <span className={styles.datePill}>{today}</span>}
            <button type="button" className={styles.btnSecondary} onClick={() => void loadOverview(false)}>
              <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                refresh
              </span>
              Refresh
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <span>{error}</span>
          <button type="button" className={styles.retryBtn} onClick={() => void loadOverview(false)}>
            Coba Lagi
          </button>
        </div>
      )}

      <div className={styles.statGrid}>
        {[
          { label: "Total Masuk", count: items.length, color: "#0d631b" },
          { label: "Menunggu", count: waitingItems.length, color: "#b45309" },
          { label: "Ditangani", count: countActive, color: "#1565c0" },
          { label: "Validasi Makanan", count: pendingFoods, color: "#1b6d24" },
        ].map(({ label, count, color }) => (
          <div key={label} className={styles.statCard}>
            <div className={styles.statLabel}>{label}</div>
            <div className={styles.statValue} style={{ color }}>
              {loading ? "-" : count}
            </div>
          </div>
        ))}
      </div>

      <div className={styles.card}>
        <div className={styles.sectionHeader}>
          <h2>Antrean Menunggu Penanganan ({waitingItems.length})</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/ahli-gizi/katalog" className={styles.btnSecondary}>
              Validasi Makanan ({pendingFoods})
            </Link>
            <Link href="/ahli-gizi/pasien" className={styles.btnSecondary}>
              Lihat Semua Konsultasi
            </Link>
          </div>
        </div>

        {loading ? (
          <div className={styles.emptyBox}>Memuat antrean konsultasi...</div>
        ) : waitingItems.length === 0 ? (
          <div className={styles.emptyBox}>
            <p>Tidak ada pasien yang sedang menunggu penanganan saat ini.</p>
          </div>
        ) : (
          <div className={styles.listWrap}>
            {waitingItems.slice(0, 5).map((item) => (
              <div key={item.id} className={styles.listRow}>
                <button
                  type="button"
                  className={styles.listRowMain}
                  onClick={() => router.push(`/ahli-gizi/pasien/${item.id}`)}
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
                      style={{ background: "#fffbeb", color: "#b45309" }}
                    >
                      Menunggu
                    </span>
                  </div>
                </button>
                <span className={`material-symbols-outlined ${styles.chevronIcon}`} aria-hidden="true">
                  chevron_right
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
