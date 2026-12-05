import type { supabase } from "@/integrations/supabase/client";

import { escapeLikePattern } from "../../supabase/functions/_shared/product-code.ts";

const PAGE = 1000;
const bounds = Array.from("0123456789abcdef", digit => digit + "0000000-0000-0000-0000-000000000000");

export async function scanFolderPaths(client: typeof supabase, root: string) {
  const like = escapeLikePattern(root) + "/%";
  const controller = new AbortController();
  const paths: string[] = [];
  const ranges = bounds.entries();

  async function worker() {
    for (const [index, low] of ranges) {
      const high = bounds[index + 1];
      let after: string | undefined;
      while (!controller.signal.aborted) {
        let query = client.from("assets").select("id, relative_path").eq("is_deleted", false).like("relative_path", like);
        query = after ? query.gt("id", after) : query.gte("id", low);
        if (high) query = query.lt("id", high);
        const { data, error } = await query.order("id").limit(PAGE).abortSignal(controller.signal);
        if (error) throw new Error(error.message);
        for (const row of data ?? []) paths.push(row.relative_path);
        if (!data || data.length < PAGE) break;
        after = data[data.length - 1].id;
      }
      if (controller.signal.aborted) return;
    }
  }

  try {
    await Promise.all(Array.from({ length: 4 }, worker));
  } finally {
    controller.abort();
  }
  return paths;
}
