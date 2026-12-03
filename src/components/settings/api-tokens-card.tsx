"use client";

import { KeyRound, Plus, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { formatTimestamp } from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { CopyButton } from "@/components/ui/copy-button";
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
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

export type ApiTokenItem = Awaited<ReturnType<typeof api.security.listTokens.query>>[number];

type RevealedTokenState = {
  label: string;
  token: string;
  mode: "created" | "rotated";
};

export type ApiTokensCardProps = {
  tokens: readonly ApiTokenItem[];
  onRefresh: () => Promise<void>;
};

export function ApiTokensCard({ tokens, onRefresh }: ApiTokensCardProps) {
  const labelInputId = useId();
  const [createOpen, setCreateOpen] = useState(false);
  const [labelInput, setLabelInput] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const [revealed, setRevealed] = useState<RevealedTokenState | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiTokenItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  async function handleCreateToken(event: FormEvent) {
    event.preventDefault();
    const trimmed = labelInput.trim();
    if (!trimmed) {
      setCreateError("Token label is required.");
      return;
    }
    if (creating) return;

    setCreating(true);
    setCreateError("");
    try {
      const created = await api.security.createToken.mutate({ label: trimmed });
      setCreateOpen(false);
      setLabelInput("");
      setRevealed({ label: created.label, token: created.token, mode: "created" });
      await onRefresh();
    } catch (cause) {
      setCreateError(extractErrorMessage(cause, "Could not create API token."));
    } finally {
      setCreating(false);
    }
  }

  async function handleRotateToken(item: ApiTokenItem) {
    if (rotatingId) return;
    setRotatingId(item.id);
    try {
      const rotated = await api.security.rotateToken.mutate({ id: item.id });
      setRevealed({ label: rotated.label, token: rotated.token, mode: "rotated" });
      await onRefresh();
      toast.success(`Rotated token "${item.label}"`);
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not rotate API token."));
    } finally {
      setRotatingId(null);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    try {
      await api.security.revokeToken.mutate({ id: revokeTarget.id });
      toast.success(`Revoked token "${revokeTarget.label}"`);
      setRevokeTarget(null);
      await onRefresh();
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not revoke API token."));
    } finally {
      setRevoking(false);
    }
  }

  function closeRevealModal() {
    setRevealed(null);
  }

  return (
    <section
      id="api-tokens"
      className="space-y-4 rounded-md border border-border-hairline bg-bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound size={15} strokeWidth={1.75} className="text-accent-primary" aria-hidden="true" />
            <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
              API Token Manager
            </h2>
          </div>
          <p className="text-[12px]/[1.45] text-text-muted">
            Scoped tokens authenticate your local CLI and MCP server. Tokens are hashed on the server and shown only once at creation.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => {
            setLabelInput("");
            setCreateError("");
            setCreateOpen(true);
          }}
        >
          <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>Create Token</span>
        </Button>
      </div>

      {tokens.length === 0 ? (
        <p className="rounded-md border border-border-hairline bg-bg-canvas px-4 py-3 text-[12px] text-text-muted">
          No API tokens created yet. Create a token to connect local CLI or MCP clients.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border-hairline">
          <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-border-hairline bg-bg-canvas text-text-muted">
                <th className="px-3 py-2 font-medium">Label</th>
                <th className="px-3 py-2 font-medium">Prefix</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Last Used</th>
                <th className="px-3 py-2 font-medium">Created</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline">
              {tokens.map((item) => {
                const isRevoked = item.revokedAt !== null;
                return (
                  <tr key={item.id}>
                    <td className="px-3 py-2.5 font-medium text-text-primary">{item.label}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-text-muted">
                      {item.tokenPrefix}…
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusPill variant={isRevoked ? "neutral" : "done"}>
                        {isRevoked ? "Revoked" : "Active"}
                      </StatusPill>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-text-muted tabular-nums">
                      {formatTimestamp(item.lastUsedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-text-muted tabular-nums">
                      {formatTimestamp(item.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {isRevoked ? (
                        <span className="text-[11px] text-text-muted">—</span>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={rotatingId === item.id}
                            onClick={() => void handleRotateToken(item)}
                          >
                            <RefreshCw size={12} strokeWidth={1.75} aria-hidden="true" />
                            <span>{rotatingId === item.id ? "Rotating…" : "Rotate"}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setRevokeTarget(item)}
                            className="text-status-danger-text hover:bg-status-danger-fill hover:text-status-danger-text"
                          >
                            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                            <span>Revoke</span>
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(next) => {
          if (creating && !next) return;
          setCreateOpen(next);
        }}
      >
        <DialogContent size="sm" showCloseButton={!creating}>
          <form onSubmit={(event) => void handleCreateToken(event)}>
            <DialogHeader>
              <DialogTitle>Create API Token</DialogTitle>
              <DialogDescription>
                Give this token a recognizable label (for example, your laptop or coding assistant).
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3">
              {createError && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
                >
                  {createError}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor={labelInputId} required>
                  Token Label
                </Label>
                <Input
                  id={labelInputId}
                  value={labelInput}
                  onChange={(event) => setLabelInput(event.target.value)}
                  placeholder="Laptop CLI / Codex"
                  maxLength={80}
                  autoFocus
                  disabled={creating}
                />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={creating}
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={creating}>
                {creating ? "Creating…" : "Create Token"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revealed !== null}
        onOpenChange={(next) => {
          if (!next) closeRevealModal();
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {revealed?.mode === "rotated" ? "Replacement API Token Ready" : "API Token Created"}
            </DialogTitle>
            <DialogDescription>
              Token label: <strong className="text-text-primary">{revealed?.label}</strong>
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="flex items-start gap-2 rounded-md border border-status-pending-border bg-status-pending-fill px-3 py-2.5 text-[12px] text-status-pending-text">
              <ShieldAlert size={15} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>
                Copy this API token now. For your security, the full token is cleared as soon as you dismiss this dialog and cannot be viewed again.
              </span>
            </div>

            {revealed && (
              <div className="space-y-2">
                <pre className="overflow-x-auto rounded-md border border-border-hairline bg-bg-canvas p-3 font-mono text-[12px] break-all select-all text-text-primary">
                  <code>{revealed.token}</code>
                </pre>
                <div className="flex justify-end">
                  <CopyButton value={revealed.token} label="Copy Token" copiedLabel="Token copied" size="sm" />
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="primary" onClick={closeRevealModal}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={revokeTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRevokeTarget(null);
        }}
        title="Revoke API token"
        description={
          revokeTarget
            ? `Revoke "${revokeTarget.label}" (${revokeTarget.tokenPrefix}…)? Any local CLI or MCP client using this token will immediately stop authenticating.`
            : ""
        }
        confirmLabel="Revoke Token"
        variant="danger"
        loading={revoking}
        onConfirm={handleConfirmRevoke}
      />
    </section>
  );
}
