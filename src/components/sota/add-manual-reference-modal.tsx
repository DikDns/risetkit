"use client";

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage, SELECT_FIELD_CLASS } from "@/components/papers/paper-constants";
import type { Author } from "@/components/sota/sota-types";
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
import { isSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

const ITEM_TYPE_OPTIONS = [
  { value: "journalArticle", label: "Journal Article" },
  { value: "conferencePaper", label: "Conference Paper" },
  { value: "preprint", label: "Preprint" },
  { value: "book", label: "Book" },
  { value: "bookSection", label: "Book Section" },
  { value: "thesis", label: "Thesis" },
  { value: "report", label: "Report" },
  { value: "document", label: "Document" },
] as const;

function parseAuthors(raw: string): Author[] {
  return raw
    .split(/[;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      if (part.includes(",")) {
        const [lastPart, ...rest] = part.split(",");
        return {
          lastName: lastPart?.trim() || "Unknown",
          ...(rest.join(",").trim() ? { firstName: rest.join(",").trim() } : {}),
          creatorType: "author",
        };
      }
      const words = part.split(/\s+/).filter(Boolean);
      if (words.length === 1) {
        return { lastName: words[0]!, creatorType: "author" };
      }
      return {
        firstName: words.slice(0, -1).join(" "),
        lastName: words[words.length - 1]!,
        creatorType: "author",
      };
    });
}

export type AddManualReferenceModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  onAdded: () => Promise<void>;
};

export function AddManualReferenceModal(props: AddManualReferenceModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <AddManualReferenceModalBody key={props.paperId} {...props} />;
}

function AddManualReferenceModalBody({
  open,
  onOpenChange,
  paperId,
  onAdded,
}: AddManualReferenceModalProps) {
  const titleId = useId();
  const authorsId = useId();
  const yearId = useId();
  const itemTypeId = useId();
  const venueId = useId();
  const doiId = useId();
  const urlId = useId();
  const pdfId = useId();

  const [title, setTitle] = useState("");
  const [authorsText, setAuthorsText] = useState("");
  const [yearText, setYearText] = useState("");
  const [itemType, setItemType] = useState("journalArticle");
  const [venue, setVenue] = useState("");
  const [doi, setDoi] = useState("");
  const [url, setUrl] = useState("");
  const [localPdfPath, setLocalPdfPath] = useState("");
  const [includeInSota, setIncludeInSota] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Title is required.");
      return;
    }

    const parsedYear = yearText.trim() ? Number.parseInt(yearText.trim(), 10) : null;
    if (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > 3000)) {
      setError("Year must be a 4-digit integer.");
      return;
    }

    const trimmedUrl = url.trim();
    if (trimmedUrl && !isSafeExternalUrl(trimmedUrl)) {
      setError("URL must start with http:// or https://.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const ref = await api.reference.upsert.mutate({
        title: trimmedTitle,
        itemType,
        authors: parseAuthors(authorsText),
        year: parsedYear,
        venue: venue.trim() || null,
        doi: doi.trim() || null,
        url: trimmedUrl || null,
        localPdfPath: localPdfPath.trim() || null,
      });

      await api.reference.link.mutate({
        paperId,
        referenceId: ref.id,
        inSotaTable: includeInSota,
      });

      toast.success(`Added and linked "${ref.title}"`);
      await onAdded();
      onOpenChange(false);
    } catch (cause) {
      setError(extractErrorMessage(cause, "Could not add reference."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent size="md" showCloseButton={!saving}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>Add Manual Reference</DialogTitle>
            <DialogDescription>
              Create a local reference in your shared Reference Library and link it to this paper.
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
              <Label htmlFor={titleId} required>
                Title
              </Label>
              <Input
                id={titleId}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Spatio-Temporal Transformers for Precipitation Forecasting"
                maxLength={500}
                autoFocus
                disabled={saving}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={authorsId}>Authors (semicolon-separated)</Label>
              <Input
                id={authorsId}
                value={authorsText}
                onChange={(event) => setAuthorsText(event.target.value)}
                placeholder="Smith, Alice; Lee, Jordan"
                disabled={saving}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={itemTypeId}>Item Type</Label>
                <select
                  id={itemTypeId}
                  value={itemType}
                  onChange={(event) => setItemType(event.target.value)}
                  disabled={saving}
                  className={SELECT_FIELD_CLASS}
                >
                  {ITEM_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={yearId}>Year</Label>
                <Input
                  id={yearId}
                  mono
                  inputMode="numeric"
                  value={yearText}
                  onChange={(event) => setYearText(event.target.value)}
                  placeholder="2025"
                  disabled={saving}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={venueId}>Venue</Label>
                <Input
                  id={venueId}
                  value={venue}
                  onChange={(event) => setVenue(event.target.value)}
                  placeholder="NeurIPS 2025"
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={doiId}>DOI</Label>
                <Input
                  id={doiId}
                  mono
                  value={doi}
                  onChange={(event) => setDoi(event.target.value)}
                  placeholder="10.1000/example.2025"
                  disabled={saving}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={urlId}>URL</Label>
                <Input
                  id={urlId}
                  type="url"
                  mono
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://arxiv.org/abs/..."
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={pdfId}>Local PDF Path</Label>
                <Input
                  id={pdfId}
                  mono
                  value={localPdfPath}
                  onChange={(event) => setLocalPdfPath(event.target.value)}
                  placeholder="~/Papers/smith-2025.pdf"
                  disabled={saving}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-[12px] text-text-primary">
              <input
                type="checkbox"
                checked={includeInSota}
                onChange={(event) => setIncludeInSota(event.target.checked)}
                disabled={saving}
                className="size-4 rounded border-border-hairline accent-accent-primary"
              />
              <span>Include immediately in SOTA Table</span>
            </label>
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
              {saving ? "Saving…" : "Add Reference"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
