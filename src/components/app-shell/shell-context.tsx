"use client";

import { Book, LayoutDashboard, Settings } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Toaster, toast } from "sonner";
import { AppShell } from "@/components/app-shell/app-shell";
import type { AppRoute } from "@/components/app-shell/navigation";
import type { SidebarResearchItem } from "@/components/app-shell/sidebar";
import type { BreadcrumbItem } from "@/components/app-shell/topbar";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { api } from "@/trpc/client";

const CreateResearchModal = dynamic(
  () => import("@/components/dashboard/create-research-modal").then((m) => m.CreateResearchModal),
  { ssr: false },
);

const WORKSPACE_ROUTES: readonly AppRoute[] = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard, available: true },
  { name: "Library", href: "/library", icon: Book, available: true },
  { name: "Settings", href: "/settings", icon: Settings, available: true },
];

const RESEARCH_PATH_PATTERN = /^\/research\/([^/]+)(?:\/papers\/([^/]+))?/;

export type AgentContextTarget = {
  slug?: string;
  researchId?: string;
};

export type AppShellContextValue = {
  researches: readonly SidebarResearchItem[];
  totalResearchCount: number;
  researchesVersion: number;
  refreshResearches: () => Promise<void>;
  openCreateResearchModal: (options?: { defaultPrimaryFocus?: boolean }) => void;
  setBreadcrumbs: (items: readonly BreadcrumbItem[] | null) => void;
  setContextTarget: (target: AgentContextTarget | null) => void;
  copyAgentContext: (target?: AgentContextTarget) => Promise<void>;
  copyingContext: boolean;
};

const AppShellContext = createContext<AppShellContextValue | null>(null);

export function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext);
  if (!ctx) {
    throw new Error("useAppShell must be used inside ShellProvider");
  }
  return ctx;
}

function parseResearchRoute(pathname: string): { slug: string; paperId?: string } | null {
  const match = RESEARCH_PATH_PATTERN.exec(pathname);
  if (!match?.[1]) return null;
  return {
    slug: decodeURIComponent(match[1]),
    paperId: match[2] ? decodeURIComponent(match[2]) : undefined,
  };
}

function buildDefaultBreadcrumbs(
  pathname: string,
  researches: readonly SidebarResearchItem[],
): readonly BreadcrumbItem[] {
  if (pathname === "/dashboard") return [{ label: "Dashboard", href: "/dashboard" }];
  if (pathname === "/library" || pathname.startsWith("/library/")) {
    return [{ label: "Library", href: "/library" }];
  }
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return [{ label: "Settings", href: "/settings" }];
  }

  const parsed = parseResearchRoute(pathname);
  if (parsed) {
    const matched = researches.find((item) => item.slug === parsed.slug);
    const researchLabel = matched?.slug ?? parsed.slug;
    const base: BreadcrumbItem[] = [
      { label: "Researches", href: "/dashboard" },
      { label: researchLabel, href: `/research/${parsed.slug}` },
    ];
    if (parsed.paperId) {
      base.push({ label: "Paper" });
    }
    return base;
  }

  return [];
}

export type ShellProviderProps = {
  initialCollapsed: boolean;
  initialResearches: readonly SidebarResearchItem[];
  initialTotalResearchCount: number;
  children: ReactNode;
};

