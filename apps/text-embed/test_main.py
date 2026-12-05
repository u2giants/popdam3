"""Model-backed tests run during the image build."""
import math
import os

os.environ.setdefault("EMBED_API_KEY", "k")

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402

client = TestClient(main.app)
H = {"X-Embed-Key": os.environ["EMBED_API_KEY"]}


def _cos(a, b):
    return sum(x * y for x, y in zip(a, b))


def test_health_reports_both_models():
    body = client.get("/health").json()
    assert body["model"] == "google/siglip2-base-patch16-naflex"
    assert body["text_model"] == "Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3"
    assert body["dim"] == 768 and body["text_dim"] == 1024


def test_key_required():
    r = client.post("/embed-text-batch", json={"texts": ["a"]})
    assert r.status_code == 401


def test_query_prefix_exact():
    assert main.query_text_for("marie frame") == (
        "Instruct: Given a product search query, retrieve matching product descriptions\nQuery:marie frame"
    )


def test_batch_returns_both_vectors_backward_compatible():
    texts = ["framed print", "picture frame wall art", "lap desk"]
    body = client.post("/embed-text-batch", json={"texts": texts}, headers=H).json()
    assert body["ok"] and body["dim"] == 768 and body["model"] == main.MODEL_STAMP
    assert len(body["vectors"]) == 3 and all(len(v) == 768 for v in body["vectors"])
    assert body["text_model"] == main.TEXT_MODEL_STAMP and body["text_dim"] == 1024
    tv = body["text_vectors"]
    assert len(tv) == 3 and all(len(v) == 1024 for v in tv)
    for v in tv:
        assert math.isclose(math.sqrt(sum(x * x for x in v)), 1.0, abs_tol=1e-3)
    assert _cos(tv[0], tv[1]) > _cos(tv[0], tv[2])


def test_batch_padding_does_not_change_vectors():
    alone = main._embed_query_texts(["marie frame"])[0]
    padded = main._embed_query_texts(["marie frame", "a much longer query about framed wall art prints"])[0]
    assert _cos(alone, padded) > 0.999


def test_prefix_cache_matches_full_forward(monkeypatch):
    qs = ["marie frame", "spiderman lap desk", "nightmare before christmas jack skellington sign"]
    expected = main._embed_query_texts_full(qs)
    def unexpected_fallback(texts):
        raise AssertionError("prefix cache bypassed")
    monkeypatch.setattr(main, "_embed_query_texts_full", unexpected_fallback)
    for a, b in zip(main._embed_query_texts(qs), expected, strict=True):
        assert _cos(a, b) > 0.9999


def test_long_query_truncated():
    # Longest text the service accepts (#1105): still cut to TEXT_MAX_TOKENS.
    long = ("frame " * main.TEXT_MAX_CHARS)[: main.TEXT_MAX_CHARS]
    lengths = []
    def record_length(module, args, kwargs):
        lengths.append(kwargs["attention_mask"].shape[1])
    with main._text_model.register_forward_pre_hook(record_length, with_kwargs=True):
        main._embed_query_texts([long])
    assert lengths == [len(main._prefix_ids) + main.TEXT_MAX_TOKENS]


def test_qwen_failure_preserves_pictures(monkeypatch):
    def broken(texts):
        raise RuntimeError("Qwen unavailable")
    monkeypatch.setattr(main, "_embed_query_texts", broken)
    body = client.post("/embed-text-batch", json={"texts": ["frame"]}, headers=H).json()
    assert len(body["vectors"][0]) == 768
    assert "text_vectors" not in body


def test_single_and_batch_share_one_text_limit():
    single = main.EmbedRequest.model_json_schema()["properties"]["text"]
    batch_item = main.EmbedBatchRequest.model_json_schema()["properties"]["texts"]["items"]
    assert single["maxLength"] == main.TEXT_MAX_CHARS == batch_item["maxLength"]
    assert single["minLength"] == batch_item["minLength"] == 1


def test_batch_rejects_oversized_item_like_single():
    too_long = "a" * (main.TEXT_MAX_CHARS + 1)
    single = client.post("/embed-text", json={"text": too_long}, headers=H)
    batch = client.post("/embed-text-batch", json={"texts": [too_long]}, headers=H)
    assert single.status_code == 422
    assert batch.status_code == 422


def test_batch_rejects_oversized_item_even_beside_valid_items():
    texts = ["framed print", "b" * (main.TEXT_MAX_CHARS + 1)]
    r = client.post("/embed-text-batch", json={"texts": texts}, headers=H)
    assert r.status_code == 422


def test_batch_accepts_item_at_limit_like_single():
    at_limit = ("frame " * main.TEXT_MAX_CHARS)[: main.TEXT_MAX_CHARS]
    assert len(at_limit) == main.TEXT_MAX_CHARS
    assert client.post("/embed-text", json={"text": at_limit}, headers=H).status_code == 200
    r = client.post("/embed-text-batch", json={"texts": [at_limit]}, headers=H)
    assert r.status_code == 200
    assert len(r.json()["text_vectors"][0]) == 1024


def test_batch_still_caps_item_count():
    r = client.post("/embed-text-batch", json={"texts": ["frame"] * 17}, headers=H)
    assert r.status_code == 422
