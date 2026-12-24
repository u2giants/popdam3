// Refuses to build the sandbox site against production or with a half-set
// database override (#949). URL and KEY come from repository variables.
import { readFileSync } from 'node:fs';

function refuse(reason) {
  console.error(`Refusing the sandbox build: ${reason}`);
  process.exit(1);
}

const appMode = readFileSync(new URL('../src/lib/app-mode.ts', import.meta.url), 'utf8');
function constant(name) {
  const value = appMode.match(new RegExp(`const ${name} = "([^"]+)"`))?.[1];
  return value ?? refuse(`cannot read ${name} from src/lib/app-mode.ts`);
}

// A legacy key is a JWT whose payload names its project; a publishable key names none.
function keyProject(key) {
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).ref;
  } catch {
    return undefined;
  }
}

const url = process.env.URL?.trim() ?? '';
const key = process.env.KEY?.trim() ?? '';

const project = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/)?.[1];
if (!project) refuse('SANDBOX_SUPABASE_URL is missing or is not a Supabase project address');
if (project === constant('PRODUCTION_SUPABASE_PROJECT_REF')) refuse('SANDBOX_SUPABASE_URL points at production');
if (!key) refuse('SANDBOX_SUPABASE_ANON_KEY is missing');
if (key === constant('PRODUCTION_ANON_KEY')) refuse('SANDBOX_SUPABASE_ANON_KEY is the production key');
if (key.startsWith('eyJ') && keyProject(key) !== project) {
  refuse('SANDBOX_SUPABASE_ANON_KEY belongs to a different project than SANDBOX_SUPABASE_URL');
}
console.log('Sandbox target accepted: not production.');
