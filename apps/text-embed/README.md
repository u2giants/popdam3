---
summary: Text query embeddings for PopDAM picture search (SigLIP2) and description matching (Qwen3).
kind: living
status: current
read-when: changing the text-embed query service
---

# PopDAM text-embed (SigLIP2 query tower + Qwen3 text-meaning)

Small always-on HTTP service that turns typed search words into 768-number
vectors using `google/siglip2-base-patch16-naflex` **text tower** — the same
model that produced the library picture vectors. Since #1037 the batch route
also returns a 1024-number text-meaning vector per text from
`Qwen/Qwen3-Embedding-0.6B` pinned at revision
`97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` (stamp
`Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3`), query
side: the text is prefixed with
`Instruct: Given a product search query, retrieve matching product descriptions\nQuery:`,
last-token pooling, L2 normalized, fp32 on CPU. Query words are capped at 64
tokens (`TEXT_MAX_TOKENS`). The prefix's attention cache is computed once at
startup so each request runs only its own tokens (same vectors, ~2x faster).
Documents are embedded elsewhere WITHOUT the prefix; both sides must use the
same stamp.

## Contract

| Endpoint | Body | Response |
|---|---|---|
| `GET /health` | — | `{ok, git_sha, model, device, dim, text_model, text_dim}` |
| `GET /health/search` | — | the same plus `took_ms`, `age_s`; 503 with `problem` when a real search batch fails or is too slow |
| `POST /embed-text` | `{text}` (1–8000 characters) | `{ok, dim, model, vector[768], took_ms}` |
| `POST /embed-text-batch` | `{texts: [up to 16, each 1–8000 characters]}` | `{ok, dim, model, vectors[768][], text_dim, text_model, text_vectors[1024][], took_ms}` |

The batch route omits the three text-meaning fields when Qwen fails or takes more
than about 3 seconds, and adds `text_error`: `failed` or `timeout`. `dam-search-ai`
logs that reason with the time taken.

A running service always has both models (#2190). If Qwen cannot load, that worker
logs `Text-meaning model ... failed to load` and exits; Uvicorn starts it again.
`EMBED_ALLOW_PARTIAL=true` lets it start with pictures only, for local work only,
never on a server; `/health` then omits the text-model fields.

Each worker runs one small real batch on itself every minute (#2670). That is meant to
keep the models in memory: left idle on the shared server they went cold, and the first
searches after that missed the 3-second limit. `/health/search` reports the last result
of the worker that answers, without running anything, so it is cheap and safe to leave
open. The outage email uses it. Do not point Coolify at it: a slow minute would take the
only copy out of service.

Auth: both POST routes require an `X-Embed-Key` header matching `EMBED_API_KEY`;
a missing or wrong key is 401. The two health addresses need no key. If `EMBED_API_KEY` is
missing or blank the service refuses to start: each worker exits with an error
naming the setting, nothing answers, and the container turns unhealthy.
`EMBED_ALLOW_NO_KEY=true` allows running without a key for local work only, never
on a server.

Two Uvicorn workers can serve requests in parallel. Search sends the typed
query and its product-phrase variants together through `/embed-text-batch`
so each model processes the texts in one pass. `/embed-text` stays SigLIP2-only.

Each worker holds both models (about 4 GB resident per worker). Before changing
worker or thread counts, check the Coolify container's memory limit against
peak usage with concurrent batches, and compare search latency under its actual
CPU quota using the eval harness.

At start each worker logs the server's memory before and after loading, its own
resident memory and the seconds it took (`memory ...`, `models loaded ...`). Read
them through Coolify's application log.

The container runs as the ordinary user `embed`, which can read the models but not change them (#2039).

## Tests

```bash
docker build -t te-test apps/text-embed
```

## Update the packages

The image installs exact versions with hashes from `requirements.txt`, and its
test stage from `requirements-dev.txt`. Both are generated: edit the matching
`.in` file, then regenerate them on Linux with Python 3.12, because the lock
differs by system:

```bash
cd apps/text-embed
docker run --rm -v "$PWD:/w" -w /w python:3.12-slim sh -c "
  pip install -q pip-tools==7.7.0 &&
  pip-compile -q --strip-extras --allow-unsafe --generate-hashes --output-file=requirements.txt requirements.in &&
  pip-compile -q --strip-extras --allow-unsafe --generate-hashes --output-file=requirements-dev.txt requirements-dev.in"
```

That keeps every version already locked. Add `--upgrade-package NAME` to move
one, or `--upgrade` to move all. `test_fixed_query_keeps_its_vector` fails if an
update changes the search vectors; stored library vectors depend on them, so do
not deploy such an update.

## Run locally (edge-dev GPU)

```powershell
$env:EMBED_ALLOW_NO_KEY = "true"
D:\ai\siglip2-embed\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8090
```

## Deploy

`publish-text-embed.yml` builds the merged commit into the image (`GIT_SHA`), asks
Coolify to deploy, then reads the live `/health` for up to 10 minutes. The run is
green only when the live service reports that commit and both models. The address
comes from the repository variable `TEXT_EMBED_PUBLIC_URL`.

Docker image is CPU-capable. Point Supabase function secrets at it:

- `TEXT_EMBED_URL` — `https://text-embed.designflow.app` (Coolify on the Hetz VPS, image built by `publish-text-embed.yml`)
- `TEXT_EMBED_KEY` — shared secret

`dam-search-ai` calls this for every typed query except product codes. If it is
down, those searches answer 503 "Search unavailable", never fewer results (D4).
