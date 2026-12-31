---
summary: GPU poller install and run guide for image similarity (DINOv3+SigLIP2) and the durable search-document embedding lane; claim/heartbeat queue loop on edge-dev.
kind: living
status: current
read-when: installing, running or changing the image-embed GPU poller
---

# apps/image-embed-worker — PopDAM image-similarity GPU poller

Pull-based GPU worker for the image-similarity feature (issue #486,
`plan_image_similarity_upload_search.md` Step 3) and the durable
search-document embedding lane (issue #646 cure (d)). Runs on an owner GPU
desktop (today: **edge-dev**, RTX 3060 Ti), connects out to the shared
Supabase database **through the pooler** and drains four lanes — two job
lanes from `dam.image_embed_jobs`:

- **query lane** — uploaded pictures from the `image-similarity` edge
  function. Claim 1 row / lease 30 s / poll 1 s. Payload is magic-byte
  checked, Pillow-validated (bombs, animations, unsupported containers
  rejected permanently), border-cropped, embedded on both towers, and the
  two `halfvec(768)` results are written back onto the job row via
  `dam.complete_image_embed_job`.
- **index lane** — per-asset thumbnails enqueued by the
  `trg_assets_enqueue_image_embed` trigger (or the backfill op). Claim
  batch 32 / lease 300 s / poll 5 s, thumbnail downloaded from Spaces,
  border-cropped, embedded, vectors upserted with the exact model stamp.
- **search-document lane** (`public.dam_search_documents`, popdam3 #646) —
  claims unembedded rows via `public.claim_dam_search_embedding_documents`
  (batch 64 / lease 900 s / poll 5 s; **style-group docs claim first**,
  ordered server-side), embeds the doc thumbnail with the SigLIP2 tower
  only (no border-crop — the existing ~150k-doc corpus is uncropped and
  mixed treatment would skew similarity) and writes `vector(768)` through
  `public.upsert_dam_search_embedding` with the stamp
  `google/siglip2-base-patch16-naflex` (pinned by `search_dam_documents`'
  SQL — NOT `IMAGE_SIM_EMBEDDING_MODEL`). Errors go through
  `public.mark_dam_search_embedding_error` (missing thumbnail = transient,
  download/decode = transient). The database skips documents without a
  thumbnail until one arrives (shared-db #5585); waiting documents do not
  consume retries. This lane is what keeps group vectors from
  re-starving after every nightly style-group rebuild; it runs whenever the
  service is up (semantic search is a separate feature from
  `IMAGE_EMBED_ENABLED`), and `--no-search-lane` disables it.

  Requires the shared-db EXECUTE grants for `dam_image_embed_worker` on the
  four `*_dam_search_embedding*` RPCs. Without them the lane logs one
  `search_lane_error`, cools down 10 minutes and retries — the other lanes
  keep working.

PopSG lane (#706): the same service embeds `style_guide_search_documents` thumbnails through the `*_sg_search_embedding*` RPCs, same model and no border-crop. It claims up to 32 documents. It checks for work again after 1 second when it found some and after 30 seconds when it found none (`SG_SEARCH_POLL_S`, `SG_SEARCH_IDLE_POLL_S`); documents without a thumbnail are never claimed and are reported as `waiting_for_thumbnail_documents` (popcre/shared-db#8172). Uploaded-image searches are served between saves, and DAM gets its turn between rounds. Batch and claim-error logs identify `lane: dam` or `lane: sg`. `--no-search-lane` disables it too.

**Fair lane shares (#2600).** The batch sizes above are maximums. After each round, a lane's next claim is sized from its own pace to fit 20 seconds, and never below 8 (`LANE_ROUND_BUDGET_S`, `LANE_BATCH_MIN`). All four background lanes follow the same rule, so a slow period shortens every round alike.

**Priority (#2600).** Task Scheduler starts tasks below normal priority by default. On a busy computer that leaves the worker almost no processor time: in a test with competing work on the same cores, picture preparation ran about 200 times slower, against 2 times at normal priority. The service now sets itself to normal priority at start and logs `process_priority` with the priority before and after.

**Finding a slow stage.** Every batch line carries `seconds`: `claim`, `download`, `prepare` (decode and crop), `model`, `save`, `query` (picture searches answered in between), `total` and `cpu` (processor time used by the process). Much time in `prepare` with little `cpu` means other programs kept the worker waiting; in `model` it can also be the graphics card.

Text-meaning lane (#1037 Step 4): embeds each search document's catalog text (descriptions, licensor, property, characters, folders — built server-side by `dam.search_text_embedding_input`) into `dam.search_text_vectors` with `Qwen/Qwen3-Embedding-0.6B` at revision `97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3`: fp16 on the GPU, left padding, last-token pooling, L2-normalized, `halfvec(1024)`, document side with **no** instruction prefix. Claim batch 64 / lease 600 s / poll 2 s while work exists, 30 s when idle (`TEXT_*` in `config.py`); style groups claim first, server-side. RPCs: `claim_dam_search_text_embedding_documents`, `upsert_dam_search_text_embedding`, `mark_dam_search_text_embedding_error`; progress: `select * from public.get_dam_search_text_embedding_status()` (as postgres). The model stamp written is the `model` value the claim returns (`admin_config.SEARCH_TEXT_EMBEDDING_MODEL`); if it differs from `config.TEXT_MODEL_STAMP` the lane refuses to embed, logs `text_lane_error` and cools down. Inputs longer than 512 tokens are truncated, never failed; empty inputs are marked permanent. The model loads on first work (~1.3 GB of GPU memory) and is released after 10 idle minutes. A missing grant or RPC logs one `text_lane_error`, cools down 10 minutes and retries — the other lanes keep working. `--no-text-lane` disables it; `--text-model-path` points at a local snapshot folder (edge-dev passes the pinned snapshot under `D:\models\huggingface\hub` so the service never downloads). Measured on edge-dev: about 80 documents per second of GPU time; the database round trip per save sets the real rate (see #1037).

Heartbeat: `dam.image_embed_worker_heartbeat(worker_id)` every **30 s**;
`public.image_embed_status().workers_fresh` reports the fleet available
while at least one heartbeat is < 90 s old.

Both lanes are gated on `admin_config.IMAGE_EMBED_ENABLED` (read via
`dam.image_embed_enabled()`); when false the service idles and keeps
heartbeating.

Models (cached on the GPU box — no HF token needed after first download):
DINOv3 ViT-B/16 (`facebook/dinov3-vitb16-pretrain-lvd1689m`) +
SigLIP 2 base (`google/siglip2-base-patch16-naflex`), both legs
L2-normalized fp32→halfvec, dual-tower math ported verbatim from the
GPU-proven backfill script.

## Files

| File | Purpose |
|------|---------|
| `image_embed_poller.py` | The service (ported reference + query lane) |
| `text_embedder.py` | Lazy document text model used by the poller |
| `config.py` | Poller-side tunable defaults (plan Muse 18) |
| `requirements.txt` | Pinned to the proven edge-dev environment |
| `tests/test_image_embed_poller.py` | Border-crop, upload-reject, search and text-lane tests (no GPU needed) |

## Connection (pooler TLS, TCP 5432 — IPv4)

The desktop dials **outbound TCP 5432 with TLS** to the Supabase pooler —
not the HTTPS project URL. The DSN user MUST carry the tenant suffix:

```
dam_image_embed_login.qsllyeztdwjgirsysgai
```

A bare `dam_image_embed_login` username fails with
`no tenant identifier` on the shared pooler. Password comes from 1Password
vault `vibe_coding`, item *"dam_image_embed_login DB password (PopDAM
image-embed worker, qsllyeztdwjgirsysgai)"* — kept in a protected
`worker.dsn` file, never on the command line, in logs, or in git.

## Model stamp — single source of truth

`admin_config.IMAGE_SIM_EMBEDDING_MODEL` is the only stamp source. The DB
login role cannot read `admin_config`, so at install/upgrade time copy the
exact value into a protected `worker.stamp` file:

```sql
-- run once as postgres (or read it in Settings) when installing/upgrading:
select value from admin_config where key = 'IMAGE_SIM_EMBEDDING_MODEL';
```

The service refuses to start without `--stamp-file`/`--stamp`. If the stamp
ever changes in admin_config (torch/model upgrade), update `worker.stamp`
and restart — vectors written with a stale stamp simply stay invisible to
search until re-embedded (that is the multi-stamp window the plan guards
with `IMAGE_SIM_REEMBED_IN_PROGRESS`).

**A new torch needs a new stamp only when the vectors change (#2629).** The stamp
says `torch2.6.0`, the version that embedded the library; the worker now runs
torch 2.13.0 with the same stamp. On 84 made-up pictures no number in a picture
vector moved by more than 0.000005, about the rounding of the saved vectors
(five decimals), and the nearest pictures and their order were the same. Before
another change of torch, torchvision or transformers, embed the same pictures in
the old and new environment and compare. If the order changes, use a new stamp
and re-embed.

## Install on a GPU Windows box (edge-dev runbook)

Proven environment: Python 3.13 + `.venv-torch2.13` in `D:\ai\popdam-image-embed-worker`.

The folder is on a slow disk: a first start takes minutes, and a check that reads
another environment there slows the running worker.

1. Copy this folder from the repo to the GPU box (e.g.
   `D:\ai\popdam-image-embed-worker`), or update the existing copy after a
   repo change.
2. Create the venv and install pins:
   `python -m venv .venv && .venv\Scripts\pip install -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cu126`
   (without that address Windows gets a torch that cannot use the graphics card).
   To change a package, build the new environment beside the old one, compare the
   vectors of fixed pictures in both, then name the new folder in
   `run_service.cmd` and load it as in step 5. Keep the old folder to go back
   to; do not rename either, because installed commands keep their first path.
3. Create protected files next to the script (never commit them):
   - `worker.dsn` — the full pooler DSN (`sslmode=require`)
   - `worker.stamp` — the exact `IMAGE_SIM_EMBEDDING_MODEL` value
4. Prove the GPU + towers: `.venv\Scripts\python image_embed_poller.py --selftest`
   (expect `"ok": true`, `"device": "cuda"`; `nvidia-smi` lies over RDP —
   trust `torch.cuda.is_available()`).
5. Register the always-on service with Task Scheduler (batch/schtasks
   pattern, detached):

   ```bat
   schtasks /Create /TN PopDAM-ImageEmbedWorker /SC ONSTART /RU <user ^
     /TR "cmd /c D:\ai\popdam-image-embed-worker\run_service.cmd" /F
   ```

   **Then remove the execution time limit** (the 2026-10-29 outage: Task
   Scheduler's default 72-hour `ExecutionTimeLimit` killed the service
   exactly three days after boot-start, silently). One-time, per task:

   ```powershell
   Set-ScheduledTask -TaskName PopDAM-ImageEmbedWorker -Settings `
     (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 0))
   ```

   **Then make it independent of the desktop session and self-restarting**
   (the 2026-11-06 outage: the task was "Interactive only", died with the
   signed-in session, and stayed down 3.5 days). Run elevated, once:

   ```powershell
   $boot = New-ScheduledTaskTrigger -AtStartup
   $rep  = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
   $set  = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
     -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
   $pri  = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\<user>" -LogonType S4U -RunLevel Limited
   Set-ScheduledTask -TaskName PopDAM-ImageEmbedWorker -Trigger $boot,$rep -Settings $set -Principal $pri
   ```

   The 5-minute trigger is ignored while the service runs and restarts it
   when it is not. Check: `(Get-ScheduledTask PopDAM-ImageEmbedWorker).Principal.LogonType`
   is `S4U` and there are two triggers. The Production Canary workflow
   opens an alert issue when the heartbeat goes stale
   (`public.image_embed_status().workers_fresh`).

   **Loading a new version (#2600).** `Stop-ScheduledTask` does not end the
   running Python processes, and a normal `Stop-Process` is refused: ending them
   needs an administrator window. Until they end they hold `service.log` open,
   so the task cannot start the new version beside them. Match the process by ID
   and start time, end it, then start the task. Confirm that `service.log` shows
   `process_priority` with `"now": "normal"`, then `service_start`.

   `run_service.cmd` (create alongside the script):

   ```bat
   @echo off
   cd /d D:\ai\popdam-image-embed-worker
   .venv\Scripts\python.exe image_embed_poller.py ^
     --dsn-file D:\ai\popdam-image-embed-worker\worker.dsn ^
     --stamp-file D:\ai\popdam-image-embed-worker\worker.stamp ^
     --worker-id edge-dev-rtx3060ti ^
     --text-model-path D:\models\huggingface\hub\models--Qwen--Qwen3-Embedding-0.6B\snapshots\97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3 ^
     >> service.log 2>&1
   ```

6. Start it: `schtasks /Run /TN PopDAM-ImageEmbedWorker`, then verify the
   heartbeat row and queue drain (as postgres):

   ```sql
   select * from dam.image_embed_worker_heartbeat;
   select public.image_embed_status();
   ```

## One-off backfill / delta drain

```bat
.venv\Scripts\python.exe image_embed_poller.py --dsn-file worker.dsn ^
  --stamp-file worker.stamp --once-drain
```

`--once-drain` drains the search-document lane first (style-group docs
first, server-side claim order), then the text-meaning lane, then the index lane; it exits after 6
consecutive empty polls on both and never touches the query lane (uploads
need the always-on service, not a drain).

## Second box: text-only mode

`--text-only` runs only the text-meaning lane: it never loads the picture
models and runs no query, index or search-document lane and no heartbeat, so
the box never counts as the picture worker. Claims are leased per
`--worker-id`, so any number of boxes share the text backlog safely, and a
box that is switched off simply lets its leases expire. Only `--dsn-file` is
needed (no stamp). A GPU newer than the pinned torch (for example an RTX 50
series card) needs a CUDA 12.8 torch build; text vectors stay
interchangeable (checked by cosine > 0.999 against edge-dev on sample texts).

```bat
@echo off
cd /d D:\ai\popdam-text-embed-worker
.venv\Scripts\python.exe image_embed_poller.py --text-only ^
  --dsn-file D:\ai\popdam-text-embed-worker\worker.dsn ^
  --worker-id <box>-text ^
  --text-model-path <pinned Qwen3-Embedding snapshot folder> ^
  >> service.log 2>&1
```

Install it as its own scheduled task (boot trigger plus the 5-minute
restart trigger, as above) under a separate task name.

## Long-term placement

This service stays a pull-based desktop worker by design (plan section 8):
cloud cannot reach Tailscale desktops, and GPU embeds are cheapest on the
owner hardware that already caches the models. Adding a second GPU box =
install the same folder, give it its own `--worker-id`, and heartbeat
freshness already tolerates one box being offline.
