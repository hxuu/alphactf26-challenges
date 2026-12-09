import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { useSurfaceEnvironment } from "../components/hooks";
import { ToastHost, useToasts } from "../components/Toasts";
import { UploadForm, AcceptedCard } from "./UploadForm";
import { MySubmissions } from "./MySubmissions";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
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
  const [author, setAuthor] = useState(storedAuthor);
  const [queryAuthor, setQueryAuthor] = useState(() => storedAuthor().trim());
  const [accepted, setAccepted] = useState<UploadedImage | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const toasts = useToasts();
  useSurfaceEnvironment({ muteHotkey: false });

  useEffect(() => {
    const id = window.setTimeout(() => setQueryAuthor(author.trim()), 350);
    return () => window.clearTimeout(id);
  }, [author]);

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
      setQueryAuthor(image.author.trim());
      setRefreshKey((key) => key + 1);
      toasts.push("success", "Photo accepted", "Pending review.");
      window.setTimeout(() => {
        document.querySelector(".accepted-strip")?.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 80);
    },
    [toasts],
  );

  return (
    <div className="contribute-shell min-h-svh bg-background">
      <header className="contribute-topbar sticky top-0 z-40 border-b border-border/80 bg-background">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Logo />
          <Separator orientation="vertical" className="hidden h-5 sm:block" />
          <span className="contribute-surface hidden font-data text-[9px] tracking-[0.14em] text-muted-foreground uppercase sm:inline">
            Author portal
          </span>

          <nav className="contribute-nav ml-auto flex items-center gap-1" aria-label="Surfaces">
            <Button asChild variant="ghost" size="sm">
              <Link to="/">Player</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link to="/stage">Stage</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin">Admin</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="contribute-body mx-auto w-full max-w-[1440px] px-4 py-8 pb-20 sm:px-6 lg:px-8">
        <header className="contribute-head animate-enter border-b border-border pb-6">
          <h1 className="font-display text-[clamp(2.75rem,3.6vw,3.9rem)] leading-none font-normal tracking-[-0.025em]">
            Contribute a photo
          </h1>
        </header>

        <UploadForm author={author} onAuthorChange={setAuthor} onUploaded={onUploaded} />

        {accepted ? <AcceptedCard image={accepted} onDismiss={() => setAccepted(null)} /> : null}

        <MySubmissions author={queryAuthor} refreshKey={refreshKey} />
      </main>
      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