export function ShellProvider({
  initialCollapsed,
  initialResearches,
  initialTotalResearchCount,
  children,
}: ShellProviderProps) {
  const pathname = usePathname();
  const [researches, setResearches] = useState<readonly SidebarResearchItem[]>(initialResearches);
  const [totalResearchCount, setTotalResearchCount] = useState(initialTotalResearchCount);
  const [prevInitial, setPrevInitial] = useState({
    researches: initialResearches,
    total: initialTotalResearchCount,
  });
  if (
    prevInitial.researches !== initialResearches ||
    prevInitial.total !== initialTotalResearchCount
  ) {
    setPrevInitial({ researches: initialResearches, total: initialTotalResearchCount });
    setResearches(initialResearches);
    setTotalResearchCount(initialTotalResearchCount);
  }
  const [researchesVersion, setResearchesVersion] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaultFocus, setCreateDefaultFocus] = useState(false);
  const [customBreadcrumbs, setCustomBreadcrumbs] = useState<{
    pathname: string;
    items: readonly BreadcrumbItem[];
  } | null>(null);
  const [customContextTarget, setCustomContextTarget] = useState<{
    pathname: string;
    target: AgentContextTarget;
  } | null>(null);
  const [copyingContext, setCopyingContext] = useState(false);

  const refreshResearches = useCallback(async () => {
    try {
      const result = await api.research.list.query({ status: "active" });
      setResearches(
        result.items.map((item) => ({
          id: item.id,
          slug: item.slug,
          title: item.title,
          isPrimaryFocus: item.isPrimaryFocus,
          status: item.status,
        })),
      );
      setTotalResearchCount(result.statusCounts.all);
      setResearchesVersion((prev) => prev + 1);
    } catch {
      // Preserve last known sidebar state if background refresh fails
    }
  }, []);

  const setBreadcrumbs = useCallback(
    (items: readonly BreadcrumbItem[] | null) => {
      setCustomBreadcrumbs(items ? { pathname, items } : null);
    },
    [pathname],
  );

  const setContextTarget = useCallback(
    (target: AgentContextTarget | null) => {
      setCustomContextTarget(target ? { pathname, target } : null);
    },
    [pathname],
  );

  const openCreateResearchModal = useCallback((options?: { defaultPrimaryFocus?: boolean }) => {
    setCreateDefaultFocus(Boolean(options?.defaultPrimaryFocus));
    setCreateOpen(true);
  }, []);

  const routeInfo = useMemo(() => parseResearchRoute(pathname), [pathname]);

  const activeTopbarContextTarget = useMemo<AgentContextTarget | null>(() => {
    if (customContextTarget && customContextTarget.pathname === pathname) {
      return customContextTarget.target;
    }
    if (routeInfo) {
      return { slug: routeInfo.slug };
    }
    return null;
  }, [customContextTarget, pathname, routeInfo]);

  const copyAgentContext = useCallback(async (target?: AgentContextTarget) => {
    setCopyingContext(true);
    try {
      const bundle = await api.research.getContextBundle.query(
        target && (target.researchId || target.slug)
          ? {
              ...(target.researchId ? { researchId: target.researchId } : {}),
              ...(target.slug ? { slug: target.slug } : {}),
            }
          : undefined,
      );
      await navigator.clipboard.writeText(bundle.markdown);
      toast.success(
        `Copied agent context (~${bundle.estimatedTokens.toLocaleString()} tokens)`,
      );
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not copy agent context."));
    } finally {
      setCopyingContext(false);
    }
  }, []);

  const resolvedBreadcrumbs = useMemo(() => {
    if (customBreadcrumbs && customBreadcrumbs.pathname === pathname) {
      return customBreadcrumbs.items;
    }
    return buildDefaultBreadcrumbs(pathname, researches);
  }, [customBreadcrumbs, pathname, researches]);

  const value = useMemo<AppShellContextValue>(
    () => ({
      researches,
      totalResearchCount,
      researchesVersion,
      refreshResearches,
      openCreateResearchModal,
      setBreadcrumbs,
      setContextTarget,
      copyAgentContext,
      copyingContext,
    }),
    [
      researches,
      totalResearchCount,
      researchesVersion,
      refreshResearches,
      openCreateResearchModal,
      setBreadcrumbs,
      setContextTarget,
      copyAgentContext,
      copyingContext,
    ],
  );

  const handleTopbarCopy = useMemo(() => {
    if (!activeTopbarContextTarget) return undefined;
    return () => copyAgentContext(activeTopbarContextTarget);
  }, [activeTopbarContextTarget, copyAgentContext]);

  return (
    <AppShellContext.Provider value={value}>
      <AppShell
        initialCollapsed={initialCollapsed}
        sidebarProps={{
          routes: WORKSPACE_ROUTES,
          researches,
          totalResearchCount,
          onCreateResearch: () => openCreateResearchModal({ defaultPrimaryFocus: totalResearchCount === 0 }),
        }}
        topbarProps={{
          breadcrumbs: resolvedBreadcrumbs,
          onCopyAgentContext: handleTopbarCopy,
          copyingContext,
        }}
      >
        {children}
      </AppShell>

      {createOpen && (
        <CreateResearchModal
          open={createOpen}
          onOpenChange={setCreateOpen}
          defaultPrimaryFocus={createDefaultFocus}
          onCreated={async () => {
            await refreshResearches();
          }}
        />
      )}

      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: "var(--bg-surface)",
            color: "var(--text-primary)",
            border: "1px solid var(--border-hairline)",
            fontSize: "12px",
          },
        }}
      />
    </AppShellContext.Provider>
  );
}
