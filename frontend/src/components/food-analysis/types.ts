import { formatFoodLabel } from "@/lib/food-labels";
import type { CatalogFoodItem } from "@/lib/api";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB

export interface CameraErrorInfo {
  title: string;
  message: string;
  showNativeCapture?: boolean;
}

interface NutrientResult {
  name: string;
  value: number;
  unit: string;
  pct: number;
  color: string;
}

export interface AnalysisResult {
  foodName: string;
  confidence: number;
  validatedBadge?: string;
  calories: number;
  portion: string;
  nutrients: NutrientResult[];
  tags: string[];
  recommendation: string;
  nutritionUnavailable: boolean;
}

interface NutritionInfo {
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  sugar?: number;
  serving_size?: number;
  serving_unit?: string;
  source?: string;
}

export interface DetectionBox {
  class_id: number;
  raw_label: string;
  food_name: string;
  confidence: number;
  bbox_normalized: [number, number, number, number];
  nutrition: NutritionInfo;
}

export interface VideoSummaryItem {
  food_name: string;
  raw_label: string;
  max_confidence: number;
  first_seen: number;
  last_seen: number;
  appearances: number;
  nutrition: NutritionInfo;
}

export interface VideoReport {
  video_info: {
    duration_sec: number;
    sampled_frames: number;
  };
  summary: VideoSummaryItem[];
  total_nutrition: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  };
}

type LegacyGetUserMedia = (
  constraints: MediaStreamConstraints,
  onSuccess: (stream: MediaStream) => void,
  onError: (err: unknown) => void
) => void;

export function hasUserMediaSupport(): boolean {
  if (typeof navigator === "undefined") return false;
  if (typeof navigator.mediaDevices?.getUserMedia === "function") return true;
  const legacyNav = navigator as Navigator & {
    getUserMedia?: LegacyGetUserMedia;
    webkitGetUserMedia?: LegacyGetUserMedia;
    mozGetUserMedia?: LegacyGetUserMedia;
  };
  return Boolean(
    legacyNav.getUserMedia ||
      legacyNav.webkitGetUserMedia ||
      legacyNav.mozGetUserMedia
  );
}

export async function requestCameraStream(
  constraints: MediaStreamConstraints
): Promise<MediaStream> {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  ) {
    return navigator.mediaDevices.getUserMedia(constraints);
  }

  if (typeof navigator !== "undefined") {
    const legacyNav = navigator as Navigator & {
      getUserMedia?: LegacyGetUserMedia;
      webkitGetUserMedia?: LegacyGetUserMedia;
      mozGetUserMedia?: LegacyGetUserMedia;
    };
    const legacyFn =
      legacyNav.getUserMedia ||
      legacyNav.webkitGetUserMedia ||
      legacyNav.mozGetUserMedia;

    if (legacyFn) {
      return new Promise<MediaStream>((resolve, reject) => {
        legacyFn.call(navigator, constraints, resolve, reject);
      });
    }
  }

  const isInsecure =
    typeof window !== "undefined" && window.isSecureContext === false;
  const error = new Error(
    isInsecure
      ? "Browser memblokir streaming kamera pada koneksi HTTP jaringan lokal. Gunakan HTTPS atau localhost."
      : "Browser pada perangkat ini tidak mendukung akses kamera real-time."
  );
  error.name = isInsecure
    ? "InsecureContextError"
    : "MediaDevicesUnavailableError";
  throw error;
}

function buildNutrientBars(
  protein: number,
  carbs: number,
  fat: number,
  fiber: number,
  sugar: number
): NutrientResult[] {
  return [
    { name: "Protein", value: protein, unit: "g", pct: Math.min(100, Math.round((protein / 50) * 100)), color: "#2e7d32" },
    { name: "Karbohidrat", value: carbs, unit: "g", pct: Math.min(100, Math.round((carbs / 300) * 100)), color: "#ef6c00" },
    { name: "Lemak", value: fat, unit: "g", pct: Math.min(100, Math.round((fat / 65) * 100)), color: "#c62828" },
    { name: "Serat", value: fiber, unit: "g", pct: Math.min(100, Math.round((fiber / 25) * 100)), color: "#6a1b9a" },
    { name: "Gula", value: sugar, unit: "g", pct: Math.min(100, Math.round((sugar / 50) * 100)), color: "#ad1457" },
  ];
}

