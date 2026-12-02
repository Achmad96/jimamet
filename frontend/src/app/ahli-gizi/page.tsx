import { getServerMe, getServerConsultations } from "@/lib/server-api";
import { formatDateHeader } from "@/lib/dashboard-utils";
import { NutritionistDashboardHeader } from "@/components/nutritionist/NutritionistDashboardHeader";
import { NutritionistSupervisionModules } from "@/components/nutritionist/NutritionistSupervisionModules";

export const metadata = {
  title: "Portal Ahli Gizi | Jimamet",
  description: "Supervisi klinis dietetika dan intervensi rujukan pasien."
};

export default async function AhliGiziDashboard() {
  const [{ data: user }, consultRes] = await Promise.all([
    getServerMe("ahli_gizi"),
    getServerConsultations("ahli_gizi"),
  ]);
  const today = formatDateHeader();
  const consultations = consultRes.ok && Array.isArray(consultRes.data) ? consultRes.data : [];

  const stats = {
    total: consultations.length,
    pending: consultations.filter((c) => c.status === "pending" && !c.handled_by).length,
    active: consultations.filter((c) => c.status === "active" || (c.status === "pending" && Boolean(c.handled_by))).length,
    completed: consultations.filter((c) => c.status === "completed").length,
    cancelled: consultations.filter((c) => c.status === "cancelled").length
  };

  let firstName = "Ahli Gizi";
  if (user?.full_name) {
    const parts = user.full_name.split(" ");
    firstName = parts.length > 1 && parts[0].toLowerCase().includes("dr") ? `${parts[0]} ${parts[1]}` : parts[0];
  }

  return (
    <div>
      <NutritionistDashboardHeader firstName={firstName} today={today} />
      <NutritionistSupervisionModules stats={stats} />
    </div>
  );
}
