import { TRPCError } from "@trpc/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ResearchWorkspaceClient } from "@/components/research/research-workspace-client";
import { appRouter } from "@/server/api/root";
import { requireWebSession } from "@/server/auth";
import { db } from "@/server/db";

export default async function ResearchWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await requireWebSession();
  const [{ slug }, requestHeaders] = await Promise.all([params, headers()]);

  const caller = appRouter.createCaller({
    db,
    headers: requestHeaders,
    responseHeaders: new Headers(),
    auth: { type: "web_session", ...session },
    sessionToken: null,
  });

  let research;
  try {
    research = await caller.research.getBySlug({ slug });
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")
    ) {
      notFound();
    }
    throw error;
  }

  const [papersList, notes, actionsResult, zoteroStatus] = await Promise.all([
    caller.paper.list({ researchId: research.id }),
    caller.advising.listNotes({ researchId: research.id }),
    caller.advising.listActions({ researchId: research.id, includeDone: true }),
    caller.zotero.status(),
  ]);

  const paperSummaries = papersList.map((paper) => ({
    id: paper.id,
    title: paper.title,
    type: paper.type,
    status: paper.status,
    docUrl: paper.docUrl,
    refCount: paper.refCount,
    sotaCount: paper.sotaCount,
  }));

  return (
    <ResearchWorkspaceClient
      initialResearch={research}
      initialPapers={paperSummaries}
      initialNotes={notes}
      initialActions={actionsResult.items}
      initialActionCounts={actionsResult.counts}
      zoteroConnected={zoteroStatus.connected}
    />
  );
}
