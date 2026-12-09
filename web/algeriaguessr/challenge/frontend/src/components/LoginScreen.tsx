import { Children, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CircleAlert, KeyRound, LockKeyhole, MapPin } from "lucide-react";
import { Logo } from "./Logo";
import { login, type Scope } from "../net/auth";
import type { Mode } from "../net/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface LoginScreenProps {
  scope: Extract<Scope, "team" | "author" | "admin" | "stage">;
  mode: Mode | undefined;
  title: string;
  subtitle: string;
  tokenLabel: string;
  cta: string;
  onAuthed: () => unknown;
  foot?: ReactNode;
  children?: ReactNode;
}

const SCOPE_LABEL: Record<LoginScreenProps["scope"], string> = {
  team: "Team access",
  author: "Author access",
  admin: "Organizer access",
  stage: "Stage access",
};

const FACTS = [
  { label: "Teams", value: "16" },
  { label: "Sessions", value: "03" },
  { label: "CTF points", value: "500" },
  { label: "Precision radius", value: "150 km" },
];

/**
 * Shared sign-in surface for every role. The left plate is the field-atlas
 * masthead; the right plate is the one focal point — the token form. Role
 * specific quick-login markup is injected through `children` and rendered in a
 * single opaque slot so local-dev surfaces can evolve independently.
 */
export function LoginScreen({
  scope,
  mode,
  title,
  subtitle,
  tokenLabel,
  cta,
  onAuthed,
  foot,
  children,
}: LoginScreenProps) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasChildren = Children.toArray(children).length > 0;
  const modeLabel = mode === "local" ? "Local / dev" : mode === "rctf2" ? "rCTF2 / live" : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!token.trim()) {
      setError("Enter your access token to continue.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(scope, token.trim());
      await onAuthed();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page auth-v3 grid min-h-svh grid-cols-1 bg-background lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
      <aside className="auth-visual relative isolate hidden min-h-svh flex-col overflow-hidden bg-foreground px-10 py-9 text-background lg:flex xl:px-14 xl:py-11">
        <div aria-hidden="true" className="surface-grid mask-fade-b pointer-events-none absolute inset-0 opacity-[0.14]" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-0 h-64 w-px bg-background/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-24 right-0 h-px w-24 bg-background/10"
        />

        <div className="auth-visual-top relative z-10 flex items-center justify-between gap-6">
          <Logo tone="inverse" />
          <span className="auth-coords font-data text-[10px] tracking-[0.14em] text-background/45 uppercase">
            36.7538° N / 3.0588° E · Algiers
          </span>
        </div>

        <div className="auth-headline relative z-10 my-auto max-w-[36rem] py-14">
          <span className="auth-kicker inline-flex animate-enter items-center gap-2.5 font-data text-[10px] tracking-[0.18em] text-background/50 uppercase">
            <span className="size-1.5 rounded-full bg-gold" aria-hidden="true" />
            Field atlas · live cartography
          </span>
          <h1 className="mt-5 animate-enter text-balance font-display text-[clamp(3rem,4.5vw,5rem)] leading-[0.95] font-normal text-background stagger-1">
            Every photo is <em className="text-gold not-italic">Algeria.</em>
            <br />
            Every second counts.
          </h1>
          <p className="mt-6 max-w-[44ch] animate-enter text-[15px] leading-relaxed text-background/60 stagger-2">
            Three synchronized Free-For-All sessions. One photo, sixteen teams, a pin and a year. Played live on the
            venue screen.
          </p>
          <div className="mt-10 inline-flex animate-enter items-center gap-2.5 border-t border-background/15 pt-4 font-data text-[10px] tracking-[0.16em] text-background/35 uppercase stagger-3">
            <MapPin className="size-3.5 text-gold/80" aria-hidden="true" />
            N 36° 45′ 14″ · E 3° 03′ 32″
          </div>
        </div>

        <dl className="auth-meta relative z-10 grid grid-cols-4 border-t border-background/15">
          {FACTS.map((fact, index) => (
            <div
              key={fact.label}
              className={cn(
                "flex animate-enter flex-col-reverse gap-1.5 pt-4",
                index > 0 && "border-l border-background/15 pl-5",
                `stagger-${index + 4}`,
              )}
            >
              <dt className="font-data text-[9px] tracking-[0.14em] text-background/45 uppercase">{fact.label}</dt>
              <dd className="font-data text-[15px] tracking-[0.02em] text-background/90 tabular-nums">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </aside>

      <main className="auth-panel relative flex min-h-svh items-center justify-center bg-background px-6 py-12 sm:px-10">
        <div className="auth-card w-full max-w-md animate-enter">
          <div className="mb-10 lg:hidden">
            <Logo />
          </div>

          <div className="auth-card-head flex items-start justify-between gap-4">
            <div>
              <span className="auth-kicker inline-flex items-center gap-2 font-data text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                {SCOPE_LABEL[scope]}
              </span>
              <h2 className="mt-4 text-[clamp(2.4rem,2.8vw,3rem)] leading-none font-normal tracking-[-0.025em]">{title}</h2>
            </div>
            {modeLabel ? (
              <Badge
                variant="outline"
                className="auth-mode mt-0.5 rounded-md border-border bg-card px-2 py-1 font-data text-[9px] tracking-[0.12em] text-muted-foreground uppercase"
              >
                {modeLabel}
              </Badge>
            ) : null}
          </div>

          <p className="auth-sub mt-4 max-w-[42ch] text-sm leading-relaxed text-muted-foreground">
            {subtitle}
          </p>

          <form className="auth-form mt-8 flex flex-col gap-5" onSubmit={submit}>
            {error ? (
              <Alert variant="destructive" className="animate-pop border-destructive/30 bg-destructive/5">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>Sign-in failed</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor="token">{tokenLabel}</FieldLabel>
              <div className="relative">
                <KeyRound
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Paste your token"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  aria-invalid={Boolean(error)}
                  aria-describedby="token-hint"
                  className="h-11 bg-card pl-10 font-data"
                />
              </div>
              <FieldDescription id="token-hint" className="flex items-center gap-1.5 text-xs">
                <LockKeyhole className="size-3 shrink-0" aria-hidden="true" />
                The token stays in an HttpOnly session cookie.
              </FieldDescription>
            </Field>

            <Button
              type="submit"
              size="lg"
              className="h-11 w-full shadow-brand"
              disabled={busy}
            >
              {busy ? (
                <>
                  <Spinner className="size-4" />
                  Signing in…
                </>
              ) : (
                <>
                  {cta}
                  <ArrowRight
                    className="size-4 transition-transform duration-200 group-hover/button:translate-x-0.5"
                    aria-hidden="true"
                  />
                </>
              )}
            </Button>
          </form>

          {hasChildren ? (
            <div className="auth-children mt-7 animate-enter-fast stagger-4">
              {children}
            </div>
          ) : null}

          {foot ? (
            <nav
              aria-label="Other surfaces"
              className="auth-foot mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-5 font-data text-[10px] tracking-[0.12em] uppercase [&_a]:text-muted-foreground [&_a]:transition-colors [&_a:hover]:text-foreground"
            >
              {foot}
            </nav>
          ) : null}
        </div>
      </main>
    </div>
  );
}
