import { DashboardClient, type StatusFilter } from "@/components/dashboard/dashboard-client";
import { loadDashboardPageData } from "@/server/loaders/workspace";

function resolveStatusParam(raw: string | string[] | undefined): StatusFilter {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (
    value === "active" ||
    value === "deferred" ||
    value === "completed" ||
    value === "archived" ||
    value === "all"
  ) {
    return value;
  }
  return "active";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedParams, { items, statusCounts, overview }] = await Promise.all([
    searchParams,
    loadDashboardPageData(),
  ]);
  const initialStatusFilter = resolveStatusParam(resolvedParams.status);

  return (
    <DashboardClient
      initialResearches={items}
      initialStatusCounts={statusCounts}
      initialOverview={overview}
      initialStatusFilter={initialStatusFilter}
    />
  );
}
