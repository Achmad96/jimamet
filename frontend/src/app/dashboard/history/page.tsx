"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import styles from "./history.module.css";
import { apiListFoodRecords, apiDeleteFoodRecord } from "@/lib/api";
import { SkeletonHistory } from "@/components/Skeleton";
import { formatFoodLabel } from "@/lib/food-labels";

const PAGE_SIZE = 100;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

interface RawFoodRecord {
  id?: string;
  recorded_at?: string;
  food_name?: string;
  calories?: number | string;
  protein?: number | string;
  carbs?: number | string;
  fat?: number | string;
  images?: { file_path?: string | null } | null;
}

interface MealRecord {
  id: string;
  canDelete: boolean;
  dateKey: string;
  dateLabel: string;
  timeLabel: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  imageUrl: string | null;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function toWibParts(date: Date): { dateKey: string; dateLabel: string; timeLabel: string } {
  if (Number.isNaN(date.getTime())) {
    return { dateKey: "", dateLabel: "Tanggal tidak diketahui", timeLabel: "--.--" };
  }
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth();
  const d = wib.getUTCDate();
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const mm = String(wib.getUTCMinutes()).padStart(2, "0");
  return {
    dateKey: `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    dateLabel: `${d} ${MONTHS_ID[m]} ${y}`,
    timeLabel: `${hh}.${mm}`,
  };
}

function mapFoodRecord(r: RawFoodRecord, idx: number): MealRecord {
  const parsed = r.recorded_at ? new Date(r.recorded_at) : new Date(NaN);
  const { dateKey, dateLabel, timeLabel } = toWibParts(parsed);
  const rawId = typeof r.id === "string" && r.id.trim().length > 0 ? r.id.trim() : "";

  return {
    id: rawId || `row-${dateKey}-${idx}`,
    canDelete: rawId.length > 0,
    dateKey,
    dateLabel,
    timeLabel,
    name: formatFoodLabel(r.food_name || "Makanan"),
    calories: Math.round(Number(r.calories) || 0),
    protein: round1(Number(r.protein) || 0),
    carbs: round1(Number(r.carbs) || 0),
    fat: round1(Number(r.fat) || 0),
    imageUrl: r.images?.file_path || null,
  };
}

export default function HistoryPage() {
  const [filter, setFilter] = useState<"all" | "today" | "week">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [allData, setAllData] = useState<MealRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const requestIdRef = useRef(0);

  const fetchInitial = useCallback(async (isCancelled?: () => boolean) => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    try {
      const { ok, data } = await apiListFoodRecords();
      if (isCancelled?.() || requestIdRef.current !== reqId) return;
      if (ok && Array.isArray(data)) {
        const mapped = (data as RawFoodRecord[]).map(mapFoodRecord);
        setAllData(mapped);
        setHasMore(mapped.length === PAGE_SIZE);
      } else {
        setError((data as { error?: string })?.error || "Gagal memuat riwayat konsumsi.");
      }
    } catch {
      if (!isCancelled?.() && requestIdRef.current === reqId) {
        setError("Gagal terhubung ke server. Periksa koneksi Anda lalu coba lagi.");
      }
    } finally {
      if (!isCancelled?.() && requestIdRef.current === reqId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      void fetchInitial(() => cancelled);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [fetchInitial]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    const reqId = requestIdRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const { ok, data } = await apiListFoodRecords({ limit: PAGE_SIZE, offset: allData.length });
      if (requestIdRef.current !== reqId) return;
      if (ok && Array.isArray(data)) {
        const nextRows = (data as RawFoodRecord[]).map((row, i) => mapFoodRecord(row, allData.length + i));
        setAllData((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...nextRows.filter((item) => !seen.has(item.id))];
        });
        setHasMore(nextRows.length === PAGE_SIZE);
      } else {
        setError((data as { error?: string })?.error || "Gagal memuat riwayat lainnya.");
      }
    } catch {
      if (requestIdRef.current === reqId) {
        setError("Gagal terhubung ke server saat memuat halaman berikutnya.");
      }
    } finally {
      if (requestIdRef.current === reqId) setLoadingMore(false);
    }
  };

  const handleDelete = async (meal: MealRecord) => {
    if (!meal.canDelete || deletingId) return;
    if (!window.confirm(`Hapus catatan "${meal.name}" dari riwayat?`)) return;

    setDeletingId(meal.id);
    try {
      const { ok } = await apiDeleteFoodRecord(meal.id);
      if (ok) {
        setAllData((prev) => prev.filter((item) => item.id !== meal.id));
      } else {
        alert("Gagal menghapus catatan makanan.");
      }
    } catch {
      alert("Gagal terhubung ke server saat menghapus catatan.");
    } finally {
      setDeletingId(null);
    }
  };

  const [{ todayWibKey, sevenDaysAgoWibKey }] = useState(() => {
    const now = Date.now();
    return {
      todayWibKey: toWibParts(new Date(now)).dateKey,
      sevenDaysAgoWibKey: toWibParts(new Date(now - 6 * 24 * 60 * 60 * 1000)).dateKey,
    };
  });
  const queryLower = searchQuery.trim().toLowerCase();

  const filteredData = allData.filter((item) => {
    if (queryLower && !item.name.toLowerCase().includes(queryLower)) return false;
    if (filter === "today") return item.dateKey === todayWibKey;
    if (filter === "week") return item.dateKey !== "" && item.dateKey >= sevenDaysAgoWibKey;
    return true;
  });

  const groupMap = new Map<string, { dateKey: string; dateLabel: string; meals: MealRecord[] }>();
  for (const item of filteredData) {
    const existing = groupMap.get(item.dateKey);
    if (existing) {
      existing.meals.push(item);
    } else {
      groupMap.set(item.dateKey, { dateKey: item.dateKey, dateLabel: item.dateLabel, meals: [item] });
    }
  }
  const grouped = Array.from(groupMap.values());

  const oldestKey = allData[allData.length - 1]?.dateKey || "";
  const canLoadMore =
    hasMore &&
    (filter === "all" ||
      (filter === "today" && (oldestKey === "" || oldestKey >= todayWibKey)) ||
      (filter === "week" && (oldestKey === "" || oldestKey >= sevenDaysAgoWibKey)));

  const totalCal = Math.round(filteredData.reduce((s, i) => s + i.calories, 0));
  const totalProtein = round1(filteredData.reduce((s, i) => s + i.protein, 0));
  const totalCarbs = round1(filteredData.reduce((s, i) => s + i.carbs, 0));
  const totalFat = round1(filteredData.reduce((s, i) => s + i.fat, 0));

  if (loading) return <SkeletonHistory />;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Histori Konsumsi</h1>
          <p className={styles.subtitle}>Lihat dan kelola riwayat asupan makanan Anda.</p>
        </div>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <span>{error}</span>
          <button type="button" className={styles.retryBtn} onClick={() => fetchInitial()}>
            Coba Lagi
          </button>
        </div>
      )}

      <div className={styles.summaryCards}>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Total Kalori</span>
          <span className={styles.summaryValue}>{totalCal.toLocaleString("id-ID")}</span>
          <span className={styles.summaryUnit}>kkal</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Protein</span>
          <span className={styles.summaryValue}>{totalProtein.toLocaleString("id-ID")}</span>
          <span className={styles.summaryUnit}>gram</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Karbohidrat</span>
          <span className={styles.summaryValue}>{totalCarbs.toLocaleString("id-ID")}</span>
          <span className={styles.summaryUnit}>gram</span>
        </div>
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Lemak</span>
          <span className={styles.summaryValue}>{totalFat.toLocaleString("id-ID")}</span>
          <span className={styles.summaryUnit}>gram</span>
        </div>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.filterTabs} role="tablist" aria-label="Filter rentang waktu">
          {(["all", "today", "week"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className={`${styles.filterTab} ${filter === f ? styles.filterTabActive : ""}`}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "Semua" : f === "today" ? "Hari Ini" : "7 Hari"}
            </button>
          ))}
        </div>
        <div className={styles.searchWrapper}>
          <svg className={styles.searchIcon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            placeholder="Cari makanan..."
            aria-label="Cari makanan"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={styles.searchInput}
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClearBtn}
              onClick={() => setSearchQuery("")}
              aria-label="Hapus pencarian"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className={styles.historyList}>
        {grouped.map(({ dateKey, dateLabel, meals }) => {
          const dayCal = Math.round(meals.reduce((s, m) => s + m.calories, 0));
          return (
            <div key={dateKey || dateLabel} className={styles.dateGroup}>
              <div className={styles.dateHeader}>
                <span className={styles.dateBadge}>{dateLabel}</span>
                <span className={styles.dateCal}>{dayCal.toLocaleString("id-ID")} kkal</span>
              </div>
              <div className={styles.mealsTable}>
                {meals.map((meal) => (
                  <div key={meal.id} className={styles.mealRow}>
                    {meal.imageUrl && !brokenImages[meal.id] ? (
                      <img
                        src={meal.imageUrl}
                        alt={meal.name}
                        className={styles.mealImage}
                        onError={() => setBrokenImages((prev) => ({ ...prev, [meal.id]: true }))}
                      />
                    ) : (
                      <div className={styles.mealPlaceholder} aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
                          <path d="M7 2v20" />
                          <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
                        </svg>
                      </div>
                    )}
                    <div className={styles.mealInfo}>
                      <span className={styles.mealName}>{meal.name}</span>
                      <span className={styles.mealTime}>{meal.timeLabel} WIB</span>
                    </div>
                    <div className={styles.mealNutrients}>
                      <span className={`${styles.nutrientPill} ${styles.pillProtein}`}>
                        P: {meal.protein.toLocaleString("id-ID")}g
                      </span>
                      <span className={`${styles.nutrientPill} ${styles.pillCarbs}`}>
                        K: {meal.carbs.toLocaleString("id-ID")}g
                      </span>
                      <span className={`${styles.nutrientPill} ${styles.pillFat}`}>
                        L: {meal.fat.toLocaleString("id-ID")}g
                      </span>
                    </div>
                    <span className={styles.mealCal}>{meal.calories.toLocaleString("id-ID")} kkal</span>
                    {meal.canDelete && (
                      <button
                        type="button"
                        className={styles.deleteBtn}
                        onClick={() => handleDelete(meal)}
                        disabled={deletingId === meal.id}
                        aria-label={`Hapus ${meal.name}`}
                        title="Hapus catatan"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                        </svg>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {canLoadMore && (
          <div className={styles.loadMoreWrap}>
            <button
              type="button"
              className={styles.loadMoreBtn}
              onClick={handleLoadMore}
              disabled={loadingMore}
            >
              {loadingMore ? "Memuat..." : "Muat Lebih Banyak"}
            </button>
          </div>
        )}

        {!error && filteredData.length === 0 && (
          <div className={styles.emptyState}>
            <p>Tidak ada data yang cocok.</p>
          </div>
        )}
      </div>
    </div>
  );
}
