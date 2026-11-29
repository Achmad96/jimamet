"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import styles from "./dashboard.module.css";
import { apiDashboardSummary, apiGetMe } from "@/lib/api";
import { SkeletonDashboard } from "@/components/Skeleton";
import { formatFoodLabel } from "@/lib/food-labels";

interface MealItem {
  id: string;
  food_name?: string;
  calories?: number;
  recorded_at?: string;
}

interface DashboardSummary {
  date?: string;
  total_calories: number;
  target_calories: number;
  target_protein?: number;
  target_carbs?: number;
  target_fat?: number;
  target_fiber?: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  total_fiber: number;
  meals: MealItem[];
  weekly_data: { date: string; calories: number }[];
}

function getGreetingByHour(h: number): string {
  if (h >= 5 && h < 11) return "Selamat Pagi";
  if (h >= 11 && h < 15) return "Selamat Siang";
  if (h >= 15 && h < 18) return "Selamat Sore";
  return "Selamat Malam";
}

function formatTime(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function formatCalendarWeekday(isoDate: string, isToday: boolean): string {
  if (isToday) return "Hari Ini";
  const [y, m, day] = isoDate.split("-").map(Number);
  if (!y || !m || !day) return isoDate;
  return new Date(y, m - 1, day).toLocaleDateString("id-ID", { weekday: "short" });
}

function formatNumber(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

const EMPTY_SUMMARY: DashboardSummary = {
  total_calories: 0,
  target_calories: 2000,
  total_protein: 0,
  total_carbs: 0,
  total_fat: 0,
  total_fiber: 0,
  meals: [],
  weekly_data: [],
};

export default function DashboardPage() {
  const [greeting, setGreeting] = useState("Selamat Pagi");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [user, setUser] = useState<{ full_name?: string; username?: string } | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [hoveredMacro, setHoveredMacro] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY);

  const loadDashboard = useCallback(async () => {
    setLoadError(null);
    setGreeting(getGreetingByHour(new Date().getHours()));
    try {
      const [meRes, sumRes] = await Promise.all([apiGetMe(), apiDashboardSummary()]);
      if (meRes.ok && meRes.data && typeof meRes.data === "object") {
        setUser(meRes.data as { full_name?: string; username?: string });
      }
      if (sumRes.ok && sumRes.data && typeof sumRes.data === "object") {
        setSummary({ ...EMPTY_SUMMARY, ...(sumRes.data as Partial<DashboardSummary>) });
      } else {
        setLoadError("Gagal memuat ringkasan nutrisi. Silakan coba lagi.");
      }
    } catch {
      setLoadError("Tidak dapat terhubung ke server. Periksa koneksi Anda.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const target = summary.target_calories || 2000;
  const targetProtein = summary.target_protein || Math.round((target * 0.2) / 4);
  const targetCarbs = summary.target_carbs || Math.round((target * 0.5) / 4);
  const targetFat = summary.target_fat || Math.round((target * 0.3) / 9);
  const targetFiber = summary.target_fiber || Math.max(20, Math.min(45, Math.round((target / 1000) * 14)));

  const cals = Math.round((Number(summary.total_calories) || 0) * 10) / 10;
  const prot = Math.round((Number(summary.total_protein) || 0) * 10) / 10;
  const carbs = Math.round((Number(summary.total_carbs) || 0) * 10) / 10;
  const fat = Math.round((Number(summary.total_fat) || 0) * 10) / 10;
  const fiber = Math.round((Number(summary.total_fiber) || 0) * 10) / 10;

  const calPct = Math.min((cals / target) * 100, 100);
  const protPct = Math.min((prot / targetProtein) * 100, 100);
  const carbsPct = Math.min((carbs / targetCarbs) * 100, 100);
  const fatPct = Math.min((fat / targetFat) * 100, 100);

  const macroData = [
    { name: "Protein", value: prot, target: targetProtein, color: "#2e7d32", unit: "g" },
    { name: "Karbohidrat", value: carbs, target: targetCarbs, color: "#4caf50", unit: "g" },
    { name: "Lemak", value: fat, target: targetFat, color: "#81c784", unit: "g" },
    { name: "Serat", value: fiber, target: targetFiber, color: "#1b6d24", unit: "g" },
  ];

  const totalMacros = prot + carbs + fat;
  const nutrientDonut = [
    { name: "Protein", pct: totalMacros > 0 ? Math.round((prot / totalMacros) * 100) : 0, color: "#2e7d32", value: prot },
    { name: "Karbohidrat", pct: totalMacros > 0 ? Math.round((carbs / totalMacros) * 100) : 0, color: "#4caf50", value: carbs },
    { name: "Lemak", pct: totalMacros > 0 ? Math.round((fat / totalMacros) * 100) : 0, color: "#a5d6a7", value: fat },
  ];

  // Render directly from backend WIB weekly_data so non-WIB devices never shift bars by 1 day
  const calorieData = (summary.weekly_data || []).map((w, idx, arr) => {
    const isToday = summary.date ? w.date === summary.date : idx === arr.length - 1;
    const val = Math.round(Number(isToday ? cals : w.calories) || 0);
    return {
      key: w.date,
      day: formatCalendarWeekday(w.date, isToday),
      value: val,
      target,
    };
  });

  function renderDonutChart() {
    const size = 160, cx = size / 2, cy = size / 2, r = 60;
    const circumference = 2 * Math.PI * r;
    let offset = 0;
    const hoveredItem = hoveredMacro ? nutrientDonut.find((n) => n.name === hoveredMacro) : null;

    return (
      <div className={styles.donutWrapper}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Distribusi makronutrien hari ini">
          {/* Neutral base ring so 0g intake still renders a clean chart */}
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--surface-container)" strokeWidth="20" />
          {totalMacros > 0 &&
            nutrientDonut.map((seg) => {
              const dash = (seg.pct / 100) * circumference;
              if (dash <= 0) return null;
              const isHovered = hoveredMacro === seg.name;
              const opacity = hoveredMacro && !isHovered ? 0.3 : 1;
              const currentStroke = isHovered ? "24" : "20";

              const el = (
                <circle
                  key={seg.name}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={currentStroke}
                  strokeDasharray={`${Math.max(2, dash - 3)} ${circumference}`}
                  strokeDashoffset={-offset}
                  transform={`rotate(-90 ${cx} ${cy})`}
                  className={styles.donutSegment}
                  style={{ cursor: "pointer", transition: "all 0.2s ease" }}
                  opacity={opacity}
                  onMouseEnter={() => setHoveredMacro(seg.name)}
                  onMouseLeave={() => setHoveredMacro(null)}
                />
              );
              offset += dash;
              return el;
            })}

          {hoveredItem ? (
            <>
              <text x={cx} y={cy - 2} textAnchor="middle" fill="var(--on-surface)" fontSize="22" fontWeight="800" fontFamily="Plus Jakarta Sans">
                {formatNumber(hoveredItem.value)}g
              </text>
              <text x={cx} y={cy + 16} textAnchor="middle" fill={hoveredItem.color} fontSize="12" fontWeight="600" fontFamily="Inter">
                {hoveredItem.name}
              </text>
            </>
          ) : (
            <>
              <text x={cx} y={cy - 6} textAnchor="middle" fill="var(--on-surface)" fontSize="22" fontWeight="700" fontFamily="Plus Jakarta Sans">
                {Math.round(cals)}
              </text>
              <text x={cx} y={cy + 12} textAnchor="middle" fill="var(--on-surface-variant)" fontSize="11" fontFamily="Inter">
                / {target} kkal
              </text>
            </>
          )}
        </svg>
        <div className={styles.donutLegend}>
          {nutrientDonut.map((seg) => (
            <div key={seg.name} className={styles.legendItem}>
              <span className={styles.legendDot} style={{ background: seg.color }} />
              <span className={styles.legendLabel}>{seg.name}</span>
              <span className={styles.legendValue}>{seg.pct}%</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  function renderBarChart() {
    const highestVal = Math.max(...calorieData.map((d) => d.value), target);
    const maxVal = Math.max(2000, Math.ceil((highestVal + 200) / 500) * 500);

    const barW = 36, gap = 20, chartH = 180, topPad = 38, leftPad = 40, rightPad = 24;
    const chartW = Math.max(1, calorieData.length) * (barW + gap);
    const totalW = leftPad + chartW + rightPad;
    const totalH = topPad + chartH + 28;

    return (
      <svg viewBox={`0 0 ${totalW} ${totalH}`} className={styles.chartSvg} role="img" aria-label="Tren kalori 7 hari terakhir">
        {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
          const y = topPad + chartH - chartH * pct;
          return (
            <g key={pct}>
              <line x1={leftPad - 4} y1={y} x2={leftPad + chartW} y2={y} stroke="var(--surface-container-high)" strokeWidth="1" />
              <text x="0" y={y + 4} fill="var(--outline)" fontSize="10">{Math.round(maxVal * pct)}</text>
            </g>
          );
        })}
        <line
          x1={leftPad - 4}
          y1={topPad + chartH - (target / maxVal) * chartH}
          x2={leftPad + chartW}
          y2={topPad + chartH - (target / maxVal) * chartH}
          stroke="#e65100"
          strokeWidth="1.5"
          strokeDasharray="6 4"
        />
        {calorieData.map((d, i) => {
          const h = (d.value / maxVal) * chartH;
          const x = leftPad + i * (barW + gap);
          const barTop = topPad + chartH - h;
          const isHovered = hoveredDay === d.key;
          const opacity = hoveredDay && !isHovered ? 0.35 : 1;
          // Clamp tooltip X inside SVG bounds so rightmost bar never clips
          const tipX = Math.min(Math.max(x + barW / 2, leftPad + 36), totalW - 40);
          const tipY = Math.max(barTop - 10, 26);

          return (
            <g
              key={d.key}
              onMouseEnter={() => setHoveredDay(d.key)}
              onMouseLeave={() => setHoveredDay(null)}
              style={{ cursor: "pointer", transition: "opacity 0.2s ease" }}
              opacity={opacity}
            >
              <rect x={x - gap / 2} y={topPad} width={barW + gap} height={chartH + 24} fill="transparent" />
              {h > 0 && (
                <rect
                  x={x}
                  y={barTop}
                  width={barW}
                  height={h}
                  rx="6"
                  ry="6"
                  fill={d.value > d.target ? "url(#barOver)" : "url(#barNormal)"}
                  className={styles.bar}
                />
              )}
              <text
                x={x + barW / 2}
                y={topPad + chartH + 18}
                textAnchor="middle"
                fill={isHovered ? "var(--on-surface)" : "var(--on-surface-variant)"}
                fontSize="12"
                fontWeight={isHovered ? "600" : "400"}
              >
                {d.day}
              </text>
              <text
                x={x + barW / 2}
                y={barTop - 6}
                textAnchor="middle"
                fill="var(--on-surface-variant)"
                fontSize="10"
                opacity={isHovered ? 0 : 1}
              >
                {d.value}
              </text>

              {isHovered && (
                <g transform={`translate(${tipX}, ${tipY})`}>
                  <rect x="-38" y="-24" width="76" height="24" rx="6" fill="var(--on-surface)" />
                  <polygon points="-6,0 6,0 0,6" fill="var(--on-surface)" />
                  <text x="0" y="-8" textAnchor="middle" fill="var(--surface)" fontSize="11" fontWeight="700">
                    {d.value} kkal
                  </text>
                </g>
              )}
            </g>
          );
        })}
        <defs>
          <linearGradient id="barNormal" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4caf50" /><stop offset="100%" stopColor="#2e7d32" /></linearGradient>
          <linearGradient id="barOver" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff9800" /><stop offset="100%" stopColor="#f57c00" /></linearGradient>
        </defs>
      </svg>
    );
  }

  if (loading) return <SkeletonDashboard />;

  return (
    <div className={styles.dashboard}>
      {loadError && (
        <div role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", borderRadius: 12, background: "#fff3cd", color: "#856404", fontSize: 14 }}>
          <span>{loadError}</span>
          <button
            onClick={loadDashboard}
            style={{ padding: "6px 12px", borderRadius: 8, background: "#856404", color: "#fff", border: "none", cursor: "pointer", fontWeight: 600, fontSize: 13 }}
          >
            Muat Ulang
          </button>
        </div>
      )}

      <div className={styles.header}>
        <div>
          <h1 className={styles.greeting}>{greeting}, {user?.username || user?.full_name?.split(" ")[0] || "Pengguna"}</h1>
          <p className={styles.subtitle}>Pantau asupan nutrisi harian Anda untuk mencapai target kesehatan.</p>
        </div>
        <div>
          <span className={styles.dateBadge}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            {new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </span>
        </div>
      </div>

      <div className={styles.statCards}>
        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: "rgba(46,125,50,0.1)", color: "#0d631b" }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 2c1 4-2 6-2 10a4 4 0 0 0 8 0c0-3-2-5-2-8 2 1 5 4 5 9a9 9 0 1 1-18 0c0-4 3-7 5-9 0 2 1 3 2 3 0-2 1-4 2-5z" />
            </svg>
          </div>
          <div className={styles.statInfo}>
            <span className={styles.statLabel}>Kalori Hari Ini</span>
            <span className={styles.statValue}>{Math.round(cals)}</span>
            <span className={styles.statMeta}>/ {target} kkal</span>
          </div>
          <div className={styles.statProgress}><div style={{ width: `${calPct}%`, background: "linear-gradient(90deg, #0d631b, #4caf50)" }} /></div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: "rgba(46,125,50,0.08)", color: "#2e7d32" }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
            </svg>
          </div>
          <div className={styles.statInfo}>
            <span className={styles.statLabel}>Protein</span>
            <span className={styles.statValue}>{formatNumber(prot)}g</span>
            <span className={styles.statMeta}>/ {targetProtein}g target</span>
          </div>
          <div className={styles.statProgress}><div style={{ width: `${protPct}%`, background: "linear-gradient(90deg, #2e7d32, #66bb6a)" }} /></div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: "rgba(230,81,0,0.08)", color: "#e65100" }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 3" />
            </svg>
          </div>
          <div className={styles.statInfo}>
            <span className={styles.statLabel}>Karbohidrat</span>
            <span className={styles.statValue}>{formatNumber(carbs)}g</span>
            <span className={styles.statMeta}>/ {targetCarbs}g target</span>
          </div>
          <div className={styles.statProgress}><div style={{ width: `${carbsPct}%`, background: "linear-gradient(90deg, #ef6c00, #ffb74d)" }} /></div>
        </div>

        <div className={styles.statCard}>
          <div className={styles.statIcon} style={{ background: "rgba(27,109,36,0.08)", color: "#1b6d24" }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
            </svg>
          </div>
          <div className={styles.statInfo}>
            <span className={styles.statLabel}>Lemak</span>
            <span className={styles.statValue}>{formatNumber(fat)}g</span>
            <span className={styles.statMeta}>/ {targetFat}g target</span>
          </div>
          <div className={styles.statProgress}><div style={{ width: `${fatPct}%`, background: "linear-gradient(90deg, #43a047, #a5d6a7)" }} /></div>
        </div>
      </div>

      <div className={styles.chartsRow}>
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <h3>Tren Kalori 7 Hari Terakhir</h3>
              <p>Target harian: {target} kkal</p>
            </div>
          </div>
          {renderBarChart()}
        </div>
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div><h3>Distribusi Nutrisi Hari Ini</h3></div>
          </div>
          {renderDonutChart()}
        </div>
      </div>

      <div className={styles.bottomRow}>
        <div className={styles.mealsCard}>
          <div className={styles.chartHeader}>
            <div>
              <h3>Riwayat Makan Hari Ini</h3>
              <p>{summary.meals.length} makanan tercatat</p>
            </div>
            <Link href="/dashboard/food-analysis" className={styles.addBtn}>+ Tambah</Link>
          </div>
          <div className={styles.mealsList}>
            {summary.meals.length === 0 ? (
              <p style={{ textAlign: "center", padding: 20, color: "var(--on-surface-variant)" }}>Belum ada makanan tercatat hari ini.</p>
            ) : (
              summary.meals.map((meal, i) => (
                <div key={meal.id || i} className={styles.mealItem}>
                  <span className={styles.mealEmoji} aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" strokeWidth="1.8">
                      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
                      <path d="M7 2v20" />
                      <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
                    </svg>
                  </span>
                  <div className={styles.mealInfo}>
                    <span className={styles.mealName}>{formatFoodLabel(meal.food_name || "Makanan")}</span>
                    <span className={styles.mealTime}>{formatTime(meal.recorded_at)}</span>
                  </div>
                  <span className={styles.mealCal}>{Math.round(Number(meal.calories ?? 0))} kkal</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className={styles.macroCard}>
          <div className={styles.chartHeader}>
            <div><h3>Progress Makronutrien</h3></div>
          </div>
          <div className={styles.macroList}>
            {macroData.map((m) => (
              <div key={m.name} className={styles.macroItem}>
                <div className={styles.macroTop}>
                  <span className={styles.macroName}>{m.name}</span>
                  <span className={styles.macroValue}>{formatNumber(m.value)}{m.unit} <span className={styles.macroTarget}>/ {m.target}{m.unit}</span></span>
                </div>
                <div className={styles.macroTrack}>
                  <div className={styles.macroFill} style={{ width: `${Math.min((m.value / m.target) * 100, 100)}%`, background: m.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
