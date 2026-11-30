"use client";

import { useState, type ReactNode } from "react";
import { Sidebar, type SidebarProps } from "@/components/app-shell/sidebar";
import { AppTopbar, type AppTopbarProps } from "@/components/app-shell/topbar";
import { writePreference } from "@/components/preferences";

export type AppShellProps = {
  initialCollapsed: boolean;
  children: ReactNode;
  sidebarProps?: Omit<SidebarProps, "collapsed" | "onToggle" | "onNavigate">;
  topbarProps?: Omit<AppTopbarProps, "sidebarProps">;
};

export function AppShell({ initialCollapsed, children, sidebarProps, topbarProps }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  function toggleSidebar() {
    writePreference("risetkit_sidebar", collapsed ? "expanded" : "collapsed");
    setCollapsed(!collapsed);
  }

  return (
    <div className="min-h-dvh md:flex">
      <aside className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border-hairline bg-bg-surface transition-[width] md:flex ${collapsed ? "w-14" : "w-[240px]"}`}>
        <Sidebar {...sidebarProps} collapsed={collapsed} onToggle={toggleSidebar} />
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <AppTopbar {...topbarProps} sidebarProps={sidebarProps} />
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}
