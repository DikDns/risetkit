import { Book, LayoutDashboard, Settings, type LucideIcon } from "lucide-react";

export type AppRoute = {
  name: string;
  href: string;
  icon: LucideIcon;
  available: boolean;
};

export const APP_ROUTES: readonly AppRoute[] = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard, available: true },
  { name: "Library", href: "/library", icon: Book, available: true },
  { name: "Settings", href: "/settings", icon: Settings, available: true },
];

export const ICON_BUTTON_CLASS =
  "grid size-8 shrink-0 place-items-center rounded border border-transparent text-text-muted transition-colors duration-120 hover:bg-bg-frame-hover hover:text-text-primary";

export const NAV_ICON_PROPS = {
  size: 16,
  strokeWidth: 1.65,
  "aria-hidden": true,
} as const;

export function findRouteByPath(pathname: string): AppRoute | undefined {
  return APP_ROUTES.find((route) => route.href === pathname);
}
