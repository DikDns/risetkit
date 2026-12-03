"use client";

import { ArrowUpRight, BookMarked, CheckCircle2, KeyRound, Unplug } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { formatTimestamp, type ZoteroStatusData } from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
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

const ZOTERO_CREATE_KEY_URL =
  "https://www.zotero.org/settings/keys/new?name=risetkit&library_access=1&notes_access=1&write_access=1";

export type ZoteroSectionProps = {
  status: ZoteroStatusData;
  onRefresh: () => Promise<void>;
};

export function ZoteroSection({ status, onRefresh }: ZoteroSectionProps) {
  const apiKeyInputId = useId();
  const replaceKeyInputId = useId();

  const [apiKey, setApiKey] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");

  const [testing, setTesting] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replacementKey, setReplacementKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [replaceError, setReplaceError] = useState("");

  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  async function handleConnect(event: FormEvent) {
    event.preventDefault();
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setConnectError("Paste your Zotero API key first.");
      return;
    }
    if (connecting) return;

    setConnecting(true);
    setConnectError("");
    try {
      const res = await api.zotero.connect.mutate({ apiKey: trimmed });
      setApiKey("");
      toast.success(
        `Connected Zotero account ${res.zoteroUsername ?? res.zoteroUserId}`,
      );
      await onRefresh();
    } catch (cause) {
      setConnectError(extractErrorMessage(cause, "Could not connect Zotero."));
    } finally {
      setConnecting(false);
    }
  }

  async function handleTestConnection() {
    if (testing) return;
    setTesting(true);
    try {
      const res = await api.zotero.testConnection.mutate();
      toast.success(
        `Verified connection for ${res.zoteroUsername ?? res.zoteroUserId}`,
      );
      await onRefresh();
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Zotero connection check failed."));
    } finally {
      setTesting(false);
    }
  }

  async function handleReplaceKey(event: FormEvent) {
    event.preventDefault();
    const trimmed = replacementKey.trim();
    if (!trimmed) {
      setReplaceError("Paste the replacement Zotero API key.");
      return;
    }
    if (replacing) return;

    setReplacing(true);
    setReplaceError("");
    try {
      await api.zotero.replaceKey.mutate({ apiKey: trimmed });
      setReplacementKey("");
      setReplaceOpen(false);
      toast.success("Zotero API key replaced");
      await onRefresh();
    } catch (cause) {
      setReplaceError(extractErrorMessage(cause, "Could not replace Zotero API key."));
    } finally {
      setReplacing(false);
    }
  }

  async function handleDisconnect() {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      await api.zotero.disconnect.mutate();
      setDisconnectOpen(false);
      toast.success("Disconnected Zotero");
      await onRefresh();
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not disconnect Zotero."));
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <section
      id="zotero"
      className="space-y-4 rounded-md border border-border-hairline bg-bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BookMarked size={15} strokeWidth={1.75} className="text-accent-primary" aria-hidden="true" />
            <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
              Zotero Integration
            </h2>
          </div>
          <p className="text-[12px]/[1.45] text-text-muted">
            Connect your personal Zotero library for collection sync, remote search, and item push.
          </p>
        </div>

        <StatusPill variant={status.connected ? "done" : "neutral"}>
          {status.connected ? "Connected" : "Not connected"}
        </StatusPill>
      </div>

      {!status.connected ? (
        <div className="space-y-4">
          {status.boundZoteroUserId && (
            <p className="rounded-md border border-border-hairline bg-bg-canvas px-3 py-2 text-[12px] text-text-muted">
              Existing library records are bound to Zotero account{" "}
              <span className="font-mono text-text-primary">{status.boundZoteroUserId}</span>.
              Reconnecting requires a key belonging to the same Zotero account.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-hairline bg-bg-canvas p-3.5">
            <div className="space-y-0.5 text-[12px]">
              <p className="font-medium text-text-primary">1. Generate a scoped Zotero API key</p>
              <p className="text-text-muted">
                Opens Zotero with library read, notes, and write permissions pre-selected.
              </p>
            </div>
            <Button asChild variant="secondary" size="sm">
              <a href={ZOTERO_CREATE_KEY_URL} target="_blank" rel="noopener noreferrer">
                <span>Create Zotero Key</span>
                <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </Button>
          </div>

          <form onSubmit={(event) => void handleConnect(event)} className="space-y-3">
            {connectError && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
              >
                {connectError}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={apiKeyInputId} required>
                2. Paste Zotero Private API Key
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id={apiKeyInputId}
                  type="password"
                  mono
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder="Paste Zotero API key…"
                  autoComplete="off"
                  disabled={connecting}
                  className="flex-1"
                />
                <Button type="submit" variant="primary" size="md" disabled={connecting}>
                  {connecting ? "Verifying…" : "Connect & Auto-Detect"}
                </Button>
              </div>
            </div>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-1 gap-3 rounded-md border border-border-hairline bg-bg-canvas p-4 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-text-muted">Account</dt>
              <dd className="mt-0.5 font-medium text-text-primary">
                {status.zoteroUsername ?? "Zotero user"}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted">Zotero User ID</dt>
              <dd className="mt-0.5 font-mono text-text-primary">{status.zoteroUserId}</dd>
            </div>
            <div>
              <dt className="text-text-muted">API Key</dt>
              <dd className="mt-0.5 font-mono text-text-primary">
                ••••{status.keyLast4 ?? "••••"}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted">Verified</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-text-primary tabular-nums">
                {formatTimestamp(status.lastVerifiedAt)}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={testing}
              onClick={() => void handleTestConnection()}
            >
              <CheckCircle2 size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{testing ? "Testing…" : "Test Connection"}</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setReplacementKey("");
                setReplaceError("");
                setReplaceOpen(true);
              }}
            >
              <KeyRound size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Replace Key</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDisconnectOpen(true)}
              className="text-status-danger-text hover:bg-status-danger-fill hover:text-status-danger-text"
            >
              <Unplug size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Disconnect</span>
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={replaceOpen}
        onOpenChange={(next) => {
          if (replacing && !next) return;
          setReplaceOpen(next);
        }}
      >
        <DialogContent size="sm" showCloseButton={!replacing}>
          <form onSubmit={(event) => void handleReplaceKey(event)}>
            <DialogHeader>
              <DialogTitle>Replace Zotero API Key</DialogTitle>
              <DialogDescription>
                For data integrity, replacement keys must belong to your currently bound Zotero account ({status.zoteroUserId}).
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3">
              {replaceError && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
                >
                  {replaceError}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor={replaceKeyInputId} required>
                  New Zotero API Key
                </Label>
                <Input
                  id={replaceKeyInputId}
                  type="password"
                  mono
                  value={replacementKey}
                  onChange={(event) => setReplacementKey(event.target.value)}
                  placeholder="Paste replacement Zotero API key…"
                  autoComplete="off"
                  autoFocus
                  disabled={replacing}
                />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={replacing}
                onClick={() => setReplaceOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={replacing}>
                {replacing ? "Replacing…" : "Save Replacement Key"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title="Disconnect Zotero"
        description={
          status.hasLinkedRecords
            ? `Disconnect Zotero from RisetKit? Your local Reference Library stays intact, and account binding (${status.boundZoteroUserId ?? status.zoteroUserId}) is retained while Zotero-linked references remain.`
            : "Disconnect Zotero from RisetKit? You can reconnect any Zotero account at any time."
        }
        confirmLabel="Disconnect"
        variant="danger"
        loading={disconnecting}
        onConfirm={handleDisconnect}
      />
    </section>
  );
}
