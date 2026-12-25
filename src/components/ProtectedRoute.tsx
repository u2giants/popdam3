import { Navigate, useLocation } from "react-router-dom";
import { PageSpinner } from "@/components/PageSpinner";
import { useAuth } from "@/hooks/useAuth";

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { pathname, search, hash } = useLocation();

  if (loading) {
    return <PageSpinner className="h-screen" />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ returnTo: pathname + search + hash }} />;
  }

  return <>{children}</>;
}
