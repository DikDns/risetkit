"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  ITEM_TYPE_OPTIONS,
  parseAuthorsInput,
  parseTagsInput,
} from "@/components/library/helpers";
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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/trpc/client";

type AddReferenceModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void | Promise<void>;
};

const INITIAL_FORM = {
  title: "",
  itemType: "journalArticle",
  authorsText: "",
  year: "",
  venue: "",
  volume: "",
  issue: "",
  pages: "",
  doi: "",
  url: "",
  tagsText: "",
  localPdfPath: "",
  abstract: "",
};

export function AddReferenceModal({ open, onOpenChange, onCreated }: AddReferenceModalProps) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(nextOpen: boolean) {
    if (submitting && !nextOpen) return;
    if (!nextOpen) {
      setForm(INITIAL_FORM);
      setError(null);
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setError("Title is required.");
      return;
    }

    const parsedYear = form.year.trim() ? Number.parseInt(form.year.trim(), 10) : null;
    if (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > 3000)) {
      setError("Year must be a valid 4-digit year.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.reference.upsert.mutate({
        title,
        itemType: form.itemType,
        authors: parseAuthorsInput(form.authorsText),
        year: parsedYear,
        venue: form.venue.trim() || null,
        volume: form.volume.trim() || null,
        issue: form.issue.trim() || null,
        pages: form.pages.trim() || null,
        doi: form.doi.trim() || null,
        url: form.url.trim() || null,
        tags: parseTagsInput(form.tagsText),
        localPdfPath: form.localPdfPath.trim() || null,
        abstract: form.abstract.trim() || null,
      });
      toast.success("Reference added to library.");
      setForm(INITIAL_FORM);
      await onCreated();
      onOpenChange(false);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not add reference."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="lg" showCloseButton={!submitting}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>Add Reference</DialogTitle>
            <DialogDescription>
              Create a local bibliographic entry in your shared library. You can push it to Zotero later from the Edit Reference drawer.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="add-ref-title" required>
                Title
              </Label>
              <Input
                id="add-ref-title"
                value={form.title}
                onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
                placeholder="Transformer Models for Regional Rainfall Forecasting"
                required
                disabled={submitting}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="add-ref-authors">Authors</Label>
                <Input
                  id="add-ref-authors"
                  value={form.authorsText}
                  onChange={(event) => setForm((prev) => ({ ...prev, authorsText: event.target.value }))}
                  placeholder="Vance, Elena; Chen, Mei"
                  disabled={submitting}
                />
                <p className="text-[11px] text-text-muted">Separate multiple authors with semicolons.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-year">Year</Label>
                <Input
                  id="add-ref-year"
                  value={form.year}
                  onChange={(event) => setForm((prev) => ({ ...prev, year: event.target.value }))}
                  placeholder="2025"
                  inputMode="numeric"
                  mono
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-type">Item Type</Label>
                <select
                  id="add-ref-type"
                  value={form.itemType}
                  onChange={(event) => setForm((prev) => ({ ...prev, itemType: event.target.value }))}
                  disabled={submitting}
                  className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary transition-colors duration-150 focus-visible:border-accent-primary disabled:opacity-50"
                >
                  {ITEM_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-venue">Venue / Journal</Label>
                <Input
                  id="add-ref-venue"
                  value={form.venue}
                  onChange={(event) => setForm((prev) => ({ ...prev, venue: event.target.value }))}
                  placeholder="IEEE Transactions on Geoscience"
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-volume">Volume</Label>
                <Input
                  id="add-ref-volume"
                  value={form.volume}
                  onChange={(event) => setForm((prev) => ({ ...prev, volume: event.target.value }))}
                  mono
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-issue">Issue</Label>
                <Input
                  id="add-ref-issue"
                  value={form.issue}
                  onChange={(event) => setForm((prev) => ({ ...prev, issue: event.target.value }))}
                  mono
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-pages">Pages</Label>
                <Input
                  id="add-ref-pages"
                  value={form.pages}
                  onChange={(event) => setForm((prev) => ({ ...prev, pages: event.target.value }))}
                  placeholder="104–118"
                  mono
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-doi">DOI</Label>
                <Input
                  id="add-ref-doi"
                  value={form.doi}
                  onChange={(event) => setForm((prev) => ({ ...prev, doi: event.target.value }))}
                  placeholder="10.1000/xyz123"
                  mono
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-url">Reference URL</Label>
                <Input
                  id="add-ref-url"
                  type="url"
                  value={form.url}
                  onChange={(event) => setForm((prev) => ({ ...prev, url: event.target.value }))}
                  placeholder="https://arxiv.org/abs/2401.00001"
                  mono
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-tags">Tags</Label>
                <Input
                  id="add-ref-tags"
                  value={form.tagsText}
                  onChange={(event) => setForm((prev) => ({ ...prev, tagsText: event.target.value }))}
                  placeholder="forecasting, transformer, hydrology"
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-ref-pdf">Local PDF Path</Label>
                <Input
                  id="add-ref-pdf"
                  value={form.localPdfPath}
                  onChange={(event) => setForm((prev) => ({ ...prev, localPdfPath: event.target.value }))}
                  placeholder="~/papers/vance-2025.pdf"
                  mono
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-ref-abstract">Abstract</Label>
              <Textarea
                id="add-ref-abstract"
                value={form.abstract}
                onChange={(event) => setForm((prev) => ({ ...prev, abstract: event.target.value }))}
                placeholder="Optional abstract text…"
                rows={4}
                disabled={submitting}
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
              >
                {error}
              </p>
            )}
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
              {submitting ? "Adding…" : "Add Reference"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
