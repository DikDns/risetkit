import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { IdleLockProvider } from "@/components/session/idle-lock-provider";
import { AppShell } from "@/components/app-shell/app-shell";
import { requireWebSession } from "@/server/auth";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { lastActivity, idleTimeoutMinutes } = await requireWebSession();
  const collapsed = (await cookies()).get("risetkit_sidebar")?.value === "collapsed";

  return (
    <IdleLockProvider lastActivity={lastActivity} idleTimeoutMinutes={idleTimeoutMinutes}>
      <AppShell initialCollapsed={collapsed}>{children}</AppShell>
    </IdleLockProvider>
  );
}
