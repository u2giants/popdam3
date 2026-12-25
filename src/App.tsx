import { Suspense } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { createQueryClient } from "@/lib/query-client";
import { AuthProvider } from "@/hooks/useAuth";
import { ImpersonationProvider } from "@/contexts/ImpersonationContext";
import { ImpersonationProvider as RoleImpersonationProvider } from "@/hooks/useImpersonation";
import ProtectedRoute from "@/components/ProtectedRoute";
import AppLayout from "@/components/AppLayout";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { PageSpinner } from "@/components/PageSpinner";
import { lazyPage } from "@/lib/lazy-page";
import LoginPage from "./pages/LoginPage";
import { IS_POPSG } from "@/lib/app-mode";
const Index = lazyPage(() => import("./pages/Index"));
const PrivacyPolicyPage = lazyPage(() => import("./pages/PrivacyPolicyPage"));
const TermsOfServicePage = lazyPage(() => import("./pages/TermsOfServicePage"));
const SettingsPage = lazyPage(() => import("./pages/SettingsPage"));
const DownloadsPage = lazyPage(() => import("./pages/DownloadsPage"));
const SetupPage = lazyPage(() => import("./pages/SetupPage"));
const ReconcilePage = lazyPage(() => import("./pages/ReconcilePage"));
const AiTaggingFailuresPage = lazyPage(() => import("./pages/AiTaggingFailuresPage"));
const AiTaggingDetailPage = lazyPage(() => import("./pages/AiTaggingDetailPage"));
const ScanDiagnosticsPage = lazyPage(() => import("./pages/ScanDiagnosticsPage"));
const ForgotPasswordPage = lazyPage(() => import("./pages/ForgotPasswordPage"));
const ResetPasswordPage = lazyPage(() => import("./pages/ResetPasswordPage"));
const AuthCallbackPage = lazyPage(() => import("./pages/AuthCallbackPage"));
const NotFound = lazyPage(() => import("./pages/NotFound"));
const PopSGLibraryPage = lazyPage(() => import("./pages/popsg/PopSGLibraryPage"));
const PopSGSettingsPage = lazyPage(() => import("./pages/popsg/PopSGSettingsPage"));
const FileBrowserPage = lazyPage(() => import("./pages/FileBrowserPage"));
const StylesPage = lazyPage(() => import("./pages/StylesPage"));
const OrdersPage = lazyPage(() => import("./pages/OrdersPage"));
const SellThroughExportPage = lazyPage(() => import("./pages/SellThroughExportPage"));
const PropertyReconciliationVisualPage = lazyPage(
  () => import("@/features/popsg-property-reconciliation/PropertyReconciliationVisualPage"),
);

const queryClient = createQueryClient();

// v2.1 – public landing page + legal routes (force deploy)
const App = () => (
  <AppErrorBoundary area="app">
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <ImpersonationProvider>
          {/* Role-level "view as member" used by the header and useIsAdmin.
              Without this provider those hooks read a no-op default context. */}
          <RoleImpersonationProvider>
            <Suspense fallback={<PageSpinner className="h-screen" delayMs={200} />}>
            <Routes>
              <Route path="/" element={<LoginPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route path="/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/terms" element={<TermsOfServicePage />} />
              {import.meta.env.DEV && (
                <Route path="/__visual/property-reconciliation" element={<PropertyReconciliationVisualPage />} />
              )}
              <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
                <Route path="/library" element={IS_POPSG ? <PopSGLibraryPage /> : <Index />} />
                <Route path="/files" element={<FileBrowserPage />} />
                {!IS_POPSG && <Route path="/sell-through" element={<SellThroughExportPage />} />}
                {!IS_POPSG && <Route path="/orders" element={<OrdersPage />} />}
                {!IS_POPSG && <Route path="/reconcile" element={<ReconcilePage />} />}
                <Route path="/styles" element={<StylesPage />} />
                <Route path="/settings" element={IS_POPSG ? <PopSGSettingsPage /> : <SettingsPage />} />
                {!IS_POPSG && (
                  <>
                    <Route path="/settings/ai-tagging-failures" element={<AiTaggingFailuresPage />} />
                    <Route path="/settings/ai-tagging-detail" element={<AiTaggingDetailPage />} />
                    <Route path="/settings/scan-diagnostics" element={<ScanDiagnosticsPage />} />
                    <Route path="/downloads" element={<DownloadsPage />} />
                    <Route path="/setup" element={<SetupPage />} />
                  </>
                )}
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </RoleImpersonationProvider>
          </ImpersonationProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  </AppErrorBoundary>
);

export default App;
