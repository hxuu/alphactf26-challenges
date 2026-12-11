import { Children, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CircleAlert, KeyRound } from "lucide-react";
import { Logo } from "./Logo";
import { login, type Scope } from "../net/auth";
import type { Mode } from "../net/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";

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

/** Stretch the brush silhouette across the whole panel; `preserveAspectRatio` is
 *  disabled inside the file, so the rough edge runs the full height. */
const BRUSH_MASK: CSSProperties = {
  WebkitMaskImage: "url(/images/brush-mask.svg)",
  maskImage: "url(/images/brush-mask.svg)",
  WebkitMaskSize: "100% 100%",
  maskSize: "100% 100%",
  WebkitMaskRepeat: "no-repeat",
  maskRepeat: "no-repeat",
};

/**
 * Shared sign-in surface for every role: a paper column with one display line
 * and the token form, and a brush-edged photo plate. Role specific quick-login
 * markup is injected through `children` and rendered in a single opaque slot so
 * local-dev surfaces can evolve independently.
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
    <div className="auth-page auth-v4 grid min-h-svh grid-cols-1 bg-background lg:grid-cols-[minmax(0,0.98fr)_minmax(0,1.02fr)]">
      <main className="auth-panel flex min-h-svh flex-col bg-background px-6 py-8 sm:px-10 lg:px-14 xl:px-20">
        <header className="flex items-center">
          <Logo />
        </header>

        <div className="auth-stage flex flex-1 flex-col justify-center py-10 lg:py-12">
          <div className="auth-card w-full max-w-[30rem] animate-enter">
            <h1 className="text-balance font-display text-[clamp(3.1rem,4.3vw,4.25rem)] leading-[0.92] font-normal tracking-[-0.03em]">
              Guess the{" "}
              <span className="relative inline-block">
                <span className="relative z-10 text-primary">world.</span>
                <span
                  aria-hidden="true"
                  className="absolute -bottom-1.5 left-0 z-0 h-2 w-full bg-gold/80 [mask-image:url(/images/brush-line.svg)] [mask-repeat:no-repeat] [mask-size:100%_100%]"
                />
              </span>
            </h1>
            <p className="mt-5 text-[13px] text-muted-foreground">One photo. One pin. One year.</p>

            <div className="mt-11 border-t border-border pt-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="font-data text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                    {SCOPE_LABEL[scope]}
                  </span>
                  <h2 className="mt-2 font-display text-[2rem] leading-none font-normal tracking-[-0.025em]">
                    {title}
                  </h2>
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

              <form className="auth-form mt-6 flex flex-col gap-4" onSubmit={submit} aria-describedby="login-context">
                <p id="login-context" className="sr-only">
                  {subtitle}
                </p>

                {error ? (
                  <Alert variant="destructive" className="animate-pop border-destructive/30 bg-destructive/5">
                    <CircleAlert aria-hidden="true" />
                    <AlertTitle>Sign-in failed</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}

                <div className="flex flex-col gap-2">
                  <Label htmlFor="token">{tokenLabel}</Label>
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
                      className="h-11 bg-card pl-10 font-data"
                    />
                  </div>
                </div>

                <Button type="submit" size="lg" className="mt-1 h-11 w-full" disabled={busy}>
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
                <div className="auth-children mt-6 animate-enter-fast stagger-4 [&_.quick-login]:mt-0 [&_.quick-login]:space-y-3 [&_.quick-login]:rounded-none [&_.quick-login]:border-0 [&_.quick-login]:bg-transparent [&_.quick-login]:p-0 [&_.quick-login]:shadow-none">
                  {children}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {foot ? (
          <nav
            aria-label="Other surfaces"
            className="auth-foot flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-5 font-data text-[9px] tracking-[0.14em] uppercase [&_a]:text-muted-foreground [&_a]:transition-colors [&_a:hover]:text-foreground"
          >
            {foot}
          </nav>
        ) : null}
      </main>

      <aside className="auth-visual relative hidden overflow-hidden bg-background lg:sticky lg:top-0 lg:block lg:h-svh lg:self-start">
        <div aria-hidden="true" className="absolute inset-0" style={BRUSH_MASK}>
          <img
            src="/images/earth.jpg"
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-center [filter:saturate(0.92)_contrast(1.02)_sepia(0.04)]"
          />
          <div
            className="absolute inset-0 opacity-[0.22] mix-blend-multiply"
            style={{ backgroundImage: "url(/images/grain.png)", backgroundSize: "128px 128px" }}
          />
          <div className="absolute inset-0 bg-gold-soft/10 mix-blend-multiply" />
        </div>

        <span className="absolute top-8 right-8 font-data text-[9px] tracking-[0.18em] text-foreground/70 uppercase">
          AlphaCTF 2026
        </span>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/55 via-black/20 to-transparent" aria-hidden="true" />

        <figure className="absolute bottom-10 left-[12%]">
          <figcaption className="font-data text-[10px] tracking-[0.16em] text-background uppercase [text-shadow:0_1px_10px_rgb(0_0_0/0.65)]">
            Somewhere on Earth
          </figcaption>
          <span className="mt-1 block font-data text-[8px] tracking-[0.1em] text-background/75 uppercase [text-shadow:0_1px_10px_rgb(0_0_0/0.65)]">
            NASA / public domain
          </span>
        </figure>
      </aside>
    </div>
  );
}
