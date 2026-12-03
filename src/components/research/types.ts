import type { ActionStatus, ResearchStatus } from "@/components/research/format-helpers";
import type { Artifact } from "@/lib/research/artifacts";

export type ResearchDetail = {
  id: string;
  slug: string;
  title: string;
  abstract: string;
  abstractExcerpt: string;
  keywords: string[];
  status: ResearchStatus;
  isPrimaryFocus: boolean;
  sourceDocUrl: string | null;
  workspacePath: string | null;
  repoPath: string | null;
  zoteroCollectionKey: string | null;
  zoteroCollectionName: string | null;
  artifacts: Artifact[];
  artifactCount: number;
  paperCount: number;
  openActionCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PaperSummary = {
  id: string;
  title: string;
  type: string;
  status: string;
  docUrl: string | null;
  refCount: number;
  sotaCount: number;
};

export type AdvisingActionItem = {
  id: string;
  advisingNoteId: string | null;
  researchId: string;
  title: string;
  status: ActionStatus;
  dueDate: string | null;
  completedAt: Date | null;
  createdVia: "web" | "api_token";
  actorLabel: string | null;
  createdAt: Date;
  updatedAt: Date;
  note?: {
    id: string;
    sessionDate: string;
    title: string;
  } | null;
};

export type AdvisingActionCounts = {
  open: number;
  inProgress: number;
  done: number;
  openTotal: number;
};

export type AdvisingNoteItem = {
  id: string;
  researchId: string;
  paperId: string | null;
  paperTitle: string | null;
  sessionDate: string;
  title: string;
  advisor: string | null;
  summary: string;
  decisions: string[];
  createdVia: "web" | "api_token";
  actorLabel: string | null;
  clientRequestId: string | null;
  createdAt: Date;
  updatedAt: Date;
  actionItems: AdvisingActionItem[];
};
