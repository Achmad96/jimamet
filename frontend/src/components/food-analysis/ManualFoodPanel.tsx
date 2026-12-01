"use client";

import { useState, useEffect, useCallback } from "react";
import styles from "@/app/dashboard/food-analysis/food-analysis.module.css";
import { cleanDisplayFoodName } from "./types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";
import {
  type CatalogFoodItem,
  type FoodValidationRequest,
  apiSearchFoodCatalog,
  apiListFoodRequests,
  apiCreateFoodRequest,
  apiDeleteFoodRequest,
} from "@/lib/api";

const POPULAR_FOOD_QUERIES = [
  "Nasi Putih",
  "Nasi Goreng",
  "Ayam Bakar",
  "Telur",
  "Tempe Mendoan",
  "Soto",
  "Bakso",
  "Rendang",
];

interface ManualFoodPanelProps {
  selectedFoodId: string | null;
  onSelectFood: (item: CatalogFoodItem) => void;
}

export function ManualFoodPanel({ selectedFoodId, onSelectFood }: ManualFoodPanelProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogFoodItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [requests, setRequests] = useState<FoodValidationRequest[]>([]);
  const [showMyRequests, setShowMyRequests] = useState(false);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqName, setReqName] = useState("");
  const [reqNotes, setReqNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reqFeedback, setReqFeedback] = useState("");
  const [reqError, setReqError] = useState("");

  const trimmedQuery = query.trim();
  const hasActiveSearch = trimmedQuery.length >= 2;
  const hasPendingRequests = requests.some((r) => r.status === "pending");

  const loadMyRequests = useCallback(async () => {
    try {
      const { ok, data } = await apiListFoodRequests();
      if (ok && Array.isArray(data?.items)) {
        setRequests(data.items);
      }
    } catch {
      // Non-blocking secondary list
    }
  }, []);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      void loadMyRequests();
    });
    return () => cancelAnimationFrame(rafId);
  }, [loadMyRequests]);

  useAutoRefresh(
    () => {
      void loadMyRequests();
    },
    10000,
    hasPendingRequests || showMyRequests
  );

  useEffect(() => {
    if (!hasActiveSearch) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError("");
      try {
        const { ok, data } = await apiSearchFoodCatalog(trimmedQuery, 15);
        if (cancelled) return;
        if (ok && Array.isArray(data?.results)) {
          setResults(data.results);
        } else {
          setSearchError(data?.error || "Gagal mencari katalog makanan.");
        }
      } catch {
        if (!cancelled) setSearchError("Tidak dapat terhubung ke server.");
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery, hasActiveSearch]);

  const openRequestWithQuery = () => {
    setReqFeedback("");
    setReqError("");
    setReqName(trimmedQuery || reqName);
    setShowRequestForm(true);
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqName.trim() || submitting) return;
    setSubmitting(true);
    setReqError("");
    setReqFeedback("");
    try {
      const { ok, data } = await apiCreateFoodRequest({
        food_name: reqName.trim(),
        request_notes: reqNotes.trim(),
      });
      if (ok) {
        setReqFeedback(`Pengajuan "${reqName.trim()}" terkirim dan sedang menunggu validasi Ahli Gizi.`);
        setReqName("");
        setReqNotes("");
        setShowRequestForm(false);
        setShowMyRequests(true);
        await loadMyRequests();
      } else {
        setReqError(data?.error || "Gagal mengirim pengajuan makanan.");
      }
    } catch {
      setReqError("Gagal terhubung ke server.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setReqError("");
    try {
      const { ok, data } = await apiDeleteFoodRequest(id);
      if (!ok) {
        setReqError(data?.error || "Gagal menghapus pengajuan makanan.");
      }
      await loadMyRequests();
    } catch {
      setReqError("Gagal terhubung ke server.");
    } finally {
      setDeletingId(null);
    }
  };

  // Dedicated, distraction-free view when submitting a missing food to Ahli Gizi
  if (showRequestForm) {
    return (
      <div className={styles.manualCard}>
        <button
          type="button"
          className={styles.backInlineBtn}
          onClick={() => setShowRequestForm(false)}
        >
          &larr; Kembali ke Pencarian
        </button>

        <div>
          <h3 className={styles.manualCardTitle}>Ajukan Makanan ke Ahli Gizi</h3>
          <p className={styles.quickHint} style={{ marginTop: 4 }}>
            Ahli Gizi akan menghitung dan memvalidasi kandungan kalorinya agar muncul di katalog pencarian.
          </p>
        </div>

        <form className={styles.requestForm} onSubmit={handleSubmitRequest}>
          {reqError && (
            <div className={styles.manualErrorBox} role="alert">
              {reqError}
            </div>
          )}
          <div className={styles.manualSearchField}>
            <label htmlFor="req-food-name" className={styles.manualLabel}>
              Nama Makanan yang Diajukan *
            </label>
            <input
              id="req-food-name"
              type="text"
              required
              maxLength={120}
              placeholder="Contoh: Seblak Ceker Kuah Pedas"
              value={reqName}
              onChange={(e) => setReqName(e.target.value)}
              className={styles.manualInput}
            />
          </div>
          <div className={styles.manualSearchField}>
            <label htmlFor="req-food-notes" className={styles.manualLabel}>
              Takaran / Komposisi Singkat (Opsional)
            </label>
            <input
              id="req-food-notes"
              type="text"
              maxLength={300}
              placeholder="Contoh: 1 mangkuk sedang dengan kerupuk rebus dan 2 ceker"
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              className={styles.manualInput}
            />
          </div>
          <button type="submit" className={styles.analyzeBtn} disabled={submitting}>
            {submitting ? "Mengirim Pengajuan..." : "Kirim ke Ahli Gizi"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className={styles.manualCard}>
      <div className={styles.manualTopRow}>
        <label htmlFor="manual-food-search" className={styles.manualCardTitle}>
          Cari Makanan
        </label>
        {requests.length > 0 && (
          <button
            type="button"
            className={styles.backInlineBtn}
            onClick={() => {
              const next = !showMyRequests;
              setShowMyRequests(next);
              if (next) void loadMyRequests();
            }}
          >
            {showMyRequests ? "Tutup Pengajuan" : `Pengajuan Saya (${requests.length})`}
          </button>
        )}
      </div>

      <div className={styles.manualSearchField}>
        <input
          id="manual-food-search"
          type="search"
          placeholder="Ketik makanan yang Anda makan (contoh: Nasi Goreng, Soto)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={styles.manualInput}
        />
      </div>

      {reqFeedback && (
        <div className={styles.manualSuccessBox} role="status">
          {reqFeedback}
        </div>
      )}

      {reqError && (
        <div className={styles.manualErrorBox} role="alert">
          {reqError}
        </div>
      )}

      {showMyRequests && requests.length > 0 && (
        <div className={styles.myRequestsBox}>
          <h4 className={styles.myRequestsTitle}>Status Pengajuan Makanan Saya</h4>
          {requests.slice(0, 6).map((r) => (
            <div key={r.id} className={styles.myRequestRow}>
              <div className={styles.myRequestInfo}>
                <span className={styles.manualItemName}>{r.food_name}</span>
                <span
                  className={
                    r.status === "approved"
                      ? styles.badgeNutritionist
                      : r.status === "pending"
                      ? styles.badgePending
                      : styles.badgeRejected
                  }
                >
                  {r.status === "approved"
                    ? `Tervalidasi (${Math.round((r.calories_100g * (r.serving_grams || 100)) / 100)} kkal / ${r.serving_grams || 100}g)`
                    : r.status === "pending"
                    ? "Menunggu Validasi Ahli Gizi"
                    : `Ditolak: ${r.rejection_reason || "Tidak memenuhi kriteria"}`}
                </span>
              </div>
              {r.status === "approved" ? (
                <button
                  type="button"
                  className={styles.requestToggleBtn}
                  onClick={() => onSelectFood(r)}
                >
                  Pilih
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.dismissBannerBtn}
                  disabled={deletingId === r.id}
                  onClick={() => handleCancelRequest(r.id)}
                >
                  {deletingId === r.id ? "Menghapus..." : "Hapus"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {searchError && (
        <div className={styles.manualErrorBox} role="alert">
          {searchError}
        </div>
      )}

      {!hasActiveSearch ? (
        <div className={styles.quickSection}>
          <p className={styles.quickHint}>
            Ketik minimal 2 huruf, atau pilih cepat makanan populer di bawah:
          </p>
          <div className={styles.quickChips}>
            {POPULAR_FOOD_QUERIES.map((chip) => (
              <button
                key={chip}
                type="button"
                className={styles.quickChip}
                onClick={() => setQuery(chip)}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      ) : searching ? (
        <div className={styles.manualEmptyBox}>
          <p className={styles.manualEmptyText}>Mencari &ldquo;{trimmedQuery}&rdquo; di katalog gizi...</p>
        </div>
      ) : results.length === 0 ? (
        <div className={styles.manualEmptyBox}>
          <p className={styles.manualEmptyText}>
            <strong>&ldquo;{trimmedQuery}&rdquo;</strong> belum tersedia di katalog gizi saat ini.
          </p>
          <button type="button" className={styles.requestToggleBtn} onClick={openRequestWithQuery}>
            Ajukan &ldquo;{trimmedQuery}&rdquo; ke Ahli Gizi
          </button>
        </div>
      ) : (
        <>
          <div className={styles.manualListWrap}>
            {results.map((item) => {
              const active = selectedFoodId === item.id;
              const grams = Math.max(10, Math.round(item.serving_grams || 100));
              const scale = grams / 100;
              const servingCal = Math.round((Number(item.calories_100g) || 0) * scale);
              const prot = Math.round((Number(item.protein_100g) || 0) * scale * 10) / 10;
              const carbs = Math.round((Number(item.carbs_100g) || 0) * scale * 10) / 10;
              const fat = Math.round((Number(item.fat_100g) || 0) * scale * 10) / 10;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectFood(item)}
                  className={`${styles.manualItemBtn} ${active ? styles.manualItemBtnActive : ""}`}
                >
                  <div className={styles.manualItemTop}>
                    <span className={styles.manualItemName}>
                      {cleanDisplayFoodName(item.food_name)}
                    </span>
                    <span className={styles.manualItemCal}>
                      {servingCal} kkal · {grams}g
                    </span>
                  </div>
                  <div className={styles.manualItemMeta}>
                    {item.source === "nutritionist" ? (
                      <span className={styles.badgeNutritionist}>
                        Tervalidasi Ahli Gizi
                      </span>
                    ) : (
                      <span className={styles.datasetSourceLabel}>Data Gizi Indonesia</span>
                    )}
                    <span>
                      P {prot}g · K {carbs}g · L {fat}g
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className={styles.requestSection}>
            <div className={styles.requestHeaderRow}>
              <span className={styles.requestPromptText}>
                Hidangan spesifik yang Anda makan belum cocok?
              </span>
              <button
                type="button"
                className={styles.requestToggleBtn}
                onClick={openRequestWithQuery}
              >
                Ajukan Makanan Baru
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
