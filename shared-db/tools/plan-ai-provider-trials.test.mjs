import assert from 'node:assert/strict';
import test from 'node:test';
import { selectProviderTrials } from '../scripts/plan-ai-provider-trials.mjs';

const model = 'vendor/model';
const endpoint = (tag, prompt, completion, status = 0) => ({ tag, status, pricing: { prompt, completion } });

test('uses workload pricing and excludes inactive, listed, blocked and unpriced endpoints', () => {
  const candidates = selectProviderTrials({
    model, scope: 'structured_vision_tagging', baseline: 'current/fp8', inputTokens: 900, outputTokens: 100, images: 1,
    endpoints: [
      endpoint('current/fp8', '0.5', '1'), endpoint('output/fp8', '0.4', '0.1'),
      endpoint('input/fp8', '0.2', '0.7'), endpoint('blocked/fp4', '0.01', '0.01'),
      endpoint('preferred/fp4', '0.01', '0.01'), endpoint('allowed/fp4', '0.01', '0.01'),
      endpoint('down/fp4', '0.01', '0.01', -2), endpoint('unknown/fp4', '', '0.01'),
    ],
    rules: [
      { model_id: model, task_scope: 'vision_tagging', provider_slug: 'blocked/*', status: 'block' },
      { model_id: model, task_scope: 'structured_vision_tagging', provider_slug: 'preferred/fp4', status: 'prefer' },
      { model_id: model, task_scope: 'text', provider_slug: 'allowed', status: 'allow' },
    ],
  });
  assert.deepEqual(candidates.map(candidate => candidate.provider), ['input/fp8', 'output/fp8']);
});

test('refuses unloaded rules or a blocked baseline', () => {
  const config = { model, scope: 'text', baseline: 'current/fp8', inputTokens: 10, outputTokens: 10, endpoints: [] };
  assert.throws(() => selectProviderTrials({ ...config, baseline: undefined }), /provider baseline/);
  assert.throws(() => selectProviderTrials(config), /policy snapshot/);
  assert.throws(() => selectProviderTrials({ ...config, rules: [
    { model_id: model, task_scope: '*', provider_slug: 'current/*', status: 'block' },
  ] }), /baseline is blocked/);
});


test('includes image and request charges and permits a listing for a different model', () => {
  const candidates = selectProviderTrials({
    model, scope: 'vision_tagging', baseline: 'base', inputTokens: 10, outputTokens: 10, images: 2,
    endpoints: [
      endpoint('base', 1, 1),
      endpoint('cheap', 0, 0),
      endpoint('equal', 1, 1),
      { ...endpoint('image-fee', 0, 0), pricing: { prompt: 0, completion: 0, image: 11 } },
      { ...endpoint('request-fee', 0, 0), pricing: { prompt: 0, completion: 0, request: 21 } },
    ],
    rules: [{ model_id: 'other/model', task_scope: '*', provider_slug: 'cheap', status: 'block' }],
  });
  assert.deepEqual(candidates, [{ provider: 'cheap', estimatedCost: 0 }]);
});
