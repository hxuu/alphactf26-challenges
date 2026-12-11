import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Eye, Flag, Images, MoreHorizontal, RefreshCw } from "lucide-react";
import { api, errorMessage } from "../net/api";
import { formatDateTime } from "../net/format";
import { continentLabelForCountry, countryName } from "../contracts/countries";
import { ImageStatusPill } from "../components/StatusPill";
import { flagText, SOURCE_LABELS, type AuthorImageRow } from "./types";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type Filter = "ALL" | "PENDING_REVIEW" | "READY" | "REJECTED";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "PENDING_REVIEW", label: "Pending" },
  { key: "READY", label: "Ready" },
  { key: "REJECTED", label: "Rejected" },
];

const STATUS_LINE: Record<string, string> = {
  PENDING_REVIEW: "Waiting for review.",
  READY: "Approved for play.",
  REJECTED: "Not accepted.",
  RETIRED: "Retired by an organizer.",
};

interface MySubmissionsProps {
  author: string;
  refreshKey: number;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border/80 bg-card px-3 py-2">
      <dt className="font-data text-[9px] tracking-[0.09em] text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-xs text-foreground/80">{children}</dd>
    </div>
  );
}

export function MySubmissions({ author, refreshKey }: MySubmissionsProps) {
  const [rows, setRows] = useState<AuthorImageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [selected, setSelected] = useState<AuthorImageRow | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const load = useCallback(async () => {
    if (!author.trim()) {
      setRows([]);
      setError(null);
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const query = `?author=${encodeURIComponent(author.trim())}`;
      const response = await api<{ images: AuthorImageRow[] }>(`/api/contribute/images${query}`);
      setRows(response.images ?? []);
      setSelected((prev) => (prev ? (response.images?.find((row) => row.id === prev.id) ?? null) : null));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [author]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 12000);
    return () => window.clearInterval(id);
  }, [load, autoRefresh]);

  const filtered = useMemo(
    () => (filter === "ALL" ? rows : rows.filter((row) => row.status === filter)),
    [rows, filter],
  );

  const counts = useMemo(() => {
    const result = { ALL: rows.length, PENDING_REVIEW: 0, READY: 0, REJECTED: 0 };
    for (const row of rows) {
      if (row.status === "PENDING_REVIEW") result.PENDING_REVIEW += 1;
      else if (row.status === "READY") result.READY += 1;
      else if (row.status === "REJECTED") result.REJECTED += 1;
    }
    return result;
  }, [rows]);

  return (
    <section className="submissions mt-12 animate-enter stagger-4">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h2 className="font-display text-3xl leading-none font-normal tracking-[-0.02em]">My submissions</h2>
          {author.trim() ? (
            <p className="mt-1.5 font-data text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
              {author.trim()}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Refresh submissions"
                disabled={loading}
                onClick={() => void load()}
              >
                <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh now</TooltipContent>
          </Tooltip>
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5">
            <Label
              htmlFor="submissions-auto-refresh"
              className="font-data text-[9px] tracking-[0.1em] text-muted-foreground uppercase"
            >
              Auto
            </Label>
            <Switch
              id="submissions-auto-refresh"
              size="sm"
              checked={autoRefresh}
              onCheckedChange={setAutoRefresh}
              aria-label="Auto-refresh submissions every 12 seconds"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
          <TabsList aria-label="Filter submissions" className="h-8">
            {FILTERS.map((item) => (
              <TabsTrigger
                key={item.key}
                value={item.key}
                className={cn(
                  "flex-none gap-1.5 px-2.5 font-data text-[10px] tracking-[0.06em] uppercase",
                  filter === item.key && "is-active",
                )}
              >
                {item.label}
                <span className="rounded-sm bg-foreground/[0.06] px-1 text-[9px] tabular-nums text-foreground/60">
                  {counts[item.key]}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {error ? (
        <Alert variant="destructive" className="mb-4 border-destructive/30 bg-destructive/5">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>Could not load submissions</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="xs" onClick={() => void load()}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading submissions">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex items-center gap-4 border-b border-border/60 pb-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-48" />
              <Skeleton className="hidden h-3 w-24 sm:block" />
              <Skeleton className="h-5 w-24 rounded-md" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Empty className="border border-dashed border-border py-12">
          <EmptyMedia variant="icon">
            <Images aria-hidden="true" />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle className="font-display text-2xl font-normal">No submissions yet</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Place</TableHead>
              <TableHead>Country</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden lg:table-cell">Submitted</TableHead>
              <TableHead className="w-10 text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="align-top">
                  <button
                    type="button"
                    className="font-data text-[10px] tracking-[0.02em] text-foreground underline-offset-4 outline-none hover:underline focus-visible:underline"
                    onClick={() => setSelected(row)}
                  >
                    {row.id.slice(0, 8)}
                  </button>
                  <span className="mt-0.5 block font-data text-[9px] whitespace-nowrap text-muted-foreground tabular-nums">
                    {row.width}×{row.height}
                  </span>
                </TableCell>
                <TableCell className="max-w-[22rem] align-top whitespace-normal">
                  <button
                    type="button"
                    className="text-left text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:underline"
                    onClick={() => setSelected(row)}
                  >
                    {row.place_name}
                  </button>
                </TableCell>
                <TableCell className="align-top">
                  <span className="font-data text-xs tabular-nums">{countryName(row.wilaya)}</span>
                  <span className="mt-0.5 block text-[10px] whitespace-nowrap text-muted-foreground capitalize">
                    {continentLabelForCountry(row.wilaya) ?? row.region.replace(/_/g, " ")}
                  </span>
                </TableCell>
                <TableCell className="align-top">
                  <span className="text-xs">{SOURCE_LABELS[row.source_type] ?? row.source_type}</span>
                </TableCell>
                <TableCell className="align-top">
                  <ImageStatusPill status={row.status} />
                </TableCell>
                <TableCell className="hidden align-top lg:table-cell">
                  <span className="font-data text-[10px] whitespace-nowrap text-muted-foreground">
                    {formatDateTime(row.created_at)}
                  </span>
                </TableCell>
                <TableCell className="text-right align-top">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon-xs" aria-label="Submission actions">
                        <MoreHorizontal className="size-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setSelected(row)}>
                        <Eye className="size-3.5" aria-hidden="true" />
                        View details
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => (!open ? setSelected(null) : undefined)}>
        {selected ? (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                Submission · {selected.id.slice(0, 8)}
              </span>
              <DialogTitle className="font-display text-3xl leading-none font-normal tracking-[-0.02em]">
                {selected.place_name}
              </DialogTitle>
              <DialogDescription>
                {countryName(selected.wilaya)} · {continentLabelForCountry(selected.wilaya) ?? selected.region.replace(/_/g, " ")} ·{" "}
                {formatDateTime(selected.created_at)}
              </DialogDescription>
            </DialogHeader>

            <ScrollArea className="max-h-[56vh]">
              <div className="space-y-4 pr-3">
                <dl className="grid grid-cols-2 gap-2">
                  <Fact label="Status">
                    <ImageStatusPill status={selected.status} />
                  </Fact>
                  <Fact label="Source">{SOURCE_LABELS[selected.source_type] ?? selected.source_type}</Fact>
                  <Fact label="Pixels">
                    <span className="font-data tabular-nums">
                      {selected.width}×{selected.height}
                    </span>
                  </Fact>
                  <Fact label="Review">
                    <span>{STATUS_LINE[selected.status] ?? selected.status}</span>
                  </Fact>
                </dl>

                <div className="rounded-lg border-l-2 border-gold bg-muted/30 py-2 pr-3 pl-3">
                  <span className="font-data text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                    Reviewer note
                  </span>
                  <p className="mt-1 text-xs leading-relaxed text-foreground/80">
                    {selected.reviewer_notes || "No reviewer note yet."}
                  </p>
                </div>

                {selected.auto_flags.length > 0 ? (
                  <div>
                    <span className="font-data text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                      Flags
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {selected.auto_flags.map((flag) => (
                        <Badge
                          key={`${flag.code}-${flag.image_id ?? ""}`}
                          variant="outline"
                          className="max-w-full gap-1 rounded-md bg-card px-2 py-0.5 text-[10px] font-normal"
                        >
                          <Flag className="size-2.5 shrink-0 text-gold" aria-hidden="true" />
                          <span className="truncate">{flagText(flag)}</span>
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </ScrollArea>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Close details
                </Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}
