import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  Database,
  Inbox,
  Radio,
  Send,
  ShieldCheck,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import { api } from "../net/api";
import { formatDateTime } from "../net/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SessionStatusPill } from "../components/StatusPill";
import { cn } from "@/lib/utils";
import { CardHeading, Dot, EmptyState, PageHeader, SkeletonRows } from "./components";
import type { AdminImage, AdminSession, LiveState, PoolSummary } from "./types";
import { normalizePoolSummary } from "./utils";

interface AuthorStats {
  author: string;
  total: number;
  pending: number;
  ready: number;
  rejected: number;
}

interface OutboxState {
  failing?: number;
  pending?: number;
  continuous_failure_alert?: boolean;
  last_success_at?: string;
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  action,
  delay,
  valueClassName,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone: string;
  action?: ReactNode;
  delay?: string;
  valueClassName?: string;
}) {
  return (
    <Card className={cn("animate-enter gap-3 py-5", delay)}>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <CardTitle className="font-data text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </CardTitle>
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", tone)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <span
          className={cn(
            "truncate font-data text-[2rem] leading-none tracking-[-0.04em] tabular-nums text-foreground",
            valueClassName,
          )}
        >
          {value}
        </span>
        {hint ? <span className="text-xs leading-relaxed text-muted-foreground">{hint}</span> : null}
      </CardContent>
      {action ? <CardFooter className="mt-auto border-t-0 bg-transparent px-4 pb-0 pt-0">{action}</CardFooter> : null}
    </Card>
  );
}

function NumericCell({ value }: { value: number | string }) {
  return (
    <TableCell className="text-right font-data text-[13px] tabular-nums text-foreground">{value}</TableCell>
  );
}

