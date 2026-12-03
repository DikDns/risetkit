"use client";

import {
  ArrowUpRight,
  BookMarked,
  Copy,
  FileText,
  FolderOpen,
  GitBranch,
  Pencil,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/research/format-helpers";
import type { ResearchDetail } from "@/components/research/types";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatOpenProviderLabel, isSafeExternalUrl, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

type ZoteroCollectionOption = {
  key: string;
  name: string;
  parentCollection: string | null;
  numItems: number;
};

export type OverviewRightRailProps = {
  research: ResearchDetail;
  zoteroConnected: boolean;
  onUpdated: (updated: ResearchDetail) => void;
  onCopyAgentContext: () => void | Promise<void>;
  copyingContext: boolean;
};

export function OverviewRightRail({
  research,
  zoteroConnected,
  onUpdated,
  onCopyAgentContext,
  copyingContext,
}: OverviewRightRailProps) {
  const docUrlId = useId();
  const workspacePathId = useId();
  const repoPathId = useId();
  const collectionSelectId = useId();

  // Source Document inline edit state
  const [editingDoc, setEditingDoc] = useState(false);
  const [docDraft, setDocDraft] = useState(research.sourceDocUrl ?? "");
  const [savingDoc, setSavingDoc] = useState(false);

  // Local Paths inline edit state
  const [editingPaths, setEditingPaths] = useState(false);
  const [workspaceDraft, setWorkspaceDraft] = useState(research.workspacePath ?? "");
  const [repoDraft, setRepoDraft] = useState(research.repoPath ?? "");
  const [savingPaths, setSavingPaths] = useState(false);

  // Zotero Default Collection picker state
  const [editingZotero, setEditingZotero] = useState(false);
  const [collections, setCollections] = useState<ZoteroCollectionOption[]>([]);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [selectedCollectionKey, setSelectedCollectionKey] = useState(
    research.zoteroCollectionKey ?? "",
  );
  const [savingZotero, setSavingZotero] = useState(false);

  const [prevPropsSnapshot, setPrevPropsSnapshot] = useState({
    sourceDocUrl: research.sourceDocUrl,
    workspacePath: research.workspacePath,
    repoPath: research.repoPath,
    zoteroCollectionKey: research.zoteroCollectionKey,
  });
  if (
    prevPropsSnapshot.sourceDocUrl !== research.sourceDocUrl ||
    prevPropsSnapshot.workspacePath !== research.workspacePath ||
    prevPropsSnapshot.repoPath !== research.repoPath ||
    prevPropsSnapshot.zoteroCollectionKey !== research.zoteroCollectionKey
  ) {
    setPrevPropsSnapshot({
      sourceDocUrl: research.sourceDocUrl,
      workspacePath: research.workspacePath,
      repoPath: research.repoPath,
      zoteroCollectionKey: research.zoteroCollectionKey,
    });
    setDocDraft(research.sourceDocUrl ?? "");
    setWorkspaceDraft(research.workspacePath ?? "");
    setRepoDraft(research.repoPath ?? "");
    setSelectedCollectionKey(research.zoteroCollectionKey ?? "");
  }

  async function handleSaveDoc(event: FormEvent) {
    event.preventDefault();
    if (savingDoc) return;
    const trimmed = docDraft.trim();
    if (trimmed && !isSafeExternalUrl(trimmed)) {
      toast.error("Source document URL must start with http:// or https://.");
      return;
    }

    setSavingDoc(true);
    try {
      const updated = await api.research.update.mutate({
        id: research.id,
        sourceDocUrl: trimmed || null,
      });
      onUpdated(updated);
      setEditingDoc(false);
      toast.success("Source document updated");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update source document."));
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleSavePaths(event: FormEvent) {
    event.preventDefault();
    if (savingPaths) return;
    setSavingPaths(true);
    try {
      const updated = await api.research.update.mutate({
        id: research.id,
        workspacePath: workspaceDraft.trim() || null,
        repoPath: repoDraft.trim() || null,
      });
      onUpdated(updated);
      setEditingPaths(false);
      toast.success("Local machine paths updated");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update paths."));
    } finally {
      setSavingPaths(false);
    }
  }

  async function loadCollections() {
    setLoadingCollections(true);
    try {
      const result = await api.zotero.listCollections.query();
      setCollections(result.collections);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not load Zotero collections."));
    } finally {
      setLoadingCollections(false);
    }
  }

  function handleOpenZoteroPicker() {
    setSelectedCollectionKey(research.zoteroCollectionKey ?? "");
    setEditingZotero(true);
    if (zoteroConnected && collections.length === 0) {
      void loadCollections();
    }
  }

  async function handleSaveZotero(event: FormEvent) {
    event.preventDefault();
    if (savingZotero) return;
    setSavingZotero(true);
    try {
      const key = selectedCollectionKey.trim() || null;
      const matched = collections.find((item) => item.key === key);
      const name = key ? (matched?.name ?? research.zoteroCollectionName ?? key) : null;
      const updated = await api.research.update.mutate({
        id: research.id,
        zoteroCollectionKey: key,
        zoteroCollectionName: name,
      });
      onUpdated(updated);
      setEditingZotero(false);
      toast.success(key ? "Default Zotero collection updated" : "Default Zotero collection cleared");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update Zotero collection."));
    } finally {
      setSavingZotero(false);
    }
  }

  const safeDocUrl = toSafeExternalUrl(research.sourceDocUrl);
  const openProviderLabel = formatOpenProviderLabel(research.sourceDocUrl);

  return (
    <aside aria-label="Project references and context" className="space-y-4">
      {/* 1. Source Document */}
      <section className="rounded-md border border-border-hairline bg-bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <FileText size={14} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <h2 className="text-[14px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
              Source Document
            </h2>
          </div>
          {!editingDoc && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDocDraft(research.sourceDocUrl ?? "");
                setEditingDoc(true);
              }}
            >
              <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>Edit</span>
            </Button>
          )}
        </div>

        {editingDoc ? (
          <form onSubmit={(event) => void handleSaveDoc(event)} className="mt-3 space-y-2.5">
            <div className="space-y-1">
              <Label htmlFor={docUrlId}>Document URL</Label>
              <Input
                id={docUrlId}
                type="url"
                mono
                value={docDraft}
                onChange={(event) => setDocDraft(event.target.value)}
                placeholder="https://docs.google.com/document/d/..."
                disabled={savingDoc}
              />
            </div>
            <div className="flex justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={savingDoc}
                onClick={() => setEditingDoc(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingDoc}>
                {savingDoc ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        ) : safeDocUrl ? (
          <div className="mt-3 space-y-2">
            <p className="truncate font-mono text-[11px] text-text-muted">{safeDocUrl}</p>
            <Button variant="secondary" size="sm" asChild>
              <a href={safeDocUrl} target="_blank" rel="noopener noreferrer">
                <span>{openProviderLabel}</span>
                <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </Button>
          </div>
        ) : (
          <p className="mt-2.5 text-[12px] text-text-muted">
            No source document linked yet. Add a Google Docs, OneDrive, or Overleaf URL.
          </p>
        )}
      </section>

      {/* 2. Local Machine Paths */}
      <section className="rounded-md border border-border-hairline bg-bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <FolderOpen size={14} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <h2 className="text-[14px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
              Local Machine Paths
            </h2>
          </div>
          {!editingPaths && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setWorkspaceDraft(research.workspacePath ?? "");
                setRepoDraft(research.repoPath ?? "");
                setEditingPaths(true);
              }}
            >
              <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>Edit</span>
            </Button>
          )}
        </div>

        {editingPaths ? (
          <form onSubmit={(event) => void handleSavePaths(event)} className="mt-3 space-y-2.5">
            <div className="space-y-1">
              <Label htmlFor={workspacePathId}>Workspace Path</Label>
              <Input
                id={workspacePathId}
                mono
                value={workspaceDraft}
                onChange={(event) => setWorkspaceDraft(event.target.value)}
                placeholder="~/research/rainfall-forecast-ml"
                spellCheck={false}
                disabled={savingPaths}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={repoPathId}>Repo Path</Label>
              <Input
                id={repoPathId}
                mono
                value={repoDraft}
                onChange={(event) => setRepoDraft(event.target.value)}
                placeholder="~/code/rainfall-forecast-ml"
                spellCheck={false}
                disabled={savingPaths}
              />
            </div>
            <div className="flex justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={savingPaths}
                onClick={() => setEditingPaths(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingPaths}>
                {savingPaths ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        ) : research.workspacePath || research.repoPath ? (
          <div className="mt-3 space-y-2.5">
            {research.workspacePath && (
              <div className="space-y-1">
                <span className="eyebrow text-text-muted">Workspace</span>
                <div className="flex items-center justify-between gap-1.5 rounded border border-border-hairline bg-bg-canvas py-1 pr-1 pl-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <FolderOpen size={12} strokeWidth={1.75} className="shrink-0 text-text-muted" aria-hidden="true" />
                    <span className="truncate font-mono text-[11px] text-text-primary">
                      {research.workspacePath}
                    </span>
                  </span>
                  <CopyButton
                    value={research.workspacePath}
                    label="Copy workspace path"
                    iconOnly
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    toastMessage="Workspace path copied"
                  />
                </div>
              </div>
            )}
            {research.repoPath && (
              <div className="space-y-1">
                <span className="eyebrow text-text-muted">Repository</span>
                <div className="flex items-center justify-between gap-1.5 rounded border border-border-hairline bg-bg-canvas py-1 pr-1 pl-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <GitBranch size={12} strokeWidth={1.75} className="shrink-0 text-text-muted" aria-hidden="true" />
                    <span className="truncate font-mono text-[11px] text-text-primary">
                      {research.repoPath}
                    </span>
                  </span>
                  <CopyButton
                    value={research.repoPath}
                    label="Copy repository path"
                    iconOnly
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    toastMessage="Repository path copied"
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-2.5 text-[12px] text-text-muted">
            Record your local workspace and code repository paths for quick copy and agent context.
          </p>
        )}
      </section>

      {/* 3. Zotero Default Collection */}
      <section className="rounded-md border border-border-hairline bg-bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BookMarked size={14} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <h2 className="text-[14px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
              Zotero Default Collection
            </h2>
          </div>
          {zoteroConnected && !editingZotero && (
            <Button variant="ghost" size="sm" onClick={handleOpenZoteroPicker}>
              <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>{research.zoteroCollectionKey ? "Change" : "Select"}</span>
            </Button>
          )}
        </div>

        {editingZotero ? (
          <form onSubmit={(event) => void handleSaveZotero(event)} className="mt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={collectionSelectId}>Collection</Label>
              <button
                type="button"
                disabled={loadingCollections}
                onClick={() => void loadCollections()}
                className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary disabled:opacity-50"
              >
                <RefreshCw
                  size={11}
                  strokeWidth={1.75}
                  className={loadingCollections ? "animate-spin" : undefined}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>
            <select
              id={collectionSelectId}
              value={selectedCollectionKey}
              onChange={(event) => setSelectedCollectionKey(event.target.value)}
              disabled={loadingCollections || savingZotero}
              className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[12px] text-text-primary focus-visible:border-accent-primary disabled:opacity-50"
            >
              <option value="">None (Unlinked)</option>
              {collections.map((collection) => (
                <option key={collection.key} value={collection.key}>
                  {collection.name} ({collection.numItems})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={savingZotero}
                onClick={() => setEditingZotero(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingZotero || loadingCollections}>
                {savingZotero ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        ) : research.zoteroCollectionKey ? (
          <div className="mt-2.5 space-y-1">
            <p className="text-[13px] font-medium text-text-primary">
              {research.zoteroCollectionName ?? research.zoteroCollectionKey}
            </p>
            <p className="font-mono text-[11px] text-text-muted">
              Key: {research.zoteroCollectionKey}
            </p>
          </div>
        ) : zoteroConnected ? (
          <p className="mt-2.5 text-[12px] text-text-muted">
            No default collection selected. Papers in this research can inherit this collection when syncing.
          </p>
        ) : (
          <div className="mt-2.5 space-y-2">
            <p className="text-[12px] text-text-muted">
              Connect your Zotero account to bind a default collection for this research project.
            </p>
            <Link
              href="/settings#zotero"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-primary hover:opacity-80"
            >
              <span>Connect Zotero in Settings</span>
              <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        )}
      </section>

      {/* 4. Agent Context */}
      <section className="rounded-md border border-border-hairline bg-bg-surface p-4">
        <p className="eyebrow text-accent-primary">&lt;1,500 token target</p>
        <h2 className="mt-1.5 text-[14px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
          Agent Context
        </h2>
        <p className="mt-1.5 text-[12px]/[1.45] text-text-muted">
          Copy a compact Markdown summary of this project, its files, papers, recent advising decisions, and open action items for your local assistant.
        </p>
        <div className="mt-3">
          <Button
            variant="secondary"
            size="md"
            disabled={copyingContext}
            onClick={() => void onCopyAgentContext()}
            className="w-full"
          >
            <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>{copyingContext ? "Copying…" : "Copy Agent Context"}</span>
          </Button>
        </div>
      </section>
    </aside>
  );
}
