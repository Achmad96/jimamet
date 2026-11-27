import { getServerConsultations } from "@/lib/server-api";
import { ConsultationListView, ConsultationItem, ConsultationFilter } from "@/components/nutritionist/ConsultationListView";

const VALID_FILTERS: ConsultationFilter[] = ["semua", "pending", "active", "completed", "cancelled"];

export default async function KonsultasiPage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string }>;
}) {
  const [res, resolvedParams] = await Promise.all([
    getServerConsultations(),
    searchParams ?? Promise.resolve({} as { status?: string }),
  ]);
  const initialConsultations: ConsultationItem[] = res.ok && Array.isArray(res.data) ? res.data : [];
  const rawFilter = resolvedParams?.status as ConsultationFilter | undefined;
  const initialFilter: ConsultationFilter = rawFilter && VALID_FILTERS.includes(rawFilter) ? rawFilter : "semua";

  return <ConsultationListView initialConsultations={initialConsultations} initialFilter={initialFilter} />;
}