export function buildAnalysisResult(top: DetectionBox): AnalysisResult {
  const nut = top.nutrition || {};
  const round1 = (v?: number) => Math.round((Number(v) || 0) * 10) / 10;
  const cals = Math.round(Number(nut.calories) || 0);
  const protein = round1(nut.protein);
  const carbs = round1(nut.carbs);
  const fat = round1(nut.fat);
  const fiber = round1(nut.fiber);
  const sugar = round1(nut.sugar);
  const servingSize = Number(nut.serving_size) || 0;
  const servingUnit = nut.serving_unit || "g";
  const isUnavailable = nut.source === "unavailable" || nut.source === "unmatched";

  const portionLabel =
    servingSize > 0 ? `~${Math.round(servingSize)}${servingUnit}` : "1 Porsi (100g)";

  return {
    foodName: formatFoodLabel(top.food_name),
    confidence: Math.round(top.confidence),
    calories: cals,
    portion: portionLabel,
    nutrients: buildNutrientBars(protein, carbs, fat, fiber, sugar),
    tags: isUnavailable
      ? ["Data Tidak Tersedia"]
      : nut.source === "nutritionist"
      ? ["Tervalidasi Ahli Gizi"]
      : nut.source === "csv"
      ? ["Data Dataset Gizi"]
      : ["Estimasi AI"],
    recommendation: isUnavailable
      ? "Data gizi untuk hidangan ini belum tersedia di mode cepat. Tekan Analisis Nutrisi untuk estimasi AI lengkap."
      : nut.source === "nutritionist"
      ? "Data kalori dan makronutrisi berasal dari katalog resmi yang telah divalidasi oleh Ahli Gizi."
      : nut.source === "csv"
      ? "Data kalori dan makronutrisi divalidasi langsung dari basis data gizi makanan Indonesia."
      : "Nutrisi di atas merupakan estimasi AI berdasarkan komposisi porsi makanan standar.",
    nutritionUnavailable: isUnavailable,
  };
}

export function cleanDisplayFoodName(raw: string): string {
  return raw.replace(/,\s*(masakan|segar|mentah)\s*$/i, "").trim();
}

export function buildManualAnalysisResult(item: CatalogFoodItem, portionGrams: number): AnalysisResult {
  const grams = Math.max(10, Math.min(2000, Math.round(portionGrams || item.serving_grams || 100)));
  const scale = grams / 100;
  const round1 = (v: number) => Math.round(v * 10) / 10;

  const cals = Math.round((Number(item.calories_100g) || 0) * scale);
  const protein = round1((Number(item.protein_100g) || 0) * scale);
  const carbs = round1((Number(item.carbs_100g) || 0) * scale);
  const fat = round1((Number(item.fat_100g) || 0) * scale);
  const fiber = round1((Number(item.fiber_100g) || 0) * scale);
  const sugar = round1((Number(item.sugar_100g) || 0) * scale);

  const tags: string[] = [
    item.source === "nutritionist" ? "Tervalidasi Ahli Gizi" : "Dataset Gizi Terkurasi",
  ];
  if (protein > 10) tags.push("Tinggi Protein");
  if (fat < 5) tags.push("Rendah Lemak");
  if (fiber > 3) tags.push("Kaya Serat");

  return {
    foodName: cleanDisplayFoodName(item.food_name),
    confidence: 100,
    validatedBadge:
      item.source === "nutritionist" ? `Tervalidasi: ${item.validated_by}` : "Dataset Gizi Terkurasi",
    calories: cals,
    portion: `${grams} gram (standar ${item.serving_grams}g)`,
    nutrients: buildNutrientBars(protein, carbs, fat, fiber, sugar),
    tags,
    recommendation:
      item.source === "nutritionist"
        ? `Kandungan gizi telah divalidasi oleh ${item.validated_by}. Sesuaikan berat porsi sesuai takaran makan Anda.`
        : "Kandungan gizi dihitung proporsional per 100 gram dari basis data gizi makanan Indonesia.",
    nutritionUnavailable: false,
  };
}

