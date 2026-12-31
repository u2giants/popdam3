"""
SigLIP2 text-embedding service for PopDAM typed search queries.

Same model / math as the GPU image embedder (D:\\ai\\siglip2-embed):
  text tower -> pooler_output -> L2 normalize -> 768 floats.

POST /embed-text        {"text": "..."}    -> {"ok":true,"dim":768,"model":"...","vector":[...]}
POST /embed-text-batch  {"texts": ["..."]} -> {"ok":true,"dim":768,"model":"...","vectors":[[...],...],
                                               "text_dim":1024,"text_model":"...","text_vectors":[[...],...]}
GET  /health                               -> {"ok":true,"git_sha":"...","model":"...","text_model":"...",...}
GET  /health/search                        -> the same plus took_ms and age_s of the last self-check;
                                              503 when a real search batch fails or is too slow

The batch route also returns the Qwen3 text-meaning vector per text (#1037):
query side, instruction prefix, last-token pooling, L2 normalize. When those
vectors are left out, text_error says why: "timeout" or "failed" (#2190).
"""
from __future__ import annotations

import copy
import hmac
import logging
import os
import threading
import time
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeoutError
from contextlib import asynccontextmanager
from typing import Annotated


def _log_memory(stage: str, path: str, fields: tuple[str, ...]) -> None:
    """One start-up line of memory figures, to size releases on the shared server (#2190)."""
    try:
        with open(path, encoding="ascii") as f:
            values = dict(line.split(":", 1) for line in f if ":" in line)
        found = " ".join(f"{k}={int(values[k].split()[0]) // 1024}MB" for k in fields if k in values)
    except (OSError, ValueError, IndexError):  # not Linux: figures are optional
        found = "unavailable"
    print(f"memory {stage} pid={os.getpid()} at={time.strftime('%H:%M:%SZ', time.gmtime())} {found}", flush=True)


# Before the slow imports, so a release reads it while the previous container still runs.
_log_memory("server-before-load", "/proc/meminfo", ("MemTotal", "MemAvailable", "SwapFree"))
_load_started = time.perf_counter()

import torch
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from transformers import AutoModel, AutoProcessor, AutoTokenizer


def _load_api_key(env: Mapping[str, str]) -> str:
    key = env.get("EMBED_API_KEY", "")
    if key.strip():
        return key
    if env.get("EMBED_ALLOW_NO_KEY") == "true":
        return ""
    raise RuntimeError(
        "EMBED_API_KEY is missing or blank; the service will not start without it. "
        "EMBED_ALLOW_NO_KEY=true is for local work only."
    )


# Local work only: start with the picture model alone when Qwen3 cannot load (#2190).
ALLOW_PARTIAL = os.environ.get("EMBED_ALLOW_PARTIAL") == "true"
# Built into the image; the release check compares it with the merged commit.
GIT_SHA = os.environ.get("GIT_SHA") or "unknown"

MODEL_ID = os.environ.get("SIGLIP2_MODEL", "google/siglip2-base-patch16-naflex")
MODEL_STAMP = MODEL_ID
API_KEY = _load_api_key(os.environ)
PORT = int(os.environ.get("PORT", "8090"))

TEXT_MODEL_ID = "Qwen/Qwen3-Embedding-0.6B"
TEXT_MODEL_REVISION = "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3"
TEXT_MODEL_STAMP = f"{TEXT_MODEL_ID}@{TEXT_MODEL_REVISION}"
TEXT_DIM = 1024
# Search thresholds were tuned with no space after Query: (#1043).
QUERY_PREFIX = "Instruct: Given a product search query, retrieve matching product descriptions\nQuery:"
# Typed queries are short; cap the tokens so a pasted paragraph cannot stall the CPU.
TEXT_MAX_TOKENS = int(os.environ.get("TEXT_MAX_TOKENS", "64"))

# Each worker runs one small real batch this often. It shows whether searches are
# answered in time, and it keeps the models in memory: left idle on the shared server
# they went cold, and the first searches after that missed the time limit (#2670).
SELF_CHECK_SECONDS = 60
# Older than this, the self-check itself has stopped.
SELF_CHECK_MAX_AGE_SECONDS = 180


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    threading.Thread(target=_self_check_loop, daemon=True, name="self-check").start()
    yield


app = FastAPI(title="PopDAM SigLIP2 text embed", version="1.0.0", lifespan=_lifespan)

_device = "cuda" if torch.cuda.is_available() else "cpu"
_processor = AutoProcessor.from_pretrained(MODEL_ID)
_model = AutoModel.from_pretrained(MODEL_ID).to(_device).eval()

