"use client";

import { ChevronRight, Copy, LockKeyhole, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import { findRouteByPath, ICON_BUTTON_CLASS, NAV_ICON_PROPS } from "@/components/app-shell/navigation";
import { Sidebar, type SidebarProps } from "@/components/app-shell/sidebar";
import { ThemeToggle } from "@/components/preferences";
import { useIdleLock } from "@/components/session/idle-lock-provider";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";

export type BreadcrumbItem = {
  label: string;
  href?: string;
};

export type AppTopbarProps = {
  breadcrumbs?: readonly BreadcrumbItem[];
  contextAction?: ReactNode;
  onCopyAgentContext?: () => void | Promise<void>;
  copyingContext?: boolean;
  sidebarProps?: Omit<SidebarProps, "collapsed" | "onToggle" | "onNavigate">;
};

function MobileNavSheet({
  sidebarProps,
}: {
  sidebarProps?: Omit<SidebarProps, "collapsed" | "onToggle" | "onNavigate">;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger aria-label="Open navigation" className={`${ICON_BUTTON_CLASS} md:hidden`}>
        <Menu {...NAV_ICON_PROPS} />
      </DrawerTrigger>
      <DrawerContent side="left" showCloseButton={false} aria-describedby={undefined}>
        <DrawerTitle className="sr-only">Navigation</DrawerTitle>
        <Sidebar {...sidebarProps} onNavigate={() => setOpen(false)} />
      </DrawerContent>
    </Drawer>
  );
}

export function AppTopbar({
  breadcrumbs,
  contextAction,
  onCopyAgentContext,
  copyingContext = false,
  sidebarProps,
}: AppTopbarProps = {}) {
  const { lock, busy } = useIdleLock();
  const currentPage = findRouteByPath(usePathname());

  const resolvedBreadcrumbs: readonly BreadcrumbItem[] =
    breadcrumbs && breadcrumbs.length > 0
      ? breadcrumbs
      : currentPage
        ? [{ label: currentPage.name, href: currentPage.href }]
        : [];

  return (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-bg-surface px-3 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileNavSheet sidebarProps={sidebarProps} />
        {resolvedBreadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="min-w-0">
            <ol className="flex min-w-0 items-center gap-1 text-[13px]">
              {resolvedBreadcrumbs.map((crumb, index) => {
                const isLast = index === resolvedBreadcrumbs.length - 1;
                return (
                  <Fragment key={`${crumb.label}-${index}`}>
                    {index > 0 && (
                      <li aria-hidden="true" className="shrink-0 text-text-muted">
                        <ChevronRight size={13} strokeWidth={1.75} />
                      </li>
                    )}
                    <li className="min-w-0 truncate">
                      {crumb.href && !isLast ? (
                        <Link
                          href={crumb.href}
                          className="rounded text-text-muted transition-colors duration-150 hover:text-accent-primary"
                        >
                          {crumb.label}
                        </Link>
                      ) : crumb.href && isLast ? (
                        <Link
                          href={crumb.href}
                          aria-current="page"
                          className="rounded font-medium text-text-primary transition-colors duration-150 hover:text-accent-primary"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span
                          aria-current={isLast ? "page" : undefined}
                          className={isLast ? "font-medium text-text-primary" : "text-text-muted"}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </li>
                  </Fragment>
                );
              })}
            </ol>
          </nav>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {contextAction ??
          (onCopyAgentContext ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={copyingContext}
              onClick={() => void onCopyAgentContext()}
            >
              <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">
                {copyingContext ? "Copying…" : "Copy Agent Context"}
              </span>
              <span className="sr-only sm:hidden">Copy Agent Context</span>
            </Button>
          ) : null)}
        <ThemeToggle />
        <button
          type="button"
          disabled={busy}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => lock()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-bg-canvas px-2.5 py-1.5 font-medium transition-colors duration-150 enabled:hover:bg-accent-wash disabled:opacity-50"
        >
          <LockKeyhole {...NAV_ICON_PROPS} size={14} />
          <span>{busy ? "Locking…" : "Lock"}</span>
        </button>
      </div>
    </header>
  );
}