const PALETTE = [
  { stroke: "#4caf50", fill: "rgba(76, 175, 80, 0.18)", tag: "#2e7d32" },
  { stroke: "#2196f3", fill: "rgba(33, 150, 243, 0.18)", tag: "#1565c0" },
  { stroke: "#ff9800", fill: "rgba(255, 152, 0, 0.18)", tag: "#e65100" },
  { stroke: "#9c27b0", fill: "rgba(156, 39, 176, 0.18)", tag: "#6a1b9a" },
  { stroke: "#00bcd4", fill: "rgba(0, 188, 212, 0.18)", tag: "#00838f" },
  { stroke: "#e91e63", fill: "rgba(233, 30, 99, 0.18)", tag: "#c2185b" },
];

export function drawDetections(
  canvas: HTMLCanvasElement,
  detections: DetectionBox[],
  activeFoodName?: string | null,
  isMirrored: boolean = false
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  detections.forEach((det) => {
    const [nx1, ny1, nx2, ny2] = det.bbox_normalized;
    const bw = (nx2 - nx1) * w;
    const bh = (ny2 - ny1) * h;
    const x = isMirrored ? (1 - nx2) * w : nx1 * w;
    const y = ny1 * h;

    const color = PALETTE[det.class_id % PALETTE.length];
    const isHighlighted = activeFoodName === det.food_name;

    ctx.save();
    ctx.lineWidth = isHighlighted ? 4 : 2.5;
    ctx.strokeStyle = color.stroke;
    ctx.fillStyle = color.fill;

    const r = Math.min(8, bw * 0.2, bh * 0.2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + bw - r, y);
    ctx.quadraticCurveTo(x + bw, y, x + bw, y + r);
    ctx.lineTo(x + bw, y + bh - r);
    ctx.quadraticCurveTo(x + bw, y + bh, x + bw - r, y + bh);
    ctx.lineTo(x + r, y + bh);
    ctx.quadraticCurveTo(x, y + bh, x, y + bh - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();

    const cLen = Math.min(18, bw * 0.25, bh * 0.25);
    ctx.lineWidth = 4;
    ctx.strokeStyle = color.stroke;
    ctx.beginPath();
    ctx.moveTo(x, y + cLen);
    ctx.lineTo(x, y);
    ctx.lineTo(x + cLen, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + bw - cLen, y);
    ctx.lineTo(x + bw, y);
    ctx.lineTo(x + bw, y + cLen);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y + bh - cLen);
    ctx.lineTo(x, y + bh);
    ctx.lineTo(x + cLen, y + bh);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + bw - cLen, y + bh);
    ctx.lineTo(x + bw, y + bh);
    ctx.lineTo(x + bw, y + bh - cLen);
    ctx.stroke();

    const displayName = formatFoodLabel(det.food_name);
    const label = `${displayName} ${Math.round(det.confidence)}%`;
    const calLabel = det.nutrition?.calories ? `${Math.round(det.nutrition.calories)} kkal` : "";

    ctx.font = "bold 13px 'Plus Jakarta Sans', sans-serif";
    const textWidth = ctx.measureText(label).width;
    const tagW = Math.max(textWidth + 20, calLabel ? 115 : 85);
    const tagH = calLabel ? 36 : 24;
    const tagY = Math.max(6, y - tagH - 6);
    const tagX = Math.min(Math.max(4, x), Math.max(4, w - tagW - 4));

    ctx.fillStyle = color.tag;
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(tagX, tagY, tagW, tagH, 6);
      ctx.fill();
    } else {
      ctx.fillRect(tagX, tagY, tagW, tagH);
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, tagX + 8, tagY + 16);
    if (calLabel) {
      ctx.font = "11px Inter, sans-serif";
      ctx.fillStyle = "#e0f2f1";
      ctx.fillText(calLabel, tagX + 8, tagY + 30);
    }

    ctx.restore();
  });
}
