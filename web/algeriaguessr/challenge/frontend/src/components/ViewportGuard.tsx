import { useEffect, useState, type ReactNode } from "react";
import { MonitorUp } from "lucide-react";
import { MIN_VIEWPORT_WIDTH_PX } from "../contracts/constants";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export function ViewportGuard({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState(() => window.innerWidth >= MIN_VIEWPORT_WIDTH_PX);

  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${MIN_VIEWPORT_WIDTH_PX}px)`);
    const onChange = () => setOk(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  if (!ok) {
    return (
      <div className="grid min-h-screen place-items-center bg-background p-8">
        <Card className="w-full max-w-lg animate-enter shadow-card">
          <CardHeader className="items-center pb-2 text-center">
            <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
              <MonitorUp className="size-5" aria-hidden="true" />
            </div>
            <p className="font-data text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              Display minimum
            </p>
            <CardTitle className="font-display text-3xl font-normal tracking-tight">
              Please use a larger window
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <p className="text-sm text-muted-foreground">
              AlgeriaGuessr needs a viewport 1280 px or wider.
            </p>
            <Separator />
            <p className="font-data text-[11px] text-muted-foreground">
              {MIN_VIEWPORT_WIDTH_PX}px minimum · current {window.innerWidth}px
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }
  return <>{children}</>;
}
