import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("bridge deployment safety", () => {
  it("never tears the Compose project down during an update", () => {
    const update = read("deploy/synology/update.sh");
    expect(update).not.toContain("docker compose down");
    expect(update).toContain("docker compose config --quiet");
    expect(update).toContain("previous_image_id=");
    expect(update).toContain("sleep 45");
  });

  it("keeps the production mount writable without unsupported Synology CPU controls", () => {
    const compose = read("deploy/synology/docker-compose.yml");
    expect(compose).toContain("/volume1/mac:/mnt/nas/mac  #");
    expect(compose).not.toContain("/mnt/nas/mac:ro");
    expect(compose).not.toContain("cpus:");
  });

  it("packages and imports the eligibility contract in the clean runtime image", () => {
    const dockerfile = read("apps/bridge-agent/Dockerfile");
    expect(dockerfile).toContain("/app/src/sg-eligibility-contract.json ./dist/sg-eligibility-contract.json");
    expect(dockerfile).toContain("import('./dist/sg-ingest-filter.js')");
  });

  it("does not synthesize unmanaged replacement containers", () => {
    const updater = read("apps/bridge-updater/src/updater.ts");
    expect(updater).not.toContain("recreateViaDockerRun");
    expect(updater).toContain("No Compose file found; self-update stopped without replacing the running container");
  });

  it("bridge image has no docker client or socket mount", () => {
    const [bridge, updater] = read("deploy/synology/docker-compose.yml").split(/^ {2}bridge-updater:$/m);
    expect(bridge).not.toMatch(/docker\.sock|privileged:|SYS_ADMIN/);
    expect(bridge).toContain("POPDAM_UPDATER_DIR: /updater");
    expect(read("apps/bridge-agent/Dockerfile")).not.toMatch(/download\.docker\.com|cli-plugins|docker:|compose-bin/);
    expect(bridge).toContain("cap_drop: [ALL]");
    expect(updater).toContain("/var/run/docker.sock:/var/run/docker.sock");
    expect(updater).toContain("/volume1/docker/popdam:/project:ro");
    // The updater sees neither the designs nor the network, and each side can only read the other one.
    expect(updater).not.toMatch(/\/volume1\/(mac|styleguides)/);
    expect(updater).toContain("network_mode: none");
    expect(bridge).toContain("update-status:/updater/status:ro");
    expect(updater).toContain("update-request:/request:ro");
  });

  it("names every image of the updater by its content", () => {
    const images = read("apps/bridge-updater/Dockerfile").match(/^FROM .*$/gm) ?? [];
    expect(images).toHaveLength(3);
    for (const image of images) expect(image).toMatch(/@sha256:[0-9a-f]{64}( AS |$)/);
  });
});
