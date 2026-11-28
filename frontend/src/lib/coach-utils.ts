export interface CoachSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface RagSource {
  doc_key: string;
  doc_type: "food_nutrition" | "clinical_guideline";
  title: string;
  source: string;
  score: number;
  retrieval_mode?: string;
}

export type MessageStatus = "pending" | "sent" | "delivered" | "read" | "failed";

const STATUS_RANK: Record<MessageStatus, number> = {
  failed: 0,
  pending: 1,
  sent: 2,
  delivered: 3,
  read: 4,
};

export function mergeMessageStatus(
  current?: MessageStatus,
  incoming?: MessageStatus
): MessageStatus {
  if (!incoming) return current || "sent";
  if (!current) return incoming;
  return STATUS_RANK[incoming] >= STATUS_RANK[current] ? incoming : current;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  sender: "user" | "ai";
  message: string;
  needs_consultation: boolean;
  sent_at: string;
  status?: MessageStatus;
  rag_sources?: RagSource[];
}

export interface Consultation {
  id: string;
  user_id: string;
  coach_message: string;
  nutritionist_notes?: string;
  status: "pending" | "active" | "completed" | "cancelled";
  handled_by?: string;
  created_at: string;
}

export function getEffectiveConsultationStatus(
  c: Pick<Consultation, "status" | "handled_by">
): "pending" | "active" | "completed" | "cancelled" {
  if (c.status === "pending" && c.handled_by?.trim()) {
    return "active";
  }
  return c.status || "pending";
}

export interface ConsultationChat {
  id: string;
  consultation_id: string;
  sender: "user" | "nutritionist";
  message: string;
  sent_at: string;
  edited_at?: string | null;
  status?: MessageStatus;
}

export const EDIT_WINDOW_MS = 15 * 60 * 1000;

export function canEditMessage(sentAt: string, nowMs: number = Date.now()): boolean {
  if (!sentAt) return false;
  const sentMs = new Date(sentAt).getTime();
  if (Number.isNaN(sentMs)) return false;
  return nowMs - sentMs < EDIT_WINDOW_MS;
}

export type ViewMode = "coach" | "consultation";

export function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function formatRelativeTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.round(diffMs / 60000);
    const diffHours = Math.round(diffMins / 60);
    const diffDays = Math.round(diffHours / 24);

    if (diffMins < 60) return `${diffMins || 1}m lalu`;
    if (diffHours < 24) return `${diffHours}j lalu`;
    if (diffDays === 1) return "Kemarin";
    return `${diffDays}h lalu`;
  } catch {
    return "";
  }
}

export const quickReplies = [
  "Evaluasi rasio makronutrisi hari ini",
  "Rekomendasi menu makan malam tinggi protein",
  "Strategi defisit kalori berkelanjutan",
  "Saya memiliki keluhan pencernaan / klinis",
];

export const statusLabels: Record<string, { label: string; color: string }> = {
  pending: { label: "Menunggu", color: "#d9822b" },
  active: { label: "Ditangani", color: "#2b6f77" },
  completed: { label: "Selesai", color: "#143625" },
  cancelled: { label: "Dibatalkan", color: "#6f7771" },
};

export function generateTempId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}
