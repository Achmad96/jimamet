import { formatFoodLabel } from "@/lib/food-labels";
import { AnalysisResult, DetectionBox, generateNutritionFeedback } from "@/lib/food-detection";
import type { CatalogFoodItem } from "@/lib/api";

export function buildAnalysisResultFromCatalog(
  item: CatalogFoodItem,
  grams: number
): AnalysisResult {
  const safeGrams = Math.max(10, Math.min(2000, Math.round(grams || item.serving_grams || 100)));
  const scale = safeGrams / 100;
  const cals = Math.round((Number(item.calories_100g) || 0) * scale);
  const protein = Math.round((Number(item.protein_100g) || 0) * scale * 10) / 10;
  const carbs = Math.round((Number(item.carbs_100g) || 0) * scale * 10) / 10;
  const fat = Math.round((Number(item.fat_100g) || 0) * scale * 10) / 10;
  const fiber = Math.round((Number(item.fiber_100g) || 0) * scale * 10) / 10;
  const sugar = Math.round((Number(item.sugar_100g) || 0) * scale * 10) / 10;
  const displayName = formatFoodLabel(item.food_name);
  const isNutritionist = item.source === "nutritionist";

  return {
    foodName: displayName,
    confidence: 100,
    calories: cals,
    portion: `${safeGrams}g`,
    nutrients: [
      {
        name: "Protein",
        value: protein,
        unit: "g",
        pct: Math.min(100, Math.round((protein / 50) * 100)),
        color: "#c85a32",
      },
      {
        name: "Karbohidrat",
        value: carbs,
        unit: "g",
        pct: Math.min(100, Math.round((carbs / 300) * 100)),
        color: "#d9822b",
      },
      {
        name: "Lemak",
        value: fat,
        unit: "g",
        pct: Math.min(100, Math.round((fat / 65) * 100)),
        color: "#2b6f77",
      },
      {
        name: "Serat",
        value: fiber,
        unit: "g",
        pct: Math.min(100, Math.round((fiber / 25) * 100)),
        color: "#588157",
      },
      {
        name: "Gula",
        value: sugar,
        unit: "g",
        pct: Math.min(100, Math.round((sugar / 50) * 100)),
        color: "#a8385d",
      },
    ],
    tags: isNutritionist
      ? ["Tervalidasi Ahli Gizi", "Input Manual"]
      : ["Data Gizi Indonesia", "Input Manual"],
    recommendation: generateNutritionFeedback(displayName, cals, protein, carbs, fat),
    nutritionUnavailable: false,
  };
}

export function buildAnalysisResultFromDetection(top: DetectionBox): AnalysisResult {
  const nut = top.nutrition || {};
  const cals = nut.calories || 0;
  const protein = nut.protein || 0;
  const carbs = nut.carbs || 0;
  const fat = nut.fat || 0;
  const fiber = nut.fiber || 0;
  const sugar = nut.sugar || 0;
  const servingSize = nut.serving_size || 0;
  const servingUnit = nut.serving_unit || "g";
  const isUnavailable = nut.source === "unavailable";

  const portionLabel =
    servingSize > 0 ? `~${Math.round(servingSize)}${servingUnit}` : "1 Porsi (100g)";

  return {
    foodName: formatFoodLabel(top.food_name),
    confidence: top.confidence,
    calories: cals,
    portion: portionLabel,
    nutrients: [
      {
        name: "Protein",
        value: protein,
        unit: "g",
        pct: Math.min(100, Math.round((protein / 50) * 100)),
        color: "#c85a32",
      },
      {
        name: "Karbohidrat",
        value: carbs,
        unit: "g",
        pct: Math.min(100, Math.round((carbs / 300) * 100)),
        color: "#d9822b",
      },
      {
        name: "Lemak",
        value: fat,
        unit: "g",
        pct: Math.min(100, Math.round((fat / 65) * 100)),
        color: "#2b6f77",
      },
      {
        name: "Serat",
        value: fiber,
        unit: "g",
        pct: Math.min(100, Math.round((fiber / 25) * 100)),
        color: "#588157",
      },
      {
        name: "Gula",
        value: sugar,
        unit: "g",
        pct: Math.min(100, Math.round((sugar / 50) * 100)),
        color: "#a8385d",
      },
    ],
    tags: isUnavailable
      ? ["Data Tidak Tersedia"]
      : nut.source === "nutritionist"
      ? ["Tervalidasi Ahli Gizi", "Real-time Low Latency"]
      : nut.source === "csv"
      ? ["Data Akurat (Dataset)", "Real-time Low Latency"]
      : nut.source?.startsWith("rag_ai")
      ? ["Estimasi AI + Referensi RAG"]
      : ["Estimasi AI"],
    recommendation: isUnavailable
      ? "Layanan AI sedang tidak tersedia. Silakan coba analisis ulang beberapa saat lagi."
      : nut.source === "nutritionist"
      ? "Data kalori dan makronutrisi divalidasi langsung oleh Ahli Gizi di katalog Jimamet."
      : nut.source === "csv"
      ? "Data kalori dan makronutrisi divalidasi langsung dari basis data gizi makanan Indonesia."
      : nut.source?.startsWith("rag_ai")
      ? "Estimasi makronutrisi dipandu oleh referensi pangan terdekat dari basis data gizi makanan Indonesia (RAG)."
      : "Nutrisi di atas merupakan estimasi model berdasarkan komposisi porsi makanan standar.",
    nutritionUnavailable: isUnavailable,
  };
}
