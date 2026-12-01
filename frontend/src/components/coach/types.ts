export const MAX_CONSULTATION_CHAT_LENGTH = 4000;
export const MAX_NUTRITIONIST_NOTES_LENGTH = 5000;
export const WS_HEARTBEAT_INTERVAL_MS = 25000;
export const POLLING_FALLBACK_INTERVAL_MS = 4000;

export interface CoachSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  message: string;
  needs_consultation: boolean;
  sent_at: string;
}

export interface Consultation {
  id: string;
  full_name?: string;
  email?: string;
  coach_message?: string;
  status: "pending" | "completed" | "cancelled";
  handled_by?: string;
  nutritionist_notes?: string;
  created_at: string;
}

export type ConsultationBucket = "waiting" | "active" | "completed" | "cancelled";

export function classifyConsultation(
  c: Pick<Consultation, "status" | "handled_by">
): ConsultationBucket {
  if (c.status === "completed") return "completed";
  if (c.status === "cancelled") return "cancelled";
  if (c.handled_by?.trim()) return "active";
  return "waiting";
}

export function formatDateTimeWib(iso?: string): string {
  if (!iso) return "-";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "-";
    const dateStr = d.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    });
    const timeStr = d.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    });
    return `${dateStr}, ${timeStr}`;
  } catch {
    return "-";
  }
}

export interface ConsultationChat {
  id: string;
  sender: "user" | "nutritionist";
  message: string;
  sent_at: string;
}

export type ViewMode = "coach" | "consultation";

export const QUICK_REPLIES = [
  "Analisis nutrisi hari ini",
  "Rekomendasi makan malam",
  "Tips diet sehat",
  "Saya punya keluhan kesehatan",
];

function stripMarkdownInline(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "");
}

function truncateAtWordBoundary(text: string, maxLen: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxLen) return text;
  let slice = chars.slice(0, maxLen).join("");
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > Math.floor(maxLen * 0.6)) {
    slice = slice.slice(0, lastSpace);
  }
  return `${slice.replace(/[.,;:\s]+$/, "")}...`;
}

function stripLeadingGreeting(text: string): string {
  const cleaned = text
    .replace(/^(?:halo|hai|hey|hi)[!.,\s]*(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*)*/iu, "")
    .trim();
  return cleaned || text.trim();
}

export function buildReferralMessage(userComplaint: string | undefined, aiReply: string): string {
  const cleanUser = stripMarkdownInline(userComplaint || "").replace(/\s+/g, " ").trim();
  const cleanAi = stripLeadingGreeting(
    stripMarkdownInline(aiReply || "").replace(/\s+/g, " ").trim()
  );
  if (cleanUser) {
    return `Keluhan pasien: ${truncateAtWordBoundary(cleanUser, 500)}\nRingkasan NutriCoach: ${truncateAtWordBoundary(cleanAi, 600)}`;
  }
  return `Rujukan NutriCoach: ${truncateAtWordBoundary(cleanAi, 800)}`;
}

export function formatConsultationPreview(raw?: string): string {
  if (!raw) return "Konsultasi rujukan NutriCoach AI";
  let text = raw.replace(/\r\n/g, "\n").trim();
  text = text.replace(/^Pasien membutuhkan konsultasi[\s\S]*?Konteks:\s*/i, "");
  text = text.replace(/^["']+/, "").replace(/["']+$/, "").trim();
  text = stripMarkdownInline(text);
  text = text
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  text = stripLeadingGreeting(text);
  return text || "Konsultasi rujukan NutriCoach AI";
}

export function formatTime(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    });
  } catch {
    return "";
  }
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const diffMs = Math.max(0, Date.now() - d.getTime());
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return "Baru saja";
    if (diffMins < 60) return `${diffMins}m lalu`;
    if (diffHours < 24) return `${diffHours}j lalu`;
    if (diffDays === 1) return "Kemarin";
    return `${diffDays}h lalu`;
  } catch {
    return "";
  }
}

export function getConsultationStatusMeta(
  c: Pick<Consultation, "status" | "handled_by">,
  portal: "user" | "ahli_gizi" = "user"
) {
  if (c.status === "completed") {
    return { label: "Selesai", bg: "#e8f5e9", color: "#1b6d24", isClosed: true };
  }
  if (c.status === "cancelled") {
    return { label: "Dibatalkan", bg: "#eeeeee", color: "#525b50", isClosed: true };
  }
  if (c.handled_by?.trim()) {
    const prefix = portal === "ahli_gizi" ? "Ditangani" : "Terhubung";
    return {
      label: `${prefix}: ${c.handled_by.trim()}`,
      bg: "#e3f2fd",
      color: portal === "ahli_gizi" ? "#1565c0" : "#1d4ed8",
      isClosed: false,
    };
  }
  return { label: "Menunggu", bg: "#fffbeb", color: "#b45309", isClosed: false };
}
