import { Eye, Hand, Hourglass, RadioTower, UserRound } from "lucide-react";
import type { SeatInfo } from "../contracts/protocol";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface PilotSeatCardProps {
  isPilot: boolean;
  seat: SeatInfo | null;
  now: number;
  sessionActive: boolean;
  busy?: boolean;
  onHandOff: () => void;
  onTakeOver: () => void;
}

export function PilotSeatCard({
  isPilot,
  seat,
  now,
  sessionActive,
  busy = false,
  onHandOff,
  onTakeOver,
}: PilotSeatCardProps) {
  const holdRemainingMs = seat?.hold_until ? Math.max(0, seat.hold_until - now) : 0;
  const holdRemainingS = Math.ceil(holdRemainingMs / 1000);
  const vacant = seat?.status === "vacant";
  const holdActive = vacant && holdRemainingS > 0;
  const canTakeOver = !isPilot && vacant && !holdActive;

  let tone = "watching";
  let title = "A teammate has the pilot seat";
  let detail = "They control the pin and the year. You see their choices live.";
  let Icon = Eye;
  let badge = "Watching";

  if (isPilot) {
    tone = "pilot";
    title = "You are the pilot";
    detail = "Your pin and year are final on submit. Hand off any time.";
    Icon = Hand;
    badge = "Pilot";
  } else if (holdRemainingS > 0) {
    tone = "holding";
    title = "Pilot reconnecting";
    detail = `The seat is held for ${holdRemainingS}s while the original tab reloads.`;
    Icon = Hourglass;
    badge = "Seat held";
  } else if (vacant) {
    tone = "vacant";
    title = "Pilot seat is open";
    detail = sessionActive
      ? "Claim the seat to place the pin and choose the year."
      : "The seat is free for this team.";
    Icon = UserRound;
    badge = "Open";
  } else if (!seat) {
    tone = "watching";
    title = "No pilot seat yet";
    detail = "Join a live session to claim the pilot seat or follow your teammate.";
    Icon = RadioTower;
    badge = "Standby";
  }

  const toneClass: Record<string, string> = {
    pilot: "border-primary/25 bg-primary/[0.045]",
    vacant: "border-gold/35 bg-gold-soft/60",
    holding: "border-warning/30 bg-gold-soft/60",
    watching: "border-border/80 bg-card",
  };

  const badgeClass: Record<string, string> = {
    pilot: "border-primary/25 bg-primary/10 text-primary",
    vacant: "border-gold/35 bg-card text-gold-foreground",
    holding: "border-warning/30 bg-card text-warning",
    watching: "border-border bg-secondary/60 text-muted-foreground",
  };

  return (
    <Card className={cn("pilot-seat gap-0 overflow-hidden border py-0 shadow-card transition-colors", toneClass[tone])}>
      <CardContent className="flex flex-wrap items-center gap-4 px-5 py-4">
        <div className={cn("pilot-seat-mark grid size-10 shrink-0 place-items-center rounded-xl border bg-card shadow-sm", tone === "pilot" && "text-primary", tone === "vacant" && "text-gold-foreground", tone === "holding" && "text-warning", tone === "watching" && "text-muted-foreground")}>
          <Icon className="size-5" aria-hidden="true" />
        </div>

        <div className="pilot-seat-copy min-w-[14rem] flex-1">
          <div className="mb-1 flex items-center gap-2">
            <span className="section-kicker font-data text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Pilot seat
            </span>
            <Badge variant="outline" className={cn("h-4 px-1.5 font-data text-[9px] uppercase tracking-[0.06em]", badgeClass[tone])}>
              {badge}
            </Badge>
          </div>
          <strong className="block text-[15px] font-semibold leading-snug">{title}</strong>
          <span className="pilot-seat-detail mt-0.5 block text-[12.5px] leading-relaxed text-muted-foreground">{detail}</span>
        </div>

        <div className="pilot-seat-action ml-auto shrink-0">
          {isPilot ? (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={onHandOff} disabled={busy || !sessionActive}>
              <Hand className="size-3.5" aria-hidden="true" />
              Hand Off
            </Button>
          ) : canTakeOver ? (
            <Button size="sm" className="gap-1.5 shadow-brand" onClick={onTakeOver} disabled={busy}>
              <UserRound className="size-3.5" aria-hidden="true" />
              Take Pilot
            </Button>
          ) : holdActive ? (
            <span className="pilot-seat-held inline-flex items-center gap-1.5 rounded-md border border-warning/30 bg-card px-2 py-1 font-data text-[10px] uppercase tracking-[0.08em] text-warning">
              <Hourglass className="size-3" aria-hidden="true" />
              Seat held / {holdRemainingS}s
            </span>
          ) : (
            <span className="pilot-seat-watching inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
              <Eye className="size-3" aria-hidden="true" />
              Watching
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
