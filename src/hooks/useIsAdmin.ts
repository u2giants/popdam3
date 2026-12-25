import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useImpersonation } from "@/hooks/useImpersonation";

/**
 * Returns whether the current user has the 'admin' role.
 * `isRealAdmin` always reflects the DB role (ignores impersonation).
 * `isAdmin` respects impersonation — returns false when impersonating a member.
 * `isError` means the role could not be read, so nobody knows yet: both flags stay false
 * (never grant on a failure), but it is not a "no". Show it and offer `retry` (#2183).
 */
export function useIsAdmin() {
  const { user } = useAuth();
  const { impersonatedRole } = useImpersonation();

  const { data: dbAdmin = false, isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ["is-admin", user?.id],
    queryFn: async () => {
      if (!user) return false;
      const { data, error } = await supabase
        .from("user_roles")
        .select("id")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      // Throwing keeps a failure from being remembered as "not an administrator".
      if (error) throw new Error(error.message);
      return !!data;
    },
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
  });

  const isRealAdmin = dbAdmin;
  const isAdmin = impersonatedRole === "member" ? false : dbAdmin;

  const retry = useCallback(() => { void refetch(); }, [refetch]);

  return { isAdmin, isRealAdmin, isLoading, isError: isLoadingError, retry };
}
