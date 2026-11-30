import { ARTIFACT_TYPE_LABELS, type Artifact } from "@/lib/research/artifacts";

export const MAX_CONTEXT_BUNDLE_CHARS = 6_000;
const CHARS_PER_TOKEN = 4;
const MAX_ABSTRACT_CHARS = 1_500;
const MAX_ADVISING_DECISIONS = 3;
const DEFAULT_MAX_OPEN_ACTIONS = 5;
const SECTION_SEPARATOR = "\n\n";
const ELLIPSIS = "…";

export interface ContextBundleResearch {
  title: string;
  slug: string;
  status: string;
  isPrimaryFocus: boolean;
  abstract: string;
  keywords: string[];
  sourceDocUrl: string | null;
  workspacePath: string | null;
  repoPath: string | null;
  zoteroCollectionKey: string | null;
  zoteroCollectionName: string | null;
}

export interface ContextBundleDecision {
  sessionDate?: string;
  text: string;
}

export interface ContextBundleAction {
  id: string;
  title: string;
  status: "open" | "in_progress";
  dueDate: string | null;
}

export interface ContextBundlePaper {
  id: string;
  title: string;
  type: string;
  status: string;
  refCount: number;
  sotaCount: number;
}

export interface ContextBundleInput {
  research: ContextBundleResearch;
  artifacts: readonly Artifact[];
  recentDecisions: readonly ContextBundleDecision[];
  openActions: readonly ContextBundleAction[];
  papers: readonly ContextBundlePaper[];
}

export interface ContextBundleOptions {
  maxChars?: number;
}

export interface ContextBundleResult {
  markdown: string;
  estimatedTokens: number;
  charCount: number;
  truncated: boolean;
}

export function estimateContextTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

function truncateInline(value: string, maxLength: number): { text: string; truncated: boolean } {
  if (value.length <= maxLength) return { text: value, truncated: false };
  if (maxLength <= ELLIPSIS.length) return { text: value.slice(0, maxLength), truncated: true };
  return { text: `${value.slice(0, maxLength - ELLIPSIS.length).trimEnd()}${ELLIPSIS}`, truncated: true };
}

function buildHeaderLines(research: ContextBundleResearch): string {
  const focusSuffix = research.isPrimaryFocus ? " · Primary Focus" : "";
  const lines = [
    `# ${research.title}`,
    `Slug: \`${research.slug}\` · Status: ${research.status}${focusSuffix}`,
  ];

  if (research.keywords.length > 0) {
    lines.push(`Keywords: ${research.keywords.join(", ")}`);
  }
  if (research.sourceDocUrl) {
    lines.push(`Source Document: ${research.sourceDocUrl}`);
  }
  if (research.workspacePath) {
    lines.push(`Workspace Path: \`${research.workspacePath}\``);
  }
  if (research.repoPath) {
    lines.push(`Repository Path: \`${research.repoPath}\``);
  }
  if (research.zoteroCollectionKey) {
    const label = research.zoteroCollectionName
      ? `${research.zoteroCollectionName} (\`${research.zoteroCollectionKey}\`)`
      : `\`${research.zoteroCollectionKey}\``;
    lines.push(`Zotero Collection: ${label}`);
  }

  return lines.join("\n");
}

function buildCoreSection(research: ContextBundleResearch, maxChars: number): { text: string; truncated: boolean } {
  const header = buildHeaderLines(research);
  if (header.length >= maxChars) {
    return truncateInline(header, maxChars);
  }

  const normalizedAbstract = research.abstract.trim().replace(/\n{3,}/g, "\n\n");
  if (!normalizedAbstract) {
    return { text: header, truncated: false };
  }

  const abstractPrefix = `${SECTION_SEPARATOR}## Abstract\n`;
  const remainingForAbstract = maxChars - header.length - abstractPrefix.length;
  if (remainingForAbstract <= 0) {
    return { text: header, truncated: true };
  }

  const abstractLimit = Math.min(MAX_ABSTRACT_CHARS, remainingForAbstract);
  const { text: conciseAbstract, truncated } = truncateInline(normalizedAbstract, abstractLimit);
  return { text: `${header}${abstractPrefix}${conciseAbstract}`, truncated };
}

