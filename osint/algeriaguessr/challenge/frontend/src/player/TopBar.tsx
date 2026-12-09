import { CircleHelp, LogOut, Radio } from "lucide-react";
import { Logo } from "../components/Logo";
import { MuteButton } from "../components/MuteButton";
import { ConnectionBadge } from "../components/ConnectionBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TEAM_SCORE_CAP } from "../contracts/constants";
import { formatPoints } from "../net/format";
import type { ConnStatus } from "../net/ws";
import { cn } from "@/lib/utils";

interface PlayerTopBarProps {
  teamName: string;
  points: number;
  isPilot: boolean;
  sessionLabel: string;
  connection: ConnStatus;
  onHelp: () => void;
  onHandOff: () => void;
  onLogout: () => void;
  handOffDisabled?: boolean;
}

export function PlayerTopBar({
  teamName,
  points,
  isPilot,
  sessionLabel,
  connection,
  onHelp,
  onHandOff,
  onLogout,
  handOffDisabled,
}: PlayerTopBarProps) {
  return (
    <header className="player-topbar sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-[1500px] items-center gap-3 px-5 lg:px-8">
        <Logo className="shrink-0" />

        <div className="ml-1 hidden min-w-0 max-w-[20rem] shrink xl:block">
          <Badge
            variant="outline"
            className="session-chip h-7 w-full items-center gap-1.5 border-border/80 bg-card/60 px-2.5 font-data text-[10px] font-medium tracking-[0.04em] text-muted-foreground"
            data-testid="session-chip"
            title={sessionLabel}
          >
            <Radio className="size-3 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{sessionLabel}</span>
          </Badge>
        </div>

        <div className="ml-auto flex min-w-0 items-center gap-3">
          <div className="hidden min-w-0 items-baseline gap-2 lg:flex">
            <span className="topbar-team-name max-w-[11rem] truncate text-[13px] font-medium">{teamName}</span>
            <span className="text-border" aria-hidden="true">
              /
            </span>
            <span
              className="topbar-points font-data text-sm tabular-nums"
              title={`${formatPoints(points)} of ${TEAM_SCORE_CAP} CTF points`}
            >
              {formatPoints(points)}
              <span className="topbar-points-total ml-1 text-[10px] text-muted-foreground">/ {TEAM_SCORE_CAP}</span>
            </span>
          </div>

          <Separator orientation="vertical" className="hidden h-6 lg:block" />

          {isPilot ? (
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className="role-chip is-pilot h-6 gap-1.5 border-primary/30 bg-primary/10 px-2 font-data text-[10px] tracking-[0.08em] text-primary uppercase"
              >
                <span className="role-mark size-1.5 rounded-full bg-primary" aria-hidden="true" />
                Pilot
              </Badge>
              <Button
                variant="ghost"
                size="xs"
                className="role-handoff h-6 px-2 text-[10px] font-medium text-primary hover:bg-primary/10 hover:text-primary"
                onClick={onHandOff}
                disabled={handOffDisabled}
                title="Release the pilot seat"
              >
                Hand Off
              </Button>
            </div>
          ) : (
            <Badge
              variant="outline"
              className="role-chip h-6 gap-1.5 border-border/80 bg-secondary/60 px-2 font-data text-[10px] tracking-[0.08em] text-muted-foreground uppercase"
            >
              <span className="role-mark size-1.5 rounded-full bg-muted-foreground/60" aria-hidden="true" />
              Watching
            </Badge>
          )}

          <ConnectionBadge status={connection} />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="help-btn text-muted-foreground hover:text-foreground"
                onClick={onHelp}
                aria-label="How to play"
              >
                <CircleHelp className="size-4" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>How to play</TooltipContent>
          </Tooltip>

          <MuteButton compact />

          <Button
            variant="ghost"
            size="sm"
            className={cn(
              "player-signout h-8 gap-1.5 px-2.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive",
            )}
            onClick={onLogout}
          >
            <LogOut className="size-3.5" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
