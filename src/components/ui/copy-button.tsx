"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

export type CopyButtonProps = Omit<ButtonProps, "onClick" | "children" | "value"> & {
  value: string | (() => string | Promise<string>);
  label?: string;
  copiedLabel?: string;
  iconOnly?: boolean;
  toastMessage?: string | ((copiedValue: string) => string);
  onCopied?: (copiedValue: string) => void;
};

const COPIED_RESET_MS = 1_800;

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  iconOnly = false,
  toastMessage,
  onCopied,
  variant = "secondary",
  size = iconOnly ? "icon" : "sm",
  className,
  disabled,
  ...props
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  async function handleCopy() {
    if (copying || disabled) return;
    setCopying(true);
    try {
      const resolved = typeof value === "function" ? await value() : value;
      await navigator.clipboard.writeText(resolved);
      setCopied(true);
      onCopied?.(resolved);
      if (toastMessage) {
        const message = typeof toastMessage === "function" ? toastMessage(resolved) : toastMessage;
        toast.success(message);
      }
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    } catch {
      toast.error("Could not copy to clipboard.");
    } finally {
      setCopying(false);
    }
  }

  const accessibleLabel = copied ? copiedLabel : label;

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled || copying}
      aria-label={iconOnly ? accessibleLabel : undefined}
      title={iconOnly ? accessibleLabel : undefined}
      onClick={() => void handleCopy()}
      className={cn(copied && "text-status-done-text", className)}
      {...props}
    >
      {copied ? (
        <Check size={14} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
      )}
      {!iconOnly && <span>{copying ? "Copying…" : accessibleLabel}</span>}
    </Button>
  );
}
