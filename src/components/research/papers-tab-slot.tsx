"use client";

import { PapersTab, type PaperListItem } from "@/components/papers/papers-tab";

export type PapersTabSlotProps = {
  researchId: string;
  researchSlug: string;
  defaultZoteroCollectionName?: string | null;
  initialPapers?: readonly PaperListItem[];
};

export function PapersTabSlot({
  researchId,
  researchSlug,
  defaultZoteroCollectionName,
  initialPapers,
}: PapersTabSlotProps) {
  return (
    <PapersTab
      researchId={researchId}
      researchSlug={researchSlug}
      defaultZoteroCollectionName={defaultZoteroCollectionName}
      initialPapers={initialPapers}
    />
  );
}
