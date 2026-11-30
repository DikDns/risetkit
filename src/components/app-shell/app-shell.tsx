"use client";

import { Book, LayoutDashboard, LockKeyhole, Menu, PanelLeftClose, PanelLeftOpen, Settings, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { useState, type ReactNode } from "react";
import { Brand } from "@/components/brand-mark";
import { ThemeToggle, writePreference } from "@/components/preferences";
import { useIdleLock } from "@/components/idle-lock-provider";

const routes = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard, available: true },
  { name: "Library", href: "/library", icon: Book, available: false },
  { name: "Settings", href: "/settings", icon: Settings, available: false },
] as const;

const iconButton = "grid size-8 shrink-0 place-items-center rounded text-text-muted transition-colors hover:bg-accent-wash hover:text-text-primary";
const iconProps = { size: 15, strokeWidth: 1.75, "aria-hidden": true } as const;

function Sidebar({
  collapsed = false,
  onToggle,
  onNavigate,
}: {
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <>
      <div className={`flex items-center border-b border-border-hairline ${collapsed ? "flex-col gap-1 py-2" : "h-12 justify-between pr-2 pl-4"}`}>
        <Link href="/dashboard" aria-label="RisetKit dashboard" onClick={onNavigate} className="flex min-h-7 items-center rounded">
          <Brand compact={collapsed} />
        </Link>
        {onToggle && (
          <button type="button" onClick={onToggle} aria-label={toggleLabel} title={toggleLabel} aria-expanded={!collapsed} className={iconButton}>
            <ToggleIcon {...iconProps} />
          </button>
        )}
        {!onToggle && (
          <Dialog.Close aria-label="Close navigation" className={iconButton}>
            <X {...iconProps} />
          </Dialog.Close>
        )}
      </div>
      <nav aria-label="Main navigation" className="space-y-0.5 px-2.5 pt-4">
        {routes.map(({ name, href, icon: Icon, available }) => {
          const active = pathname === href;
          const label = collapsed ? <span className="sr-only">{name}</span> : name;
          const row = `flex h-[33px] items-center gap-2.5 rounded font-medium ${collapsed ? "justify-center" : "px-2.5"}`;
          return available ? (
            <Link key={href} href={href} onClick={onNavigate} title={collapsed ? name : undefined} aria-current={active ? "page" : undefined} className={`${row} text-text-muted transition-colors hover:bg-accent-wash hover:text-text-primary aria-[current=page]:bg-accent-wash aria-[current=page]:text-accent-primary`}>
              <Icon {...iconProps} />{label}
            </Link>
          ) : (
            <span key={href} role="link" aria-disabled="true" title={collapsed ? name : undefined} className={`${row} text-text-muted`}>
              <Icon {...iconProps} />{label}
            </span>
          );
        })}
      </nav>
      {!collapsed && (
        <section aria-labelledby={onToggle ? "desktop-researches" : "mobile-researches"} className="px-5 pt-5">
          <h2 id={onToggle ? "desktop-researches" : "mobile-researches"} className="eyebrow text-text-muted">Researches</h2>
          <p className="mt-2 text-xs text-text-muted">No projects yet</p>
        </section>
      )}
      <footer title={collapsed ? "Encrypted · Owner" : undefined} className={`mt-auto flex h-10 items-center gap-2 border-t border-border-hairline font-mono text-[11px] text-text-muted ${collapsed ? "justify-center" : "px-4"}`}>
        <LockKeyhole {...iconProps} size={12} className="text-status-done-text" />
        <span className={collapsed ? "sr-only" : undefined}>Encrypted · Owner</span>
      </footer>
    </>
  );
}

export function AppShell({ initialCollapsed, children }: { initialCollapsed: boolean; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const { lock, busy } = useIdleLock();
  const pathname = usePathname();
  const currentPage = routes.find(({ href }) => pathname === href);

  function toggleSidebar() {
    writePreference("risetkit_sidebar", collapsed ? "expanded" : "collapsed");
    setCollapsed(!collapsed);
  }

  return (
    <div className="min-h-dvh md:flex">
      <aside className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border-hairline bg-bg-surface transition-[width] md:flex ${collapsed ? "w-14" : "w-[240px]"}`}>
        <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-bg-surface px-3 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
              <Dialog.Trigger aria-label="Open navigation" className={`${iconButton} md:hidden`}>
                <Menu {...iconProps} />
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
                <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 flex w-[240px] flex-col border-r border-border-hairline bg-bg-surface data-[state=open]:animate-[sheet-in_150ms_ease]">
                  <Dialog.Title className="sr-only">Navigation</Dialog.Title>
                  <Sidebar onNavigate={() => setMenuOpen(false)} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            {currentPage && (
              <nav aria-label="Breadcrumb">
                <Link href={currentPage.href} aria-current="page" className="rounded font-medium transition-colors hover:text-accent-primary">
                  {currentPage.name}
                </Link>
              </nav>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <ThemeToggle />
            <button type="button" disabled={busy} onClick={() => lock()} className="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-bg-canvas px-2.5 py-1.5 font-medium transition-colors enabled:hover:bg-accent-wash disabled:opacity-50">
              <LockKeyhole {...iconProps} size={14} />
              {busy ? "Locking…" : "Lock"}
            </button>
          </div>
        </header>
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}
