import { expect, it } from "vitest";
import { agentAppliesRules } from "./agent-version";

it.each(["1.16.21", "v1.16.21", "1.16.21-stable", "1.16.21+build.1", "1.17.0", "2.0.0"])(
  "recognizes rule support in %s",
  (version) => expect(agentAppliesRules(version)).toBe(true),
);

it.each(["1.16.20-stable", "1.15.99", "unknown", undefined, "2.0", "2..0", "invalid 2.0.0"])(
  "does not assume rule support in %s",
  (version) => expect(agentAppliesRules(version)).toBe(false),
);
