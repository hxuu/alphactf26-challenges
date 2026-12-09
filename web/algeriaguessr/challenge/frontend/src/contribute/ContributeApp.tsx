import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogOut, ShieldCheck, Upload } from "lucide-react";
import { LoginScreen } from "../components/LoginScreen";
import { Logo } from "../components/Logo";
import { devLogin, logout } from "../net/auth";
import { useSession } from "../net/useSession";
import { useSurfaceEnvironment } from "../components/hooks";
import { ToastHost, useToasts } from "../components/Toasts";
import { UploadForm, AcceptedCard } from "./UploadForm";
import { MySubmissions } from "./MySubmissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import type { UploadedImage } from "./types";

const AUTHOR_KEY = "ag_author_handle";

function storedAuthor(): string {
  try {
    return localStorage.getItem(AUTHOR_KEY) ?? "";
  } catch {
    return "";
  }
}

export default function ContributeApp() {
  const { me, loading, refresh } = useSession();
  const navigate = useNavigate();
  const [author, setAuthor] = useState(storedAuthor);
  const [accepted, setAccepted] = useState<UploadedImage | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const toasts = useToasts();
  useSurfaceEnvironment({ muteHotkey: false });

  useEffect(() => {
    if (!author) return;
    try {
      localStorage.setItem(AUTHOR_KEY, author);
    } catch {
      // storage unavailable
    }
  }, [author]);

  const onUploaded = useCallback(
    (image: UploadedImage) => {
      setAccepted(image);
      setAuthor(image.author);
      setRefreshKey((key) => key + 1);
      toasts.push("success", "Photo accepted", "It is now PENDING_REVIEW for a second organizer.");
      window.scrollTo({ top: document.body.scrollHeight });
    },
    [toasts],
  );

  if (loading) {
    return (
      <div className="grid min-h-svh place-items-center bg-background">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Spinner className="size-5" />
          <span className="font-data text-[10px] tracking-[0.16em] uppercase">Loading author portal</span>
        </div>
      </div>
    );
  }

  if (!me?.authenticated || me.scope !== "author") {
    return (
      <LoginScreen
        scope="author"
        mode={me?.mode}
        title="Author portal"
        subtitle="Upload original Algerian photos with a verified camera pin and exact year."
        tokenLabel="Author Upload Token"
        cta="Open the portal"
        onAuthed={refresh}
        foot={
          <>
            <Link to="/">Player</Link>
            <Link to="/stage">Stage</Link>
            <Link to="/admin">Admin</Link>
          </>
        }
      >
        {me?.mode === "local" ? (
          <div className="quick-login">
            <Separator className="mb-4" />
            <div className="flex items-center justify-between gap-3">
              <strong className="flex items-center gap-2 font-data text-[10px] font-medium tracking-[0.14em] text-foreground/80 uppercase">
                <Upload className="size-3.5 text-muted-foreground" aria-hidden="true" />
                Local Dev Quick-Login
              </strong>
              <span className="font-data text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                No passwords
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={async () => {
                  await devLogin("author");
                  await refresh();
                }}
              >
                <Upload className="size-4" aria-hidden="true" />
                Author Portal
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={async () => {
                  await devLogin("admin");
                  navigate("/admin");
                }}
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                Admin
              </Button>
            </div>
          </div>
        ) : null}
      </LoginScreen>
    );
  }

  return (
    <div className="contribute-shell min-h-svh bg-background">
      <header className="contribute-topbar sticky top-0 z-40 border-b border-border/80 bg-background">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Logo />
          <Separator orientation="vertical" className="hidden h-5 sm:block" />
          <div className="contribute-surface hidden flex-col gap-px sm:flex">
            <span className="contribute-surface-label font-data text-[9px] tracking-[0.14em] text-foreground/70 uppercase">
              Author portal
            </span>
            <span className="contribute-surface-note font-data text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
              Two-eyes verification
            </span>
          </div>

          <div className="ml-auto flex min-w-0 items-center gap-2">
            <label className="handle-field hidden items-center gap-2 md:flex">
              <span className="handle-label font-data text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
                Author
              </span>
              <Input
                className="input input-compact h-8 w-40 bg-card text-xs"
                value={author}
                placeholder="Your handle"
                maxLength={40}
                onChange={(event) => setAuthor(event.target.value)}
                aria-label="Author handle filter"
              />
            </label>
            <Separator orientation="vertical" className="mx-1 hidden h-5 md:block" />
            <nav className="contribute-nav flex items-center gap-1" aria-label="Surfaces">
              <Button asChild variant="ghost" size="sm">
                <Link to="/">Player</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link to="/stage">Stage</Link>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await logout();
                  await refresh();
                }}
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                Sign out
              </Button>
            </nav>
          </div>
        </div>
      </header>

      <main className="contribute-body mx-auto w-full max-w-[1440px] px-4 py-8 pb-20 sm:px-6 lg:px-8">
        <header className="contribute-head flex animate-enter flex-col gap-6 border-b border-border pb-7 lg:flex-row lg:items-end lg:justify-between">
          <div className="contribute-head-main">
            <span className="eyebrow inline-flex items-center gap-2 font-data text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              Upload register · author copy
            </span>
            <h1 className="mt-3 font-display text-[clamp(2.75rem,3.6vw,3.9rem)] leading-none font-normal tracking-[-0.025em]">
              Contribute a photo
            </h1>
            <p className="contribute-lede mt-3 max-w-[72ch] text-sm leading-relaxed text-muted-foreground">
              One photo at a time. Strict validation runs on upload; accepted photos enter the admin verification
              workbench before they can ever be played.
            </p>
          </div>

          <div className="flex flex-col gap-3 lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="gap-1.5 rounded-md border-primary/25 bg-primary/[0.04] px-2.5 py-1 font-data text-[10px] tracking-[0.06em] text-primary uppercase"
              >
                <ShieldCheck className="size-3" aria-hidden="true" />
                Two-eyes review
              </Badge>
              <Badge
                variant="outline"
                className="rounded-md border-border bg-card px-2.5 py-1 font-data text-[10px] tracking-[0.06em] text-muted-foreground uppercase"
              >
                {me.mode === "local" ? "Local / dev" : "rCTF2 / live"}
              </Badge>
            </div>
            <ul className="contribute-rules flex flex-wrap items-center gap-x-5 gap-y-2 font-data text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
              <li className="flex items-center gap-2">
                <span className="text-foreground/70">01</span>Algeria only
              </li>
              <li className="flex items-center gap-2">
                <span className="text-foreground/70">02</span>Exact year
              </li>
              <li className="flex items-center gap-2">
                <span className="text-foreground/70">03</span>No private faces or plates
              </li>
            </ul>
          </div>
        </header>

        <UploadForm onUploaded={onUploaded} />

        {accepted ? <AcceptedCard image={accepted} onDismiss={() => setAccepted(null)} /> : null}

        <MySubmissions author={author} refreshKey={refreshKey} />
      </main>
      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
