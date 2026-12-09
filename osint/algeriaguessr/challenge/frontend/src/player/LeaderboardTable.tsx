import { useLayoutEffect, useRef } from "react";
import type { LeaderboardRow } from "../contracts/protocol";
import { formatPoints, formatSignedDelta } from "../net/format";
import { useReducedMotion } from "../components/hooks";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  emptyLabel = "No standings yet.",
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
      <div className="leaderboard-empty leaderboard-wrap flex min-h-[16rem] flex-col items-start justify-center gap-1 px-1 py-10">
        <span className="text-[13px] font-medium">No standings yet</span>
        <span className="text-[12px] text-muted-foreground">{emptyLabel}</span>
      </div>
    );
  }

  return (
    <div className={cn("leaderboard-wrap w-full", compact ? "is-compact" : "")}>
      <Table className={cn("leaderboard-table", compact ? "text-xs" : "text-sm")} data-testid="leaderboard">
        <TableHeader>
          <TableRow className="border-border/70 hover:bg-transparent">
            <TableHead className={cn("lb-rank w-10 pl-1 text-[9px]", compact && "h-6 pl-1")}>#</TableHead>
            <TableHead className={cn("text-[9px]", compact && "h-6")}>Team</TableHead>
            <TableHead className={cn("lb-points w-16 pr-1 text-right text-[9px]", compact && "h-6")}>CTF</TableHead>
            {showDelta ? (
              <TableHead className={cn("lb-delta w-14 pr-1 text-right text-[9px]", compact && "h-6")}>Round</TableHead>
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
                  "leaderboard-row border-border/50",
                  isYou && "is-you bg-primary/[0.045] hover:bg-primary/[0.075]",
                  top3 && !isYou && "is-top3",
                )}
                data-team-id={row.team_id}
                data-testid={`leaderboard-row-${row.team_id}`}
              >
                <TableCell
                  className={cn(
                    "lb-rank border-l-2 border-l-transparent pl-1 font-data tabular-nums",
                    compact ? "py-1" : "py-2",
                    isYou && "border-l-primary",
                  )}
                >
                  <span
                    className={cn(
                      "rank-value inline-flex min-w-5 text-[10px] text-muted-foreground",
                      top3 && "rank-gold font-medium text-gold-foreground",
                    )}
                  >
                    {String(row.rank).padStart(2, "0")}
                  </span>
                </TableCell>
                <TableCell className={cn("lb-team", compact ? "py-1" : "py-2")}>
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "lb-name truncate text-[12.5px] text-muted-foreground",
                        isYou && "font-medium text-foreground",
                        compact && "text-[11.5px]",
                      )}
                    >
                      {row.team}
                    </span>
                    {isYou ? (
                      <span className="you-tag shrink-0 font-data text-[8px] tracking-[0.06em] text-primary uppercase">
                        You
                      </span>
                    ) : null}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(
                    "lb-points pr-1 text-right font-data tabular-nums",
                    compact ? "py-1 text-[11.5px]" : "py-2 text-[12.5px]",
                    isYou && "font-medium text-primary",
                  )}
                >
                  {formatPoints(row.ctf_points)}
                </TableCell>
                {showDelta ? (
                  <TableCell className={cn("lb-delta pr-1 text-right", compact ? "py-1" : "py-2")}>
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
                      <span className="delta-none font-data text-muted-foreground/40">—</span>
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
