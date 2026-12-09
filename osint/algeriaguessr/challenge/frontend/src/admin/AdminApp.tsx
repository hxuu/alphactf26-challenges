import type { CSSProperties } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  CalendarRange,
  ExternalLink,
  History,
  LayoutDashboard,
  LogOut,
  Monitor,
  PenLine,
  Radio,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Users,
  type LucideIcon,
} from "lucide-react";
import { LoginScreen } from "../components/LoginScreen";
import { Logo } from "../components/Logo";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { devLogin, logout } from "../net/auth";
import { useSession } from "../net/useSession";
import { useSurfaceEnvironment } from "../components/hooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Dot } from "./components";
import { Overview } from "./Overview";
import { Workbench } from "./Workbench";
import { SessionBuilder } from "./SessionBuilder";
import { Director } from "./Director";
import { Teams } from "./Teams";
import { AntiCheat } from "./AntiCheat";
import { Replay } from "./Replay";

const nav: Array<{ to: string; label: string; no: string; end?: boolean; icon: LucideIcon }> = [
  { to: "/admin", label: "Overview", no: "01", end: true, icon: LayoutDashboard },
  { to: "/admin/workbench", label: "Workbench", no: "02", icon: ScanSearch },
  { to: "/admin/sessions", label: "Sessions", no: "03", icon: CalendarRange },
  { to: "/admin/director", label: "Director", no: "04", icon: Radio },
  { to: "/admin/teams", label: "Teams", no: "05", icon: Users },
  { to: "/admin/anticheat", label: "Anti-cheat", no: "06", icon: ShieldAlert },
  { to: "/admin/replay", label: "Replay", no: "07", icon: History },
];

