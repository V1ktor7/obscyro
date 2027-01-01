"use client";

/**
 * Administration — organization members with their roles, the environment
 * inventory, and the account's API keys. Role changes are audited server-side
 * and surface separation-of-duties conflicts rather than silently allowing
 * them (spec Part 2.2). The keys have their own file: `ApiKeysPanel.tsx`.
 */

import { useCallback, useEffect, useState } from "react";

import { AlertTriangle, KeyRound, Loader2, MonitorDown, Settings, Users } from "lucide-react";

import { apiFetch } from "@/lib/auth";

import { useStudio } from "../StudioShell";
import AccessCodeCard from "./AccessCodeCard";
import ApiKeysPanel from "./ApiKeysPanel";
import ClaudeKeyCard from "./ClaudeKeyCard";
import { DesktopAppCard } from "./DesktopAppCard";
import { useOnReturn, usePageParams } from "../tab-page";

type View = "members" | "environments" | "keys" | "app";
const TITLE: Record<View, string> = { members: "Users & roles", environments: "Environments", keys: "API keys", app: "Desktop app" };

interface Member {
  userId: string;
  email: string;
  name: string;
  role: string;
  jobTitle: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

const ROLES = [
  "owner",
  "administrator",
  "security_administrator",
  "auditor",
  "data_engineer",
  "ontology_editor",
  "ontology_viewer",
  "model_developer",
  "model_approver",
  "data_steward",
  "app_builder",
  "app_user",
  "analyst",
  "guest",
  "member",
];

export default function AdminView() {
  const { hasKey, environments } = useStudio();
  const searchParams = usePageParams();
  const asked = searchParams?.get("view");
  const view: View = asked === "environments" || asked === "keys" || asked === "app" ? asked : "members";

  const [members, setMembers] = useState<Member[]>([]);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<[string, string][]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!hasKey || view !== "members") return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ members: Member[]; organizationName: string | null }>(
        "/v1/admin/members",
      );
      setMembers(res.members);
      setOrgName(res.organizationName);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [hasKey, view]);

  useEffect(() => {
    void load();
  }, [load]);
  useOnReturn(() => void load());

  async function changeRole(userId: string, role: string) {
    try {
      const res = await apiFetch<{ dutyConflicts: [string, string][] }>(
        `/v1/admin/members/${userId}`,
        { method: "PATCH", body: { role } },
      );
      setMembers((cur) => cur.map((m) => (m.userId === userId ? { ...m, role } : m)));
      setConflicts(res.dutyConflicts);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!hasKey) {
    return <p className="p-8 text-sm text-ink-faint">Sign in to administer the organization.</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="border-b border-line bg-surface px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-soft text-brand-deep">
            {view === "members" ? <Users className="h-4 w-4" /> : view === "keys" ? <KeyRound className="h-4 w-4" /> : view === "app" ? <MonitorDown className="h-4 w-4" /> : <Settings className="h-4 w-4" />}
          </span>
          <h1 className="text-[15px] font-medium">{TITLE[view]}</h1>
          {orgName && view === "members" ? (
            <span className="rounded border border-line px-2 py-0.5 text-[12px] text-ink-muted">
              {orgName}
            </span>
          ) : null}
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-ink-faint" /> : null}
        </div>
      </header>

      {error ? (
        <p className="mx-5 mt-3 rounded border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger-ink">
          {error}
        </p>
      ) : null}

      {conflicts.length > 0 ? (
        <p className="mx-5 mt-3 flex items-start gap-2 rounded border border-warn-line bg-warn-soft px-3 py-2 text-xs text-warn-ink">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Separation of duties: {conflicts.map(([a, b]) => `${a} + ${b}`).join(", ")} are held by
            one identity. The change was saved and recorded in the audit log.</span>
        </p>
      ) : null}

      <div className="px-5 py-3">
        {view === "members" ? (
          <div className="overflow-hidden rounded-md border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas text-[12px] uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Name</th>
                  <th className="px-3 py-1.5 font-medium">Email</th>
                  <th className="px-3 py-1.5 font-medium">Role</th>
                  <th className="px-3 py-1.5 font-medium">Last login</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.userId} className="border-t border-line-soft">
                    <td className="px-3 py-1.5">
                      <span className="font-medium text-ink">{m.name}</span>
                      {m.jobTitle ? (
                        <span className="ml-1.5 text-[13px] text-ink-faint">{m.jobTitle}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 text-ink-muted">{m.email}</td>
                    <td className="px-3 py-1.5">
                      <select
                        value={m.role}
                        onChange={(e) => void changeRole(m.userId, e.target.value)}
                        className="rounded border border-line bg-surface px-1.5 py-0.5 text-[13px] focus:border-brand focus:outline-none"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-1.5 text-[13px] text-ink-faint">
                      {m.lastLoginAt
                        ? new Date(m.lastLoginAt).toLocaleDateString("en-CA")
                        : "never"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : view === "keys" ? (
          <div className="flex flex-col gap-5">
            <ClaudeKeyCard />
            <AccessCodeCard />
            <ApiKeysPanel />
          </div>
        ) : view === "app" ? (
          <DesktopAppCard />
        ) : (
          <div className="space-y-1.5">
            {environments.map((e) => (
              <div
                key={e.id}
                className="flex items-center gap-3 rounded-md border border-line bg-surface px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{e.name}</p>
                  <p className="truncate text-[13px] text-ink-faint">{e.slug}</p>
                </div>
                <span className="rounded border border-line px-2 py-0.5 text-[12px] text-ink-muted">
                  {e.type}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
