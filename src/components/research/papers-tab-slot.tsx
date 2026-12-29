"use client";

import { PapersTab, type PaperListItem } from "@/components/papers/papers-tab";

export type PapersTabSlotProps = {
  researchId: string;
  researchSlug: string;
  defaultZoteroCollectionName?: string | null;
  initialPapers?: readonly PaperListItem[];
  onPapersChange?: (papers: readonly PaperListItem[] | undefined) => void;
};

export function PapersTabSlot({
  researchId,
  researchSlug,
  defaultZoteroCollectionName,
  initialPapers,
  onPapersChange,
}: PapersTabSlotProps) {
  return (
    <PapersTab
      researchId={researchId}
      researchSlug={researchSlug}
      defaultZoteroCollectionName={defaultZoteroCollectionName}
      initialPapers={initialPapers}
      onPapersChange={onPapersChange}
    />
  );
}
