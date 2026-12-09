import { useLayoutEffect, useRef } from "react";
import type { LeaderboardRow } from "../contracts/protocol";
import { formatPoints, formatSignedDelta } from "../net/format";
import { useReducedMotion } from "../components/hooks";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Trophy } from "lucide-react";
import { cn } from "@/lib/utils";

interface LeaderboardTableProps {
  rows: LeaderboardRow[];
  yourTeamId?: string | null;
  compact?: boolean;
  showDelta?: boolean;
  emptyLabel?: string;
}

export function LeaderboardTable({
  rows,
  yourTeamId,
  compact = false,
  showDelta = false,
  emptyLabel = "Waiting for the first leaderboard update.",
}: LeaderboardTableProps) {
  const reduced = useReducedMotion();
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const positions = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    const previous = positions.current;
    const next = new Map<string, number>();
    const ids = new Set(rows.map((row) => row.team_id));
    for (const key of rowRefs.current.keys()) {
      if (!ids.has(key)) rowRefs.current.delete(key);
    }
    rowRefs.current.forEach((element, id) => {
      if (!element.isConnected) {
        rowRefs.current.delete(id);
        return;
      }
      const top = element.getBoundingClientRect().top;
      next.set(id, top);
      const old = previous.get(id);
      if (!reduced && old !== undefined && Math.abs(old - top) > 0.5) {
        element.animate([{ transform: `translateY(${old - top}px)` }, { transform: "translateY(0)" }], {
          duration: 200,
          easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
        });
      }
    });
    positions.current = next;
  }, [rows, reduced]);

  if (rows.length === 0) {
    return (
      <Empty className="leaderboard-empty m-4 min-h-[16rem] border border-dashed border-border/80 bg-muted/20">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Trophy className="size-4" aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No standings yet</EmptyTitle>
          <EmptyDescription>{emptyLabel}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className={cn("leaderboard-wrap w-full", compact ? "is-compact" : "")}>
      <Table className={cn("leaderboard-table", compact ? "text-xs" : "text-sm")} data-testid="leaderboard">
        <TableHeader>
          <TableRow className="border-border/70 bg-muted/30 hover:bg-muted/30">
            <TableHead className={cn("lb-rank w-12 pl-4 text-[9px]", compact && "h-8 pl-3")}>#</TableHead>
            <TableHead className={cn("text-[9px]", compact && "h-8")}>Team</TableHead>
            <TableHead className={cn("lb-points w-24 pr-4 text-right text-[9px]", compact && "h-8 pr-3")}>
              CTF
            </TableHead>
            {showDelta ? (
              <TableHead className={cn("lb-delta w-20 pr-4 text-right text-[9px]", compact && "h-8 pr-3")}>
                Round
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const isYou = row.team_id === yourTeamId;
            const top3 = row.rank <= 3;
            return (
              <TableRow
                key={row.team_id}
                ref={(element) => {
                  if (element) rowRefs.current.set(row.team_id, element);
                  else rowRefs.current.delete(row.team_id);
                }}
                className={cn(
                  "leaderboard-row group/row border-border/60",
                  isYou && "is-you bg-primary/[0.055] hover:bg-primary/[0.085]",
                  top3 && !isYou && "is-top3 bg-gold/[0.035]",
                )}
                data-team-id={row.team_id}
                data-testid={`leaderboard-row-${row.team_id}`}
              >
                <TableCell
                  className={cn(
                    "lb-rank border-l-2 border-l-transparent pl-4 font-data tabular-nums",
                    compact ? "py-2 pl-3" : "py-2.5",
                    isYou && "border-l-primary",
                  )}
                >
                  <span
                    className={cn(
                      "rank-value inline-flex min-w-6 text-[11px] text-muted-foreground",
                      top3 && "rank-gold font-medium text-gold-foreground",
                    )}
                  >
                    {String(row.rank).padStart(2, "0")}
                  </span>
                </TableCell>
                <TableCell className={cn("lb-team", compact ? "py-2" : "py-2.5")}>
                  <span className="flex items-center gap-2">
                    <span className={cn("lb-name truncate text-[13px]", compact && "text-xs", top3 && "font-semibold")}>
                      {row.team}
                    </span>
                    {isYou ? (
                      <span className="you-tag shrink-0 rounded bg-primary px-1 py-px font-data text-[8px] uppercase tracking-[0.08em] text-primary-foreground">
                        You
                      </span>
                    ) : null}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(
                    "lb-points pr-4 text-right font-data tabular-nums",
                    compact ? "py-2 pr-3 text-xs" : "py-2.5 text-[13px]",
                    isYou && "font-medium text-primary",
                  )}
                >
                  {formatPoints(row.ctf_points)}
                </TableCell>
                {showDelta ? (
                  <TableCell className={cn("lb-delta pr-4 text-right", compact ? "py-2 pr-3" : "py-2.5")}>
                    {row.last_round_delta != null && row.last_round_delta !== 0 ? (
                      <span
                        className={cn(
                          "delta-pill font-data text-[10px] tabular-nums",
                          row.last_round_delta > 0 ? "is-up text-primary" : "is-down text-destructive",
                        )}
                      >
                        {formatSignedDelta(row.last_round_delta)}
                      </span>
                    ) : (
                      <span className="delta-none font-data text-muted-foreground/50">—</span>
                    )}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
