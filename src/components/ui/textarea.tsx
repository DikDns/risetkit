import type { ComponentPropsWithRef } from "react";
import { cn } from "@/components/ui/cn";

export type TextareaProps = ComponentPropsWithRef<"textarea"> & {
  mono?: boolean;
};

export function Textarea({ className, mono = false, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        "min-h-[84px] w-full rounded border border-border-rule-strong bg-bg-workplane px-2.5 py-2 text-[13px]/[1.5] text-text-primary placeholder:text-text-muted transition-colors duration-120 focus-visible:border-accent-primary disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-status-danger-border",
        mono && "font-mono text-[12px]/[1.4]",
        className,
      )}
      {...props}
    />
  );
}
