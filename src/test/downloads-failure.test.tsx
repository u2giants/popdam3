import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import DownloadsPage from "@/pages/DownloadsPage";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: false }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) },
}));

const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:installer");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("installer download", () => {
  it.each([404, 500])("does not save a failed response (%i)", async (status) => {
    const blob = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status, blob }));
    render(<DownloadsPage />);
    fireEvent.click(screen.getByRole("button", { name: ".sh installer" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not download the installer. Please try again."));
    expect(fetch).toHaveBeenCalledWith("/downloads/install-popdam-protocol.sh");
    expect(blob).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("saves a successful response", async () => {
    const installer = new Blob(["installer"]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => installer }));
    render(<DownloadsPage />);
    fireEvent.click(screen.getByRole("button", { name: ".sh installer" }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledWith(installer));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:installer");
    expect(toast.error).not.toHaveBeenCalled();
  });
});
