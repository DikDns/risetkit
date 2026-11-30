"use client";

import { LockKeyhole, Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { findRouteByPath, ICON_BUTTON_CLASS, NAV_ICON_PROPS } from "@/components/app-shell/navigation";
import { Sidebar } from "@/components/app-shell/sidebar";
import { ThemeToggle } from "@/components/preferences";
import { useIdleLock } from "@/components/session/idle-lock-provider";

function MobileNavSheet() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger aria-label="Open navigation" className={`${ICON_BUTTON_CLASS} md:hidden`}>
        <Menu {...NAV_ICON_PROPS} />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-[240px] flex-col border-r border-border-hairline bg-bg-surface data-[state=open]:animate-[sheet-in_150ms_ease]"
        >
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>
          <Sidebar onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AppTopbar() {
  const { lock, busy } = useIdleLock();
  const currentPage = findRouteByPath(usePathname());

  return (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-bg-surface px-3 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileNavSheet />
        {currentPage && (
          <nav aria-label="Breadcrumb">
            <Link
              href={currentPage.href}
              aria-current="page"
              className="rounded font-medium transition-colors hover:text-accent-primary"
            >
              {currentPage.name}
            </Link>
          </nav>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <ThemeToggle />
        <button
          type="button"
          disabled={busy}
          onClick={() => lock()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-bg-canvas px-2.5 py-1.5 font-medium transition-colors enabled:hover:bg-accent-wash disabled:opacity-50"
        >
          <LockKeyhole {...NAV_ICON_PROPS} size={14} />
          {busy ? "Locking…" : "Lock"}
        </button>
      </div>
    </header>
  );
}
