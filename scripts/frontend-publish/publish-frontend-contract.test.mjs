import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/publish-frontend.yml', import.meta.url), 'utf8');
const steps = workflow.split(/^      - name: /m);

function stepNamed(name) {
  const step = steps.find(text => text.startsWith(name + '\n'));
  assert.ok(step, `Missing workflow step: ${name}`);
  return step;
}

const pin = stepNamed('Pin Coolify to the immutable image tag');
const deploy = stepNamed('Deploy via Coolify');
const pinScript = pin.split('\n        run: |\n')[1];
assert.ok(pinScript, 'Expected the pin step to run a shell script');

test('the pin and deploy requests use their respective tokens', () => {
  assert.match(pin, /^          COOLIFY_TOKEN: \$\{\{ secrets\.COOLIFY_WRITE_TOKEN \}\}$/m);
  assert.match(deploy, /^          COOLIFY_TOKEN: \$\{\{ secrets\.COOLIFY_TOKEN \}\}$/m);
  assert.match(pinScript, /-H "Authorization: Bearer \$\{COOLIFY_TOKEN\}"/);
});

test('the pin step exits on an empty token before calling Coolify', () => {
  const curl = pinScript.indexOf('curl ');
  assert.ok(curl >= 0, 'Expected a Coolify request');
  assert.match(pinScript.slice(0, curl), /if \[ -z "\$\{COOLIFY_TOKEN\}" \]; then\n(?:[ \t]+echo [^\n]*\n)?[ \t]+exit 1\n[ \t]+fi/);
});

test('the pin script only reads the PATCH response inside captured assignments', () => {
  for (const line of pinScript.split('\n')) {
    if (/\$\{?(?:response|body)\b/.test(line)) {
      assert.ok([
        'http_code=$(echo "$response" | tail -1)',
        'body=$(echo "$response" | head -n -1)',
      ].includes(line.trim()), "Unexpected use of the PATCH response");
    }
  }
});

test('a started release finishes, and a hung job cannot hold later ones', () => {
  const text = workflow.replace(/\r\n/g, '\n');
  assert.match(text, /^concurrency:\n  group: publish-frontend\n(?:  #.*\n)*  cancel-in-progress: false$/m);
  const jobs = text.split(/^jobs:\n/m)[1];
  const limits = [...jobs.matchAll(/^    timeout-minutes: (\d+)/gm)].map(match => Number(match[1]));
  assert.equal(limits.length, jobs.match(/^    runs-on:/gm).length);
  assert.ok(limits.every(minutes => minutes <= 30));
});