export default function AdminApp() {
  const { me, loading, refresh } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  useSurfaceEnvironment({ muteHotkey: false });

  if (loading) {
    return (
      <div className="grid min-h-svh place-items-center bg-background" role="status" aria-label="Loading">
        <div className="flex w-full max-w-sm flex-col items-center gap-4">
          <Skeleton className="size-10 rounded-xl" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-2 w-24" />
          <span className="sr-only">Loading</span>
        </div>
      </div>
    );
  }

  if (!me?.authenticated || me.scope !== "admin") {
    return (
      <LoginScreen
        scope="admin"
        mode={me?.mode}
        title="Admin console"
        subtitle="Verify contributed photos, build sessions and direct the live game."
        tokenLabel="Admin Token"
        cta="Open admin console"
        onAuthed={refresh}
        foot={
          <>
            <Link to="/">Player</Link>
            <Link to="/contribute">Author</Link>
            <Link to="/stage">Stage</Link>
          </>
        }
      >
        {me?.mode === "local" ? (
          <div className="quick-login mt-6">
            <Separator />
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <Terminal className="size-4 text-primary" aria-hidden="true" />
                  <strong className="text-sm font-semibold">Local Dev Quick-Login</strong>
                </span>
                <Badge variant="outline" className="font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                  No passwords
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Seeded local accounts. Jump straight into a surface without a token.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    await devLogin("admin");
                    await refresh();
                  }}
                >
                  <ShieldCheck aria-hidden="true" />
                  Admin
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={async () => {
                    await devLogin("author");
                    navigate("/contribute");
                  }}
                >
                  <PenLine aria-hidden="true" />
                  Author Portal
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </LoginScreen>
    );
  }

  const adminName = me.name ?? "Admin";
  const current = nav.find((item) =>
    item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`),
  );

  return (
    <SidebarProvider
      className="admin-shell bg-background"
      style={{ "--sidebar-width": "15rem" } as CSSProperties}
    >
      <Sidebar collapsible="icon" className="admin-side">
        <SidebarHeader className="gap-1 p-3">
          <div className="flex h-10 items-center group-data-[collapsible=icon]:justify-center">
            <Logo to="/admin" className="group-data-[collapsible=icon]:[&>span:last-child]:hidden" />
          </div>
          <span className="pl-0.5 font-data text-[9px] uppercase tracking-[0.18em] text-muted-foreground group-data-[collapsible=icon]:hidden">
            Organizer console
          </span>
        </SidebarHeader>
        <SidebarSeparator />
        <SidebarContent>
          <SidebarGroup className="p-2">
            <SidebarGroupLabel className="h-7 px-2 font-data text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
              Console
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {nav.map((item) => {
                  const active = current?.to === item.to;
                  const Icon = item.icon;
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={item.label}
                        className={
                          "relative h-9 gap-2.5 rounded-lg px-2.5 text-[13px] before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary before:opacity-0 before:transition-opacity data-[active=true]:before:opacity-100 " +
                          (active ? "font-medium" : "")
                        }
                      >
                        <NavLink to={item.to} end={item.end}>
                          <Icon className="size-[17px]" aria-hidden="true" />
                          <span className="font-data text-[9px] tabular-nums text-muted-foreground group-data-[collapsible=icon]:hidden">
                            {item.no}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="gap-1 p-2">
          <SidebarSeparator className="mx-0" />
          <div className="px-2 pb-1 pt-2 font-data text-[9px] uppercase tracking-[0.18em] text-muted-foreground group-data-[collapsible=icon]:hidden">
            Surfaces
          </div>
          <SidebarMenu className="gap-0.5">
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="sm" tooltip="Player surface" className="h-8 text-xs">
                <Link to="/">
                  <Monitor aria-hidden="true" />
                  <span>Player surface</span>
                  <ExternalLink className="ml-auto size-3 opacity-40 group-data-[collapsible=icon]:hidden" aria-hidden="true" />
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="sm" tooltip="Stage view" className="h-8 text-xs">
                <Link to="/stage">
                  <Radio aria-hidden="true" />
                  <span>Stage view</span>
                  <ExternalLink className="ml-auto size-3 opacity-40 group-data-[collapsible=icon]:hidden" aria-hidden="true" />
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Sign out"
                className="h-8 text-xs text-muted-foreground hover:text-foreground"
                onClick={async () => {
                  await logout();
                  await refresh();
                }}
              >
                <LogOut aria-hidden="true" />
                <span>Sign out</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="mt-2 rounded-lg border border-sidebar-border bg-card/70 p-2.5 group-data-[collapsible=icon]:hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="font-data text-[9px] uppercase tracking-[0.14em] text-muted-foreground">Session</span>
              <Dot label="Organizer online" />
            </div>
            <div className="mt-1 truncate text-[13px] font-medium leading-tight">{adminName}</div>
            <div className="mt-0.5 font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
              {me.mode === "local" ? "Local / dev" : "rCTF2 / live"}
            </div>
          </div>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0">
        <header className="admin-topbar sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border/80 bg-background/85 px-4 backdrop-blur-md">
          <SidebarTrigger className="-ml-1 text-muted-foreground" />
          <Separator orientation="vertical" className="h-4" />
          <span className="min-w-0 truncate font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Organizer / <span className="text-foreground">{current?.label ?? "Console"}</span>
          </span>
          <strong className="hidden shrink-0 text-[13px] font-semibold tracking-tight text-foreground md:block">
            Admin Console
          </strong>
          <span className="flex-1" />
          <Badge
            variant="outline"
            className="hidden font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground sm:inline-flex"
          >
            {me.mode === "local" ? "Local" : "rCTF2"}
          </Badge>
          <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
            <span className="grid size-6 place-items-center rounded-full bg-secondary font-data text-[10px] uppercase text-secondary-foreground">
              {adminName.slice(0, 1)}
            </span>
            <span className="max-w-32 truncate">{adminName}</span>
          </span>
          <span className="flex items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
            <Dot label="Organizer online" />
            Organizer
          </span>
        </header>
        <div className="admin-content mx-auto w-full max-w-[1600px] px-6 py-6 xl:px-8">
          <ErrorBoundary label="Admin console">
            <Routes>
              <Route path="/" element={<Overview adminName={adminName} />} />
              <Route path="/workbench" element={<Workbench adminName={adminName} />} />
              <Route path="/sessions" element={<SessionBuilder />} />
              <Route path="/director" element={<Director />} />
              <Route path="/teams" element={<Teams />} />
              <Route path="/anticheat" element={<AntiCheat />} />
              <Route path="/replay" element={<Replay />} />
              <Route
                path="*"
                element={
                  <div className="grid min-h-[40vh] place-items-center">
                    <div className="flex flex-col items-center gap-4 text-center">
                      <strong className="font-display text-2xl">Unknown admin section.</strong>
                      <Button asChild variant="outline">
                        <Link to="/admin">Back to overview</Link>
                      </Button>
                    </div>
                  </div>
                }
              />
            </Routes>
          </ErrorBoundary>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
