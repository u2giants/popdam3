import { pathToFileURL } from 'node:url';

const endpointTag = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?$/;
const modelId = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/;
const trialScopes = new Set(['text', 'vision_tagging', 'structured_vision_tagging']);

function price(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function endpointCost({ pricing } = {}, { inputTokens, outputTokens, images }) {
  const prompt = price(pricing?.prompt);
  const completion = price(pricing?.completion);
  const image = pricing?.image == null ? 0 : price(pricing.image);
  const request = pricing?.request == null ? 0 : price(pricing.request);
  if ([prompt, completion, image, request].includes(null)) return null;
  const total = prompt * inputTokens + completion * outputTokens + image * images + request;
  return Number.isFinite(total) ? total : null;
}

function listed(registrySlug, tag) {
  if (typeof registrySlug !== 'string') return false;
  const family = registrySlug.split('/')[0];
  return registrySlug === tag || ((registrySlug === family || registrySlug === family + '/*') && tag.startsWith(family + '/'));
}

export function selectProviderTrials({ model, scope, baseline, endpoints, rules, inputTokens, outputTokens, images = 0 }) {
  if (typeof model !== 'string' || !modelId.test(model) || !trialScopes.has(scope) ||
      typeof baseline !== 'string' || !endpointTag.test(baseline)) {
    throw new Error('Provide an OpenRouter model, task scope and provider baseline');
  }
  if (!Array.isArray(rules) || !Array.isArray(endpoints)) throw new Error('A loaded policy snapshot and endpoint catalog are required');
  if (![inputTokens, outputTokens, images].every(value => Number.isSafeInteger(value) && value >= 0) || inputTokens + outputTokens <= 0) {
    throw new Error('Use nonnegative integer workload sizes and at least one token');
  }
  const scopes = scope === 'structured_vision_tagging' ? ['vision_tagging', scope] : [scope];
  const listedForModel = rules.filter(rule => rule?.model_id === model);
  const matching = listedForModel.filter(rule => rule.task_scope === '*' || scopes.includes(rule.task_scope));
  if (matching.some(rule => rule.status === 'block' && listed(rule.provider_slug, baseline))) {
    throw new Error('The comparison baseline is blocked for this workload');
  }
  const workload = { inputTokens, outputTokens, images };
  const baselineEndpoint = endpoints.find(row => row?.tag === baseline && row.status === 0);
  const baselineCost = endpointCost(baselineEndpoint, workload);
  if (baselineCost === null) throw new Error('The baseline has no active endpoint with comparable pricing');
  return endpoints
    .filter(row => typeof row?.tag === 'string' && endpointTag.test(row.tag) && row.status === 0 && row.tag !== baseline
      && !listedForModel.some(rule => listed(rule.provider_slug, row.tag)))
    .map(row => ({ provider: row.tag, estimatedCost: endpointCost(row, workload) }))
    .filter(row => row.estimatedCost !== null && row.estimatedCost < baselineCost)
    .sort((first, second) => first.estimatedCost - second.estimatedCost || first.provider.localeCompare(second.provider));
}

async function main([model, scope, baseline, input, output, imageCount = '0']) {
  if (!modelId.test(model)) throw new Error('Usage: node scripts/plan-ai-provider-trials.mjs MODEL SCOPE BASELINE INPUT_TOKENS OUTPUT_TOKENS [IMAGE_COUNT] < rules.json');
  const [author, slug] = model.split('/');
  let snapshot = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) snapshot += chunk;
  const rules = JSON.parse(snapshot);
  const response = await fetch('https://openrouter.ai/api/v1/models/' + encodeURIComponent(author) + '/' + encodeURIComponent(slug) + '/endpoints', {
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('OpenRouter endpoint catalog returned HTTP ' + response.status);
  const { data } = await response.json();
  const trials = selectProviderTrials({
    model, scope, baseline, rules, endpoints: data?.endpoints,
    inputTokens: Number(input), outputTokens: Number(output), images: Number(imageCount),
  });
  console.log(JSON.stringify({ model, scope, baseline, trials }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
