import { Suspense, lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { ViewportGuard } from "./components/ViewportGuard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PlayerApp } from "./player/PlayerApp";

const ContributeApp = lazy(() => import("./contribute/ContributeApp"));
const StageApp = lazy(() => import("./stage/StageApp"));
const AdminApp = lazy(() => import("./admin/AdminApp"));

function RouteFallback() {
  return (
    <div className="route-fallback grid min-h-screen place-items-center bg-background">
      <div className="flex items-center gap-3 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        <span className="font-data text-[10px] uppercase tracking-[0.16em]">Loading surface</span>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <TooltipProvider delayDuration={250}>
      <ViewportGuard>
        <Routes>
          <Route path="/" element={<PlayerApp />} />
          <Route
            path="/contribute"
            element={
              <Suspense fallback={<RouteFallback />}>
                <ContributeApp />
              </Suspense>
            }
          />
          <Route
            path="/stage"
            element={
              <Suspense fallback={<RouteFallback />}>
                <StageApp />
              </Suspense>
            }
          />
          <Route
            path="/admin/*"
            element={
              <Suspense fallback={<RouteFallback />}>
                <AdminApp />
              </Suspense>
            }
          />
          <Route path="*" element={<PlayerApp />} />
        </Routes>
      </ViewportGuard>
    </TooltipProvider>
  );
}
