"use client";

import { Clock, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ThemeToggle } from "@/components/preferences";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { useIdleLock } from "@/components/session/idle-lock-provider";
import { AgentSetupSection } from "@/components/settings/agent-setup-section";
import { ApiTokensCard, type ApiTokenItem } from "@/components/settings/api-tokens-card";
import { AuditLogCard, type AuditLogItem } from "@/components/settings/audit-log-card";
import { ZoteroSection } from "@/components/settings/zotero-section";
import { formatTimestamp, type ZoteroStatusData } from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

const ChangePasswordModal = dynamic(
  () => import("@/components/settings/change-password-modal").then((m) => m.ChangePasswordModal),
  { ssr: false },
);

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
    <div className="flex flex-1 flex-col bg-bg-workplane">
      <header className="border-b border-border-rule px-4 py-4 sm:px-6">
        <h1 className="text-[22px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
          Settings
        </h1>
        <p className="mt-0.5 text-[13px] text-text-muted">
          Owner credentials, Zotero sync credentials, API tokens, and session lock.
        </p>
      </header>

      <div className="grid flex-1 grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav
          aria-label="Settings sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-border-rule bg-bg-workplane-subtle px-3 py-2.5 md:sticky md:top-11 md:h-[calc(100dvh-2.75rem)] md:flex-col md:overflow-visible md:border-r md:border-b-0 md:p-3"
        >
          {SETTINGS_SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="shrink-0 rounded px-2.5 py-1.5 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-bg-frame hover:text-text-primary"
            >
              {section.label}
            </a>
          ))}
        </nav>

        <div className="min-w-0 max-w-[820px] divide-y divide-border-rule px-4 py-2 sm:px-7">
          <section id="security" className="divide-y divide-border-rule">
            <div className="grid grid-cols-1 gap-3 py-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6">
              <div>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck
                    size={14}
                    strokeWidth={1.75}
                    className="text-status-done-text"
                    aria-hidden="true"
                  />
                  <h2 className="text-[14px]/[1.3] font-semibold text-text-primary">
                    Data Encryption
                  </h2>
                </div>
                <p className="mt-1 text-[12px]/[1.45] text-text-muted">
                  Notes, abstracts, and API keys are encrypted before storage.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <div>
                  <StatusPill variant="done">Enabled</StatusPill>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-rule pt-3">
                  <span className="text-[12.5px] text-text-muted">
                    Password changed {formatTimestamp(overview.passwordChangedAt)}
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
            </div>

            <div className="grid grid-cols-1 gap-3 py-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6">
              <div>
                <div className="flex items-center gap-1.5">
                  <Clock
                    size={14}
                    strokeWidth={1.75}
                    className="text-accent-primary"
                    aria-hidden="true"
                  />
                  <h2 className="text-[14px]/[1.3] font-semibold text-text-primary">
                    Idle Auto-Lock
                  </h2>
                </div>
                <p className="mt-1 text-[12px]/[1.45] text-text-muted">
                  Flushes pending SOTA edits before locking; sessions expire after 7 days.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="group"
                  aria-label="Idle auto-lock timeout"
                  className="inline-flex max-w-full flex-wrap gap-0.5 rounded border border-border-rule bg-bg-frame p-0.5"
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
                          "rounded-[3px] border px-2.5 py-1 text-[12px] font-medium transition-colors duration-120 disabled:opacity-50",
                          active
                            ? "border-accent-primary bg-accent-primary text-accent-on-primary"
                            : "border-transparent text-text-muted hover:text-text-primary",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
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
            </div>

            <ApiTokensCard tokens={tokens} onRefresh={refreshAll} />
            <AuditLogCard logs={auditLogs} />
          </section>

          <ZoteroSection status={zoteroStatus} onRefresh={refreshAll} />

          <AgentSetupSection activeTokenCount={overview.activeTokenCount} />

          <section
            id="appearance"
            className="grid grid-cols-1 gap-3 py-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6"
          >
            <div>
              <h2 className="text-[14px]/[1.3] font-semibold text-text-primary">
                Appearance &amp; Session
              </h2>
              <p className="mt-1 text-[12px]/[1.45] text-text-muted">
                Choose Daylight Instrument or Night Lab palette, or end this session.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-medium text-text-primary">Theme</span>
                <ThemeToggle />
              </div>

              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
              </Button>
            </div>
          </section>
        </div>
      </div>

      {passwordModalOpen && (
        <ChangePasswordModal
          open={passwordModalOpen}
          onOpenChange={setPasswordModalOpen}
          onChanged={async () => {
            await refreshAll();
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
