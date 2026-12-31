/**
 * Fetches one preview picture for a screen that cannot load it itself.
 */
import { err } from "../http.ts";
import { fetchThumbnail, ThumbnailFetchError } from "../thumbnail-fetch.ts";
import { isAllowedThumbnailUrl, optionalString } from "../validators.ts";

export async function handleFetchThumbnailByUrl(body: Record<string, unknown>): Promise<Response> {
  const url = optionalString(body, "url");
  if (!url) return err("Missing thumbnail URL", 400);
  if (!isAllowedThumbnailUrl(url)) return err("Thumbnail URL is not allowed", 400);

  let thumbnail: Awaited<ReturnType<typeof fetchThumbnail>>;
  try {
    thumbnail = await fetchThumbnail(url);
  } catch (e) {
    if (e instanceof ThumbnailFetchError) return err(e.message, e.status);
    throw e;
  }

  return new Response(thumbnail.bytes, {
    headers: {
      "Content-Type": thumbnail.contentType,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
