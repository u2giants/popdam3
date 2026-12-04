import fs from "node:fs";
import path from "node:path";
import React from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useIsAdmin", () => ({
  useIsAdmin: () => ({ isAdmin: false, isRealAdmin: false, isLoading: false }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null }),
        }),
      }),
    }),
  },
}));

import DownloadsPage from "@/pages/DownloadsPage";

const originalLocation = window.location;

function setWindowOrigin(url: string) {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: new URL(url),
  });
}

describe("DownloadsPage Windows protocol snippets", () => {
  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("builds step 1 from the current origin and checks the handler marker before saving", async () => {
    setWindowOrigin("https://sg.designflow.app/downloads");
    render(React.createElement(DownloadsPage));

    const step1Label = await screen.findByText("Step 1 — Download the Windows launcher");
    const step1Code = step1Label.parentElement?.querySelector("code")?.textContent ?? "";

    expect(step1Code).toContain("https://sg.designflow.app/downloads/popdam-open.js");
    expect(step1Code).not.toContain("https://dam.designflow.app/downloads/popdam-open.js");
    expect(step1Code).toContain("$b = $r.RawContentStream.ToArray()");
    expect(step1Code).not.toContain("-Encoding ASCII");
    expect(step1Code).toContain("[IO.File]::WriteAllBytes('C:\\PopDAM\\popdam-open.js', $b)");
    expect(step1Code).toContain("[IO.File]::ReadAllBytes('C:\\PopDAM\\popdam-open.js')");
    expect(step1Code).not.toContain("$r.Content.StartsWith");
    expect(step1Code).toContain('$c.StartsWith("// PopDAM\'s Windows URL handler.")');
    expect(step1Code).toContain("exit 1");
    expect(step1Code).not.toMatch(/[\r\n]/);

    const step2Label = screen.getByText("Step 2 — Register popdam:// protocol");
    const step2Code = step2Label.parentElement?.querySelector("code")?.textContent ?? "";

    expect(step2Code.startsWith("if (-not (Test-Path 'C:\\PopDAM\\popdam-open.js')) { Write-Host '[X] Run step 1 first'; exit 1 };")).toBe(true);
    expect(step2Code).toContain("//E:JScript");
    expect(step2Code).not.toMatch(/[\r\n]/);
  });

  it("uses window.location.origin dynamically for other hosts", async () => {
    setWindowOrigin("https://preview.example.test/downloads");
    render(React.createElement(DownloadsPage));

    const step1Label = await screen.findByText("Step 1 — Download the Windows launcher");
    const step1Code = step1Label.parentElement?.querySelector("code")?.textContent ?? "";

    expect(step1Code).toContain("https://preview.example.test/downloads/popdam-open.js");
    expect(step1Code).toContain("// PopDAM's Windows URL handler.");
  });

  it("registers wscript.exe with //E:JScript across .ps1, .bat, and .reg installers and keeps CRLF + REM in .bat", () => {
    const downloadsDir = path.resolve(process.cwd(), "public/downloads");

    const ps1 = fs.readFileSync(path.join(downloadsDir, "install-popdam-protocol.ps1"), "utf8");
    expect(ps1).toMatch(/`"\$scriptHost`" \/\/E:JScript `"\$scriptPath`" `"%1`"/);

    const bat = fs.readFileSync(path.join(downloadsDir, "install-popdam-protocol.bat"), "utf8");
    expect(bat).toMatch(/wscript\.exe\\" \/\/E:JScript \\"C:\\PopDAM\\popdam-open\.js\\"/);
    expect(bat).toContain("\r\n");
    expect(bat).not.toMatch(/(?<!\r)\n/);
    expect(bat).not.toMatch(/^::/m);

    const reg = fs.readFileSync(path.join(downloadsDir, "install-popdam-protocol.reg"), "utf8");
    expect(reg).toContain("\r\n");
    expect(reg).not.toMatch(/(?<!\r)\n/);
    const hexMatch = reg.match(/@=hex\(2\):([\s\S]+)$/);
    expect(hexMatch).not.toBeNull();
    const hexBytes = hexMatch![1]
      .replace(/\\\r?\n\s*/g, "")
      .split(",")
      .map((h) => parseInt(h.trim(), 16));
    const decodedRegCommand = Buffer.from(hexBytes).toString("utf16le").replace(/\0+$/, "");
    expect(decodedRegCommand).toBe(
      '"%SystemRoot%\\System32\\wscript.exe" //E:JScript "C:\\PopDAM\\popdam-open.js" "%1"',
    );
  });
});
