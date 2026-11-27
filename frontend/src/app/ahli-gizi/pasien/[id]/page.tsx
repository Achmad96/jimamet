import { getServerPatientDetails, getServerChat } from "@/lib/server-api";
import {
  PatientDetailClient,
  PatientProfile,
  FoodRecord,
  ChatMsg,
} from "@/components/nutritionist/PatientDetailClient";

export default async function ConsultationChatPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: consultationId } = await params;

  const [detailsRes, chatRes] = await Promise.all([
    getServerPatientDetails(consultationId),
    getServerChat(consultationId),
  ]);

  const details = detailsRes.data;
  const initialProfile = (details?.profile as PatientProfile | null) || null;
  const initialFoodHistory = (details?.food_history as FoodRecord[]) || [];
  const rawStatus = details?.consultation?.status || "pending";
  const initialHandledBy = details?.consultation?.handled_by || "";
  const initialStatus =
    rawStatus === "pending" && initialHandledBy.trim() ? "active" : rawStatus;
  const initialCatatan = details?.consultation?.nutritionist_notes || "";
  const initialCoachMessage = details?.consultation?.coach_message || "";
  const initialChat = (chatRes.data as ChatMsg[]) || [];

  return (
    <PatientDetailClient
      consultationId={consultationId}
      initialProfile={initialProfile}
      initialFoodHistory={initialFoodHistory}
      initialStatus={initialStatus}
      initialHandledBy={initialHandledBy}
      initialCoachMessage={initialCoachMessage}
      initialCatatan={initialCatatan}
      initialChat={initialChat}
    />
  );
}
