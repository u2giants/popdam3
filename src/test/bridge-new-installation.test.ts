import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bridgeCompose } from "../../supabase/functions/_shared/bridge-compose.ts";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const options = { designsHostPath: "/volume1/designs", designsMountPath: "/mnt/nas/mac" };
const ours = read("deploy/synology/docker-compose.yml");

/** The settings of one container: its lines without comments. */
function service(compose: string, name: string): string[] {
  const lines = compose.split(/\r?\n/).map((line) => line.replace(/\s+#.*$|^#.*$/, "").trimEnd()).filter(Boolean);
  const start = lines.indexOf(`  ${name}:`);
  if (start < 0) throw new Error(`no container ${name}`);
  const length = lines.slice(start + 1).findIndex((line) => /^ {0,2}\S/.test(line));
  return lines.slice(start + 1, start + 1 + length).map((line) => line.trim());
}
const names = (compose: string) => compose.match(/(?<=container_name: ).+/g);
const from = (lines: string[], first: string) => lines.slice(lines.indexOf(first));

describe("the set-up file of a new bridge installation (#2039)", () => {
  it.each([false, true])("never gives the bridge the Docker socket (automatic updates: %s)", (watchtower) => {
    const compose = bridgeCompose({ ...options, watchtower });
    const bridge = service(compose, "bridge-agent");
    // Written by hand, not read from the code: all that may reach the bridge.
    expect(from(bridge, "volumes:").filter((line) => !line.startsWith("labels:"))).toEqual([
      "volumes:",
      "- /volume1/designs:/mnt/nas/mac",
      "- popdam-data:/data",
      "- update-request:/updater/request",
      "- update-status:/updater/status:ro",
    ]);
    expect(bridge.join("\n")).not.toMatch(/docker\.sock|privileged|SYS_ADMIN/);
    expect(names(compose)).toEqual(["popdam-bridge", "popdam-bridge-updater", ...(watchtower ? ["popdam-watchtower"] : [])]);
  });

  it("has the same protections and updater as our own", () => {
    const compose = bridgeCompose(options);
    const settings = (lines: string[]) => lines.slice(0, lines.indexOf("volumes:"));
    const added = ["cpu_shares: 1024", "mem_limit: 2g"];
    expect(settings(service(compose, "bridge-agent")).filter((line) => !added.includes(line))).toEqual(settings(service(ours, "bridge-agent")));
    // Only the project folder differs: a new installation may be in any folder.
    expect(service(compose, "bridge-updater")).toEqual(
      service(ours, "bridge-updater").map((line) => line.replace("/volume1/docker/popdam:", ".:")),
    );
  });

  it("keeps the choices made on the screen", () => {
    const compose = bridgeCompose({ ...options, channel: "beta", cpuShares: "256", memLimit: "1g", watchtower: true });
    const label = 'labels: ["com.centurylinklabs.watchtower.scope=popdam"]';
    expect(service(compose, "bridge-agent")).toEqual(
      expect.arrayContaining(["image: ghcr.io/u2giants/popdam-bridge:beta", "cpu_shares: 256", "mem_limit: 1g", label]),
    );
    expect(service(compose, "watchtower")).toContain(label);
    expect(service(compose, "bridge-updater")).not.toContain(label);
  });

  it.each(["src/pages/SetupPage.tsx", "supabase/functions/_shared/admin-handlers/install-bundle-handler.ts"])("%s writes no set-up of its own", (path) => {
    const source = read(path);
    expect(source).toMatch(/bridgeCompose\(\{/);
    expect(source).not.toMatch(/docker\.sock|container_name:|^\s*["'`]?services:/m);
  });
});
