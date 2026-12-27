import assert from "node:assert/strict";
import test from "node:test";
import { createEnvironmentReader } from "./env.js";

const range = { min: 1, max: 10 };

for (const [raw, expected] of [
  [undefined, 5],
  ["", 5],
  ["   ", 5],
  [" 7 ", 7],
  ["1", 1],
  ["10", 10],
  ["+03", 3],
] as const) {
  test(`valid or unset value ${JSON.stringify(raw)}`, () => {
    const { intSetting, problems } = createEnvironmentReader({ EXAMPLE: raw });
    assert.equal(intSetting("EXAMPLE", 5, range), expected);
    assert.deepEqual(problems, []);
  });
}

for (const raw of ["10abc", "abc", "1.5", "1e9", "0x8", "0", "-5", "11", "9007199254740993"]) {
  test(`rejects ${JSON.stringify(raw)}`, () => {
    const { intSetting, problems } = createEnvironmentReader({ EXAMPLE: raw });
    assert.equal(intSetting("EXAMPLE", 5, range), 5);
    assert.deepEqual(problems, ["EXAMPLE must be an integer between 1 and 10; using its default"]);
  });
}

test("zero is valid when a setting reserves it", () => {
  const { intSetting, problems } = createEnvironmentReader({ EXAMPLE: "0" });
  assert.equal(intSetting("EXAMPLE", 5, { min: 0, max: 10 }), 0);
  assert.deepEqual(problems, []);
});

test("collects failures by name without including any setting values", () => {
  const { intSetting, problems } = createEnvironmentReader({
    EXAMPLE: "unrecognized-value",
    EXAMPLE_SECRET: "private-value",
  });
  assert.equal(intSetting("EXAMPLE", 5, range), 5);
  assert.equal(intSetting("EXAMPLE_SECRET", 5, range), 5);
  assert.deepEqual(problems, [
    "EXAMPLE must be an integer between 1 and 10; using its default",
    "EXAMPLE_SECRET must be an integer between 1 and 10; using its default",
  ]);
});
