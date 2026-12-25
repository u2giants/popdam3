import { QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      /** Set on queries whose own screen already shows a visible failure message. */
      showsOwnError?: boolean;
    };
  }
}

export const LOAD_FAILED_MESSAGE = "Some information could not be loaded";

/**
 * Creates the app-wide query client. A query that fails before it ever loaded
 * shows one toast, so a screen cannot fail silently on its first load. A failed
 * background refresh of data already on screen stays quiet, and repeated polling
 * failures reuse the one toast. All queries share it too: when the server is down
 * a busy page would otherwise stack ten identical messages (#2183).
 */
export function createQueryClient(): QueryClient {
  const queryCache = new QueryCache({
    onError(error, query) {
      if (query.meta?.showsOwnError === true) return;
      if (query.state.data !== undefined) return;
      toast.error(LOAD_FAILED_MESSAGE, {
        id: "load-failed",
        description: error.message,
      });
    },
  });

  return new QueryClient({
    queryCache,
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 5_000,
      },
    },
  });
}
