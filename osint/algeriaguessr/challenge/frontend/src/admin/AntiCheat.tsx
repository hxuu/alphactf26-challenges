import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Flag, History, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import { api, ApiError, errorMessage } from "../net/api";
import { formatDateTime } from "../net/format";
import { ReasonDialog } from "../components/ReasonDialog";
import { ToastHost, useToasts } from "../components/Toasts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { CardHeading, EmptyState, FactGrid, LoadingPanel, PageHeader, SCROLL_VIEWPORT_FIX } from "./components";
import { flagEvidenceText, flagType } from "./utils";
import type { AdminFlag } from "./types";

type ResolveAction = { kind: "dismiss" | "action"; flag: AdminFlag } | { kind: "dq"; flag: AdminFlag } | null;

function severityTone(severity: string | undefined): string {
  const key = (severity ?? "review").toLowerCase();
  if (key === "high" || key === "critical" || key === "severe") {
    return "border-destructive/30 bg-destructive/10 text-destructive";
  }
  if (key === "medium" || key === "moderate") {
    return "border-warning/30 bg-warning/10 text-warning";
  }
  return "border-border bg-card text-muted-foreground";
}

export function AntiCheat() {
  const toasts = useToasts();
  const [flags, setFlags] = useState<AdminFlag[]>([]);
  const [status, setStatus] = useState("OPEN");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminFlag | null>(null);
  const [resolve, setResolve] = useState<ResolveAction>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api<{ flags: AdminFlag[] } | AdminFlag[]>(
        `/api/admin/flags?status=${encodeURIComponent(status)}`,
      );
      const list = Array.isArray(response) ? response : response.flags ?? [];
      setFlags(list);
      setSelected((current) => (current ? list.find((flag) => flag.id === current.id) ?? null : list[0] ?? null));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolveFlag(reason: string) {
    if (!resolve) return;
    setBusy(true);
    setActionError(null);
    try {
      if (resolve.kind === "dq") {
        const teamId = resolve.flag.team_id;
        if (!teamId) throw new Error("Flag has no team_id");
        await api(`/api/admin/teams/${teamId}/dq`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        toasts.push("success", "Team disqualified", "Scoreboard now pushes 0 for this team.");
      } else {
        await api(`/api/admin/flags/${resolve.flag.id}/resolve`, {
          method: "POST",
          body: JSON.stringify({ status: resolve.kind === "dismiss" ? "DISMISSED" : "ACTIONED", note: reason }),
        });
        toasts.push("success", "Flag resolved", resolve.kind === "dismiss" ? "Dismissed with a note." : "Marked ACTIONED.");
      }
      setResolve(null);
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const openCount = useMemo(() => flags.filter((flag) => (flag.status ?? status) === "OPEN").length, [flags, status]);
  const severity = selected?.severity ?? "review";

  return (
    <div>
      <PageHeader
        eyebrow="06 · Anti-cheat"
        title="Anti-Cheat Review Queue"
        subtitle="Wrong-guess clusters, suspiciously fast accurate submits and statistical outliers. Evidence is reviewed by a human."
        actions={
          <>
            <Badge variant="outline" className="gap-1.5 font-data text-[10px] uppercase tracking-[0.06em]">
              <Flag className="size-3 text-gold" aria-hidden="true" />
              {openCount} open in view
            </Badge>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
              Refresh
            </Button>
          </>
        }
      />

      <Tabs value={status} onValueChange={setStatus} className="mb-4">
        <TabsList aria-label="Flag status">
          {["OPEN", "DISMISSED", "ACTIONED"].map((key) => (
            <TabsTrigger key={key} value={key} className="segmented-item">
              {key[0] + key.slice(1).toLowerCase()}
              {key === "OPEN" ? (
                <span className="font-data text-[10px] tabular-nums text-muted-foreground">{openCount}</span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {error ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="anticheat-grid grid items-start gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card className="flag-queue overflow-hidden [--card-spacing:0px]">
          <div className="border-b border-border/80 px-4 py-3">
            <CardHeading
              eyebrow="Review queue"
              title="Flagged rounds"
              description="Select a flag to open its evidence file."
              actions={
                <Badge variant="secondary" className="font-data text-[10px] tabular-nums">
                  {flags.length}
                </Badge>
              }
            />
          </div>
          <div className="p-2">
            {loading ? (
              <LoadingPanel label="Loading flags…" />
            ) : flags.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No flags in this state."
                description="The queue fills automatically as rounds are played."
                className="py-8"
              />
            ) : (
              <ScrollArea className={cn("max-h-[calc(100svh-18rem)]", SCROLL_VIEWPORT_FIX)}>
                <div className="space-y-1 pr-1">
                  {flags.map((flag) => {
                    const active = selected?.id === flag.id;
                    return (
                      <button
                        key={flag.id}
                        className={cn(
                          "flag-row-item relative w-full rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:border-border/70 hover:bg-muted/50",
                          active && "is-active border-primary/20 bg-accent/70 shadow-sm",
                        )}
                        onClick={() => setSelected(flag)}
                      >
                        {active ? (
                          <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-primary" aria-hidden="true" />
                        ) : null}
                        <span className="flag-row-head flex items-start justify-between gap-2">
                          <strong className="min-w-0 truncate text-[13px] font-medium capitalize">
                            {flagType(flag).replace(/_/g, " ")}
                          </strong>
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-4 shrink-0 px-1.5 font-data text-[9px] uppercase tracking-[0.04em]",
                              severityTone(flag.severity),
                            )}
                          >
                            {flag.severity ?? "review"}
                          </Badge>
                        </span>
                        <span className="mt-1 block truncate font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                          {flag.team ?? flag.team_id ?? "Unknown team"}
                          {flag.round != null ? ` · round ${flag.round}` : ""}
                          {flag.created_at ? ` · ${formatDateTime(flag.created_at)}` : ""}
                        </span>
                        <span className="mt-1 flex items-center justify-between gap-2">
                          <span className="font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                            {flag.id !== undefined ? `flag ${flag.id}` : "flag"}
                          </span>
                          <span
                            className={cn(
                              "font-data text-[9px] uppercase tracking-[0.08em]",
                              (flag.status ?? "OPEN") === "OPEN"
                                ? "text-warning"
                                : (flag.status ?? "").toUpperCase() === "DISMISSED"
                                  ? "text-muted-foreground"
                                  : "text-primary",
                            )}
                          >
                            {flag.status ?? "OPEN"}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            )}
          </div>
        </Card>

        <Card className="flag-detail min-h-[420px] animate-enter">
          {selected ? (
            <>
              <CardHeader className="border-b">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-data text-[10px] uppercase tracking-[0.16em] text-primary">Evidence file</span>
                    <h2 className="mt-1 font-display text-[2rem] leading-tight capitalize tracking-[-0.02em]">
                      {flagType(selected).replace(/_/g, " ")}
                    </h2>
                    <span className="mt-0.5 block font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                      Flag {selected.id}
                    </span>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      "gap-1.5 font-data text-[10px] uppercase tracking-[0.06em]",
                      severityTone(selected.severity),
                    )}
                    title="Severity assigned during human review"
                  >
                    <ShieldOff className="size-3" aria-hidden="true" />
                    {severity}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-data text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      Evidence payload
                    </span>
                    <span className="font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                      JSON · read-only
                    </span>
                  </div>
                  <ScrollArea className={cn("mt-1.5 max-h-72 rounded-lg border border-border/80 bg-muted/50", SCROLL_VIEWPORT_FIX)}>
                    <pre className="whitespace-pre-wrap break-words p-4 font-data text-[11px] leading-relaxed text-foreground">
                      {flagEvidenceText(selected)}
                    </pre>
                  </ScrollArea>
                </div>

                <FactGrid
                  columns={2}
                  items={[
                    { label: "Team", value: selected.team ?? selected.team_id ?? "—" },
                    { label: "Round", value: selected.round ?? "—" },
                    { label: "Session", value: selected.session_id ?? "—" },
                    { label: "Created", value: selected.created_at ? formatDateTime(selected.created_at) : "—" },
                  ]}
                />

                {selected.note ? (
                  <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
                    <span className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                      Reviewer note
                    </span>
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-foreground">{selected.note}</p>
                  </div>
                ) : null}
              </CardContent>
              <div className="flex flex-wrap items-center gap-2 border-t border-border/80 bg-muted/30 px-4 py-3">
                <span className="flex-1 text-[11px] leading-snug text-muted-foreground">
                  Human review required · evidence preserved for the post-event audit
                </span>
                {selected.session_id ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      to={`/admin/replay?session=${encodeURIComponent(selected.session_id)}${
                        selected.round != null ? `&round=${selected.round}` : ""
                      }`}
                    >
                      <History className="size-3.5" aria-hidden="true" />
                      Open replay
                    </Link>
                  </Button>
                ) : null}
                {selected.status === "OPEN" || !selected.status ? (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setResolve({ kind: "dismiss", flag: selected })}>
                      Dismiss
                    </Button>
                    <Button
                      className="bg-warning text-white hover:bg-warning/90"
                      size="sm"
                      onClick={() => setResolve({ kind: "action", flag: selected })}
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      Mark actioned
                    </Button>
                    {selected.team_id ? (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => setResolve({ kind: "dq", flag: selected })}
                      >
                        <ShieldOff className="size-3.5" aria-hidden="true" />
                        Disqualify team
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </div>
            </>
          ) : (
            <div className="grid h-full place-items-center p-6">
              <EmptyState icon={Flag} title="Select a flag" description="Evidence payload and review actions appear here." />
            </div>
          )}
        </Card>
      </div>

      <ReasonDialog
        open={resolve !== null}
        title={
          resolve?.kind === "dq"
            ? "Disqualify team from this flag"
            : resolve?.kind === "dismiss"
              ? "Dismiss flag"
              : "Mark flag actioned"
        }
        description="The note is stored with the flag for the post-event audit."
        confirmLabel={resolve?.kind === "dq" ? "Disqualify team" : resolve?.kind === "dismiss" ? "Dismiss" : "Mark actioned"}
        tone={resolve?.kind === "dq" ? "danger" : resolve?.kind === "action" ? "warn" : "primary"}
        busy={busy}
        error={actionError}
        onCancel={() => {
          setResolve(null);
          setActionError(null);
        }}
        onConfirm={(reason) => void resolveFlag(reason)}
      />

      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
