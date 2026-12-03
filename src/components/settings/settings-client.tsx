"use client";

import { Clock, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ThemeToggle } from "@/components/preferences";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { useIdleLock } from "@/components/session/idle-lock-provider";
import { AgentSetupSection } from "@/components/settings/agent-setup-section";
import { ApiTokensCard, type ApiTokenItem } from "@/components/settings/api-tokens-card";
import { AuditLogCard, type AuditLogItem } from "@/components/settings/audit-log-card";
import { ChangePasswordModal } from "@/components/settings/change-password-modal";
import { ZoteroSection } from "@/components/settings/zotero-section";
import { formatTimestamp, type ZoteroStatusData } from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

type SettingsOverview = Awaited<ReturnType<typeof api.security.getOverview.query>>;

const IDLE_TIMEOUT_OPTIONS = [
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "60 min" },
  { minutes: 0, label: "Off" },
] as const;

const SETTINGS_SECTIONS = [
  { id: "security", label: "Security & Privacy" },
  { id: "zotero", label: "Zotero Integration" },
  { id: "agent-bridge", label: "Local Agent Setup" },
  { id: "appearance", label: "Appearance & Session" },
] as const;

export type SettingsClientProps = {
  initialOverview: SettingsOverview;
  initialTokens: ApiTokenItem[];
  initialAuditLogs: AuditLogItem[];
  initialZoteroStatus: ZoteroStatusData;
};

export function SettingsClient({
  initialOverview,
  initialTokens,
  initialAuditLogs,
  initialZoteroStatus,
}: SettingsClientProps) {
  const router = useRouter();
  const { lock, busy: locking } = useIdleLock();

  const [overview, setOverview] = useState<SettingsOverview>(initialOverview);
  const [tokens, setTokens] = useState<ApiTokenItem[]>(initialTokens);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(initialAuditLogs);
  const [zoteroStatus, setZoteroStatus] = useState<ZoteroStatusData>(initialZoteroStatus);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [updatingTimeout, setUpdatingTimeout] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const refreshAll = useCallback(async () => {
    const [nextOverview, nextTokens, nextLogs, nextZotero] = await Promise.all([
      api.security.getOverview.query(),
      api.security.listTokens.query(),
      api.security.listAuditLogs.query({ limit: 500 }),
      api.zotero.status.query(),
    ]);
    setOverview(nextOverview);
    setTokens(nextTokens);
    setAuditLogs(nextLogs);
    setZoteroStatus(nextZotero);
  }, []);

  async function handleIdleTimeoutChange(minutes: 0 | 15 | 30 | 60) {
    if (updatingTimeout || overview.idleTimeoutMinutes === minutes) return;
    setUpdatingTimeout(true);
    try {
      const updated = await api.security.setIdleTimeout.mutate({ minutes });
      setOverview((prev) => ({ ...prev, idleTimeoutMinutes: updated.idleTimeoutMinutes }));
      toast.success(
        minutes === 0
          ? "Inactivity auto-lock disabled"
          : `Idle auto-lock set to ${minutes} minutes`,
      );
      router.refresh();
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not update idle auto-lock."));
    } finally {
      setUpdatingTimeout(false);
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api.auth.logout.mutate();
      location.replace("/login");
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not sign out."));
      setSigningOut(false);
    }
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1200px] space-y-6">
      <header className="space-y-1">
        <h1 className="text-[22px]/[1.18] font-bold tracking-[-0.03em] text-text-primary">
          Settings
        </h1>
        <p className="text-[13px]/[1.45] text-text-muted">
          Manage workspace security, API tokens, Zotero integration, and appearance.
        </p>
      </header>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label="Settings sections"
          className="flex shrink-0 gap-1.5 overflow-x-auto pb-1 md:sticky md:top-16 md:w-[180px] md:flex-col md:overflow-visible md:pb-0"
        >
          {SETTINGS_SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="shrink-0 rounded-md border border-border-hairline bg-bg-surface px-3 py-1.5 text-[12px] font-medium text-text-muted transition-colors hover:bg-accent-wash hover:text-text-primary md:border-transparent md:bg-transparent md:px-2.5"
            >
              {section.label}
            </a>
          ))}
        </nav>

        <div className="min-w-0 flex-1 space-y-6">
          <section id="security" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col justify-between gap-4 rounded-md border border-border-hairline bg-bg-surface p-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck
                        size={15}
                        strokeWidth={1.75}
                        className="text-status-done-text"
                        aria-hidden="true"
                      />
                      <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
                        Data Encryption
                      </h2>
                    </div>
                    <StatusPill variant="done">Enabled</StatusPill>
                  </div>
                  <p className="text-[12px]/[1.5] text-text-muted">
                    Notes, abstracts, and API keys are encrypted before storage.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-3">
                  <span className="text-[12px] text-text-muted">
                    Password · Last changed {formatTimestamp(overview.passwordChangedAt)}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPasswordModalOpen(true)}
                  >
                    Change Password
                  </Button>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-4 rounded-md border border-border-hairline bg-bg-surface p-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock
                        size={15}
                        strokeWidth={1.75}
                        className="text-accent-primary"
                        aria-hidden="true"
                      />
                      <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
                        Idle Auto-Lock
                      </h2>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={locking}
                      onClick={() => lock()}
                    >
                      <LockKeyhole size={12} strokeWidth={1.75} aria-hidden="true" />
                      <span>{locking ? "Locking…" : "Lock Now"}</span>
                    </Button>
                  </div>

                  <div
                    role="group"
                    aria-label="Idle auto-lock timeout"
                    className="inline-flex max-w-full flex-wrap gap-0.5 rounded-md border border-border-hairline bg-bg-canvas p-1"
                  >
                    {IDLE_TIMEOUT_OPTIONS.map((option) => {
                      const active = overview.idleTimeoutMinutes === option.minutes;
                      return (
                        <button
                          key={option.minutes}
                          type="button"
                          aria-pressed={active}
                          disabled={updatingTimeout}
                          onClick={() => void handleIdleTimeoutChange(option.minutes)}
                          className={cn(
                            "rounded px-2.5 py-1 text-[12px] font-medium transition-colors duration-150 disabled:opacity-50",
                            active
                              ? "bg-accent-primary text-accent-on-primary"
                              : "text-text-muted hover:text-text-primary",
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[12px]/[1.45] text-text-muted">
                    Disables inactivity lock; sessions still expire after 7 days.
                  </p>
                </div>
              </div>
            </div>

            <ApiTokensCard tokens={tokens} onRefresh={refreshAll} />
            <AuditLogCard logs={auditLogs} />
          </section>

          <ZoteroSection status={zoteroStatus} onRefresh={refreshAll} />

          <AgentSetupSection activeTokenCount={overview.activeTokenCount} />

          <section
            id="appearance"
            className="space-y-4 rounded-md border border-border-hairline bg-bg-surface p-5"
          >
            <div className="space-y-1">
              <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
                Appearance &amp; Session
              </h2>
              <p className="text-[12px]/[1.45] text-text-muted">
                Choose your workspace color theme or end your browser session.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border-hairline pt-4">
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-medium text-text-primary">Theme</span>
                <ThemeToggle />
              </div>

              <Button
                type="button"
                variant="danger"
                size="md"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
              </Button>
            </div>
          </section>
        </div>
      </div>

      <ChangePasswordModal
        open={passwordModalOpen}
        onOpenChange={setPasswordModalOpen}
        onChanged={async () => {
          await refreshAll();
          router.refresh();
        }}
      />
    </div>
  );
}
