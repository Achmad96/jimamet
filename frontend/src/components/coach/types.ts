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
  status: "pending" | "completed" | "cancelled";
  handled_by?: string;
  created_at: string;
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

export function formatTime(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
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

export function getConsultationStatusMeta(c: Pick<Consultation, "status" | "handled_by">) {
  if (c.status === "completed") {
    return { label: "Selesai", color: "#1b6d24", isClosed: true };
  }
  if (c.status === "cancelled") {
    return { label: "Dibatalkan", color: "#525b50", isClosed: true };
  }
  if (c.handled_by) {
    return { label: `Terhubung: ${c.handled_by}`, color: "#1d4ed8", isClosed: false };
  }
  return { label: "Menunggu", color: "#b45309", isClosed: false };
}
