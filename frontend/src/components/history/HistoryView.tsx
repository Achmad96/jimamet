"use client";

import { useState, useMemo, useCallback, ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { apiDeleteFoodRecord, apiUpdateFoodRecord } from "@/lib/api";
import { MealRecord, filterMealRecords, groupMealsByDateHeader, calculateMacroSummary } from "@/lib/history-utils";
import { HistoryHeader } from "./HistoryHeader";
import { HistoryMacroSummaryCards } from "./HistoryMacroSummaryCards";
import { HistoryFilterToolbar } from "./HistoryFilterToolbar";
import { HistoryGroupedList, MealEditPayload } from "./HistoryGroupedList";

interface HistoryViewProps {
  initialRecords: MealRecord[];
}

export function HistoryView({ initialRecords }: HistoryViewProps) {
  const router = useRouter();
  const [records, setRecords] = useState<MealRecord[]>(initialRecords);
  const [filter, setFilter] = useState<"all" | "today" | "week">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  const filteredData = useMemo(
    () => filterMealRecords(records, filter, searchQuery),
    [records, filter, searchQuery]
  );

  const grouped = useMemo(() => groupMealsByDateHeader(filteredData), [filteredData]);

  const { totalCal, totalProtein, totalCarbs, totalFat } = useMemo(
    () => calculateMacroSummary(filteredData),
    [filteredData]
  );

  const handleFilterClick = useCallback((f: "all" | "today" | "week") => {
    setFilter(f);
  }, []);

  const handleSearchChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
  }, []);

  const handleUpdateRecord = useCallback(
    async (id: string, payload: MealEditPayload): Promise<boolean> => {
      setBusyId(id);
      setActionError("");
      try {
        const { ok, data } = await apiUpdateFoodRecord(id, payload);
        if (!ok) {
          setActionError(data?.error || "Gagal memperbarui riwayat makanan.");
          return false;
        }
        setRecords((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  name: (data?.food_name as string) || payload.food_name,
                  calories: Number(data?.calories ?? payload.calories),
                  protein: Number(data?.protein ?? payload.protein),
                  carbs: Number(data?.carbs ?? payload.carbs),
                  fat: Number(data?.fat ?? payload.fat),
                  fiber: Number(data?.fiber ?? payload.fiber),
                  sugar: Number(data?.sugar ?? payload.sugar),
                }
              : item
          )
        );
        router.refresh();
        return true;
      } catch {
        setActionError("Tidak dapat terhubung ke server saat menyimpan perubahan.");
        return false;
      } finally {
        setBusyId(null);
      }
    },
    [router]
  );

  const handleDeleteRecord = useCallback(
    async (meal: MealRecord) => {
      if (!window.confirm(`Hapus "${meal.name}" (${meal.calories} kkal) dari riwayat konsumsi?`)) {
        return;
      }
      setBusyId(meal.id);
      setActionError("");
      try {
        const { ok, data } = await apiDeleteFoodRecord(meal.id);
        if (!ok) {
          setActionError(data?.error || "Gagal menghapus riwayat makanan.");
          return;
        }
        setRecords((prev) => prev.filter((item) => item.id !== meal.id));
        router.refresh();
      } catch {
        setActionError("Tidak dapat terhubung ke server saat menghapus riwayat.");
      } finally {
        setBusyId(null);
      }
    },
    [router]
  );

  return (
    <div className="flex flex-col gap-6">
      {/* ── Page Header Component ── */}
      <HistoryHeader />

      {/* ── Summary Macro Cards Component ── */}
      <HistoryMacroSummaryCards
        totalCal={totalCal}
        totalProtein={totalProtein}
        totalCarbs={totalCarbs}
        totalFat={totalFat}
      />

      {/* ── Filter & Search Toolbar Component ── */}
      <HistoryFilterToolbar
        filter={filter}
        totalRecordsCount={records.length}
        searchQuery={searchQuery}
        onFilterChange={handleFilterClick}
        onSearchChange={handleSearchChange}
      />

      {actionError && (
        <div
          className="flex items-center justify-between gap-3 rounded-lg border border-error/25 bg-error-container px-4 py-3 text-xs font-medium text-error"
          role="alert"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError("")}
            className="cursor-pointer font-mono text-[11px] font-semibold underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* ── Meal History Grouped List Component ── */}
      <HistoryGroupedList
        grouped={grouped}
        searchQuery={searchQuery}
        busyId={busyId}
        onUpdate={handleUpdateRecord}
        onDelete={handleDeleteRecord}
      />
    </div>
  );
}
