import { LIBRARY_PAGE_SIZE } from "@/components/library/helpers";
import { LibraryClient } from "@/components/library/library-client";
import { loadLibraryPageData } from "@/server/loaders/workspace";

export default async function LibraryPage() {
  const { initialData, zoteroConnected } = await loadLibraryPageData(LIBRARY_PAGE_SIZE);

  return (
    <LibraryClient
      initialData={initialData}
      zoteroConnected={zoteroConnected}
    />
  );
}
