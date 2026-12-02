"use client";

import { useState, FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { MealRecord } from "@/lib/history-utils";

export interface MealEditPayload {
  food_name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
}

interface EditDraft {
  id: string;
  food_name: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  sugar: string;
}

interface HistoryGroupedListProps {
  grouped: Record<string, MealRecord[]>;
  searchQuery: string;
  busyId: string | null;
  onUpdate: (id: string, payload: MealEditPayload) => Promise<boolean>;
  onDelete: (meal: MealRecord) => Promise<void>;
}

const fieldInputClass =
  "w-full rounded-md border border-surface-high bg-surface-lowest px-3 py-1.5 font-mono text-xs text-on-surface outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15";

const SCALE_PRESETS = [
  { label: "0.5×", factor: 0.5 },
  { label: "1.5×", factor: 1.5 },
  { label: "2×", factor: 2 },
] as const;

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function HistoryGroupedList({
  grouped,
  searchQuery,
  busyId,
  onUpdate,
  onDelete,
}: HistoryGroupedListProps) {
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [formError, setFormError] = useState("");

  const startEdit = (meal: MealRecord) => {
    setFormError("");
    setEditDraft({
      id: meal.id,
      food_name: meal.name,
      calories: String(meal.calories),
      protein: String(meal.protein),
      carbs: String(meal.carbs),
      fat: String(meal.fat),
      fiber: String(meal.fiber),
      sugar: String(meal.sugar),
    });
  };

  const scaleDraft = (factor: number) => {
    if (!editDraft) return;
    const scaleNum = (raw: string, integer = false) => {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return raw;
      return String(integer ? Math.round(n * factor) : round1(n * factor));
    };
    setEditDraft({
      ...editDraft,
      calories: scaleNum(editDraft.calories, true),
      protein: scaleNum(editDraft.protein),
      carbs: scaleNum(editDraft.carbs),
      fat: scaleNum(editDraft.fat),
      fiber: scaleNum(editDraft.fiber),
      sugar: scaleNum(editDraft.sugar),
    });
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editDraft) return;

    const foodName = editDraft.food_name.trim();
    const calories = Number(editDraft.calories);
    const protein = Number(editDraft.protein || 0);
    const carbs = Number(editDraft.carbs || 0);
    const fat = Number(editDraft.fat || 0);
    const fiber = Number(editDraft.fiber || 0);
    const sugar = Number(editDraft.sugar || 0);

    if (!foodName) {
      setFormError("Nama makanan wajib diisi.");
      return;
    }
    if (!Number.isFinite(calories) || calories < 0 || calories > 20000) {
      setFormError("Kalori harus berupa angka antara 0 dan 20.000.");
      return;
    }
    for (const [label, val] of [
      ["Protein", protein],
      ["Karbohidrat", carbs],
      ["Lemak", fat],
      ["Serat", fiber],
      ["Gula", sugar],
    ] as const) {
      if (!Number.isFinite(val) || val < 0 || val > 5000) {
        setFormError(`${label} harus berupa angka antara 0 dan 5.000.`);
        return;
      }
    }

    setFormError("");
    const saved = await onUpdate(editDraft.id, {
      food_name: foodName,
      calories: Math.round(calories),
      protein: round1(protein),
      carbs: round1(carbs),
      fat: round1(fat),
      fiber: round1(fiber),
      sugar: round1(sugar),
    });
    if (saved) {
      setEditDraft(null);
    }
  };

  if (Object.keys(grouped).length === 0) {
    return (
      <div className="text-center py-16 bg-surface-lowest border border-dashed border-surface-high rounded-lg p-6">
        <p className="text-sm text-on-surface-variant mb-2">
          {searchQuery
            ? `Tidak ditemukan makanan dengan kata kunci "${searchQuery}".`
            : "Belum ada riwayat konsumsi makanan yang tercatat."}
        </p>
        <Link href="/dashboard/food-analysis" className="text-xs font-semibold text-primary hover:underline">
          Mulai analisis makanan baru →
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {Object.entries(grouped).map(([dateHeader, meals]) => (
        <div key={dateHeader} className="flex flex-col gap-2">
          <div className="flex justify-between items-center px-1">
            <span className="font-headline text-sm font-bold text-on-surface">{dateHeader}</span>
            <span className="font-mono text-xs font-semibold text-primary tabular-nums">
              {meals.reduce((s, m) => s + m.calories, 0).toLocaleString("id-ID")} kkal
            </span>
          </div>
          <div className="bg-surface-lowest border border-surface-high rounded-lg overflow-hidden divide-y divide-surface-container">
            {meals.map((meal) => {
              const isEditing = editDraft?.id === meal.id;
              const isBusy = busyId === meal.id;

              return (
                <div key={meal.id} className="transition-colors">
                  <div className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-surface-low">
                    {meal.imageUrl ? (
                      <Image
                        src={meal.imageUrl}
                        alt={meal.name}
                        width={40}
                        height={40}
                        unoptimized
                        className="w-10 h-10 rounded-md object-cover shrink-0 bg-surface-container border border-surface-high"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-md bg-surface-low border border-surface-high text-on-surface-variant flex items-center justify-center shrink-0">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                          <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                          <line x1="6" y1="2" x2="6" y2="4" />
                          <line x1="10" y1="1" x2="10" y2="4" />
                          <line x1="14" y1="1" x2="14" y2="4" />
                        </svg>
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-on-surface truncate">{meal.name}</span>
                      <span className="font-mono text-[11px] text-outline tabular-nums">{meal.time}</span>
                    </div>
                    <div className="hidden md:flex gap-1.5 shrink-0">
                      <span className="px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold tabular-nums bg-macro-protein/10 text-macro-protein">
                        P {meal.protein}g
                      </span>
                      <span className="px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold tabular-nums bg-macro-carbs/10 text-macro-carbs">
                        K {meal.carbs}g
                      </span>
                      <span className="px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold tabular-nums bg-macro-fat/10 text-macro-fat">
                        L {meal.fat}g
                      </span>
                    </div>
                    <span className="font-mono text-[13px] font-semibold text-primary shrink-0 tabular-nums">
                      {meal.calories} kkal
                    </span>

                    {/* ── Row Actions: Edit & Delete ── */}
                    <div className="flex items-center gap-1 shrink-0 pl-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => (isEditing ? setEditDraft(null) : startEdit(meal))}
                        title={isEditing ? "Tutup editor" : "Edit riwayat makanan"}
                        aria-label={`Edit ${meal.name}`}
                        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors disabled:opacity-40 ${
                          isEditing
                            ? "bg-primary text-on-primary"
                            : "text-on-surface-variant hover:bg-surface-high hover:text-primary"
                        }`}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          if (isEditing) setEditDraft(null);
                          void onDelete(meal);
                        }}
                        title="Hapus riwayat makanan"
                        aria-label={`Hapus ${meal.name}`}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-outline transition-colors hover:bg-error-container hover:text-error disabled:opacity-40"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {/* ── Inline Editor Panel ── */}
                  {isEditing && editDraft && (
                    <form
                      onSubmit={handleEditSubmit}
                      className="flex flex-col gap-3.5 border-t border-primary/20 bg-surface-low/80 px-5 py-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
                          Edit Catatan Makanan
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-outline">Skala cepat:</span>
                          {SCALE_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => scaleDraft(preset.factor)}
                              className="cursor-pointer rounded-md border border-surface-high bg-surface-lowest px-2 py-0.5 font-mono text-[11px] font-semibold text-on-surface-variant transition-colors hover:border-primary hover:text-primary"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {formError && (
                        <div className="rounded-md border border-error/25 bg-error-container px-3 py-2 text-xs font-medium text-error" role="alert">
                          {formError}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
                        <div className="col-span-2 sm:col-span-3 lg:col-span-7 flex flex-col gap-1">
                          <label htmlFor={`edit-name-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Nama Makanan
                          </label>
                          <input
                            id={`edit-name-${meal.id}`}
                            type="text"
                            required
                            maxLength={200}
                            value={editDraft.food_name}
                            onChange={(e) => setEditDraft({ ...editDraft, food_name: e.target.value })}
                            className="w-full rounded-md border border-surface-high bg-surface-lowest px-3 py-1.5 text-sm text-on-surface outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15"
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label htmlFor={`edit-cal-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Kalori (kkal)
                          </label>
                          <input
                            id={`edit-cal-${meal.id}`}
                            type="number"
                            min={0}
                            max={20000}
                            step="1"
                            required
                            value={editDraft.calories}
                            onChange={(e) => setEditDraft({ ...editDraft, calories: e.target.value })}
                            className={fieldInputClass}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label htmlFor={`edit-prot-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Protein (g)
                          </label>
                          <input
                            id={`edit-prot-${meal.id}`}
                            type="number"
                            min={0}
                            max={5000}
                            step="0.1"
                            value={editDraft.protein}
                            onChange={(e) => setEditDraft({ ...editDraft, protein: e.target.value })}
                            className={fieldInputClass}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label htmlFor={`edit-carbs-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Karbo (g)
                          </label>
                          <input
                            id={`edit-carbs-${meal.id}`}
                            type="number"
                            min={0}
                            max={5000}
                            step="0.1"
                            value={editDraft.carbs}
                            onChange={(e) => setEditDraft({ ...editDraft, carbs: e.target.value })}
                            className={fieldInputClass}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label htmlFor={`edit-fat-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Lemak (g)
                          </label>
                          <input
                            id={`edit-fat-${meal.id}`}
                            type="number"
                            min={0}
                            max={5000}
                            step="0.1"
                            value={editDraft.fat}
                            onChange={(e) => setEditDraft({ ...editDraft, fat: e.target.value })}
                            className={fieldInputClass}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label htmlFor={`edit-fiber-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Serat (g)
                          </label>
                          <input
                            id={`edit-fiber-${meal.id}`}
                            type="number"
                            min={0}
                            max={5000}
                            step="0.1"
                            value={editDraft.fiber}
                            onChange={(e) => setEditDraft({ ...editDraft, fiber: e.target.value })}
                            className={fieldInputClass}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label htmlFor={`edit-sugar-${meal.id}`} className="text-[11px] font-semibold text-on-surface">
                            Gula (g)
                          </label>
                          <input
                            id={`edit-sugar-${meal.id}`}
                            type="number"
                            min={0}
                            max={5000}
                            step="0.1"
                            value={editDraft.sugar}
                            onChange={(e) => setEditDraft({ ...editDraft, sugar: e.target.value })}
                            className={fieldInputClass}
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-3 lg:col-span-1 flex items-end justify-end gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setEditDraft(null)}
                            className="cursor-pointer rounded-md border border-surface-high bg-surface-lowest px-3 py-1.5 text-xs font-semibold text-on-surface-variant transition-colors hover:bg-surface-high hover:text-on-surface disabled:opacity-50"
                          >
                            Batal
                          </button>
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="cursor-pointer rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-container disabled:opacity-50"
                          >
                            {isBusy ? "..." : "Simpan"}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
