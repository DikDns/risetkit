"use client";

import { Tabs as RadixTabs } from "radix-ui";
import { createContext, useContext, type ComponentPropsWithoutRef } from "react";
import { cn } from "@/components/ui/cn";

export type TabsVariant = "underline" | "segmented";

const TabsVariantContext = createContext<TabsVariant>("underline");

export const Tabs = RadixTabs.Root;

export type TabsListProps = ComponentPropsWithoutRef<typeof RadixTabs.List> & {
  variant?: TabsVariant;
};

export function TabsList({ className, variant = "underline", ...props }: TabsListProps) {
  return (
    <TabsVariantContext.Provider value={variant}>
      <RadixTabs.List
        className={cn(
          variant === "underline"
            ? "flex items-center gap-1 overflow-x-auto border-b border-border-rule bg-bg-workplane"
            : "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded border border-border-rule bg-bg-frame p-0.5",
          className,
        )}
        {...props}
      />
    </TabsVariantContext.Provider>
  );
}

export type TabsTriggerProps = ComponentPropsWithoutRef<typeof RadixTabs.Trigger> & {
  variant?: TabsVariant;
};

export function TabsTrigger({ className, variant, ...props }: TabsTriggerProps) {
  const inheritedVariant = useContext(TabsVariantContext);
  const resolvedVariant = variant ?? inheritedVariant;

  return (
    <RadixTabs.Trigger
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors duration-120 disabled:pointer-events-none disabled:opacity-50",
        resolvedVariant === "underline"
          ? "relative -mb-px border-b-2 border-transparent px-3 py-2.5 text-[13px]/[1.3] text-text-muted hover:text-text-primary data-[state=active]:border-accent-primary data-[state=active]:text-text-primary"
          : "rounded-[3px] border border-transparent px-2.5 py-1 text-[12.5px]/[1.25] text-text-muted hover:text-text-primary data-[state=active]:border-border-rule data-[state=active]:bg-bg-workplane data-[state=active]:text-text-primary",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixTabs.Content>) {
  return (
    <RadixTabs.Content
      className={cn("min-w-0 focus-visible:outline-none", className)}
      {...props}
    />
  );
}
