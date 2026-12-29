import { PaperWorkspaceClient } from "@/components/sota/paper-workspace-client";
import { loadPaperWorkspacePageData } from "@/server/loaders/workspace";

export default async function PaperWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string; paperId: string }>;
}) {
  const { slug, paperId } = await params;
  const { paper, paperRefs, zoteroConnected } = await loadPaperWorkspacePageData(slug, paperId);

  return (
    <PaperWorkspaceClient
      initialPaper={paper}
      initialReferences={paperRefs}
      zoteroConnected={zoteroConnected}
    />
  );
}
