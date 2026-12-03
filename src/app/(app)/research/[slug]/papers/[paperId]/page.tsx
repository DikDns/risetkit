import { TRPCError } from "@trpc/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { PaperWorkspaceClient } from "@/components/sota/paper-workspace-client";
import { appRouter } from "@/server/api/root";
import { requireWebSession } from "@/server/auth";
import { db } from "@/server/db";

export default async function PaperWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string; paperId: string }>;
}) {
  const session = await requireWebSession();
  const [{ slug, paperId }, requestHeaders] = await Promise.all([params, headers()]);

  const caller = appRouter.createCaller({
    db,
    headers: requestHeaders,
    responseHeaders: new Headers(),
    auth: { type: "web_session", ...session },
    sessionToken: null,
  });

  let paper;
  try {
    paper = await caller.paper.get({ id: paperId });
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")
    ) {
      notFound();
    }
    throw error;
  }

  if (paper.research.slug !== slug) {
    notFound();
  }

  const [paperRefs, zoteroStatus] = await Promise.all([
    caller.reference.listForPaper({ paperId: paper.id }),
    caller.zotero.status(),
  ]);

  return (
    <PaperWorkspaceClient
      initialPaper={paper}
      initialReferences={paperRefs}
      zoteroConnected={zoteroStatus.connected}
    />
  );
}
