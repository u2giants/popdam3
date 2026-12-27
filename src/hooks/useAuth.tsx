import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AUTH_STORAGE_KEY, externalSupabase } from "@/lib/external-supabase";
import type { User, Session } from "@supabase/supabase-js";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let authChanged = false;
    let observedSession: Session | null = null;

    // Set up auth state listener FIRST
    const { data: { subscription } } = externalSupabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active || (event === "INITIAL_SESSION" && authChanged)) return;
        if (event !== "INITIAL_SESSION") authChanged = true;
        observedSession = session;
        setSession(session);
        setUser(session?.user ?? null);
        setLoading(false);
      }
    );

    const checkSession = async () => {
      try {
        const { data, error } = await externalSupabase.auth.getSession();
        if (error) throw error;
        // A sign-in or sign-out event can arrive while this check is pending.
        if (active && !authChanged) {
          setSession(data.session);
          setUser(data.session?.user ?? null);
        }
      } catch {
        // Keep any session already reported by Supabase through its listener.
        if (active && !authChanged && !observedSession) {
          toast.error("Could not check your sign-in. Check your connection and try again.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    // The check handles lookup failures and always finishes loading.
    void checkSession();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    // Server sign-out can fail (network, expired token, outage). On a shared
    // workstation the local session must still be destroyed, and the user must
    // be told the server-side revocation did not complete (#1088).
    let serverFailed = false;
    try {
      const { error } = await externalSupabase.auth.signOut();
      if (error) serverFailed = true;
    } catch {
      serverFailed = true;
    }
    if (serverFailed) {
      // supabase-js "local" sign-out still calls the server when a session is
      // stored, so it fails the same way offline. Remove the stored session
      // first; local sign-out then runs without the network and finishes
      // in-memory cleanup (stops refresh, emits SIGNED_OUT).
      for (const suffix of ["", "-code-verifier", "-user"]) {
        try {
          localStorage.removeItem(`${AUTH_STORAGE_KEY}${suffix}`);
        } catch {
          // storage unavailable: nothing persisted to remove
        }
      }
      try {
        await externalSupabase.auth.signOut({ scope: "local" });
      } catch {
        // fall through: React state below is cleared regardless
      }
      toast.warning(
        "Signed out on this device, but the server could not confirm sign-out. Other sessions may stay active until they expire.",
      );
    }
    setSession(null);
    setUser(null);
    // Drop every cached query so the next sign-in on this tab never sees the
    // previous user's data (roles, filters, checkouts, current-user).
    queryClient.clear();
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
