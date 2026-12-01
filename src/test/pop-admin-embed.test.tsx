import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopAdminEmbed } from "@/components/settings/PopAdminEmbed";

const { getSession, onAuthStateChange, unsubscribe } = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession, onAuthStateChange } },
}));

const portalOrigin = "https://admin.designflow.app";
const frameTitle = "PopDAM AI Settings";

function renderEmbed() {
  const view = render(
    <PopAdminEmbed
      path="/ai-settings"
      params={{ app: "popdam", tab: "model-pool", lockTab: "1" }}
      title={frameTitle}
    />,
  );
  const iframe = screen.getByTitle<HTMLIFrameElement>(frameTitle);
  const portalWindow = iframe.contentWindow!;
  return { ...view, iframe, portalWindow, postMessage: vi.spyOn(portalWindow, "postMessage").mockImplementation(() => {}) };
}

function receive(source: Window, data: object, origin = portalOrigin) {
  fireEvent(window, new MessageEvent("message", { source, data, origin }));
}

function expectToken(postMessage: ReturnType<typeof renderEmbed>["postMessage"], accessToken: string) {
  expect(postMessage).toHaveBeenLastCalledWith({
    type: "pop-admin:auth",
    provider: "supabase",
    accessToken,
  }, portalOrigin);
}

describe("PopAdminEmbed", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_POP_ADMIN_URL", "");
    getSession.mockResolvedValue({ data: { session: { access_token: "test-session" } } });
    onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe } } });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["not a URL", "data:text/plain,portal", "blob:https://portal.example/test"])(
    "falls back to the default portal for an unsupported URL",
    (configuredUrl) => {
      vi.stubEnv("VITE_POP_ADMIN_URL", configuredUrl);
      const { iframe } = renderEmbed();

      expect(iframe.src).toBe(`${portalOrigin}/ai-settings?app=popdam&tab=model-pool&lockTab=1&embed=1`);
    },
  );

  it("keeps the embedded tab locked and opens an unlocked tab in the standalone portal", () => {
    vi.stubEnv("VITE_POP_ADMIN_URL", " https://portal.example/prefix/ ");
    const { iframe } = renderEmbed();

    expect(iframe.src).toBe("https://portal.example/prefix/ai-settings?app=popdam&tab=model-pool&lockTab=1&embed=1");
    expect(screen.getByRole("link", { name: "Open in POP Admin Portal" })).toHaveAttribute(
      "href",
      "https://portal.example/prefix/ai-settings?app=popdam&tab=model-pool",
    );
  });

  it("shares the session only with the portal's own frame", async () => {
    const { portalWindow, postMessage } = renderEmbed();

    receive(portalWindow, { type: "pop-admin:ready" }, "null");
    receive(portalWindow, { type: "pop-admin:ready" }, "https://admin.designflow.app.example");
    receive(window, { type: "pop-admin:auth-request" });
    expect(getSession).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();

    receive(portalWindow, { type: "pop-admin:ready" });
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledTimes(1);
      expectToken(postMessage, "test-session");
    });

    receive(portalWindow, { type: "pop-admin:auth-request" });
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledTimes(2);
      expectToken(postMessage, "test-session");
    });
  });

  it("sends refreshed sessions and unsubscribes when the portal closes", () => {
    const { unmount, portalWindow, postMessage } = renderEmbed();
    const onAuthChange = onAuthStateChange.mock.calls[0][0];

    onAuthChange("TOKEN_REFRESHED", { access_token: "test-refresh" });
    expectToken(postMessage, "test-refresh");

    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
    onAuthChange("TOKEN_REFRESHED", { access_token: "test-after-unmount" });
    receive(portalWindow, { type: "pop-admin:auth-request" });
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(getSession).not.toHaveBeenCalled();
  });

  it("clamps resize requests and ignores non-finite heights", () => {
    const { iframe, portalWindow } = renderEmbed();

    receive(portalWindow, { type: "pop-admin:resize", height: 900.5 });
    expect(iframe.style.height).toBe("925px");
    receive(portalWindow, { type: "pop-admin:resize", height: Infinity });
    receive(portalWindow, { type: "pop-admin:resize", height: NaN });
    expect(iframe.style.height).toBe("925px");
    receive(portalWindow, { type: "pop-admin:resize", height: 10000 });
    expect(iframe.style.height).toBe("4200px");
    receive(portalWindow, { type: "pop-admin:resize", height: 100 });
    expect(iframe.style.height).toBe("760px");
  });
});
