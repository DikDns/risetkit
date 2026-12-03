"use client";

import {
  ArrowUpRight,
  FileCode2,
  FileText,
  FolderOpen,
  GitBranch,
  Link2,
  Pencil,
  Plus,
  Presentation,
  Shapes,
  Trash2,
} from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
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
import { Textarea } from "@/components/ui/textarea";
import { toSafeExternalUrl } from "@/lib/provider-label";
import {
  ARTIFACT_TYPE_LABELS,
  ARTIFACT_TYPES,
  isSafeUrlOrPath,
  type Artifact,
  type ArtifactType,
} from "@/lib/research/artifacts";
import { api } from "@/trpc/client";

type ArtifactFilter = ArtifactType | "all";

function ArtifactTypeIcon({ type }: { type: ArtifactType }) {
  const props = { size: 13, strokeWidth: 1.75, "aria-hidden": true as const };
  switch (type) {
    case "drawio":
      return <Shapes {...props} />;
    case "cloud_doc":
      return <FileText {...props} />;
    case "slides":
      return <Presentation {...props} />;
    case "pdf_folder":
      return <FolderOpen {...props} />;
    case "repo":
      return <GitBranch {...props} />;
    case "link":
      return <Link2 {...props} />;
    case "other":
      return <FileCode2 {...props} />;
  }
}

export type ArtifactsPanelProps = {
  researchId: string;
  artifacts: readonly Artifact[];
  onArtifactsChange: (nextArtifacts: Artifact[]) => void;
};

