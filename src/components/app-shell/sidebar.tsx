"use client";

import { ArrowRight, LockKeyhole, PanelLeftClose, PanelLeftOpen, Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  APP_ROUTES,
  ICON_BUTTON_CLASS,
  NAV_ICON_PROPS,
  type AppRoute,
} from "@/components/app-shell/navigation";
import { Brand } from "@/components/brand/brand-mark";
import { cn } from "@/components/ui/cn";
import { DrawerClose } from "@/components/ui/drawer";
import { StatusPill } from "@/components/ui/status-pill";

export type SidebarResearchItem = {
  id: string;
  slug: string;
  title: string;
  isPrimaryFocus?: boolean;
  status?: string;
};

export type SidebarProps = {
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
  routes?: readonly AppRoute[];
  researches?: readonly SidebarResearchItem[];
  totalResearchCount?: number;
  onCreateResearch?: () => void;
  createResearchHref?: string;
};

function sortResearches(items: readonly SidebarResearchItem[]): SidebarResearchItem[] {
  return [...items].sort((a, b) => Number(Boolean(b.isPrimaryFocus)) - Number(Boolean(a.isPrimaryFocus)));
}

function researchInitial(item: SidebarResearchItem): string {
  const source = item.title.trim() || item.slug.trim() || "R";
  return source.charAt(0).toUpperCase();
}

export function Sidebar({
  collapsed = false,
  onToggle,
  onNavigate,
  routes = APP_ROUTES,
  researches = [],
  totalResearchCount,
  onCreateResearch,
  createResearchHref,
}: SidebarProps) {
  const pathname = usePathname();
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const researchesHeadingId = onToggle ? "desktop-researches" : "mobile-researches";
  const sortedResearches = sortResearches(researches);
  const showAllLink =
    typeof totalResearchCount === "number" && totalResearchCount > sortedResearches.length;

  return (
    <>
      <div
        className={cn(
          "flex shrink-0 items-center border-b border-border-hairline",
          collapsed ? "flex-col gap-1 py-2" : "h-12 justify-between pr-2 pl-4",
        )}
      >
        <Link
          href="/dashboard"
          aria-label="RisetKit dashboard"
          onClick={onNavigate}
          className="flex min-h-7 items-center rounded"
        >
          <Brand compact={collapsed} />
        </Link>
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-expanded={!collapsed}
            className={ICON_BUTTON_CLASS}
          >
            <ToggleIcon {...NAV_ICON_PROPS} />
          </button>
        ) : (
          <DrawerClose aria-label="Close navigation" className={ICON_BUTTON_CLASS}>
            <X {...NAV_ICON_PROPS} />
          </DrawerClose>
        )}
      </div>

      <nav aria-label="Main navigation" className="space-y-0.5 px-2.5 pt-4">
        {routes.map(({ name, href, icon: Icon, available }) => {
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
          const label = collapsed ? <span className="sr-only">{name}</span> : name;
          const rowClass = cn(
            "flex h-[33px] items-center gap-2.5 rounded font-medium",
            collapsed ? "justify-center" : "px-2.5",
          );
          return available ? (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              title={collapsed ? name : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                rowClass,
                "text-text-muted transition-colors duration-150 hover:bg-accent-wash hover:text-text-primary aria-[current=page]:bg-accent-wash aria-[current=page]:text-accent-primary",
              )}
            >
              <Icon {...NAV_ICON_PROPS} />
              {label}
            </Link>
          ) : (
            <span
              key={href}
              role="link"
              aria-disabled="true"
              title={collapsed ? name : undefined}
              className={cn(rowClass, "text-text-muted")}
            >
              <Icon {...NAV_ICON_PROPS} />
              {label}
            </span>
          );
        })}
      </nav>

      {collapsed ? (
        sortedResearches.length > 0 && (
          <nav
            aria-label="Researches"
            className="mt-4 flex flex-col items-center gap-1.5 overflow-y-auto border-t border-border-hairline px-2 pt-3"
          >
            {sortedResearches.map((item) => {
              const href = `/research/${item.slug}`;
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={item.id}
                  href={href}
                  onClick={onNavigate}
                  title={item.isPrimaryFocus ? `${item.title} (Primary Focus)` : item.title}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "grid size-7 place-items-center rounded border font-mono text-[11px] font-medium transition-colors duration-150",
                    active || item.isPrimaryFocus
                      ? "border-accent-primary/40 bg-accent-wash text-accent-primary"
                      : "border-border-hairline bg-bg-canvas text-text-muted hover:bg-accent-wash hover:text-text-primary",
                  )}
                >
                  {researchInitial(item)}
                </Link>
              );
            })}
          </nav>
        )
      ) : (
        <section
          aria-labelledby={researchesHeadingId}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pt-5 pb-3"
        >
          <div className="flex items-center justify-between px-2.5">
            <h2 id={researchesHeadingId} className="eyebrow text-text-muted">
              Researches
            </h2>
            {onCreateResearch ? (
              <button
                type="button"
                onClick={onCreateResearch}
                aria-label="New research"
                title="New research"
                className="grid size-6 place-items-center rounded text-text-muted transition-colors duration-150 hover:bg-accent-wash hover:text-text-primary"
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : createResearchHref ? (
              <Link
                href={createResearchHref}
                onClick={onNavigate}
                aria-label="New research"
                title="New research"
                className="grid size-6 place-items-center rounded text-text-muted transition-colors duration-150 hover:bg-accent-wash hover:text-text-primary"
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          {sortedResearches.length === 0 ? (
            <p className="mt-2 px-2.5 text-xs text-text-muted">No projects yet</p>
          ) : (
            <ul className="mt-2 space-y-0.5">
              {sortedResearches.map((item) => {
                const href = `/research/${item.slug}`;
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={item.id}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-8 items-center justify-between gap-2 rounded px-2.5 py-1.5 text-[12px]/[1.35] font-medium text-text-muted transition-colors duration-150 hover:bg-accent-wash hover:text-text-primary aria-[current=page]:bg-accent-wash aria-[current=page]:text-accent-primary",
                      )}
                    >
                      <span className="truncate">{item.title}</span>
                      {item.isPrimaryFocus && (
                        <StatusPill variant="accent" className="shrink-0">
                          Focus
                        </StatusPill>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {showAllLink && (
            <Link
              href="/dashboard?status=all"
              onClick={onNavigate}
              className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 text-[12px] text-text-muted transition-colors duration-150 hover:text-accent-primary"
            >
              <span>All researches</span>
              <ArrowRight size={12} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          )}
        </section>
      )}

      <footer
        title={collapsed ? "Encrypted · Owner" : undefined}
        className={cn(
          "mt-auto flex h-10 shrink-0 items-center gap-2 border-t border-border-hairline font-mono text-[11px] text-text-muted",
          collapsed ? "justify-center" : "px-4",
        )}
      >
        <LockKeyhole {...NAV_ICON_PROPS} size={12} className="text-status-done-text" />
        <span className={collapsed ? "sr-only" : undefined}>Encrypted · Owner</span>
      </footer>
    </>
  );
}
