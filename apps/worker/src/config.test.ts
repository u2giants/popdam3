import assert from "node:assert/strict";
import test from "node:test";
import { readWorkerSettings } from "./config.js";

test("valid worker settings retain their previous values", () => {
  const env = {
    WORKER_POLL_INTERVAL_MS: " 1500 ", WORKER_MAX_CONCURRENT_RUNS: "4",
    WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS: "20", AI_BATCH_CONCURRENCY: "200",
    AI_BATCH_SIZE: "1000", RICH_PDF_RETRY_AFTER_HOURS: "2.5",
    RICH_PDF_META_BATCH_SIZE: "1000", RICH_PDF_BATCH_SIZE: "10000",
    META_CONTRIBUTOR_CONCURRENCY: "32", ZAI_CODING_CONCURRENCY: "0",
  };
  const { settings, problems } = readWorkerSettings(env);
  const previous = {
    pollIntervalMs: Number(env.WORKER_POLL_INTERVAL_MS),
    maxConcurrentRuns: Number(env.WORKER_MAX_CONCURRENT_RUNS),
    maxConcurrentRunsOffHours: Number(env.WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS),
    aiBatchConcurrency: Number(env.AI_BATCH_CONCURRENCY), aiBatchSize: Number(env.AI_BATCH_SIZE),
    richPdfRetryAfterHours: Number(env.RICH_PDF_RETRY_AFTER_HOURS),
    richPdfMetaBatchSize: Number(env.RICH_PDF_META_BATCH_SIZE), richPdfBatchSize: Number(env.RICH_PDF_BATCH_SIZE),
    metaContributorConcurrency: Number(env.META_CONTRIBUTOR_CONCURRENCY), zaiCodingConcurrency: Number(env.ZAI_CODING_CONCURRENCY),
  };
  assert.deepEqual(settings, previous);
  assert.deepEqual(problems, []);
});

test("invalid worker settings use defaults and report only names and ranges", () => {
  const { settings, problems } = readWorkerSettings({
    WORKER_POLL_INTERVAL_MS: "0", WORKER_MAX_CONCURRENT_RUNS: "5",
    WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS: "21", AI_BATCH_CONCURRENCY: "201",
    AI_BATCH_SIZE: "1e3", RICH_PDF_RETRY_AFTER_HOURS: "bad",
    RICH_PDF_META_BATCH_SIZE: "1001", RICH_PDF_BATCH_SIZE: "10001",
    META_CONTRIBUTOR_CONCURRENCY: "1.5", ZAI_CODING_CONCURRENCY: "-1",
  });
  assert.deepEqual(settings, {
    pollIntervalMs: 1000, maxConcurrentRuns: 1, maxConcurrentRunsOffHours: 1,
    aiBatchConcurrency: 50, aiBatchSize: 50, richPdfRetryAfterHours: 24,
    richPdfMetaBatchSize: 20, richPdfBatchSize: 1000, metaContributorConcurrency: 2, zaiCodingConcurrency: 6,
  });
  assert.equal(problems.length, 10);
  const retryProblem = "RICH_PDF_RETRY_AFTER_HOURS must be a positive finite number; using its default";
  assert.ok(problems.includes(retryProblem));
  assert.ok(problems.every(problem => problem === retryProblem || /^[A-Z_]+ must be an integer between \d+ and \d+; using its default$/.test(problem)));
});

test("unset off-hours follows the validated day limit and blank settings use defaults", () => {
  const { settings, problems } = readWorkerSettings({
    WORKER_MAX_CONCURRENT_RUNS: "3", WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS: " ", ZAI_CODING_CONCURRENCY: "",
    RICH_PDF_RETRY_AFTER_HOURS: " ",
  });
  assert.equal(settings.maxConcurrentRunsOffHours, 3);
  assert.equal(settings.zaiCodingConcurrency, 6);
  assert.equal(settings.richPdfRetryAfterHours, 24);
  assert.deepEqual(problems, []);
});
