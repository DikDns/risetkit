import type { ReactNode } from "react";
import { ShellProvider } from "@/components/app-shell/shell-context";
import { IdleLockProvider } from "@/components/session/idle-lock-provider";
import { loadWorkspaceShell } from "@/server/loaders/workspace";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { session, initialResearches, initialTotalResearchCount } = await loadWorkspaceShell();

  return (
    <IdleLockProvider
      lastActivity={session.lastActivity}
      idleTimeoutMinutes={session.idleTimeoutMinutes}
    >
      <ShellProvider
        initialCollapsed={false}
        initialResearches={initialResearches}
        initialTotalResearchCount={initialTotalResearchCount}
      >
        {children}
      </ShellProvider>
    </IdleLockProvider>
  );
}
