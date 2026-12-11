import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { AdminImage, AdminImageFiles, PoolSummary } from "./types";
import { normalizePool, continentLabel, countryLabel } from "./utils";

export const SCROLL_VIEWPORT_FIX =
  "[&_[data-slot=scroll-area-viewport]>div]:block! [&_[data-slot=scroll-area-viewport]>div]:w-full! [&_[data-slot=scroll-area-viewport]>div]:min-w-0!";

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <header className="mb-6 flex animate-enter flex-col gap-5 border-b border-border/80 pb-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 max-w-3xl">
        {eyebrow ? (
          <span className="font-data text-[10px] font-medium uppercase tracking-[0.2em] text-primary">{eyebrow}</span>
        ) : null}
        <h1 className="mt-2 font-display text-[2.6rem] leading-[1.02] tracking-[-0.03em] text-foreground md:text-[3.1rem]">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-2 max-w-2xl text-balance text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 lg:justify-end">{actions}</div> : null}
    </header>
  );
}

export function CardHeading({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        {eyebrow ? (
          <span className="font-data text-[10px] font-medium uppercase tracking-[0.16em] text-primary">{eyebrow}</span>
        ) : null}
        <h2 className="mt-1 text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
        {description ? <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Empty className={cn("border border-dashed border-border/80 bg-transparent py-10", className)}>
      <EmptyHeader>
        {Icon ? (
          <EmptyMedia variant="icon">
            <Icon aria-hidden="true" />
          </EmptyMedia>
        ) : null}
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

export function Dot({
  on = true,
  tone = "primary",
  className,
  label,
}: {
  on?: boolean;
  tone?: "primary" | "gold" | "destructive" | "muted";
  className?: string;
  label?: string;
}) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "inline-block size-2 shrink-0 rounded-full ring-2",
        !on
          ? "bg-muted-foreground/35 ring-transparent"
          : tone === "gold"
            ? "bg-gold ring-gold/20"
            : tone === "destructive"
              ? "bg-destructive ring-destructive/20"
              : tone === "muted"
                ? "bg-muted-foreground/50 ring-muted-foreground/15"
                : "bg-primary ring-primary/20",
        className,
      )}
    />
  );
}

export function FactGrid({
  items,
  columns = 4,
  className,
}: {
  items: Array<{ label: string; value: ReactNode; hint?: ReactNode }>;
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "grid gap-x-6 gap-y-4",
        columns === 4 ? "grid-cols-2 sm:grid-cols-4" : columns === 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2",
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="font-data text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {item.label}
          </dt>
          <dd className="mt-1 truncate font-data text-base tabular-nums text-foreground">{item.value}</dd>
          {item.hint ? <p className="mt-0.5 text-[11px] text-muted-foreground">{item.hint}</p> : null}
        </div>
      ))}
    </dl>
  );
}

export function adminImageUrl(image: AdminImage, kind: keyof AdminImageFiles): string {
  const fromFiles = image.files?.[kind];
  const relative = typeof fromFiles === "string" && fromFiles ? fromFiles : `/api/admin/images/${image.id}/file?kind=${kind}`;
  return new URL(relative, window.location.origin).toString();
}

/**
 * Authenticated admin image. Falls back from thumb -> raw when the processed
 * thumbnail does not exist yet (pending images only have raw bytes).
 */
export function AdminImageThumb({
  image,
  kind = "thumb",
  className,
  alt,
}: {
  image: AdminImage;
  kind?: keyof AdminImageFiles;
  className?: string;
  alt?: string;
}) {
  const hasThumb = typeof image.files?.thumb === "string" && image.files.thumb.length > 0;
  const thumblessPending = kind === "thumb" && !hasThumb && image.status !== "READY";
  const [source, setSource] = useState<string>(() =>
    adminImageUrl(image, thumblessPending ? "raw" : kind),
  );
  const [failed, setFailed] = useState(false);
  const fallback = image.files?.raw ?? `/api/admin/images/${image.id}/file?kind=raw`;
  const fallbackClass = cn(
    "thumb-fallback grid place-items-center bg-muted font-data text-[10px] uppercase tracking-[0.14em] text-muted-foreground",
    className,
  );
  return failed ? (
    <div className={fallbackClass} aria-hidden="true">
      <span>AG</span>
    </div>
  ) : (
    <img
      src={source}
      alt={alt ?? `${image.place_name} by ${image.author}`}
      className={className}
      loading="lazy"
      draggable={false}
      onError={() => {
        const next = new URL(fallback, window.location.origin).toString();
        if (source !== next) setSource(next);
        else setFailed(true);
      }}
    />
  );
}

