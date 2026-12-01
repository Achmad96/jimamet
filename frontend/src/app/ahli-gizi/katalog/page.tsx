"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import agStyles from "../ahli-gizi.module.css";
import styles from "./katalog.module.css";
import {
  type CatalogFoodItem,
  type FoodValidationRequest,
  apiListFoodRequests,
  apiCreateFoodRequest,
  apiUpdateFoodRequest,
  apiDeleteFoodRequest,
  apiSearchFoodCatalog,
} from "@/lib/api";
import { formatDateTimeWib } from "@/components/coach/types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";

interface EditorState {
  mode: "create" | "review" | "edit";
  id?: string;
  requesterName?: string;
  requestNotes?: string;
  food_name: string;
  serving_grams: string;
  calories_100g: string;
  protein_100g: string;
  carbs_100g: string;
  fat_100g: string;
  fiber_100g: string;
  sugar_100g: string;
}

const EMPTY_EDITOR: EditorState = {
  mode: "create",
  food_name: "",
  serving_grams: "100",
  calories_100g: "",
  protein_100g: "0",
  carbs_100g: "0",
  fat_100g: "0",
  fiber_100g: "0",
  sugar_100g: "0",
};

export default function AhliGiziFoodCatalogPage() {
  const [tab, setTab] = useState<"pending" | "approved" | "rejected" | "search">("pending");
  const [items, setItems] = useState<FoodValidationRequest[]>([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, dataset: 539 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CatalogFoodItem[]>([]);
  const [searching, setSearching] = useState(false);
  const reqIdRef = useRef(0);

  const loadItems = useCallback(async (silent = false) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const { ok, data } = await apiListFoodRequests();
      if (reqId !== reqIdRef.current) return;
      if (ok && Array.isArray(data?.items)) {
        setItems(data.items);
        if (data.counts) {
          setCounts({
            pending: Number(data.counts.pending) || 0,
            approved: Number(data.counts.approved) || 0,
            rejected: Number(data.counts.rejected) || 0,
            dataset: Number(data.counts.dataset) || 539,
          });
        }
        if (silent) setError("");
      } else if (!silent) {
        setError(data?.error || "Gagal memuat data validasi makanan.");
      }
    } catch {
      if (!silent && reqId === reqIdRef.current) setError("Tidak dapat terhubung ke server.");
    } finally {
      if (!silent && reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      void loadItems(false);
    });
    return () => {
      cancelAnimationFrame(rafId);
      reqIdRef.current += 1;
    };
  }, [loadItems]);

  useAutoRefresh(() => {
    void loadItems(true);
  }, 10000);

  useEffect(() => {
    if (tab !== "search") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const { ok, data } = await apiSearchFoodCatalog(searchQuery.trim(), 25);
        if (cancelled) return;
        if (ok && Array.isArray(data?.results)) {
          setSearchResults(data.results);
        } else {
          setError(data?.error || "Gagal mencari katalog gabungan.");
        }
      } catch {
        if (!cancelled) setError("Tidak dapat terhubung ke server.");
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab, searchQuery]);

  const openEditorForItem = (item: FoodValidationRequest, mode: "review" | "edit") => {
    setFeedback("");
    setError("");
    setRejectReason("");
    setEditor({
      mode,
      id: item.id,
      requesterName: item.requester_name,
      requestNotes: item.request_notes,
      food_name: item.food_name,
      serving_grams: String(item.serving_grams || 100),
      calories_100g: item.calories_100g > 0 ? String(item.calories_100g) : "",
      protein_100g: String(item.protein_100g || 0),
      carbs_100g: String(item.carbs_100g || 0),
      fat_100g: String(item.fat_100g || 0),
      fiber_100g: String(item.fiber_100g || 0),
      sugar_100g: String(item.sugar_100g || 0),
    });
  };

  const handleSaveApproved = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || saving) return;

    if (!editor.food_name.trim() || editor.calories_100g.trim() === "") {
      setError("Nama makanan dan kalori per 100g wajib diisi.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const payload = {
        status: "approved",
        food_name: editor.food_name.trim(),
        serving_grams: editor.serving_grams,
        calories_100g: editor.calories_100g,
        protein_100g: editor.protein_100g,
        carbs_100g: editor.carbs_100g,
        fat_100g: editor.fat_100g,
        fiber_100g: editor.fiber_100g,
        sugar_100g: editor.sugar_100g,
      };

      const res =
        editor.mode === "create"
          ? await apiCreateFoodRequest(payload)
          : await apiUpdateFoodRequest(editor.id as string, payload);

      if (res.ok) {
        setFeedback(`Data gizi "${editor.food_name.trim()}" berhasil divalidasi dan diterbitkan ke katalog.`);
        setEditor(null);
        await loadItems(true);
        window.dispatchEvent(new Event("ag-badges-refresh"));
      } else {
        setError(res.data?.error || "Gagal menyimpan validasi makanan.");
      }
    } catch {
      setError("Gagal terhubung ke server saat menyimpan validasi.");
    } finally {
      setSaving(false);
    }
  };

  const handleReject = async () => {
    if (!editor?.id || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await apiUpdateFoodRequest(editor.id, {
        status: "rejected",
        rejection_reason: rejectReason.trim() || "Nama makanan kurang spesifik untuk divalidasi.",
      });
      if (res.ok) {
        setFeedback(`Pengajuan "${editor.food_name}" telah ditolak.`);
        setEditor(null);
        setRejectReason("");
        await loadItems(true);
        window.dispatchEvent(new Event("ag-badges-refresh"));
      } else {
        setError(res.data?.error || "Gagal menolak pengajuan makanan.");
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: FoodValidationRequest) => {
    if (deletingId) return;
    if (!window.confirm(`Hapus "${item.food_name}" dari daftar?`)) return;
    setDeletingId(item.id);
    setError("");
    try {
      const { ok, data } = await apiDeleteFoodRequest(item.id);
      if (ok) {
        await loadItems(true);
        window.dispatchEvent(new Event("ag-badges-refresh"));
      } else {
        setError(data?.error || "Gagal menghapus data makanan.");
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setDeletingId(null);
    }
  };

  const filteredItems = items.filter((i) => i.status === tab);

  return (
    <div>
      <div className={agStyles.pageHeader}>
        <div className={agStyles.pageHeaderRow}>
          <div>
            <h1>Validasi & Katalog Gizi Makanan</h1>
            <p>
              Validasi permintaan makanan dari pasien atau tambahkan data kalori tervalidasi untuk pencarian manual.
            </p>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              className={agStyles.btnSecondary}
              onClick={() => void loadItems(false)}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }} aria-hidden="true">
                refresh
              </span>
              Refresh
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => {
                setFeedback("");
                setError("");
                setEditor({ ...EMPTY_EDITOR });
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              Tambah Makanan Tervalidasi
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className={agStyles.errorBanner} role="alert">
          <span>{error}</span>
          <button type="button" className={agStyles.retryBtn} onClick={() => void loadItems(false)}>
            Muat Ulang
          </button>
        </div>
      )}

      {feedback && (
        <div className={styles.feedbackBanner} role="status">
          {feedback}
        </div>
      )}

      <div className={agStyles.statGrid}>
        <div className={agStyles.statCard}>
          <div className={agStyles.statLabel}>Menunggu Validasi</div>
          <div className={agStyles.statValue} style={{ color: "#b45309" }}>
            {loading ? "-" : counts.pending}
          </div>
        </div>
        <div className={agStyles.statCard}>
          <div className={agStyles.statLabel}>Tervalidasi Ahli Gizi</div>
          <div className={agStyles.statValue} style={{ color: "#1b6d24" }}>
            {loading ? "-" : counts.approved}
          </div>
        </div>
        <div className={agStyles.statCard}>
          <div className={agStyles.statLabel}>Dataset Dasar</div>
          <div className={agStyles.statValue} style={{ color: "#1565c0" }}>
            {counts.dataset}
          </div>
        </div>
        <div className={agStyles.statCard}>
          <div className={agStyles.statLabel}>Ditolak</div>
          <div className={agStyles.statValue} style={{ color: "#525b50" }}>
            {loading ? "-" : counts.rejected}
          </div>
        </div>
      </div>

      {editor && (
        <form className={styles.editorCard} onSubmit={handleSaveApproved}>
          <div className={styles.editorHeader}>
            <div>
              <h2>
                {editor.mode === "create"
                  ? "Tambah Makanan Tervalidasi Baru"
                  : editor.mode === "review"
                  ? `Validasi Pengajuan: ${editor.food_name}`
                  : `Perbarui Gizi: ${editor.food_name}`}
              </h2>
              <p className={styles.editorMeta}>
                Isi kandungan gizi per 100 gram hidangan agar kalkulasi porsi pasien akurat.
              </p>
            </div>
            <button
              type="button"
              className={agStyles.btnSecondary}
              onClick={() => setEditor(null)}
            >
              Tutup
            </button>
          </div>

          {editor.requesterName && (
            <div className={styles.patientNoteBox}>
              <strong>Diajukan oleh {editor.requesterName}</strong>
              {editor.requestNotes ? ` · Catatan pasien: "${editor.requestNotes}"` : ""}
            </div>
          )}

          <div className={styles.formGrid}>
            <div className={`${styles.field} ${styles.fieldFull}`}>
              <label htmlFor="vf-name">Nama Makanan *</label>
              <input
                id="vf-name"
                type="text"
                required
                maxLength={120}
                value={editor.food_name}
                onChange={(e) => setEditor({ ...editor, food_name: e.target.value })}
                placeholder="Contoh: Soto Ayam Ambengan"
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-serving">Porsi Standar (g) *</label>
              <input
                id="vf-serving"
                type="number"
                min={10}
                max={2000}
                step="1"
                required
                value={editor.serving_grams}
                onChange={(e) => setEditor({ ...editor, serving_grams: e.target.value })}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-cal">Kalori / 100g (kkal) *</label>
              <input
                id="vf-cal"
                type="number"
                min={0}
                max={900}
                step="0.1"
                required
                value={editor.calories_100g}
                onChange={(e) => setEditor({ ...editor, calories_100g: e.target.value })}
                placeholder="Contoh: 145"
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-prot">Protein / 100g (g)</label>
              <input
                id="vf-prot"
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={editor.protein_100g}
                onChange={(e) => setEditor({ ...editor, protein_100g: e.target.value })}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-carb">Karbohidrat / 100g (g)</label>
              <input
                id="vf-carb"
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={editor.carbs_100g}
                onChange={(e) => setEditor({ ...editor, carbs_100g: e.target.value })}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-fat">Lemak / 100g (g)</label>
              <input
                id="vf-fat"
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={editor.fat_100g}
                onChange={(e) => setEditor({ ...editor, fat_100g: e.target.value })}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-fib">Serat / 100g (g)</label>
              <input
                id="vf-fib"
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={editor.fiber_100g}
                onChange={(e) => setEditor({ ...editor, fiber_100g: e.target.value })}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="vf-sug">Gula / 100g (g)</label>
              <input
                id="vf-sug"
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={editor.sugar_100g}
                onChange={(e) => setEditor({ ...editor, sugar_100g: e.target.value })}
              />
            </div>
          </div>

          <div className={styles.editorActions}>
            <button type="submit" className={styles.primaryBtn} disabled={saving}>
              {saving ? "Menyimpan..." : "Validasi & Terbitkan ke Katalog"}
            </button>
          </div>

          {editor.mode === "review" && (
            <div className={styles.rejectRow}>
              <label htmlFor="vf-reject" style={{ fontSize: 12, fontWeight: 600, color: "#991b1b" }}>
                Alasan Penolakan:
              </label>
              <input
                id="vf-reject"
                type="text"
                maxLength={300}
                placeholder="Opsional, mis. nama makanan terlalu umum"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
              <button
                type="button"
                className={styles.dangerOutlineBtn}
                disabled={saving}
                onClick={handleReject}
              >
                Tolak Pengajuan
              </button>
            </div>
          )}
        </form>
      )}

      <div className={styles.toolbar}>
        <div className={agStyles.filterBar} style={{ marginBottom: 0 }}>
          {(
            [
              { key: "pending", label: `Menunggu Validasi (${counts.pending})` },
              { key: "approved", label: `Katalog Ahli Gizi (${counts.approved})` },
              { key: "rejected", label: `Ditolak (${counts.rejected})` },
              { key: "search", label: "Cek Katalog Gabungan" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`${agStyles.filterBtn} ${tab === t.key ? agStyles.filterBtnActive : ""}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className={agStyles.card}>
        {tab === "search" ? (
          <div>
            <div className={styles.searchBar}>
              <input
                type="search"
                aria-label="Cari di katalog gabungan"
                placeholder="Ketik nama makanan untuk mengecek hasil pencarian pasien..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            {searching ? (
              <div className={agStyles.emptyBox}>Mencari katalog makanan...</div>
            ) : searchResults.length === 0 ? (
              <div className={agStyles.emptyBox}>Tidak ada makanan yang cocok dengan kata kunci tersebut.</div>
            ) : (
              <div>
                {searchResults.map((food) => (
                  <div key={food.id} className={styles.foodRow}>
                    <div className={styles.foodInfo}>
                      <div className={styles.foodTitleRow}>
                        <span className={styles.foodTitle}>{food.food_name}</span>
                        <span
                          className={agStyles.statusPill}
                          style={
                            food.source === "nutritionist"
                              ? { background: "#dcfce7", color: "#166534" }
                              : { background: "#eff6ff", color: "#1d4ed8" }
                          }
                        >
                          {food.source === "nutritionist"
                            ? `Tervalidasi: ${food.validated_by}`
                            : "Dataset Gizi Terkurasi"}
                        </span>
                      </div>
                      <div className={styles.macroBadges}>
                        <span className={styles.macroBadge}>{food.calories_100g} kkal / 100g</span>
                        <span className={styles.macroBadge}>P: {food.protein_100g}g</span>
                        <span className={styles.macroBadge}>K: {food.carbs_100g}g</span>
                        <span className={styles.macroBadge}>L: {food.fat_100g}g</span>
                        <span className={styles.macroBadge}>Porsi standar: {food.serving_grams}g</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : loading ? (
          <div className={agStyles.emptyBox}>Memuat daftar makanan...</div>
        ) : filteredItems.length === 0 ? (
          <div className={agStyles.emptyBox}>
            <p>
              {tab === "pending"
                ? "Belum ada pengajuan makanan baru dari pasien."
                : tab === "approved"
                ? "Belum ada makanan kustom yang ditambahkan Ahli Gizi. Gunakan tombol Tambah Makanan Tervalidasi di atas."
                : "Tidak ada pengajuan yang ditolak."}
            </p>
          </div>
        ) : (
          <div>
            {filteredItems.map((item) => (
              <div key={item.id} className={styles.foodRow}>
                <div className={styles.foodInfo}>
                  <div className={styles.foodTitleRow}>
                    <span className={styles.foodTitle}>{item.food_name}</span>
                    <span
                      className={agStyles.statusPill}
                      style={
                        item.status === "approved"
                          ? { background: "#dcfce7", color: "#166534" }
                          : item.status === "pending"
                          ? { background: "#fffbeb", color: "#b45309" }
                          : { background: "#fee2e2", color: "#991b1b" }
                      }
                    >
                      {item.status === "approved"
                        ? `Tervalidasi: ${item.validated_by}`
                        : item.status === "pending"
                        ? "Menunggu Validasi"
                        : "Ditolak"}
                    </span>
                  </div>

                  {item.status === "approved" && (
                    <div className={styles.macroBadges}>
                      <span className={styles.macroBadge}>{item.calories_100g} kkal / 100g</span>
                      <span className={styles.macroBadge}>P: {item.protein_100g}g</span>
                      <span className={styles.macroBadge}>K: {item.carbs_100g}g</span>
                      <span className={styles.macroBadge}>L: {item.fat_100g}g</span>
                      <span className={styles.macroBadge}>Serat: {item.fiber_100g}g</span>
                      <span className={styles.macroBadge}>Gula: {item.sugar_100g}g</span>
                      <span className={styles.macroBadge}>Porsi: {item.serving_grams}g</span>
                    </div>
                  )}

                  <div className={styles.metaText}>
                    {item.requester_name ? `Diajukan oleh ${item.requester_name} · ` : ""}
                    {formatDateTimeWib(item.created_at)}
                    {item.request_notes ? ` · Catatan: "${item.request_notes}"` : ""}
                    {item.status === "rejected" && item.rejection_reason
                      ? ` · Alasan ditolak: ${item.rejection_reason}`
                      : ""}
                  </div>
                </div>

                <div className={agStyles.rowActions}>
                  <button
                    type="button"
                    className={agStyles.btnSecondary}
                    onClick={() => openEditorForItem(item, item.status === "pending" ? "review" : "edit")}
                  >
                    {item.status === "pending" ? "Isi & Validasi" : "Edit"}
                  </button>
                  <button
                    type="button"
                    className={agStyles.deleteIconBtn}
                    aria-label={`Hapus ${item.food_name}`}
                    disabled={deletingId === item.id}
                    onClick={() => handleDelete(item)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
