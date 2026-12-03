import { headers } from "next/headers";
import { SettingsClient } from "@/components/settings/settings-client";
import { appRouter } from "@/server/api/root";
import { requireWebSession } from "@/server/auth";
import { db } from "@/server/db";

export default async function SettingsPage() {
  const session = await requireWebSession();
  const requestHeaders = await headers();

  const caller = appRouter.createCaller({
    db,
    headers: requestHeaders,
    responseHeaders: new Headers(),
    auth: { type: "web_session", ...session },
    sessionToken: null,
  });

  const [initialOverview, initialTokens, initialAuditLogs, initialZoteroStatus] = await Promise.all([
    caller.security.getOverview(),
    caller.security.listTokens(),
    caller.security.listAuditLogs({ limit: 500 }),
    caller.zotero.status(),
  ]);

  return (
    <SettingsClient
      initialOverview={initialOverview}
      initialTokens={initialTokens}
      initialAuditLogs={initialAuditLogs}
      initialZoteroStatus={initialZoteroStatus}
    />
  );
}
