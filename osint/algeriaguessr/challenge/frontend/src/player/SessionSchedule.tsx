import type { SessionCard, SessionState } from "../contracts/protocol";
import { formatPoints } from "../net/format";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

function stateLabel(state: SessionState): string {
  switch (state) {
    case "SESSION_COMPLETE":
      return "Complete";
    case "LOBBY":
      return "Lobby open";
    case "COUNTDOWN":
      return "Starting";
    case "ROUND_ACTIVE":
      return "Live";
    case "PAUSED":
      return "Paused";
    case "ROUND_REVEAL":
      return "Reveal";
    case "DRAFT":
      return "Draft";
    case "VOIDED":
      return "Voided";
    default:
      return state;
  }
}

function stateDot(state: SessionState): string {
  switch (state) {
    case "ROUND_ACTIVE":
    case "LOBBY":
      return "bg-primary";
    case "COUNTDOWN":
    case "ROUND_REVEAL":
      return "bg-gold";
    case "PAUSED":
    case "VOIDED":
      return "bg-warning";
    default:
      return "bg-muted-foreground/40";
  }
}

const PLACEHOLDERS = [1, 2, 3];

export function SessionSchedule({
  sessions,
  activeSessionId,
}: {
  sessions: SessionCard[];
  activeSessionId?: string;
}) {
  const rows = sessions.length > 0 ? sessions : null;

  return (
    <div className="schedule min-h-0 flex-1 overflow-y-auto">
      <Table className="schedule-table">
        <TableHeader>
          <TableRow className="sticky top-0 border-border/70 bg-background hover:bg-background">
            <TableHead className="w-10 pl-1 text-[9px]">#</TableHead>
            <TableHead className="text-[9px]">Session</TableHead>
            <TableHead className="w-14 text-right text-[9px]">Rounds</TableHead>
            <TableHead className="w-24 text-[9px]">State</TableHead>
            <TableHead className="w-16 pr-1 text-right text-[9px]">Points</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows
            ? rows.map((session, index) => {
                const current = session.id === activeSessionId;
                const live = current;
                return (
                  <TableRow
                    key={session.id}
                    className={cn(
                      "schedule-row border-border/60",
                      live && "is-active bg-primary/[0.035] hover:bg-primary/[0.06]",
                    )}
                  >
                    <TableCell
                      className={cn(
                        "schedule-index border-l-2 border-l-transparent pl-1 font-data text-[10px] tabular-nums",
                        live && "border-l-primary text-primary",
                      )}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </TableCell>
                    <TableCell className="schedule-session py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="schedule-title-text max-w-[26ch] truncate text-[13px] font-medium">
                          {session.title}
                        </span>
                        {current ? (
                          <span className="schedule-now shrink-0 rounded bg-primary px-1 py-px font-data text-[8px] tracking-[0.04em] text-primary-foreground">
                            NOW
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="schedule-rounds py-2 text-right font-data text-[11px] tabular-nums text-muted-foreground">
                      {String(session.round_count).padStart(2, "0")}
                    </TableCell>
                    <TableCell className="schedule-state py-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className={cn("size-1.5 rounded-full", stateDot(session.status))} aria-hidden="true" />
                        {stateLabel(session.status)}
                      </span>
                    </TableCell>
                    <TableCell className="schedule-points py-2 pr-1 text-right font-data text-[11px] tabular-nums">
                      {session.status === "SESSION_COMPLETE" ? (
                        <span className="text-primary">+{formatPoints(session.your_session_ctf_pts ?? 0)}</span>
                      ) : (
                        <span className="text-muted-foreground/50">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            : PLACEHOLDERS.map((number) => (
                <TableRow key={number} className="is-placeholder border-border/60">
                  <TableCell className="schedule-index py-2 pl-1 font-data text-[10px] text-muted-foreground/60">
                    {String(number).padStart(2, "0")}
                  </TableCell>
                  <TableCell className="schedule-session py-2 text-[13px] text-muted-foreground/70">
                    Session {String(number).padStart(2, "0")}
                  </TableCell>
                  <TableCell className="schedule-rounds py-2 text-right font-data text-[11px] text-muted-foreground/50">
                    —
                  </TableCell>
                  <TableCell className="schedule-state py-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/60">
                      <span className="size-1.5 rounded-full bg-muted-foreground/30" aria-hidden="true" />
                      Upcoming
                    </span>
                  </TableCell>
                  <TableCell className="schedule-points py-2 pr-1 text-right font-data text-[11px] text-muted-foreground/50">
                    —
                  </TableCell>
                </TableRow>
              ))}
        </TableBody>
      </Table>
    </div>
  );
}
