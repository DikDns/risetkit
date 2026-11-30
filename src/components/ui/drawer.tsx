"use client";

import { X } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import type { ComponentPropsWithoutRef, HTMLAttributes } from "react";
import { cn } from "@/components/ui/cn";

export const Drawer = RadixDialog.Root;
export const DrawerTrigger = RadixDialog.Trigger;
export const DrawerClose = RadixDialog.Close;

export type DrawerSide = "right" | "left";

export type DrawerContentProps = ComponentPropsWithoutRef<typeof RadixDialog.Content> & {
  side?: DrawerSide;
  showCloseButton?: boolean;
};

const DRAWER_SIDE_CLASS: Record<DrawerSide, string> = {
  right:
    "inset-y-0 right-0 w-full border-l border-border-hairline sm:w-[440px]",
  left:
    "inset-y-0 left-0 w-[240px] max-w-[calc(100vw-48px)] border-r border-border-hairline data-[state=open]:animate-[sheet-in_150ms_ease]",
};

export function DrawerContent({
  className,
  side = "right",
  showCloseButton = side === "right",
  children,
  ...props
}: DrawerContentProps) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/50 transition-opacity duration-150" />
      <RadixDialog.Content
        className={cn(
          "fixed z-50 flex h-dvh flex-col bg-bg-surface text-text-primary shadow-sm transition-transform duration-150",
          DRAWER_SIDE_CLASS[side],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <RadixDialog.Close
            aria-label="Close drawer"
            className="absolute top-3 right-3 grid size-7 place-items-center rounded text-text-muted transition-colors duration-150 hover:bg-accent-wash hover:text-text-primary"
          >
            <X size={15} strokeWidth={1.75} aria-hidden="true" />
          </RadixDialog.Close>
        )}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export function DrawerHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex shrink-0 flex-col gap-1 border-b border-border-hairline px-5 py-4 pr-12", className)}
      {...props}
    />
  );
}

export function DrawerTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Title>) {
  return (
    <RadixDialog.Title
      className={cn("text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary", className)}
      {...props}
    />
  );
}

export function DrawerDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Description>) {
  return (
    <RadixDialog.Description
      className={cn("text-[12px]/[1.4] text-text-muted", className)}
      {...props}
    />
  );
}

export function DrawerBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-h-0 flex-1 overflow-y-auto px-5 py-4", className)} {...props} />;
}

export function DrawerFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border-hairline px-5 py-3.5",
        className,
      )}
      {...props}
    />
  );
}
