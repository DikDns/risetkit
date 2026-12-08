"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ProjectIndexDrawer, RailNav, type SidebarProps } from "@/components/app-shell/sidebar";
import { AppTopbar, type AppTopbarProps } from "@/components/app-shell/topbar";

export type AppShellProps = {
  initialCollapsed: boolean;
  children: ReactNode;
  sidebarProps?: Omit<SidebarProps, "collapsed" | "onToggle" | "onNavigate">;
  topbarProps?: Omit<AppTopbarProps, "sidebarProps">;
};

export function AppShell({ children, sidebarProps, topbarProps }: AppShellProps) {
  const [indexOpen, setIndexOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIndexOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-dvh bg-bg-workplane md:flex">
      <aside className="sticky top-0 hidden h-dvh w-[52px] shrink-0 flex-col border-r border-border-rule bg-bg-frame md:flex">
        <RailNav
          {...sidebarProps}
          indexOpen={indexOpen}
          onToggleIndex={() => setIndexOpen((prev) => !prev)}
        />
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <AppTopbar
          {...topbarProps}
          sidebarProps={sidebarProps}
          onOpenProjectIndex={() => setIndexOpen(true)}
        />
        <main className="flex min-w-0 flex-1 flex-col bg-bg-workplane">{children}</main>
      </div>
      <ProjectIndexDrawer
        open={indexOpen}
        onOpenChange={setIndexOpen}
        researches={sidebarProps?.researches ?? []}
        totalResearchCount={sidebarProps?.totalResearchCount}
        onCreateResearch={sidebarProps?.onCreateResearch}
      />
    </div>
  );
}