function fitBulletSection<T>(
  heading: string,
  items: readonly T[],
  formatItem: (item: T) => string,
  remainingChars: number,
  overflowNoun: string,
  maxItems: number = items.length,
): { section: string; truncated: boolean } {
  if (items.length === 0) return { section: "", truncated: false };

  const prefix = `${SECTION_SEPARATOR}${heading}\n`;
  if (remainingChars <= prefix.length) {
    return { section: "", truncated: true };
  }

  const cap = Math.min(items.length, maxItems);
  const candidateLines = items.slice(0, cap).map(formatItem);
  const hiddenByCap = items.length - cap;

  const chosen: string[] = [];
  for (let index = 0; index < candidateLines.length; index++) {
    const nextChosen = [...chosen, candidateLines[index]];
    const remainingHidden = items.length - nextChosen.length;
    const overflowLine = remainingHidden > 0 ? `\n- +${remainingHidden} more ${overflowNoun}` : "";
    const candidate = `${prefix}${nextChosen.join("\n")}${overflowLine}`;
    if (candidate.length <= remainingChars) {
      chosen.push(candidateLines[index]);
    } else {
      break;
    }
  }

  const overflowCount = items.length - chosen.length;
  const overflowLine = overflowCount > 0 ? `- +${overflowCount} more ${overflowNoun}` : "";

  if (chosen.length === 0) {
    const fallback = `${prefix}${overflowLine}`;
    if (fallback.length <= remainingChars) {
      return { section: fallback, truncated: true };
    }
    return { section: "", truncated: true };
  }

  const body = overflowLine ? `${chosen.join("\n")}\n${overflowLine}` : chosen.join("\n");
  return {
    section: `${prefix}${body}`,
    truncated: overflowCount > 0 || hiddenByCap > 0,
  };
}

function formatArtifactLine(artifact: Artifact): string {
  const typeLabel = ARTIFACT_TYPE_LABELS[artifact.type];
  const noteSuffix = artifact.notes ? ` — ${artifact.notes}` : "";
  return `- [${typeLabel}] ${artifact.label}: \`${artifact.urlOrPath}\`${noteSuffix}`;
}

function formatDecisionLine(decision: ContextBundleDecision): string {
  const datePrefix = decision.sessionDate ? `[${decision.sessionDate}] ` : "";
  return `- ${datePrefix}${decision.text}`;
}

function formatActionLine(action: ContextBundleAction): string {
  const statusLabel = action.status === "in_progress" ? "in progress" : "open";
  const dueSuffix = action.dueDate ? ` (due ${action.dueDate})` : "";
  return `- [${statusLabel}] ${action.title}${dueSuffix}`;
}

function formatPaperLine(paper: ContextBundlePaper): string {
  return `- **${paper.title}** (${paper.type} · ${paper.status} · ${paper.refCount} refs · ${paper.sotaCount} SOTA)`;
}

export function buildContextBundle(
  input: ContextBundleInput,
  options: ContextBundleOptions = {},
): ContextBundleResult {
  const maxChars = options.maxChars ?? MAX_CONTEXT_BUNDLE_CHARS;
  const core = buildCoreSection(input.research, maxChars);

  let markdown = core.text;
  let truncated = core.truncated;

  const appendSection = <T>(
    heading: string,
    items: readonly T[],
    formatter: (item: T) => string,
    overflowNoun: string,
    maxItems?: number,
  ) => {
    const remaining = maxChars - markdown.length;
    const fitted = fitBulletSection(heading, items, formatter, remaining, overflowNoun, maxItems);
    if (fitted.section) {
      markdown += fitted.section;
    }
    if (fitted.truncated) {
      truncated = true;
    }
  };

  // Deterministic priority order:
  // 1. Header/paths/focus + concise abstract (already added)
  // 2. Curated Artifacts
  appendSection("## Files & Artifacts", input.artifacts, formatArtifactLine, "artifacts");
  // 3. Last 3 Advising Decisions & Open Actions (+N more)
  appendSection(
    "## Recent Advising Decisions",
    input.recentDecisions,
    formatDecisionLine,
    "decisions",
    MAX_ADVISING_DECISIONS,
  );
  appendSection(
    "## Open Action Items",
    input.openActions,
    formatActionLine,
    "open actions",
    DEFAULT_MAX_OPEN_ACTIONS,
  );
  // 4. Paper list with ref/SOTA counts
  appendSection("## Papers", input.papers, formatPaperLine, "papers");

  return {
    markdown,
    estimatedTokens: estimateContextTokens(markdown),
    charCount: markdown.length,
    truncated,
  };
}
