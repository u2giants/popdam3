import { describe, expect, it } from "vitest";
import { windowsRuntimeState } from "./windows-agent-runtime";

const ID = "a".repeat(64);
const OTHER = "b".repeat(64);

describe("windowsRuntimeState", () => {
  it("reports match when agent and release runtime ids are equal", () => {
    expect(windowsRuntimeState({ runtime_id: ID }, ID)).toBe("match");
  });

  it("reports mismatch when the runtime ids differ", () => {
    expect(windowsRuntimeState({ runtime_id: ID }, OTHER)).toBe("mismatch");
  });

  it("reports mismatch when the agent says the installer is needed, whatever the ids", () => {
    expect(windowsRuntimeState({ runtime_id: ID, installer_needed: true }, ID)).toBe("mismatch");
    expect(windowsRuntimeState({ installer_needed: true }, undefined)).toBe("mismatch");
  });

  it("does not treat installer_needed false as a mismatch", () => {
    expect(windowsRuntimeState({ runtime_id: ID, installer_needed: false }, ID)).toBe("match");
  });

  it.each([
    ["agent id missing", {}, ID],
    ["agent id unknown", { runtime_id: "unknown" }, ID],
    ["agent id empty", { runtime_id: "" }, ID],
    ["agent id not a string", { runtime_id: 42 }, ID],
    ["release id missing", { runtime_id: ID }, undefined],
    ["release id null", { runtime_id: ID }, null],
    ["release id empty", { runtime_id: ID }, ""],
    ["release id not a string", { runtime_id: ID }, 7],
  ])("reports unknown when the %s", (_label, versionInfo, releaseId) => {
    expect(windowsRuntimeState(versionInfo, releaseId)).toBe("unknown");
  });

  it("accepts a missing version info object", () => {
    expect(windowsRuntimeState(undefined, ID)).toBe("unknown");
    expect(windowsRuntimeState(null, ID)).toBe("unknown");
  });
});