type PoolDimension = "status" | "wilaya" | "region" | "era";

export function PoolBalance({ pool, unavailable = false }: { pool: PoolSummary | null; unavailable?: boolean }) {
  const [dimension, setDimension] = useState<PoolDimension>("status");
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => {
    if (!pool) return [];
    const source =
      dimension === "status"
        ? pool.by_status
        : dimension === "wilaya"
          ? pool.by_wilaya
          : dimension === "region"
            ? pool.by_region
            : pool.by_era;
    return [...normalizePool(source)]
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [pool, dimension]);
  const max = Math.max(1, ...rows.map((row) => row.count));
  const label = (key: string) =>
    dimension === "wilaya"
      ? countryLabel(key)
      : dimension === "status"
        ? key.replace(/_/g, " ").toLowerCase()
        : continentLabel(key);

  return (
    <section className="pool-band">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="rounded-xl border bg-card shadow-card ring-1 ring-border/60">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary font-data text-[10px] text-secondary-foreground">
                POOL
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-tight">Pool balance</span>
                <span className="block font-data text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  {pool
                    ? `${pool.total} verified-pool entries`
                    : unavailable
                      ? "Pool summary unavailable"
                      : "Loading pool…"}
                </span>
              </span>
              <span className="ml-auto flex items-center gap-2">
                {(pool?.by_status ?? []).slice(0, 3).map((entry) => (
                  <Badge key={entry.key} variant="outline" className="hidden gap-1.5 font-data text-[10px] sm:inline-flex">
                    <span className="capitalize">{entry.key.replace(/_/g, " ").toLowerCase()}</span>
                    <span className="text-muted-foreground">{entry.count}</span>
                  </Badge>
                ))}
                <ChevronDown
                  className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")}
                  aria-hidden="true"
                />
              </span>
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="border-t px-4 py-4">
              <Tabs value={dimension} onValueChange={(value) => setDimension(value as PoolDimension)}>
                <TabsList aria-label="Pool dimension">
                  {(["status", "wilaya", "region", "era"] as const).map((key) => (
                    <TabsTrigger key={key} value={key} className="segmented-item">
                      {key === "era"
                        ? "Era"
                        : key === "wilaya"
                          ? "Country"
                          : key === "region"
                            ? "Continent"
                            : "Status"}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              {rows.length === 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  {unavailable ? "Pool summary unavailable." : "No pool data yet."}
                </p>
              ) : (
                <div className="mt-4 grid gap-x-8 gap-y-2.5 md:grid-cols-2">
                  {rows.map((row) => (
                    <div key={row.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)_2.5rem] items-center gap-3">
                      <span className="truncate text-xs capitalize text-muted-foreground">{label(row.key)}</span>
                      <Progress value={(row.count / max) * 100} className="h-1.5" />
                      <span className="text-right font-data text-[11px] tabular-nums text-foreground">{row.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>
    </section>
  );
}

export function ImageMetaList({ image }: { image: AdminImage }) {
  const rows: Array<[string, ReactNode]> = [
    ["Author", image.author],
    ["Source", image.source_type.replace(/_/g, " ")],
    ["Difficulty", <span key="d" className="capitalize">{image.difficulty}</span>],
    ["Country", countryLabel(String(image.wilaya))],
    ["Resolution", `${image.width}×${image.height}`],
    ["Uploaded", new Date(image.created_at).toLocaleString("en-US")],
  ];
  return (
    <Table>
      <TableBody>
        {rows.map(([key, value]) => (
          <TableRow key={key} className="border-border/60">
            <TableCell className="w-28 py-1.5 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              {key}
            </TableCell>
            <TableCell className="py-1.5 text-[13px]">{value}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function LoadingPanel({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="space-y-2 p-4" role="status" aria-label={label}>
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-5/6" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4" role="status" aria-label="Loading rows">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-9 w-full" />
      ))}
    </div>
  );
}
