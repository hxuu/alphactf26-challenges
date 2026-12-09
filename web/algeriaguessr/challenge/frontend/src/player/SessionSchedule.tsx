import { CalendarRange, CircleDot } from "lucide-react";
import type { SessionCard, SessionState } from "../contracts/protocol";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

function stateTone(state: SessionState): string {
  switch (state) {
    case "ROUND_ACTIVE":
    case "LOBBY":
      return "border-primary/25 bg-primary/10 text-primary";
    case "COUNTDOWN":
    case "ROUND_REVEAL":
      return "border-gold/35 bg-gold/10 text-gold-foreground";
    case "PAUSED":
    case "VOIDED":
      return "border-warning/30 bg-warning/10 text-warning";
    default:
      return "border-border bg-secondary/60 text-muted-foreground";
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
    <Card className="schedule gap-0 overflow-hidden p-0">
      <CardHeader className="flex flex-row items-end justify-between gap-4 border-b border-border/70 px-5 py-4">
        <div className="space-y-1">
          <span className="section-kicker flex items-center gap-1.5 font-data text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            <CalendarRange className="size-3 text-primary" aria-hidden="true" />
            Session schedule
          </span>
          <CardTitle className="font-display text-2xl font-normal leading-none">Programme</CardTitle>
        </div>
        <span className="section-note shrink-0 font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
          {rows ? `${rows.length} scheduled` : "Not published"}
        </span>
      </CardHeader>

      <CardContent className="p-0">
        <Table className="schedule-table">
          <TableHeader>
            <TableRow className="border-border/70 bg-muted/35 hover:bg-muted/35">
              <TableHead className="w-12 pl-5 text-[9px]">#</TableHead>
              <TableHead className="text-[9px]">Session</TableHead>
              <TableHead className="w-16 text-right text-[9px]">Rounds</TableHead>
              <TableHead className="w-28 text-[9px]">State</TableHead>
              <TableHead className="w-24 pr-5 text-right text-[9px]">Your pts</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows
              ? rows.map((session, index) => {
                  const current = session.id === activeSessionId;
                  const live =
                    current ||
                    session.status === "LOBBY" ||
                    session.status === "ROUND_ACTIVE" ||
                    session.status === "COUNTDOWN" ||
                    session.status === "ROUND_REVEAL";
                  return (
                    <TableRow
                      key={session.id}
                      className={cn(
                        "schedule-row border-border/60",
                        live && "is-active bg-primary/[0.045] hover:bg-primary/[0.075]",
                      )}
                    >
                      <TableCell className="schedule-index pl-5 font-data text-[11px] text-muted-foreground">
                        <span className={cn("inline-flex items-center gap-1.5", live && "text-primary")}>
                          {live ? <CircleDot className="size-3" aria-hidden="true" /> : null}
                          {String(index + 1).padStart(2, "0")}
                        </span>
                      </TableCell>
                      <TableCell className="schedule-session py-2.5">
                        <span className="schedule-title flex items-center gap-2">
                          <span className="schedule-title-text max-w-[26ch] truncate text-[13px] font-medium">
                            {session.title}
                          </span>
                          {current ? (
                            <Badge
                              variant="outline"
                              className="schedule-now h-4 border-primary/25 bg-primary/10 px-1.5 font-data text-[9px] uppercase tracking-[0.08em] text-primary"
                            >
                              Now
                            </Badge>
                          ) : null}
                        </span>
                        <span className="schedule-budget mt-0.5 block font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                          {session.ctf_budget} CTF budget / {session.round_count}{" "}
                          {session.round_count === 1 ? "round" : "rounds"}
                        </span>
                      </TableCell>
                      <TableCell className="schedule-rounds text-right font-data text-[11px] tabular-nums text-muted-foreground">
                        {String(session.round_count).padStart(2, "0")}
                      </TableCell>
                      <TableCell className="schedule-state py-2.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 px-1.5 font-data text-[9px] uppercase tracking-[0.05em]",
                            stateTone(session.status),
                          )}
                        >
                          {stateLabel(session.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="schedule-points pr-5 text-right font-data text-[11px] tabular-nums">
                        {session.status === "SESSION_COMPLETE" ? (
                          <span className="text-primary">+{session.your_session_ctf_pts ?? 0}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              : PLACEHOLDERS.map((number) => (
                  <TableRow key={number} className="is-placeholder border-border/60 text-muted-foreground/70">
                    <TableCell className="schedule-index pl-5 font-data text-[11px]">
                      {String(number).padStart(2, "0")}
                    </TableCell>
                    <TableCell className="schedule-session py-2.5">
                      <span className="schedule-title block text-[13px] font-medium">
                        Session {String(number).padStart(2, "0")}
                      </span>
                      <span className="schedule-budget mt-0.5 block font-data text-[10px] uppercase tracking-[0.06em]">
                        Not scheduled yet
                      </span>
                    </TableCell>
                    <TableCell className="schedule-rounds text-right font-data text-[11px]">—</TableCell>
                    <TableCell className="schedule-state py-2.5">
                      <Badge variant="outline" className="h-5 border-border bg-secondary/40 px-1.5 font-data text-[9px] uppercase text-muted-foreground">
                        Upcoming
                      </Badge>
                    </TableCell>
                    <TableCell className="schedule-points pr-5 text-right font-data text-[11px]">—</TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
