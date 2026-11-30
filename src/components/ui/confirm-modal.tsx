"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ConfirmModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
  confirmationValue?: string;
  confirmationLabel?: string;
  confirmationPlaceholder?: string;
  confirmationMono?: boolean;
  onConfirm: () => void | Promise<void>;
};

export function ConfirmModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  loading = false,
  confirmationValue,
  confirmationLabel,
  confirmationPlaceholder,
  confirmationMono = true,
  onConfirm,
}: ConfirmModalProps) {
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const requiresTypedConfirmation = Boolean(confirmationValue && confirmationValue.length > 0);
  const isMatch = !requiresTypedConfirmation || typed.trim() === confirmationValue;

  function handleOpenChange(nextOpen: boolean) {
    if (loading && !nextOpen) return;
    if (!nextOpen) setTyped("");
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isMatch || loading) return;
    await onConfirm();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="sm" showCloseButton={!loading}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {(children || requiresTypedConfirmation) && (
            <DialogBody className="space-y-4">
              {children}
              {requiresTypedConfirmation && confirmationValue && (
                <div className="space-y-1.5">
                  <Label htmlFor={inputId}>
                    {confirmationLabel ?? (
                      <>
                        Type{" "}
                        <code className="rounded bg-bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-text-primary">
                          {confirmationValue}
                        </code>{" "}
                        to confirm
                      </>
                    )}
                  </Label>
                  <Input
                    id={inputId}
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    placeholder={confirmationPlaceholder ?? confirmationValue}
                    mono={confirmationMono}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={loading}
                  />
                </div>
              )}
            </DialogBody>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={loading}
              onClick={() => handleOpenChange(false)}
            >
              {cancelLabel}
            </Button>
            <Button type="submit" variant={variant} disabled={!isMatch || loading}>
              {loading ? "Working…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