export function Overview({ adminName }: { adminName: string }) {
  const [pool, setPool] = useState<PoolSummary | null>(null);
  const [images, setImages] = useState<AdminImage[]>([]);
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [live, setLive] = useState<LiveState | null>(null);
  const [scoreboard, setScoreboard] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const results = await Promise.allSettled([
        api<PoolSummary>("/api/admin/pool"),
        api<{ images: AdminImage[] }>("/api/admin/images?status=PENDING_REVIEW"),
        api<{ images: AdminImage[] }>("/api/admin/images?status=READY"),
        api<{ images: AdminImage[] }>("/api/admin/images?status=REJECTED"),
        api<LiveState>("/api/admin/live"),
        api<Record<string, unknown>>("/api/admin/scoreboard"),
        api<{ sessions: AdminSession[] } | AdminSession[]>("/api/admin/sessions"),
      ]);
      if (cancelled) return;
      const [poolResult, pendingResult, readyResult, rejectedResult, liveResult, scoreboardResult, sessionsResult] =
        results;
      if (poolResult.status === "fulfilled") setPool(normalizePoolSummary(poolResult.value));
      if (liveResult.status === "fulfilled") setLive(liveResult.value);
      if (scoreboardResult.status === "fulfilled") setScoreboard(scoreboardResult.value);
      if (sessionsResult.status === "fulfilled") {
        const body = sessionsResult.value;
        setSessions(Array.isArray(body) ? body : body.sessions ?? []);
      }
      if (pendingResult.status === "fulfilled" || readyResult.status === "fulfilled" || rejectedResult.status === "fulfilled") {
        const merge = (result: PromiseSettledResult<{ images: AdminImage[] }>, status: string): AdminImage[] =>
          result.status === "fulfilled"
            ? (result.value.images ?? []).map((image) => ({
                ...image,
                status: image.status ?? (status as AdminImage["status"]),
              }))
            : [];
        setImages([
          ...merge(pendingResult, "PENDING_REVIEW"),
          ...merge(readyResult, "READY"),
          ...merge(rejectedResult, "REJECTED"),
        ]);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const authors = useMemo(() => {
    const map = new Map<string, AuthorStats>();
    for (const image of images) {
      const key = image.author || "unknown";
      const stats = map.get(key) ?? { author: key, total: 0, pending: 0, ready: 0, rejected: 0 };
      stats.total += 1;
      if (image.status === "PENDING_REVIEW") stats.pending += 1;
      else if (image.status === "READY") stats.ready += 1;
      else if (image.status === "REJECTED") stats.rejected += 1;
      map.set(key, stats);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [images]);

  const pending = images.filter((image) => image.status === "PENDING_REVIEW").length;
  const ready = images.filter((image) => image.status === "READY").length;
  const outbox = (scoreboard?.outbox ?? null) as OutboxState | null;
  const scoreboardFailing = Boolean(
    outbox && ((outbox.failing ?? 0) > 0 || outbox.continuous_failure_alert === true),
  );
  const pushes = useMemo(() => {
    const value = scoreboard?.last_pushes ?? scoreboard?.pushes;
    return Array.isArray(value) ? value : [];
  }, [scoreboard]);

  const recentSessions = useMemo(
    () =>
      [...sessions]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 6),
    [sessions],
  );

  const liveLabel = live?.session.title ?? "None";

  return (
    <div className="admin-overview">
      <PageHeader
        eyebrow="01 · Overview"
        title="Overview"
        subtitle={`Signed in as ${adminName || "admin"}. Build the pool, verify contributions, then run the live show.`}
        actions={
          <>
            <Button asChild>
              <Link to="/admin/workbench">
                Open workbench
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/admin/director">Live Director</Link>
            </Button>
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Console status">
        <StatCard
          label="Pending review"
          icon={Clock3}
          tone="bg-gold/15 text-gold-foreground"
          delay="stagger-1"
          value={loading ? <Skeleton className="h-8 w-14" /> : pending}
          hint={pending === 1 ? "photo waiting for two-eyes verification" : "photos waiting for two-eyes verification"}
          action={
            <Link
              to="/admin/workbench"
              className="inline-flex items-center gap-1 font-data text-[10px] uppercase tracking-[0.1em] text-primary hover:underline"
            >
              Verify uploads <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          }
        />
        <StatCard
          label="Ready pool"
          icon={Database}
          tone="bg-primary/10 text-primary"
          delay="stagger-2"
          value={loading ? <Skeleton className="h-8 w-14" /> : ready}
          hint={pool ? `${pool.total} verified-pool entries overall` : "verified pool warming up"}
          action={
            <Link
              to="/admin/sessions"
              className="inline-flex items-center gap-1 font-data text-[10px] uppercase tracking-[0.1em] text-primary hover:underline"
            >
              Build a session <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          }
        />
        <StatCard
          label="Live session"
          icon={Radio}
          tone="bg-destructive/10 text-destructive"
          delay="stagger-3"
          value={loading ? <Skeleton className="h-8 w-24" /> : liveLabel}
          valueClassName="text-[1.35rem] font-sans font-semibold tracking-tight"
          hint={live ? `${live.state.replace(/_/g, " ")} · round ${live.round}` : "No published session"}
          action={
            <Link
              to="/admin/director"
              className="inline-flex items-center gap-1 font-data text-[10px] uppercase tracking-[0.1em] text-primary hover:underline"
            >
              Open director <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          }
        />
        <StatCard
          label="Scoreboard"
          icon={scoreboardFailing ? TriangleAlert : ShieldCheck}
          tone={scoreboardFailing ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}
          delay="stagger-4"
          value={scoreboardFailing ? "Failing" : "Healthy"}
          valueClassName={scoreboardFailing ? "text-destructive" : undefined}
          hint={
            scoreboard
              ? `${pushes.length} recent pushes · ${scoreboardFailing ? "inspect the outbox" : "all sinks reachable"}`
              : "Scoreboard summary unavailable"
          }
          action={
            <Link
              to="/admin/teams"
              className="inline-flex items-center gap-1 font-data text-[10px] uppercase tracking-[0.1em] text-primary hover:underline"
            >
              Teams &amp; scores <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          }
        />
      </section>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-12">
        <Card className="animate-enter stagger-5 xl:col-span-12">
          <CardHeader className="border-b">
            <CardHeading
              eyebrow="Contributions"
              title="Author register"
              description="Who is submitting, and where each upload stands."
              actions={
                <Badge variant="secondary" className="font-data text-[10px] tabular-nums">
                  {authors.length} {authors.length === 1 ? "author" : "authors"}
                </Badge>
              }
            />
          </CardHeader>
          <CardContent className="px-0">
            {loading ? (
              <SkeletonRows rows={5} />
            ) : authors.length === 0 ? (
              <div className="px-4 pb-2">
                <EmptyState
                  icon={Users}
                  title="No contributions yet."
                  description="Share the /contribute portal with your authors. Uploads land in the workbench immediately."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Author</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Pending</TableHead>
                    <TableHead className="text-right">Ready</TableHead>
                    <TableHead className="pr-5 text-right">Rejected</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {authors.map((author) => (
                    <TableRow key={author.author}>
                      <TableCell className="pl-5">
                        <span className="flex items-center gap-2.5">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-data text-[10px] uppercase text-secondary-foreground">
                            {author.author.slice(0, 2)}
                          </span>
                          <strong className="truncate text-[13px] font-medium">{author.author}</strong>
                        </span>
                      </TableCell>
                      <NumericCell value={author.total} />
                      <NumericCell value={author.pending} />
                      <NumericCell value={author.ready} />
                      <TableCell className="pr-5 text-right font-data text-[13px] tabular-nums text-muted-foreground">
                        {author.rejected}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="grid items-start gap-6 xl:col-span-12 xl:grid-cols-12">
          <Card className="animate-enter stagger-6 xl:col-span-7">
            <CardHeader className="border-b">
              <CardHeading
                eyebrow="Schedule"
                title="Recent sessions"
                actions={
                  <Button asChild variant="ghost" size="sm">
                    <Link to="/admin/sessions">
                      Manage <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                }
              />
            </CardHeader>
            <CardContent className="px-0">
              {loading ? (
                <SkeletonRows rows={4} />
              ) : recentSessions.length === 0 ? (
                <div className="px-4 pb-2">
                  <EmptyState
                    icon={Inbox}
                    title="No sessions yet."
                    description="Create the first draft session from the Session Builder."
                    action={
                      <Button asChild variant="outline" size="sm">
                        <Link to="/admin/sessions">Open Session Builder</Link>
                      </Button>
                    }
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Session</TableHead>
                      <TableHead>State</TableHead>
                      <TableHead className="pr-5 text-right">Rounds</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentSessions.map((session) => (
                      <TableRow key={session.id}>
                        <TableCell className="pl-5">
                          <strong className="block max-w-[12rem] truncate text-[13px] font-medium">
                            {session.title}
                          </strong>
                          <span className="block max-w-[12rem] truncate font-data text-[9px] uppercase tracking-[0.05em] text-muted-foreground">
                            {session.ctf_budget} pts · {session.id.slice(0, 8)} · {formatDateTime(session.created_at)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <SessionStatusPill state={session.state} />
                        </TableCell>
                        <TableCell className="pr-5 text-right font-data text-[13px] tabular-nums">
                          {session.rounds?.length ?? 0}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card className="animate-enter stagger-7 xl:col-span-5">
            <CardHeader className="border-b">
              <CardHeading
                eyebrow="Score integrity"
                title="Scoreboard outbox"
                actions={
                  <Badge
                    variant="outline"
                    className={cn(
                      "gap-1.5 font-data text-[10px] uppercase tracking-[0.06em]",
                      scoreboardFailing
                        ? "border-destructive/30 bg-destructive/10 text-destructive"
                        : "border-primary/25 bg-primary/10 text-primary",
                    )}
                  >
                    <Dot tone={scoreboardFailing ? "destructive" : "primary"} />
                    {scoreboardFailing ? "Failing" : "Healthy"}
                  </Badge>
                }
              />
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3",
                  scoreboardFailing ? "border-destructive/25 bg-destructive/5" : "border-primary/20 bg-primary/5",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
                    scoreboardFailing ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
                  )}
                >
                  {scoreboardFailing ? (
                    <TriangleAlert className="size-4" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                  <strong className="block text-[13px] text-foreground">
                    {scoreboardFailing ? "Outbox retries are failing" : "Pushes are flowing"}
                  </strong>
                  {scoreboardFailing
                    ? "Force a re-sync from Teams after checking the sink."
                    : "Every score mutation is queued and delivered to the sink."}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Failing</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{outbox?.failing ?? 0}</div>
                </div>
                <div>
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Pending</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{outbox?.pending ?? 0}</div>
                </div>
                <div>
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Pushes</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{pushes.length}</div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="justify-between border-t bg-muted/30">
              <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                {outbox?.last_success_at ? `Last success ${formatDateTime(outbox.last_success_at)}` : "Local mock sink"}
              </span>
              <Button asChild variant="ghost" size="sm">
                <Link to="/admin/teams">
                  <Send className="size-3.5" aria-hidden="true" />
                  Outbox
                </Link>
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  );
}
