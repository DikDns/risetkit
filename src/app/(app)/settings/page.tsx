import { SettingsClient } from "@/components/settings/settings-client";
import { loadSettingsPageData } from "@/server/loaders/workspace";

export default async function SettingsPage() {
  const { initialOverview, initialTokens, initialAuditLogs, initialZoteroStatus } =
    await loadSettingsPageData();

  return (
    <SettingsClient
      initialOverview={initialOverview}
      initialTokens={initialTokens}
      initialAuditLogs={initialAuditLogs}
      initialZoteroStatus={initialZoteroStatus}
    />
  );
}
