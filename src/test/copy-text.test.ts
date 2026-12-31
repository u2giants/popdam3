import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { copyText } from "@/lib/copy-text";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
}

afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  vi.clearAllMocks();
});

describe("copyText", () => {
  it("waits for a successful copy", async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    setClipboard({ writeText });
    const result = copyText("example");
    expect(writeText).toHaveBeenCalledWith("example");
    expect(toast.success).not.toHaveBeenCalled();
    finish();
    expect(await result).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Copied");
  });

  it.each(["missing", "rejected"])("reports a %s clipboard", async (mode) => {
    setClipboard(mode === "missing" ? undefined : { writeText: vi.fn().mockRejectedValue(new Error("Denied")) });
    expect(await copyText("example")).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Could not copy. Select the text and copy it yourself.");
  });
});
