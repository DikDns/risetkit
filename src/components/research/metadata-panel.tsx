"use client";

import { Plus, RotateCcw, Save, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage, SLUG_PATTERN } from "@/components/research/format-helpers";
import type { ResearchDetail } from "@/components/research/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarkdownEditorField } from "@/components/ui/markdown-preview";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

export type MetadataPanelProps = {
  research: ResearchDetail;
  onSaved: (updated: ResearchDetail) => void;
  onRefreshSidebar: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
};

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

export function MetadataPanel({
  research,
  onSaved,
  onRefreshSidebar,
  onDirtyChange,
}: MetadataPanelProps) {
  const router = useRouter();
  const titleId = useId();
  const slugId = useId();
  const keywordInputId = useId();

  const [title, setTitle] = useState(research.title);
  const [slug, setSlug] = useState(research.slug);
  const [keywords, setKeywords] = useState<string[]>(research.keywords);
  const [keywordDraft, setKeywordDraft] = useState("");
  const [abstract, setAbstract] = useState(research.abstract);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [prevResearchSnapshot, setPrevResearchSnapshot] = useState({
    id: research.id,
    title: research.title,
    slug: research.slug,
    keywords: research.keywords,
    abstract: research.abstract,
  });
  if (
    prevResearchSnapshot.id !== research.id ||
    prevResearchSnapshot.title !== research.title ||
    prevResearchSnapshot.slug !== research.slug ||
    prevResearchSnapshot.abstract !== research.abstract ||
    !arraysEqual(prevResearchSnapshot.keywords, research.keywords)
  ) {
    setPrevResearchSnapshot({
      id: research.id,
      title: research.title,
      slug: research.slug,
      keywords: research.keywords,
      abstract: research.abstract,
    });
    setTitle(research.title);
    setSlug(research.slug);
    setKeywords(research.keywords);
    setAbstract(research.abstract);
    setErrorMessage(null);
  }

  const isDirty = useMemo(() => {
    return (
      title !== research.title ||
      slug !== research.slug ||
      abstract !== research.abstract ||
      !arraysEqual(keywords, research.keywords)
    );
  }, [title, slug, abstract, keywords, research.title, research.slug, research.abstract, research.keywords]);

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  function addKeyword(raw: string) {
    const pieces = raw
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (pieces.length === 0) return;

    setKeywords((prev) => {
      const existingLower = new Set(prev.map((item) => item.toLowerCase()));
      const next = [...prev];
      for (const piece of pieces) {
        const lower = piece.toLowerCase();
        if (!existingLower.has(lower) && next.length < 50) {
          existingLower.add(lower);
          next.push(piece);
        }
      }
      return next;
    });
    setKeywordDraft("");
  }

  function handleKeywordKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addKeyword(keywordDraft);
    }
  }

  function removeKeyword(target: string) {
    setKeywords((prev) => prev.filter((item) => item !== target));
  }

  function handleDiscard() {
    setTitle(research.title);
    setSlug(research.slug);
    setKeywords(research.keywords);
    setKeywordDraft("");
    setAbstract(research.abstract);
    setErrorMessage(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || !isDirty) return;

    const trimmedTitle = title.trim();
    const trimmedSlug = slug.trim().toLowerCase();

    if (!trimmedTitle) {
      setErrorMessage("Title is required.");
      return;
    }
    if (!SLUG_PATTERN.test(trimmedSlug)) {
      setErrorMessage("Slug must be lowercase kebab-case (letters, numbers, and hyphens).");
      return;
    }

    const finalKeywords = keywordDraft.trim()
      ? Array.from(new Set([...keywords, keywordDraft.trim()]))
      : keywords;

    setSaving(true);
    setErrorMessage(null);
    const previousSlug = research.slug;
    const previousTitle = research.title;

    try {
      const updated = await api.research.update.mutate({
        id: research.id,
        title: trimmedTitle,
        slug: trimmedSlug,
        keywords: finalKeywords,
        abstract,
      });

      setKeywordDraft("");
      onSaved(updated);
      onDirtyChange(false);

      if (updated.slug !== previousSlug) {
        await onRefreshSidebar();
        toast.success("Changes saved · Workspace URL updated");
        router.replace(`/research/${updated.slug}`);
      } else {
        if (updated.title !== previousTitle) {
          await onRefreshSidebar();
        }
        toast.success("Research details saved");
      }
    } catch (error) {
      setErrorMessage(extractErrorMessage(error, "Could not save changes."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="research-metadata-heading"
      className="rounded-md border border-border-hairline bg-bg-surface p-4"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2
              id="research-metadata-heading"
              className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary"
            >
              Research Metadata &amp; Abstract
            </h2>
            {isDirty && <StatusPill variant="pending">Unsaved changes</StatusPill>}
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={handleDiscard}
              >
                <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Discard</span>
              </Button>
            )}
            <Button type="submit" variant="primary" size="sm" disabled={!isDirty || saving}>
              <Save size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{saving ? "Saving…" : "Save changes"}</span>
            </Button>
          </div>
        </div>

        {errorMessage && (
          <p
            role="alert"
            className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
          >
            {errorMessage}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={titleId} required>
              Title
            </Label>
            <Input
              id={titleId}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={slugId} required>
              Slug
            </Label>
            <Input
              id={slugId}
              mono
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase())}
              maxLength={80}
              spellCheck={false}
              autoComplete="off"
              disabled={saving}
            />
            {slug !== research.slug && (
              <p className="text-[11px] text-status-pending-text">
                Renaming the slug updates this workspace URL immediately. Old bookmarks will return 404.
              </p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={keywordInputId}>Keywords</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {keywords.map((keyword) => (
              <span
                key={keyword}
                className="inline-flex items-center gap-1 rounded border border-border-hairline bg-bg-canvas px-2 py-0.5 text-[12px] text-text-primary"
              >
                <span>{keyword}</span>
                <button
                  type="button"
                  aria-label={`Remove keyword ${keyword}`}
                  disabled={saving}
                  onClick={() => removeKeyword(keyword)}
                  className="text-text-muted transition-colors hover:text-text-primary"
                >
                  <X size={11} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Input
              id={keywordInputId}
              value={keywordDraft}
              onChange={(event) => setKeywordDraft(event.target.value)}
              onKeyDown={handleKeywordKeyDown}
              placeholder="Add keyword and press Enter…"
              maxLength={80}
              disabled={saving}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving || !keywordDraft.trim()}
              onClick={() => addKeyword(keywordDraft)}
            >
              <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Add</span>
            </Button>
          </div>
        </div>

        <MarkdownEditorField
          label="Abstract"
          value={abstract}
          onChange={setAbstract}
          rows={8}
          disabled={saving}
          placeholder="Write the research abstract or problem statement in Markdown…"
          emptyPreviewText="No abstract written yet."
        />
      </form>
    </section>
  );
}
