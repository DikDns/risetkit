"use client";

import { LockKeyhole, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { APP_ROUTES, ICON_BUTTON_CLASS, NAV_ICON_PROPS } from "@/components/app-shell/navigation";
import { Brand } from "@/components/brand/brand-mark";

type SidebarProps = {
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
};

export function Sidebar({ collapsed = false, onToggle, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const researchesHeadingId = onToggle ? "desktop-researches" : "mobile-researches";

  return (
    <>
      <div className={`flex items-center border-b border-border-hairline ${collapsed ? "flex-col gap-1 py-2" : "h-12 justify-between pr-2 pl-4"}`}>
        <Link href="/dashboard" aria-label="RisetKit dashboard" onClick={onNavigate} className="flex min-h-7 items-center rounded">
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
          <Dialog.Close aria-label="Close navigation" className={ICON_BUTTON_CLASS}>
            <X {...NAV_ICON_PROPS} />
          </Dialog.Close>
        )}
      </div>
      <nav aria-label="Main navigation" className="space-y-0.5 px-2.5 pt-4">
        {APP_ROUTES.map(({ name, href, icon: Icon, available }) => {
          const active = pathname === href;
          const label = collapsed ? <span className="sr-only">{name}</span> : name;
          const rowClass = `flex h-[33px] items-center gap-2.5 rounded font-medium ${collapsed ? "justify-center" : "px-2.5"}`;
          return available ? (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              title={collapsed ? name : undefined}
              aria-current={active ? "page" : undefined}
              className={`${rowClass} text-text-muted transition-colors hover:bg-accent-wash hover:text-text-primary aria-[current=page]:bg-accent-wash aria-[current=page]:text-accent-primary`}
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
              className={`${rowClass} text-text-muted`}
            >
              <Icon {...NAV_ICON_PROPS} />
              {label}
            </span>
          );
        })}
      </nav>
      {!collapsed && (
        <section aria-labelledby={researchesHeadingId} className="px-5 pt-5">
          <h2 id={researchesHeadingId} className="eyebrow text-text-muted">Researches</h2>
          <p className="mt-2 text-xs text-text-muted">No projects yet</p>
        </section>
      )}
      <footer
        title={collapsed ? "Encrypted · Owner" : undefined}
        className={`mt-auto flex h-10 items-center gap-2 border-t border-border-hairline font-mono text-[11px] text-text-muted ${collapsed ? "justify-center" : "px-4"}`}
      >
        <LockKeyhole {...NAV_ICON_PROPS} size={12} className="text-status-done-text" />
        <span className={collapsed ? "sr-only" : undefined}>Encrypted · Owner</span>
      </footer>
    </>
  );
}
