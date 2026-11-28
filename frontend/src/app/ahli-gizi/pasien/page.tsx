"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import styles from "../ahli-gizi.module.css";
import { apiListConsultations, apiDeleteConsultation } from "@/lib/api";

interface Consultation {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  coach_message: string;
  status: "pending" | "completed" | "cancelled";
  nutritionist_notes: string;
  handled_by?: string;
  created_at: string;
}

function formatDate(iso: string) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

const statusStyle = {
  pending:   { bg: "#fff3cd", color: "#856404", label: "Menunggu" },
  completed: { bg: "rgba(76,175,80,0.12)", color: "#2e7d32", label: "Selesai" },
  cancelled: { bg: "#f5f5f5", color: "#707a6c", label: "Dibatalkan" },
};

export default function KonsultasiPage() {
  const router = useRouter();
  const [items, setItems] = useState<Consultation[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"semua" | "pending" | "completed">("semua");
  const [error, setError] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    const { ok, data } = await apiListConsultations();
    if (ok && Array.isArray(data)) {
      setItems(data);
    } else {
      setError("Gagal memuat data konsultasi.");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    apiListConsultations().then(({ ok, data }) => {
      if (!active) return;
      if (ok && Array.isArray(data)) {
        setItems(data);
      } else {
        setError("Gagal memuat data konsultasi.");
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const handleDeleteKonsultasi = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Apakah Anda yakin ingin menghapus data konsultasi ini beserta seluruh chatnya?")) return;

    setLoading(true);
    const { ok } = await apiDeleteConsultation(id);
    if (ok) {
      setItems((prev) => prev.filter((i) => i.id !== id));
    } else {
      alert("Gagal menghapus konsultasi.");
    }
    setLoading(false);
  };

  const displayed = items.filter((i) =>
    filter === "semua" ? true : i.status === filter
  );

  const countMenunggu = items.filter((i) => i.status === "pending" && !i.handled_by).length;
  const countAktif    = items.filter((i) => i.handled_by).length;
  const countSelesai  = items.filter((i) => i.status === "completed").length;

  return (
    <div>
      {/* ── Header ── */}
      <div className={styles.pageHeader}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <h1>Konsultasi Pasien</h1>
            <p>Daftar pasien yang diarahkan CoachBot untuk berkonsultasi dengan Anda.</p>
          </div>
          <button
            onClick={fetchData}
            className={styles.btnSecondary}
            style={{ display: "flex", alignItems: "center", gap: 6 }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>refresh</span>
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: "#ffdad6", color: "#ba1a1a", padding: "12px 16px", borderRadius: 8, marginBottom: 16, fontSize: 14 }}>
          {error}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16, marginBottom: 20 }}>
        {[
          { label: "Total Masuk", count: items.length, color: "#0d631b" },
          { label: "Menunggu",    count: countMenunggu, color: "#f57c00" },
          { label: "Ditangani",   count: countAktif,    color: "#1976d2" },
          { label: "Selesai",     count: countSelesai,  color: "#2e7d32" },
        ].map(({ label, count, color }) => (
          <div key={label} className={styles.statCard}>
            <div className={styles.statLabel}>{label}</div>
            <div className={styles.statValue} style={{ color }}>{count}</div>
          </div>
        ))}
      </div>

      {/* ── Filter Tabs ── */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {(["semua", "pending", "completed"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            style={{
              padding: "7px 16px", borderRadius: 999, fontSize: 13, fontWeight: 600,
              cursor: "pointer", border: "1px solid var(--ag-border)",
              background: filter === tab ? "var(--ag-primary)" : "#fff",
              color: filter === tab ? "#fff" : "var(--ag-on-variant)",
              transition: "all 0.15s",
            }}
          >
            {tab === "semua" ? "Semua" : tab === "pending" ? "Menunggu" : "Selesai"}
          </button>
        ))}
      </div>

      {/* ── Consultation List ── */}
      {loading ? (
        <div className={styles.card}>
          <div style={{ textAlign: "center", padding: 48, color: "var(--ag-outline)", fontSize: 14 }}>
            Memuat data konsultasi...
          </div>
        </div>
      ) : displayed.length === 0 ? (
        <div className={styles.card}>
          <div style={{ textAlign: "center", padding: 48, color: "var(--ag-outline)" }}>
            <span className="material-symbols-outlined" style={{ fontSize: 40, display: "block", marginBottom: 8 }}>inbox</span>
            <p style={{ fontSize: 14, margin: 0 }}>Belum ada permintaan konsultasi pada filter ini.</p>
          </div>
        </div>
      ) : (
        <div className={styles.card}>
          <div className={styles.sectionHeader} style={{ marginBottom: 12 }}>
            <h2>Daftar Konsultasi ({displayed.length})</h2>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
            {displayed.map((item) => {
              const rawStatus = item.status || "pending";
              let s = statusStyle[rawStatus as keyof typeof statusStyle] || statusStyle.pending;
              if (item.handled_by && rawStatus === "pending") {
                s = { bg: "rgba(25,118,210,0.12)", color: "#1976d2", label: `Ditangani: ${item.handled_by}` };
              }
              return (
                <div
                  key={item.id}
                  onClick={() => router.push(`/ahli-gizi/pasien/${item.id}`)}
                  style={{
                    display: "flex", alignItems: "flex-start", gap: 16,
                    padding: "16px 0", borderBottom: "1px solid var(--ag-border)",
                    cursor: "pointer", transition: "background 0.1s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--ag-surface-low)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  {/* Avatar */}
                  <div style={{
                    width: 42, height: 42, borderRadius: "50%", flexShrink: 0,
                    background: "rgba(46,125,50,0.12)", display: "flex",
                    alignItems: "center", justifyContent: "center",
                    fontSize: 18, fontWeight: 700, color: "var(--ag-primary-dark)",
                    fontFamily: "var(--font-headline)",
                  }}>
                    {item.full_name?.[0]?.toUpperCase() ?? "?"}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <span style={{ fontWeight: 600, fontSize: 14, color: "var(--ag-on-surface)" }}>
                        {item.full_name}
                      </span>
                      <span style={{ fontSize: 12, color: "var(--ag-outline)" }}>
                        {formatDate(item.created_at)}
                      </span>
                    </div>
                    <div style={{
                      fontSize: 13, color: "var(--ag-on-variant)", marginBottom: 6, lineHeight: 1.5,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    }}>
                      🤖 {item.coach_message}
                    </div>
                    <span style={{ background: s.bg, color: s.color, padding: "2px 10px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
                      {s.label}
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                    <button
                      onClick={(e) => handleDeleteKonsultasi(item.id, e)}
                      title="Hapus Konsultasi"
                      style={{
                        background: "transparent", border: "none", color: "#d32f2f", cursor: "pointer",
                        padding: 8, display: "flex", alignItems: "center", justifyContent: "center",
                        borderRadius: "50%", transition: "background 0.2s",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(211,47,47,0.1)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 20 }}>delete</span>
                    </button>
                    <span className="material-symbols-outlined" style={{ fontSize: 20, color: "var(--ag-outline)" }}>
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
