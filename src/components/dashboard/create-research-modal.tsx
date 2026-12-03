"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  RESEARCH_STATUS_LABELS,
  SLUG_PATTERN,
  slugifyTitle,
  type ResearchStatus,
} from "@/components/research/format-helpers";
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
import { getProviderLabel, isSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

const RESEARCH_STATUSES: readonly ResearchStatus[] = ["active", "deferred", "completed", "archived"];

export type CreateResearchModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (research: { id: string; slug: string; title: string }) => void | Promise<void>;
  defaultPrimaryFocus?: boolean;
};

export function CreateResearchModal({
  open,
  onOpenChange,
  onCreated,
  defaultPrimaryFocus = false,
}: CreateResearchModalProps) {
  const router = useRouter();
  const titleId = useId();
  const slugId = useId();
  const statusId = useId();
  const focusId = useId();
  const sourceDocId = useId();
  const workspacePathId = useId();
  const repoPathId = useId();

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [status, setStatus] = useState<ResearchStatus>("active");
  const [isPrimaryFocus, setIsPrimaryFocus] = useState(defaultPrimaryFocus);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setIsPrimaryFocus(defaultPrimaryFocus);
    }
  }
  const [sourceDocUrl, setSourceDocUrl] = useState("");
  const [workspacePath, setWorkspacePath] = useState("");
  const [repoPath, setRepoPath] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function resetForm() {
    setTitle("");
    setSlug("");
    setSlugTouched(false);
    setStatus("active");
    setIsPrimaryFocus(defaultPrimaryFocus);
    setSourceDocUrl("");
    setWorkspacePath("");
    setRepoPath("");
    setErrorMessage(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (submitting && !nextOpen) return;
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  }

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugifyTitle(nextTitle));
    }
  }

  function handleStatusChange(nextStatus: ResearchStatus) {
    setStatus(nextStatus);
    if (nextStatus !== "active" && isPrimaryFocus) {
      setIsPrimaryFocus(false);
    }
  }

  function handlePrimaryFocusChange(checked: boolean) {
    setIsPrimaryFocus(checked);
    if (checked && status !== "active") {
      setStatus("active");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const trimmedTitle = title.trim();
    const trimmedSlug = slug.trim().toLowerCase();
    const trimmedDocUrl = sourceDocUrl.trim();

    if (!trimmedTitle) {
      setErrorMessage("Title is required.");
      return;
    }
    if (!SLUG_PATTERN.test(trimmedSlug)) {
      setErrorMessage("Slug must use lowercase letters, numbers, and hyphens only.");
      return;
    }
    if (trimmedDocUrl && !isSafeExternalUrl(trimmedDocUrl)) {
      setErrorMessage("Source document URL must start with http:// or https://.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const created = await api.research.create.mutate({
        title: trimmedTitle,
        slug: trimmedSlug,
        status: isPrimaryFocus ? "active" : status,
        isPrimaryFocus,
        sourceDocUrl: trimmedDocUrl || null,
        workspacePath: workspacePath.trim() || null,
        repoPath: repoPath.trim() || null,
      });

      toast.success(`Created "${created.title}"`);
      await onCreated?.({ id: created.id, slug: created.slug, title: created.title });
      resetForm();
      onOpenChange(false);
      router.push(`/research/${created.slug}`);
    } catch (error) {
      setErrorMessage(extractErrorMessage(error, "Could not create research project."));
    } finally {
      setSubmitting(false);
    }
  }

  const detectedProvider = sourceDocUrl.trim() && isSafeExternalUrl(sourceDocUrl)
    ? getProviderLabel(sourceDocUrl)
    : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="md" showCloseButton={!submitting}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>New research project</DialogTitle>
            <DialogDescription>
              Organize manuscripts, files, references, and advising notes in one workspace.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            {errorMessage && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px]/[1.4] text-status-danger-text"
              >
                {errorMessage}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={titleId} required>
                Title
              </Label>
              <Input
                id={titleId}
                value={title}
                onChange={(event) => handleTitleChange(event.target.value)}
                placeholder="Transformer Models for Regional Rainfall Forecasting"
                maxLength={200}
                autoFocus
                disabled={submitting}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={slugId} required>
                  Slug
                </Label>
                <Input
                  id={slugId}
                  mono
                  value={slug}
                  onChange={(event) => {
                    setSlugTouched(true);
                    setSlug(event.target.value.toLowerCase());
                  }}
                  placeholder="rainfall-forecast-ml"
                  maxLength={80}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={statusId}>Status</Label>
                <select
                  id={statusId}
                  value={status}
                  onChange={(event) => handleStatusChange(event.target.value as ResearchStatus)}
                  disabled={submitting}
                  className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary transition-colors duration-150 focus-visible:border-accent-primary disabled:opacity-50"
                >
                  {RESEARCH_STATUSES.map((option) => (
                    <option key={option} value={option}>
                      {RESEARCH_STATUS_LABELS[option]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label
              htmlFor={focusId}
              className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5"
            >
              <input
                id={focusId}
                type="checkbox"
                checked={isPrimaryFocus}
                onChange={(event) => handlePrimaryFocusChange(event.target.checked)}
                disabled={submitting}
                className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block text-[13px]/[1.3] font-medium text-text-primary">
                  Set as Primary Focus
                </span>
                <span className="block text-[12px]/[1.35] text-text-muted">
                  Pins this project at the top of Dashboard and sets it as the default for local agent commands. Requires Active status.
                </span>
              </span>
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={sourceDocId}>Source Doc URL</Label>
                {detectedProvider && (
                  <span className="font-mono text-[11px] text-accent-primary">
                    {detectedProvider}
                  </span>
                )}
              </div>
              <Input
                id={sourceDocId}
                type="url"
                mono
                value={sourceDocUrl}
                onChange={(event) => setSourceDocUrl(event.target.value)}
                placeholder="https://docs.google.com/document/d/..."
                maxLength={2048}
                disabled={submitting}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={workspacePathId}>Workspace Path</Label>
                <Input
                  id={workspacePathId}
                  mono
                  value={workspacePath}
                  onChange={(event) => setWorkspacePath(event.target.value)}
                  placeholder="~/research/rainfall-forecast-ml"
                  maxLength={1024}
                  spellCheck={false}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={repoPathId}>Repo Path</Label>
                <Input
                  id={repoPathId}
                  mono
                  value={repoPath}
                  onChange={(event) => setRepoPath(event.target.value)}
                  placeholder="~/code/rainfall-forecast-ml"
                  maxLength={1024}
                  spellCheck={false}
                  disabled={submitting}
                />
              </div>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Creating…" : "Create Research"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
