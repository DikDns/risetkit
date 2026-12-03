import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { ShellProvider } from "@/components/app-shell/shell-context";
import { IdleLockProvider } from "@/components/session/idle-lock-provider";
import { appRouter } from "@/server/api/root";
import { requireWebSession } from "@/server/auth";
import { db } from "@/server/db";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const session = await requireWebSession();
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  const collapsed = cookieStore.get("risetkit_sidebar")?.value === "collapsed";

  const caller = appRouter.createCaller({
    db,
    headers: requestHeaders,
    responseHeaders: new Headers(),
    auth: { type: "web_session", ...session },
    sessionToken: null,
  });

  const { items, statusCounts } = await caller.research.list({ status: "active" });
  const initialResearches = items.map((item) => ({
    id: item.id,
    slug: item.slug,
    title: item.title,
    isPrimaryFocus: item.isPrimaryFocus,
    status: item.status,
  }));

  return (
    <IdleLockProvider
      lastActivity={session.lastActivity}
      idleTimeoutMinutes={session.idleTimeoutMinutes}
    >
      <ShellProvider
        initialCollapsed={collapsed}
        initialResearches={initialResearches}
        initialTotalResearchCount={statusCounts.all}
      >
        {children}
      </ShellProvider>
    </IdleLockProvider>
  );
}
