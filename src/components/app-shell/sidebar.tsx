"use client";

import { FolderKanban, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import {
  APP_ROUTES,
  ICON_BUTTON_CLASS,
  NAV_ICON_PROPS,
  type AppRoute,
} from "@/components/app-shell/navigation";
import { Brand, BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";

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
  return [...items].sort(
    (a, b) => Number(Boolean(b.isPrimaryFocus)) - Number(Boolean(a.isPrimaryFocus)),
  );
}

function researchInitial(item: SidebarResearchItem): string {
  const source = item.title.trim() || item.slug.trim() || "R";
  return source.charAt(0).toUpperCase();
}

export function RailNav({
  routes = APP_ROUTES,
  researches = [],
  indexOpen = false,
  onToggleIndex,
  onCreateResearch,
}: SidebarProps & { indexOpen?: boolean; onToggleIndex: () => void }) {
  const pathname = usePathname();
  const sortedResearches = sortResearches(researches);
  const topRoutes = routes.filter((route) => route.href !== "/settings");
  const settingsRoute = routes.find((route) => route.href === "/settings");
  const onResearchRoute = pathname.startsWith("/research/");

  return (
    <div className="flex h-full flex-col items-center">
      <div className="flex h-11 w-full shrink-0 items-center justify-center border-b border-border-rule">
        <Link
          href="/dashboard"
          aria-label="RisetKit dashboard"
          title="RisetKit"
          className="grid size-8 place-items-center rounded transition-colors hover:bg-bg-frame-hover"
        >
          <BrandMark size={20} />
        </Link>
      </div>

      <nav aria-label="Main navigation" className="flex w-full flex-col items-center gap-1 pt-2.5">
        {topRoutes.map(({ name, href, icon: Icon }) => {
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              title={name}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative grid size-9 place-items-center rounded border border-transparent text-text-muted transition-colors duration-120 hover:bg-bg-frame-hover hover:text-text-primary",
                active &&
                  "border-border-rule bg-bg-workplane text-accent-primary before:absolute before:inset-y-1.5 before:-left-[7px] before:w-[2.5px] before:rounded-r before:bg-accent-primary",
              )}
            >
              <Icon {...NAV_ICON_PROPS} />
              <span className="sr-only">{name}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onToggleIndex}
          aria-label="Open project index"
          aria-expanded={indexOpen}
          title="Project index (Ctrl+K)"
          className={cn(
            "relative grid size-9 place-items-center rounded border border-transparent text-text-muted transition-colors duration-120 hover:bg-bg-frame-hover hover:text-text-primary",
            (indexOpen || onResearchRoute) &&
              "border-border-rule bg-bg-workplane text-accent-primary before:absolute before:inset-y-1.5 before:-left-[7px] before:w-[2.5px] before:rounded-r before:bg-accent-primary",
          )}
        >
          <FolderKanban {...NAV_ICON_PROPS} />
        </button>
      </nav>

      <div className="my-2.5 h-px w-6 bg-border-rule" aria-hidden="true" />

      <div
        aria-label="Active researches"
        className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5"
      >
        {sortedResearches.slice(0, 6).map((item) => {
          const href = `/research/${item.slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={item.id}
              href={href}
              title={item.isPrimaryFocus ? `${item.title} (Primary focus)` : item.title}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative grid size-8 shrink-0 place-items-center rounded border text-[12px] font-semibold transition-colors duration-120",
                active
                  ? "border-accent-border bg-accent-wash text-accent-primary"
                  : "border-transparent bg-bg-workplane-subtle text-text-muted hover:border-border-rule hover:text-text-primary",
              )}
            >
              <span aria-hidden="true">{researchInitial(item)}</span>
              {item.isPrimaryFocus && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-accent-primary"
                />
              )}
              <span className="sr-only">{item.title}</span>
            </Link>
          );
        })}

        {onCreateResearch && (
          <button
            type="button"
            onClick={onCreateResearch}
            aria-label="New research"
            title="New research"
            className="grid size-8 shrink-0 place-items-center rounded border border-dashed border-border-rule-strong text-text-muted transition-colors hover:border-accent-primary hover:text-accent-primary"
          >
            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      {settingsRoute && (
        <div className="mt-auto flex w-full flex-col items-center border-t border-border-rule py-2.5">
          {(() => {
            const Icon = settingsRoute.icon;
            const active =
              pathname === settingsRoute.href ||
              pathname.startsWith(`${settingsRoute.href}/`);
            return (
              <Link
                href={settingsRoute.href}
                title={settingsRoute.name}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative grid size-9 place-items-center rounded border border-transparent text-text-muted transition-colors duration-120 hover:bg-bg-frame-hover hover:text-text-primary",
                  active &&
                    "border-border-rule bg-bg-workplane text-accent-primary before:absolute before:inset-y-1.5 before:-left-[7px] before:w-[2.5px] before:rounded-r before:bg-accent-primary",
                )}
              >
                <Icon {...NAV_ICON_PROPS} />
                <span className="sr-only">{settingsRoute.name}</span>
              </Link>
            );
          })()}
        </div>
      )}
    </div>
  );
}

export function ProjectIndexDrawer({
  open,
  onOpenChange,
  researches,
  totalResearchCount,
  onCreateResearch,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  researches: readonly SidebarResearchItem[];
  totalResearchCount?: number;
  onCreateResearch?: () => void;
}) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const sorted = useMemo(() => sortResearches(researches), [researches]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q),
    );
  }, [query, sorted]);

  const showAllLink =
    typeof totalResearchCount === "number" && totalResearchCount > sorted.length;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent side="left" showCloseButton={false} className="md:left-[52px]">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-border-rule bg-bg-frame px-4">
          <DrawerTitle className="text-[13.5px] font-semibold">Project index</DrawerTitle>
          <DrawerClose aria-label="Close project index" className={ICON_BUTTON_CLASS}>
            <X size={15} strokeWidth={1.75} aria-hidden="true" />
          </DrawerClose>
        </div>

        <div className="border-b border-border-rule bg-bg-workplane-subtle px-3 py-2.5">
          <div className="relative">
            <Search
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter active projects"
              aria-label="Filter active projects"
              className="pl-8"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-text-muted">
              {sorted.length === 0
                ? "No active research projects yet."
                : "No projects match that filter."}
            </p>
          ) : (
            <ul>
              {filtered.map((item) => {
                const href = `/research/${item.slug}`;
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <li key={item.id} className="border-b border-border-rule">
                    <Link
                      href={href}
                      onClick={() => onOpenChange(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex flex-col gap-0.5 px-4 py-2.5 transition-colors hover:bg-bg-workplane-subtle",
                        active && "bg-accent-wash",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-text-primary">
                          {item.title}
                        </span>
                        {item.isPrimaryFocus && (
                          <span className="shrink-0 rounded-[3px] border border-accent-border bg-accent-wash px-1.5 py-0.5 text-[11px] font-medium text-accent-primary">
                            Primary
                          </span>
                        )}
                      </div>
                      <span className="truncate font-mono text-[11.5px] text-text-muted">
                        {item.slug}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {showAllLink && (
            <div className="px-4 py-3">
              <Link
                href="/dashboard?status=all"
                onClick={() => onOpenChange(false)}
                className="text-[12.5px] font-medium text-accent-primary hover:underline"
              >
                View all {totalResearchCount} projects
              </Link>
            </div>
          )}
        </div>

        {onCreateResearch && (
          <div className="border-t border-border-rule bg-bg-frame p-3">
            <Button
              variant="primary"
              size="sm"
              className="w-full"
              onClick={() => {
                onOpenChange(false);
                onCreateResearch();
              }}
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              New Research
            </Button>
          </div>
        )}
      </DrawerContent>
    </Drawer>
  );
}

/** Mobile sheet navigation (used under 768px) */
export function Sidebar({
  onNavigate,
  routes = APP_ROUTES,
  researches = [],
  totalResearchCount,
  onCreateResearch,
}: SidebarProps) {
  const pathname = usePathname();
  const sortedResearches = sortResearches(researches);
  const showAllLink =
    typeof totalResearchCount === "number" && totalResearchCount > sortedResearches.length;

  return (
    <div className="flex h-full flex-col bg-bg-workplane">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-rule bg-bg-frame px-4">
        <Link
          href="/dashboard"
          aria-label="RisetKit dashboard"
          onClick={onNavigate}
          className="flex items-center"
        >
          <Brand />
        </Link>
        <DrawerClose aria-label="Close navigation" className={ICON_BUTTON_CLASS}>
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </DrawerClose>
      </div>

      <nav aria-label="Main navigation" className="space-y-0.5 border-b border-border-rule p-2.5">
        {routes.map(({ name, href, icon: Icon }) => {
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-2.5 rounded px-2.5 text-[13.5px] font-medium text-text-muted transition-colors hover:bg-bg-frame hover:text-text-primary",
                active && "bg-accent-wash text-accent-primary",
              )}
            >
              <Icon {...NAV_ICON_PROPS} />
              <span>{name}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[12px] font-medium text-text-muted">Active researches</span>
          {onCreateResearch && (
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                onCreateResearch();
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-accent-primary hover:bg-accent-wash"
            >
              <Plus size={12} strokeWidth={1.75} aria-hidden="true" />
              New
            </button>
          )}
        </div>

        {sortedResearches.length === 0 ? (
          <p className="px-1 py-2 text-[12.5px] text-text-muted">No active projects yet.</p>
        ) : (
          <ul className="space-y-0.5">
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
                      "flex items-center justify-between gap-2 rounded px-2.5 py-2 text-[13px] text-text-primary transition-colors hover:bg-bg-frame",
                      active && "bg-accent-wash font-medium text-accent-primary",
                    )}
                  >
                    <span className="truncate">{item.title}</span>
                    {item.isPrimaryFocus && (
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full bg-accent-primary"
                      />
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
            className="mt-3 px-2.5 text-[12.5px] font-medium text-accent-primary hover:underline"
          >
            All researches ({totalResearchCount})
          </Link>
        )}
      </div>
    </div>
  );
}
