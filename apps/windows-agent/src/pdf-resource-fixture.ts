import { expect } from "vitest";

type Resource = "document" | "page" | "text" | "pixmap" | "device";
type Fault = "open" | "page two" | "draw";

interface ProbeDevice {
  assertAlive(): void;
  destroy(): void;
}

export const enoughText = "Readable embedded text for a synthetic test document. ".repeat(3).trim();
export const pngBytes = [137, 80, 78, 71];
export const notice = "saved without PDF Content";
export const asset = { id: "fixture", filename: "fixture.pdf", relative_path: "fixture.pdf" };
export const aiConfig = { models: [], pdf_extraction: null, googleApiKey: "", anthropicApiKey: "" };

export function pdfResourceFixture() {
  const opened: Resource[] = [];
  const released: Resource[] = [];
  const invalidUses: Resource[] = [];
  const setup = { pages: 1, text: "short", fault: undefined as Fault | undefined };

  function track(kind: Resource, parent?: () => void, cleanup?: () => void) {
    opened.push(kind);
    let destroyed = false;
    function assertAlive() {
      parent?.();
      if (destroyed) {
        invalidUses.push(kind);
        throw new Error(`Used destroyed ${kind}`);
      }
    }
    return {
      assertAlive,
      destroy() {
        assertAlive();
        destroyed = true;
        released.push(kind);
        cleanup?.();
      },
    };
  }

  const Device: new () => ProbeDevice = class {
    private readonly resource = track("device");

    assertAlive() { this.resource.assertAlive(); }
    destroy() { this.resource.destroy(); }
  };

  const mupdf = {
    ColorSpace: { DeviceRGB: {} },
    Matrix: { identity: {} },
    Device,
    Document: {
      openDocument() {
        if (setup.fault === "open") throw new Error("damaged fixture");
        const document = track("document");
        return {
          destroy: document.destroy,
          countPages() { document.assertAlive(); return setup.pages; },
          loadPage(index: number) {
            document.assertAlive();
            if (index >= setup.pages) throw new Error("no page");
            const page = track("page", document.assertAlive);
            return {
              destroy: page.destroy,
              toStructuredText() {
                page.assertAlive();
                const text = track("text", page.assertAlive);
                return {
                  destroy: text.destroy,
                  asText() {
                    text.assertAlive();
                    if (setup.fault === "page two" && index === 1) throw new Error("page two");
                    return setup.text;
                  },
                };
              },
              toPixmap() {
                page.assertAlive();
                const bytes = Uint8Array.from(pngBytes);
                const pixmap = track("pixmap", page.assertAlive, () => bytes.fill(0));
                return {
                  destroy: pixmap.destroy,
                  asPNG() {
                    pixmap.assertAlive();
                    if (setup.fault === "draw") throw new Error("draw failed");
                    return bytes;
                  },
                };
              },
              run(device: ProbeDevice) {
                page.assertAlive();
                device.assertAlive();
                if (setup.fault === "draw") throw new Error("draw failed");
              },
            };
          },
        };
      },
    },
  };

  return {
    mupdf,
    setup,
    reset() {
      opened.length = released.length = invalidUses.length = 0;
      Object.assign(setup, { pages: 1, text: "short", fault: undefined });
    },
    expectReleased(expected: Resource[]) {
      expect(invalidUses).toEqual([]);
      expect([...opened].sort()).toEqual([...expected].sort());
      expect([...released].sort(), `opened ${opened.length}, released ${released.length}`).toEqual([...opened].sort());
    },
  };
}

export const sampleCases = [
  { name: "normal file", pages: 1, text: "short", fault: undefined, expected: ["document", "page", "text", "page", "pixmap"], rendered: true },
  { name: "damaged file", pages: 1, text: "short", fault: "open", expected: [], rendered: false },
  { name: "no pages", pages: 0, text: "short", fault: undefined, expected: ["document"], rendered: false },
  { name: "page two read fails", pages: 2, text: "short", fault: "page two", expected: ["document", "page", "text", "page", "text", "page", "pixmap"], rendered: true },
  { name: "draw fails", pages: 1, text: "short", fault: "draw", expected: ["document", "page", "text", "page", "pixmap"], rendered: false },
  { name: "enough embedded text", pages: 1, text: enoughText, fault: undefined, expected: ["document", "page", "text"], rendered: false },
] satisfies { name: string; pages: number; text: string; fault: Fault | undefined; expected: Resource[]; rendered: boolean }[];

export const probeCases = [
  { name: "normal artwork", pages: 1, text: "artwork", fault: undefined, expected: ["document", "page", "text"], sentinel: false },
  { name: "damaged file", pages: 1, text: notice, fault: "open", expected: [], sentinel: false },
  { name: "no pages", pages: 0, text: notice, fault: undefined, expected: ["document"], sentinel: false },
  { name: "notice", pages: 1, text: notice, fault: undefined, expected: ["document", "page", "text", "device"], sentinel: true },
  { name: "draw fails", pages: 1, text: notice, fault: "draw", expected: ["document", "page", "text", "device"], sentinel: false },
] satisfies { name: string; pages: number; text: string; fault: Fault | undefined; expected: Resource[]; sentinel: boolean }[];
