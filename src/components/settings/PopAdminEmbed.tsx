import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const DEFAULT_POP_ADMIN_URL = "https://admin.designflow.app";

export function PopAdminEmbed({
  path,
  params = {},
  title,
  minHeight = 760,
}: {
  path: string;
  params?: Record<string, string>;
  title: string;
  minHeight?: number;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(minHeight);

  const portalBase = useMemo(() => {
    const configured = import.meta.env.VITE_POP_ADMIN_URL?.trim();
    if (configured) {
      try {
        const url = new URL(configured);
        if (url.protocol === "https:" || url.protocol === "http:") return url;
      } catch {
        // Use the default portal when the configured URL is malformed.
      }
    }
    return new URL(DEFAULT_POP_ADMIN_URL);
  }, []);

  const portalOrigin = portalBase.origin;

  const { embedUrl, standaloneUrl } = useMemo(() => {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    const embed = new URL(portalBase.origin);
    embed.pathname = `${portalBase.pathname.replace(/\/+$/, "")}${cleanPath}`;
    for (const [k, v] of Object.entries(params)) {
      if (v) embed.searchParams.set(k, v);
    }
    embed.searchParams.set("embed", "1");
    const standalone = new URL(embed);
    standalone.searchParams.delete("embed");
    standalone.searchParams.delete("lockTab");
    return { embedUrl: embed.toString(), standaloneUrl: standalone.toString() };
  }, [params, path, portalBase]);

  const sendToken = useCallback(async () => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token && iframeRef.current?.contentWindow === targetWindow) {
        targetWindow.postMessage({ type: "pop-admin:auth", provider: "supabase", accessToken: token }, portalOrigin);
      }
    } catch {
      // Ignore session lookup errors; iframe provides standalone SSO fallback.
    }
  }, [portalOrigin]);

  useEffect(() => {
    let active = true;

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== portalOrigin || event.source !== iframeRef.current?.contentWindow) return;
      const msg = event.data as { type?: unknown; height?: unknown } | null;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "pop-admin:ready" || msg.type === "pop-admin:auth-request") {
        void sendToken();
      } else if (msg.type === "pop-admin:resize" && typeof msg.height === "number" && Number.isFinite(msg.height)) {
        const next = Math.max(minHeight, Math.min(Math.ceil(msg.height) + 24, 4200));
        setHeight(next);
      }
    };

    window.addEventListener("message", onMessage);
    const subscription =
      typeof supabase.auth.onAuthStateChange === "function"
        ? supabase.auth.onAuthStateChange((_event, nextSession) => {
            const targetWindow = iframeRef.current?.contentWindow;
            if (active && targetWindow && nextSession?.access_token) {
              targetWindow.postMessage(
                { type: "pop-admin:auth", provider: "supabase", accessToken: nextSession.access_token },
                portalOrigin,
              );
            }
          }).data.subscription
        : null;

    return () => {
      active = false;
      window.removeEventListener("message", onMessage);
      subscription?.unsubscribe();
    };
  }, [minHeight, portalOrigin, sendToken]);

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button asChild size="sm" variant="outline" className="h-7 gap-1.5 text-xs">
          <a href={standaloneUrl} target="_blank" rel="noopener noreferrer">
            Open in POP Admin Portal
            <ExternalLink className="h-3 w-3" />
          </a>
        </Button>
      </div>
      <iframe
        ref={iframeRef}
        src={embedUrl}
        title={title}
        onLoad={() => {
          void sendToken();
        }}
        className="w-full rounded-lg border border-border bg-white"
        style={{ height: `${height}px`, minHeight: `${minHeight}px` }}
        allow="clipboard-write"
      />
    </div>
  );
}