_pool = ThreadPoolExecutor(max_workers=1)
try:
    _text_tokenizer = AutoTokenizer.from_pretrained(
        TEXT_MODEL_ID, revision=TEXT_MODEL_REVISION, padding_side="left"
    )
    if _text_tokenizer.pad_token_id is None:
        raise ValueError("Qwen tokenizer needs a padding token")
    _text_model = AutoModel.from_pretrained(
        TEXT_MODEL_ID, revision=TEXT_MODEL_REVISION, dtype=torch.float32
    ).to(_device).eval()
    # The instruction prefix is identical for every query, so its attention cache is
    # computed once at startup; each request then runs only its own few tokens
    # (~2x faster on CPU, same vectors to within float rounding).
    _prefix_ids = _text_tokenizer(QUERY_PREFIX, add_special_tokens=False)["input_ids"]
    with torch.inference_mode():
        _prefix_cache = _text_model(
            input_ids=torch.tensor([_prefix_ids], device=_device), use_cache=True
        ).past_key_values
except Exception:
    # Half a service answers some searches and fails the rest, so this copy must not start.
    logging.exception("Text-meaning model %s failed to load", TEXT_MODEL_ID)
    if not ALLOW_PARTIAL:
        raise
    _text_model = None


_log_memory("server-after-load", "/proc/meminfo", ("MemTotal", "MemAvailable", "SwapFree"))
_log_memory("copy-after-load", "/proc/self/status", ("VmRSS", "VmHWM", "RssAnon", "RssFile"))
print(f"models loaded pid={os.getpid()} seconds={time.perf_counter() - _load_started:.1f}", flush=True)


# One limit for every text the service accepts, single or batched (#1105).
TEXT_MAX_CHARS = 8000
TextInput = Annotated[str, Field(min_length=1, max_length=TEXT_MAX_CHARS)]


class EmbedRequest(BaseModel):
    text: TextInput


class EmbedBatchRequest(BaseModel):
    # Search sends the typed query plus its product-phrase variants together:
    # one forward pass for them all instead of requests that queue on the CPU
    # (padding is already fixed at max_length, so extra texts cost ~nothing).
    texts: list[TextInput] = Field(..., min_length=1, max_length=16)


def _as_tensor(out):
    if hasattr(out, "pooler_output"):
        return out.pooler_output
    if isinstance(out, (tuple, list)):
        return out[0]
    return out


@torch.inference_mode()
def _embed_texts(texts: list[str]) -> list[list[float]]:
    inputs = _processor(
        text=texts,
        return_tensors="pt",
        padding="max_length",
        max_length=64,
        truncation=True,
    )
    inputs = {k: v.to(_device) for k, v in inputs.items()}
    feats = _as_tensor(_model.get_text_features(**inputs))
    feats = torch.nn.functional.normalize(feats, dim=-1)
    return feats.cpu().tolist()


def query_text_for(text: str) -> str:
    return f"{QUERY_PREFIX}{text}"


@torch.inference_mode()
def _embed_query_texts(texts: list[str]) -> list[list[float]]:
    p = len(_prefix_ids)
    ids = _text_tokenizer(
        [query_text_for(t) for t in texts], truncation=True, max_length=p + TEXT_MAX_TOKENS
    )["input_ids"]
    if not all(r[:p] == _prefix_ids and len(r) > p for r in ids):
        return _embed_query_texts_full(texts)
    suffixes = [r[p:] for r in ids]
    batch, width = len(suffixes), max(map(len, suffixes))
    # Right-pad the query tokens and read each row at its own last real token:
    # with causal attention this equals left padding + last position.
    input_ids = torch.full((batch, width), _text_tokenizer.pad_token_id, dtype=torch.long)
    mask = torch.zeros((batch, p + width), dtype=torch.long)
    mask[:, :p] = 1
    for i, row in enumerate(suffixes):
        input_ids[i, : len(row)] = torch.tensor(row)
        mask[i, p : p + len(row)] = 1
    cache = copy.deepcopy(_prefix_cache)
    cache.batch_repeat_interleave(batch)
    positions = torch.arange(p, p + width).unsqueeze(0).expand(batch, width)
    hidden = _text_model(
        input_ids=input_ids.to(_device),
        attention_mask=mask.to(_device),
        position_ids=positions.to(_device),
        past_key_values=cache,
        use_cache=True,
    ).last_hidden_state
    last = torch.tensor([len(r) - 1 for r in suffixes], device=hidden.device)
    feats = torch.nn.functional.normalize(hidden[torch.arange(batch, device=hidden.device), last], dim=-1)
    return feats.float().cpu().tolist()


@torch.inference_mode()
def _embed_query_texts_full(texts: list[str]) -> list[list[float]]:
    """Reference path: whole prefixed text, left padding, last token."""
    prefix_tokens = len(_prefix_ids)
    inputs = _text_tokenizer(
        [query_text_for(t) for t in texts],
        return_tensors="pt",
        padding=True,
        truncation=True,
        max_length=prefix_tokens + TEXT_MAX_TOKENS,
    )
    inputs = {k: v.to(_device) for k, v in inputs.items()}
    hidden = _text_model(**inputs).last_hidden_state
    feats = torch.nn.functional.normalize(hidden[:, -1], dim=-1)
    return feats.float().cpu().tolist()


