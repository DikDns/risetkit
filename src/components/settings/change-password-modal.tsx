"use client";

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/research/format-helpers";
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
import { api } from "@/trpc/client";

export type ChangePasswordModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void | Promise<void>;
};

export function ChangePasswordModal(props: ChangePasswordModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <ChangePasswordModalBody {...props} />;
}

function ChangePasswordModalBody({
  open,
  onOpenChange,
  onChanged,
}: ChangePasswordModalProps) {
  const currentId = useId();
  const nextId = useId();
  const confirmId = useId();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    if (!currentPassword) {
      setError("Current password is required.");
      return;
    }
    if (!newPassword) {
      setError("New password is required.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await api.auth.changePassword.mutate({
        currentPassword,
        newPassword,
      });
      toast.success("Password updated. Other active sessions were signed out.");
      await onChanged();
      onOpenChange(false);
    } catch (cause) {
      setError(extractErrorMessage(cause, "Could not update password."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent size="sm" showCloseButton={!saving}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
            <DialogDescription>
              Updating your password keeps this browser signed in and immediately revokes all other sessions.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-3.5">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
              >
                {error}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={currentId} required>
                Current Password
              </Label>
              <Input
                id={currentId}
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                disabled={saving}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={nextId} required>
                New Password
              </Label>
              <Input
                id={nextId}
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={saving}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={confirmId} required>
                Confirm New Password
              </Label>
              <Input
                id={confirmId}
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={saving}
              />
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Updating…" : "Update Password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