export function ArtifactsPanel({
  researchId,
  artifacts,
  onArtifactsChange,
}: ArtifactsPanelProps) {
  const [filterType, setFilterType] = useState<ArtifactFilter>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingArtifact, setEditingArtifact] = useState<Artifact | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Artifact | null>(null);
  const [deleting, setDeleting] = useState(false);

  const labelId = useId();
  const typeId = useId();
  const urlId = useId();
  const notesId = useId();

  const [label, setLabel] = useState("");
  const [type, setType] = useState<ArtifactType>("cloud_doc");
  const [urlOrPath, setUrlOrPath] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const visibleArtifacts = useMemo(
    () =>
      filterType === "all"
        ? artifacts
        : artifacts.filter((item) => item.type === filterType),
    [artifacts, filterType],
  );

  function openAddModal() {
    setEditingArtifact(null);
    setLabel("");
    setType("cloud_doc");
    setUrlOrPath("");
    setNotes("");
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(artifact: Artifact) {
    setEditingArtifact(artifact);
    setLabel(artifact.label);
    setType(artifact.type);
    setUrlOrPath(artifact.urlOrPath);
    setNotes(artifact.notes ?? "");
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    const trimmedLabel = label.trim();
    const trimmedUrlOrPath = urlOrPath.trim();
    if (!trimmedLabel) {
      setFormError("Label is required.");
      return;
    }
    if (!trimmedUrlOrPath || !isSafeUrlOrPath(trimmedUrlOrPath)) {
      setFormError("Provide a valid http(s) URL or local path.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const result = await api.research.upsertArtifact.mutate({
        researchId,
        artifact: {
          id: editingArtifact?.id,
          label: trimmedLabel,
          type,
          urlOrPath: trimmedUrlOrPath,
          notes: notes.trim() || null,
        },
      });
      onArtifactsChange(result.artifacts);
      setModalOpen(false);
      toast.success(editingArtifact ? "Artifact updated" : "Artifact added");
    } catch (error) {
      setFormError(extractErrorMessage(error, "Could not save artifact."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const result = await api.research.deleteArtifact.mutate({
        researchId,
        artifactId: deleteTarget.id,
      });
      onArtifactsChange(result.artifacts);
      setDeleteTarget(null);
      toast.success("Artifact removed");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not remove artifact."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      aria-labelledby="files-artifacts-heading"
      className="rounded-md border border-border-hairline bg-bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="files-artifacts-heading"
          className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary"
        >
          Files &amp; Artifacts{" "}
          <span className="font-mono text-[12px] font-normal text-text-muted">
            ({artifacts.length})
          </span>
        </h2>
        <Button variant="secondary" size="sm" onClick={openAddModal}>
          <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>Add Artifact</span>
        </Button>
      </div>

      <div
        role="group"
        aria-label="Filter artifacts by type"
        className="mt-3 flex flex-wrap items-center gap-1.5"
      >
        <button
          type="button"
          aria-pressed={filterType === "all"}
          onClick={() => setFilterType("all")}
          className={cn(
            "rounded-[12px] border px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-150",
            filterType === "all"
              ? "border-accent-primary bg-accent-wash text-accent-primary"
              : "border-border-hairline bg-bg-canvas text-text-muted hover:text-text-primary",
          )}
        >
          All
        </button>
        {ARTIFACT_TYPES.map((artifactType) => {
          const active = filterType === artifactType;
          return (
            <button
              key={artifactType}
              type="button"
              aria-pressed={active}
              onClick={() => setFilterType(artifactType)}
              className={cn(
                "rounded-[12px] border px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-150",
                active
                  ? "border-accent-primary bg-accent-wash text-accent-primary"
                  : "border-border-hairline bg-bg-canvas text-text-muted hover:text-text-primary",
              )}
            >
              {ARTIFACT_TYPE_LABELS[artifactType]}
            </button>
          );
        })}
      </div>

      {visibleArtifacts.length === 0 ? (
        <div className="mt-4 rounded-md border border-dashed border-border-hairline bg-bg-canvas px-4 py-6 text-center">
          <p className="text-[13px] font-medium text-text-primary">
            {artifacts.length === 0
              ? "No files or artifacts linked yet"
              : `No ${ARTIFACT_TYPE_LABELS[filterType as ArtifactType]} artifacts`}
          </p>
          <p className="mt-1 text-[12px] text-text-muted">
            {artifacts.length === 0
              ? "Link diagrams, cloud docs, slide decks, PDF folders, or code repositories so both you and your agent know what matters."
              : "Try switching back to All or add a new artifact."}
          </p>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-border-hairline rounded-md border border-border-hairline bg-bg-canvas">
          {visibleArtifacts.map((artifact) => {
            const safeUrl = toSafeExternalUrl(artifact.urlOrPath);
            return (
              <li key={artifact.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill variant="neutral" className="gap-1">
                      <ArtifactTypeIcon type={artifact.type} />
                      <span>{ARTIFACT_TYPE_LABELS[artifact.type]}</span>
                    </StatusPill>
                    <span className="truncate text-[13px]/[1.35] font-semibold text-text-primary">
                      {artifact.label}
                    </span>
                  </div>

                  <p className="truncate font-mono text-[11px] text-text-muted">
                    {artifact.urlOrPath}
                  </p>

                  {artifact.notes && (
                    <p className="line-clamp-2 text-[12px]/[1.4] text-text-muted">
                      {artifact.notes}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {safeUrl ? (
                    <Button variant="secondary" size="sm" asChild>
                      <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                        <span>Open</span>
                        <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden="true" />
                      </a>
                    </Button>
                  ) : (
                    <CopyButton
                      value={artifact.urlOrPath}
                      label="Copy path"
                      copiedLabel="Copied"
                      variant="secondary"
                      size="sm"
                      toastMessage="Path copied"
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${artifact.label}`}
                    title="Edit artifact"
                    onClick={() => openEditModal(artifact)}
                  >
                    <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${artifact.label}`}
                    title="Delete artifact"
                    onClick={() => setDeleteTarget(artifact)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} className="text-status-danger-text" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={modalOpen} onOpenChange={(next) => !saving && setModalOpen(next)}>
        <DialogContent size="md" showCloseButton={!saving}>
          <form onSubmit={(event) => void handleSave(event)}>
            <DialogHeader>
              <DialogTitle>{editingArtifact ? "Edit artifact" : "Add artifact"}</DialogTitle>
              <DialogDescription>
                Save a link or local path with a short note explaining why it is relevant.
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4">
              {formError && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
                >
                  {formError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={labelId} required>
                    Label
                  </Label>
                  <Input
                    id={labelId}
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder="System Architecture Diagram"
                    maxLength={160}
                    autoFocus
                    disabled={saving}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={typeId}>Type</Label>
                  <select
                    id={typeId}
                    value={type}
                    onChange={(event) => setType(event.target.value as ArtifactType)}
                    disabled={saving}
                    className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary focus-visible:border-accent-primary disabled:opacity-50"
                  >
                    {ARTIFACT_TYPES.map((option) => (
                      <option key={option} value={option}>
                        {ARTIFACT_TYPE_LABELS[option]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={urlId} required>
                  URL or local path
                </Label>
                <Input
                  id={urlId}
                  mono
                  value={urlOrPath}
                  onChange={(event) => setUrlOrPath(event.target.value)}
                  placeholder="https://drive.google.com/... or ~/research/figures/architecture.drawio"
                  maxLength={2048}
                  spellCheck={false}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={notesId}>Relevance note</Label>
                <Textarea
                  id={notesId}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Approved pipeline figure used in Chapter 3 methodology."
                  rows={3}
                  maxLength={500}
                  disabled={saving}
                />
              </div>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving…" : editingArtifact ? "Save Artifact" : "Add Artifact"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Remove artifact"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.label}" from this research project? The underlying file or link itself will not be deleted.`
            : undefined
        }
        confirmLabel="Remove"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </section>
  );
}
