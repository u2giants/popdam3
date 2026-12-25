import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import AppHeader from "@/components/AppHeader";
import { PageSpinner } from "@/components/PageSpinner";
import { useImpersonation } from "@/contexts/ImpersonationContext";

export default function AppLayout() {
  const { impersonating, stopImpersonation } = useImpersonation();
  const location = useLocation();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      {impersonating && (
        <div className="sticky top-14 z-40 flex items-center justify-between bg-amber-500 px-4 py-1.5 text-xs text-white">
          <span>
            Viewing as <strong>{impersonating.email}</strong>
            {" — "}
            {impersonating.isAdmin ? "Admin" : "Non-admin"} view
          </span>
          <button
            onClick={stopImpersonation}
            className="rounded bg-white/20 px-2 py-0.5 font-medium transition-colors hover:bg-white/30"
          >
            Exit impersonation
          </button>
        </div>
      )}
      <main className="flex-1">
        <AppErrorBoundary area="page" resetKey={location.key}>
          {/* The router keeps the old page on screen while the next one loads,
              unless the next one has a Suspense of its own: hence the key. */}
          <Suspense key={location.pathname} fallback={<PageSpinner className="min-h-[60vh]" delayMs={200} />}>
            <Outlet />
          </Suspense>
        </AppErrorBoundary>
      </main>
    </div>
  );
}
