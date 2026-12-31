import { describe, expect, it } from "vitest";
import { getConfigKeysForAgent } from "./agent-handlers/heartbeat-commands.ts";

// A heartbeat command only fires if the config key it reads is in that agent type's key list.
// trigger_popsg_pdf_backfill reads POPSG_PDF_BACKFILL and only the Windows agent runs it.
describe("agent-api heartbeat config keys", () => {
  const windowsList = getConfigKeysForAgent("windows-render");

  it("delivers POPSG_PDF_BACKFILL to the Windows render agent", () => {
    expect(windowsList).toContain("POPSG_PDF_BACKFILL");
  });

  it("delivers the crawl state the PopSG PDF restart reads", () => {
    expect(windowsList).toContain("STYLE_GUIDE_CRAWL_PROGRESS");
  });

  it("still delivers PDF_BACKFILL to the Windows render agent", () => {
    expect(windowsList).toContain("PDF_BACKFILL");
  });
});