def embed_text(text: str) -> list[float]:
    return _embed_texts([text])[0]


def _check_key(x_embed_key: str | None) -> None:
    if not API_KEY:
        return
    if x_embed_key is None or not hmac.compare_digest(
        x_embed_key.encode("utf-8"), API_KEY.encode("utf-8")
    ):
        raise HTTPException(status_code=401, detail="invalid embed key")


@app.get("/health")
def health() -> dict:
    return {
        "ok": True,
        "git_sha": GIT_SHA,
        "model": MODEL_STAMP,
        "device": _device,
        "dim": 768,
        **({"text_model": TEXT_MODEL_STAMP, "text_dim": TEXT_DIM} if _text_model is not None else {}),
    }


# (finished at, problem or None, milliseconds) of this worker's last self-check.
_last_self_check: tuple[float, str | None, int] | None = None


def _self_check() -> None:
    global _last_self_check
    started = time.perf_counter()
    try:
        problem = _embed_batch(["frame"]).get("text_error")
    except Exception:
        logging.exception("Search self-check failed")
        problem = "failed"
    took_ms = int((time.perf_counter() - started) * 1000)
    if problem is None and took_ms > SEARCH_LIMIT_SECONDS * 1000:
        problem = "timeout"
    if problem:
        logging.error("Search self-check: %s after %d ms", problem, took_ms)
    _last_self_check = (time.monotonic(), problem, took_ms)


def _self_check_loop() -> None:
    while True:
        _self_check()
        time.sleep(SELF_CHECK_SECONDS)


# Not part of /health: Coolify and the proxy use that one, and would take the only
# running copy out of service over a slow minute.
@app.get("/health/search")
def health_search() -> JSONResponse:
    if _last_self_check is None:
        return JSONResponse({"ok": False, "problem": "not checked yet"}, status_code=503)
    finished, problem, took_ms = _last_self_check
    age_s = int(time.monotonic() - finished)
    if problem is None and age_s > SELF_CHECK_MAX_AGE_SECONDS:
        problem = "self-check stopped"
    if problem:
        return JSONResponse(
            {"ok": False, "problem": problem, "took_ms": took_ms, "age_s": age_s}, status_code=503
        )
    return JSONResponse({**health(), "took_ms": took_ms, "age_s": age_s})


@app.post("/embed-text")
def embed_text_route(
    body: EmbedRequest,
    x_embed_key: str | None = Header(default=None),
) -> dict:
    _check_key(x_embed_key)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="empty text")
    started = time.perf_counter()
    vector = embed_text(text)
    if not vector or len(vector) != 768:
        raise HTTPException(status_code=500, detail=f"bad dim {len(vector) if vector else 0}")
    return {
        "ok": True,
        "dim": 768,
        "model": MODEL_STAMP,
        "vector": vector,
        "took_ms": int((time.perf_counter() - started) * 1000),
    }


@app.post("/embed-text-batch")
def embed_text_batch_route(
    body: EmbedBatchRequest,
    x_embed_key: str | None = Header(default=None),
) -> dict:
    _check_key(x_embed_key)
    texts = [t.strip() for t in body.texts]
    if not all(texts):
        raise HTTPException(status_code=400, detail="empty text in batch")
    return _embed_batch(texts)


# Leaves room for transport inside the search caller's four-second deadline.
SEARCH_LIMIT_SECONDS = 3


def _embed_batch(texts: list[str]) -> dict:
    started = time.perf_counter()
    # Both models in parallel: torch releases the GIL during the forward pass.
    text_future = _pool.submit(_embed_query_texts, texts) if _text_model is not None else None
    vectors = _embed_texts(texts)
    if not vectors or any(len(v) != 768 for v in vectors):
        raise HTTPException(status_code=500, detail="bad dims in batch")
    meaning = {"text_error": "failed"}
    if text_future is not None:
        try:
            text_vectors = text_future.result(
                timeout=max(0, SEARCH_LIMIT_SECONDS - (time.perf_counter() - started))
            )
            if len(text_vectors) != len(texts) or any(len(v) != TEXT_DIM for v in text_vectors):
                raise ValueError("bad text dims in batch")
            meaning = {"text_vectors": text_vectors, "text_dim": TEXT_DIM, "text_model": TEXT_MODEL_STAMP}
        except FutureTimeoutError:
            text_future.cancel()
            meaning = {"text_error": "timeout"}
            logging.error("Qwen batch too slow: gave up after %d ms", int((time.perf_counter() - started) * 1000))
        except Exception:
            logging.exception("Qwen batch failed")
    return {
        "ok": True,
        "dim": 768,
        "model": MODEL_STAMP,
        "vectors": vectors,
        **meaning,
        "took_ms": int((time.perf_counter() - started) * 1000),
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=PORT)
