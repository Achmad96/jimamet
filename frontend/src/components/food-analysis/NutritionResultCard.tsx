"use client";

import { useState } from "react";
import styles from "@/app/dashboard/food-analysis/food-analysis.module.css";
import { apiCreateFoodRecord } from "@/lib/api";
import { formatFoodLabel } from "@/lib/food-labels";
import { AnalysisResult, DetectionBox } from "./types";

interface NutritionResultCardProps {
  result: AnalysisResult | null;
  detections: DetectionBox[];
  activeIndex: number;
  isAnalyzing: boolean;
  selectedImage: string | null;
  inputMode?: "upload" | "camera" | "manual";
  portionGrams?: number | null;
  onAdjustPortion?: (nextGrams: number) => void;
  onSelectDetection: (index: number) => void;
  onReset: () => void;
}

const PORTION_PRESETS = [50, 100, 150, 250];

export function NutritionResultCard({
  result,
  detections,
  activeIndex,
  isAnalyzing,
  selectedImage,
  inputMode = "upload",
  portionGrams,
  onAdjustPortion,
  onSelectDetection,
  onReset,
}: NutritionResultCardProps) {
  const [saving, setSaving] = useState(false);
  const [savedKey, setSavedKey] = useState("");
  const [portionDraft, setPortionDraft] = useState<{ key: string; text: string } | null>(null);

  const currentFoodKey = result ? `${result.foodName}|${activeIndex}` : "";
  const currentSaveKey = result ? `${result.foodName}|${result.portion}|${activeIndex}` : "";
  const isSaved = currentSaveKey !== "" && savedKey === currentSaveKey;
  const activeDraftText = portionDraft?.key === currentFoodKey ? portionDraft.text : null;

  const commitPortionDraft = () => {
    if (activeDraftText === null || typeof portionGrams !== "number" || !onAdjustPortion) return;
    const parsed = Number(activeDraftText);
    if (activeDraftText.trim() !== "" && Number.isFinite(parsed)) {
      onAdjustPortion(Math.max(10, Math.min(2000, Math.round(parsed))));
    }
    setPortionDraft(null);
  };

  const saveToHistory = async () => {
    if (!result || saving || isSaved || result.nutritionUnavailable) return;
    setSaving(true);
    try {
      const { ok, data } = await apiCreateFoodRecord({
        food_name: result.foodName,
        calories: result.calories,
        protein: result.nutrients.find((n) => n.name === "Protein")?.value || 0,
        carbs: result.nutrients.find((n) => n.name === "Karbohidrat")?.value || 0,
        fat: result.nutrients.find((n) => n.name === "Lemak")?.value || 0,
        fiber: result.nutrients.find((n) => n.name === "Serat")?.value || 0,
        sugar: result.nutrients.find((n) => n.name === "Gula")?.value || 0,
        image_url: selectedImage || undefined,
      });
      if (ok) {
        setSavedKey(currentSaveKey);
      } else {
        alert(data?.error || "Gagal menyimpan makanan ke riwayat.");
      }
    } catch {
      alert("Gagal terhubung ke server. Periksa koneksi Anda lalu coba simpan lagi.");
    } finally {
      setSaving(false);
    }
  };

  if (!result && !isAnalyzing) {
    return (
      <div className={styles.emptyResult}>
        <div className={styles.emptyIcon}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
          </svg>
        </div>
        <h3>{inputMode === "manual" ? "Pilih Makanan dari Daftar" : "Hasil Analisis Nutrisi"}</h3>
        <p>
          {inputMode === "manual"
            ? "Cari dan pilih nama makanan di panel sebelah kiri untuk mengatur berat porsi (gram) lalu menyimpannya ke riwayat makan."
            : "Gunakan kamera langsung, putar video, atau unggah foto makanan untuk mendapatkan estimasi komposisi nutrisi."}
        </p>
      </div>
    );
  }

  if (isAnalyzing) {
    return (
      <div className={styles.analyzingState}>
        <div className={styles.analyzingSpinner}>
          <div className={styles.spinRing} />
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="28" height="28" className={styles.spinIcon}>
            <path d="M12 2a4 4 0 0 1 4 4c0 1.95-1.4 3.58-3.25 3.93L12 22M12 2a4 4 0 0 0-4 4c0 1.95 1.4 3.58 3.25 3.93" />
          </svg>
        </div>
        <h3>AI sedang menganalisis...</h3>
        <p>Mendeteksi objek makanan dan mengalkulasi nutrisi</p>
        <div className={styles.analyzingSteps}>
          <span className={styles.stepDone}>Deteksi YOLOv8</span>
          <span className={styles.stepDone}>Pencocokan Database Gizi</span>
          <span className={styles.stepActive}>Menyiapkan Profil Nutrisi...</span>
        </div>
      </div>
    );
  }

  if (!result) return null;

  const ringArc = Math.min(Math.max(0, (result.calories / 800) * 314), 314);

  return (
    <div className={styles.resultCard}>
      {detections.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {detections.map((det, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${det.food_name}-${idx}`}
                type="button"
                onClick={() => onSelectDetection(idx)}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  border: isActive ? "1px solid #0d631b" : "1px solid var(--surface-container-high)",
                  background: isActive ? "rgba(13,99,27,0.1)" : "var(--surface-container-low)",
                  color: isActive ? "#0d631b" : "var(--on-surface-variant)",
                }}
              >
                {formatFoodLabel(det.food_name)} ({Math.round(det.confidence)}%)
              </button>
            );
          })}
        </div>
      )}

      <div className={styles.resultHeader}>
        <div>
          <h2 className={styles.foodName}>{result.foodName}</h2>
          <span className={styles.portion}>{result.portion}</span>
        </div>
        <div className={styles.confidenceBadge}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          {result.validatedBadge || `${result.confidence}% akurat`}
        </div>
      </div>

      {typeof portionGrams === "number" && onAdjustPortion && (
        <div className={styles.portionStepperBox}>
          <label htmlFor="manual-portion-grams" className={styles.portionStepperLabel}>
            Penyesuaian Porsi Makanan (gram)
          </label>
          <div className={styles.portionStepperControls}>
            <button
              type="button"
              className={styles.portionStepBtn}
              aria-label="Kurangi porsi 10 gram"
              onClick={() => {
                setPortionDraft(null);
                onAdjustPortion(Math.max(10, portionGrams - 10));
              }}
            >
              -10g
            </button>
            <input
              id="manual-portion-grams"
              type="number"
              min={10}
              max={2000}
              value={activeDraftText ?? String(portionGrams)}
              onChange={(e) => {
                const raw = e.target.value;
                setPortionDraft({ key: currentFoodKey, text: raw });
                const n = Number(raw);
                if (raw.trim() !== "" && Number.isFinite(n) && n >= 10 && n <= 2000) {
                  onAdjustPortion(Math.round(n));
                }
              }}
              onBlur={commitPortionDraft}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitPortionDraft();
                }
              }}
              className={styles.portionInput}
            />
            <button
              type="button"
              className={styles.portionStepBtn}
              aria-label="Tambah porsi 10 gram"
              onClick={() => {
                setPortionDraft(null);
                onAdjustPortion(Math.min(2000, portionGrams + 10));
              }}
            >
              +10g
            </button>
          </div>
          <div className={styles.portionPresetsRow}>
            {PORTION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`${styles.portionPresetChip} ${
                  portionGrams === preset ? styles.portionPresetChipActive : ""
                }`}
                onClick={() => {
                  setPortionDraft(null);
                  onAdjustPortion(preset);
                }}
              >
                {preset}g
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={styles.calorieSection}>
        <div>
          <svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label={`Estimasi ${result.calories} kalori`}>
            <circle cx="60" cy="60" r="50" fill="none" stroke="var(--surface-container)" strokeWidth="10" />
            {ringArc > 0 && (
              <circle
                cx="60"
                cy="60"
                r="50"
                fill="none"
                stroke="url(#calGrad)"
                strokeWidth="10"
                strokeDasharray={`${ringArc} 314`}
                strokeLinecap="round"
                transform="rotate(-90 60 60)"
              />
            )}
            <defs>
              <linearGradient id="calGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2e7d32" />
                <stop offset="100%" stopColor="#4caf50" />
              </linearGradient>
            </defs>
            <text x="60" y="56" textAnchor="middle" fontSize="24" fontWeight="700" fill="var(--on-surface)" fontFamily="Plus Jakarta Sans">
              {result.calories}
            </text>
            <text x="60" y="72" textAnchor="middle" fontSize="11" fill="var(--outline)" fontFamily="Inter">
              kkal
            </text>
          </svg>
        </div>
        <div className={styles.tags}>
          {result.tags.map((tag) => (
            <span key={tag} className={`${styles.tag} ${result.nutritionUnavailable ? styles.tagWarn : ""}`}>
              {tag}
            </span>
          ))}
        </div>
      </div>

      {result.nutritionUnavailable && (
        <div className={styles.warningAlert} role="alert">
          <div className={styles.warningIcon}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <div>
            <h4>Data Nutrisi Tidak Tersedia</h4>
            <p>Gunakan tombol Analisis Nutrisi untuk mengambil estimasi lengkap dari AI.</p>
          </div>
        </div>
      )}

      <div className={styles.nutrientsList}>
        <h4>Detail Nutrisi</h4>
        {result.nutrients.map((n) => (
          <div key={n.name} className={styles.nutrientRow}>
            <span className={styles.nutrientName}>{n.name}</span>
            <div className={styles.nutrientBar}>
              <div style={{ width: `${n.pct}%`, background: n.color }} />
            </div>
            <span className={styles.nutrientVal}>
              {n.value} {n.unit}
            </span>
          </div>
        ))}
      </div>

      <div className={styles.recoCard}>
        <div className={styles.recoIcon} aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1b6d24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
        </div>
        <div>
          <h4>Rekomendasi NutriCoach</h4>
          <p>{result.recommendation}</p>
        </div>
      </div>

      <div className={styles.resultActions}>
        <button
          className={`${styles.saveBtn} ${result.nutritionUnavailable ? styles.saveBtnDisabled : ""}`}
          onClick={saveToHistory}
          disabled={saving || isSaved || result.nutritionUnavailable}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
            <polyline points="17 21 17 13 7 13 7 21" />
            <polyline points="7 3 7 8 15 8" />
          </svg>
          {saving ? "Menyimpan..." : isSaved ? "Tersimpan" : "Simpan ke Riwayat"}
        </button>
        <button onClick={onReset} className={styles.newBtn}>
          Reset
        </button>
      </div>
    </div>
  );
}
