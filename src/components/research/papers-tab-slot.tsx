"use client";

import { PapersTab } from "@/components/papers/papers-tab";

export type PapersTabSlotProps = {
  researchId: string;
  researchSlug: string;
  defaultZoteroCollectionName?: string | null;
};

export function PapersTabSlot({
  researchId,
  researchSlug,
  defaultZoteroCollectionName,
}: PapersTabSlotProps) {
  return (
    <PapersTab
      researchId={researchId}
      researchSlug={researchSlug}
      defaultZoteroCollectionName={defaultZoteroCollectionName}
    />
  );
}
