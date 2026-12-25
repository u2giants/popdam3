import { describe, expect, it } from "vitest";
import { canResumeFrom } from "../../supabase/functions/_shared/operation-policy.js";
import examples from "./fixtures/resume-positions.json";

// The worker runs the same examples: apps/worker/src/operation-registry.test.ts.
describe("whether a job continues from its saved position when a person starts it", () => {
  it.each(examples.map((example) => [example.job, JSON.stringify(example.position), example] as const))("%s from %s", (_job, _position, { job, position, params, resumes }) => {
    expect(canResumeFrom(job, position, params)).toBe(resumes);
  });
});
