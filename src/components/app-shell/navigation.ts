import { Book, LayoutDashboard, Settings, type LucideIcon } from "lucide-react";

export type AppRoute = {
  name: string;
  href: string;
  icon: LucideIcon;
  available: boolean;
};

export const APP_ROUTES: readonly AppRoute[] = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard, available: true },
  { name: "Library", href: "/library", icon: Book, available: false },
  { name: "Settings", href: "/settings", icon: Settings, available: false },
];

export const ICON_BUTTON_CLASS =
  "grid size-8 shrink-0 place-items-center rounded text-text-muted transition-colors hover:bg-accent-wash hover:text-text-primary";

export const NAV_ICON_PROPS = {
  size: 15,
  strokeWidth: 1.75,
  "aria-hidden": true,
} as const;

export function findRouteByPath(pathname: string): AppRoute | undefined {
  return APP_ROUTES.find((route) => route.href === pathname);
}
