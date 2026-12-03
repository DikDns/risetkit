import { headers } from "next/headers";
import { DashboardClient, type StatusFilter } from "@/components/dashboard/dashboard-client";
import { appRouter } from "@/server/api/root";
import { requireWebSession } from "@/server/auth";
import { db } from "@/server/db";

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
  // Next.js can render the page in parallel with its layout.
  const session = await requireWebSession();
  const [resolvedParams, requestHeaders] = await Promise.all([searchParams, headers()]);
  const initialStatusFilter = resolveStatusParam(resolvedParams.status);

  const caller = appRouter.createCaller({
    db,
    headers: requestHeaders,
    responseHeaders: new Headers(),
    auth: { type: "web_session", ...session },
    sessionToken: null,
  });

  const [listResult, overview] = await Promise.all([
    caller.research.list({ status: "all" }),
    caller.security.getOverview(),
  ]);

  return (
    <DashboardClient
      initialResearches={listResult.items}
      initialStatusCounts={listResult.statusCounts}
      initialOverview={{
        onboardingDismissed: overview.onboardingDismissed,
        researchCount: overview.researchCount,
        zoteroConnected: overview.zoteroConnected,
        activeTokenCount: overview.activeTokenCount,
        anyTokenUsed: overview.anyTokenUsed,
      }}
      initialStatusFilter={initialStatusFilter}
    />
  );
}
