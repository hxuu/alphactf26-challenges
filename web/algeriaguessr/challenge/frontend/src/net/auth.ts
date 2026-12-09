import { api, type Mode } from "./api";

export type Scope = "team" | "author" | "stage" | "admin";

export interface MeResponse {
  authenticated: boolean;
  mode: Mode;
  scope?: Scope;
  team?: { id: string; name: string };
  name?: string;
  admin_id?: string;
}

export async function getMe(): Promise<MeResponse> {
  return api<MeResponse>("/api/me");
}

export async function login(scope: Exclude<Scope, never>, token: string): Promise<void> {
  await api(`/api/auth/${scope}`, {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export async function devLogin(role: Scope | "team", teamId?: string): Promise<void> {
  await api("/api/dev/login", {
    method: "POST",
    body: JSON.stringify({ role, team_id: teamId }),
  });
}

export async function logout(): Promise<void> {
  await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
}

export function teamIdForQuickLogin(n: number): string {
  return `team-${String(n).padStart(2, "0")}`;
}
