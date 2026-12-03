import { headers } from "next/headers";
import { LIBRARY_PAGE_SIZE } from "@/components/library/helpers";
import { LibraryClient } from "@/components/library/library-client";
import { appRouter } from "@/server/api/root";
import { requireWebSession } from "@/server/auth";
import { db } from "@/server/db";

export default async function LibraryPage() {
  const session = await requireWebSession();
  const requestHeaders = await headers();

  const caller = appRouter.createCaller({
    db,
    headers: requestHeaders,
    responseHeaders: new Headers(),
    auth: { type: "web_session", ...session },
    sessionToken: null,
  });

  const [initialData, zoteroStatus] = await Promise.all([
    caller.reference.listLibrary({ limit: LIBRARY_PAGE_SIZE, offset: 0, facet: "all" }),
    caller.zotero.status(),
  ]);

  return (
    <LibraryClient
      initialData={initialData}
      zoteroConnected={zoteroStatus.connected}
    />
  );
}
