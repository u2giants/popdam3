import assert from "node:assert/strict";
import test from "node:test";
import { withDependencyTimeout } from "../apps/worker/src/bounded-dependency.ts";
import { backgroundWorkFinished, trackBackgroundWork } from "../apps/worker/src/shutdown.ts";

test("shutdown waits for background saves even after the scheduling timeout", async () => {
  const tagging = Promise.withResolvers();
  const suggestions = Promise.withResolvers();
  const batch = trackBackgroundWork(tagging.promise);
  void trackBackgroundWork(suggestions.promise);
  await assert.rejects(withDependencyTimeout("tagging", batch, 1), /timed out/);

  let finished = false;
  const drain = backgroundWorkFinished().then(() => { finished = true; });
  suggestions.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false);
  tagging.resolve();
  await drain;
  assert.equal(finished, true);
});
