"""Model-backed tests run during the image build."""
import base64
import math
import os
import struct
import subprocess
import sys
import threading
import time

import pytest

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
    assert body["git_sha"] == main.GIT_SHA


# Runs the real start-up with a text-meaning model that cannot be loaded.
BROKEN_TEXT_MODEL = """
import transformers
real = transformers.AutoModel.from_pretrained
def load(name, *args, **kwargs):
    if name.startswith("Qwen/"):
        raise OSError("model file is damaged")
    return real(name, *args, **kwargs)
transformers.AutoModel.from_pretrained = load
import main
print(sorted(main.health()))
"""


def _start_with_broken_text_model(allow_partial=None):
    env = {k: v for k, v in os.environ.items() if k != "EMBED_ALLOW_PARTIAL"}
    if allow_partial is not None:
        env["EMBED_ALLOW_PARTIAL"] = allow_partial
    return subprocess.run(
        [sys.executable, "-c", BROKEN_TEXT_MODEL],
        cwd=os.path.dirname(os.path.abspath(main.__file__)),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )


@pytest.mark.parametrize("allow_partial", [None, "false", "1"])
def test_refuses_to_start_without_the_text_model(allow_partial):
    proc = _start_with_broken_text_model(allow_partial)
    assert proc.returncode != 0
    assert "Text-meaning model Qwen/Qwen3-Embedding-0.6B failed to load" in proc.stderr
    assert "model file is damaged" in proc.stderr


def test_local_mode_starts_without_the_text_model():
    proc = _start_with_broken_text_model("true")
    assert proc.returncode == 0, proc.stderr
    assert "'model'" in proc.stdout and "text_model" not in proc.stdout


def test_logs_memory_figures(tmp_path, capsys):
    figures = tmp_path / "meminfo"
    figures.write_text("MemTotal:       2048 kB\nMemAvailable:   1024 kB\n", encoding="ascii")
    main._log_memory("server", str(figures), ("MemTotal", "MemAvailable", "SwapFree"))
    main._log_memory("copy", str(tmp_path / "absent"), ("VmRSS",))
    out = capsys.readouterr().out.splitlines()
    assert out[0].startswith("memory server pid=") and out[0].endswith("MemTotal=2MB MemAvailable=1MB")
    assert out[1].endswith("unavailable")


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
    assert "text_error" not in body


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
    assert body["text_error"] == "failed"


def test_wrong_size_text_vector_is_reported_as_failed(monkeypatch):
    monkeypatch.setattr(main, "_embed_query_texts", lambda texts: [[0.0] * 3 for _ in texts])
    body = client.post("/embed-text-batch", json={"texts": ["frame"]}, headers=H).json()
    assert len(body["vectors"][0]) == 768
    assert "text_vectors" not in body
    assert body["text_error"] == "failed"


def test_slow_qwen_is_reported_as_timeout(monkeypatch, caplog):
    release = threading.Event()
    def slow(texts):
        release.wait(10)
        return [[0.0] * 1024 for _ in texts]
    monkeypatch.setattr(main, "_embed_query_texts", slow)
    try:
        body = client.post("/embed-text-batch", json={"texts": ["secretquery"]}, headers=H).json()
    finally:
        release.set()
    assert len(body["vectors"][0]) == 768
    assert "text_vectors" not in body
    assert body["text_error"] == "timeout"
    assert 2900 <= body["took_ms"] < 4000
    assert "secretquery" not in caplog.text


def test_search_health_is_good_after_a_normal_batch(monkeypatch):
    monkeypatch.setattr(main, "_last_self_check", None)
    assert client.get("/health/search").status_code == 503
    main._embed_batch(["frame"])  # warm, so a busy build machine does not decide the result
    main._self_check()
    r = client.get("/health/search")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] and body["model"] == main.MODEL_STAMP and body["text_model"] == main.TEXT_MODEL_STAMP
    assert body["took_ms"] < 3000


def test_search_health_fails_when_a_batch_is_too_slow(monkeypatch):
    monkeypatch.setattr(main, "_last_self_check", None)
    release = threading.Event()
    def slow(texts):
        release.wait(10)
        return [[0.0] * 1024 for _ in texts]
    monkeypatch.setattr(main, "_embed_query_texts", slow)
    try:
        main._self_check()
    finally:
        release.set()
    r = client.get("/health/search")
    assert r.status_code == 503
    assert r.json()["ok"] is False and r.json()["problem"] == "timeout"
    # The proxy's health address must not take the only copy out of service.
    assert client.get("/health").status_code == 200


def test_search_health_fails_when_the_whole_batch_is_slow_or_broken(monkeypatch):
    monkeypatch.setattr(main, "_last_self_check", None)
    monkeypatch.setattr(main, "SEARCH_LIMIT_SECONDS", 0.01)
    monkeypatch.setattr(main, "_embed_batch", lambda texts: time.sleep(0.05) or {})
    main._self_check()
    assert client.get("/health/search").json()["problem"] == "timeout"
    def broken(texts):
        raise RuntimeError("model unavailable")
    monkeypatch.setattr(main, "_embed_batch", broken)
    main._self_check()
    assert client.get("/health/search").json()["problem"] == "failed"


def test_search_health_fails_when_the_self_check_stopped(monkeypatch):
    old = time.monotonic() - main.SELF_CHECK_MAX_AGE_SECONDS - 5
    monkeypatch.setattr(main, "_last_self_check", (old, None, 200))
    r = client.get("/health/search")
    assert r.status_code == 503 and r.json()["problem"] == "self-check stopped"


def test_the_running_service_checks_itself(monkeypatch):
    monkeypatch.setattr(main, "_last_self_check", None)
    with TestClient(main.app) as running:
        for _ in range(100):
            r = running.get("/health/search")
            if r.status_code == 200:
                break
            time.sleep(0.1)
    assert r.status_code == 200, r.text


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


@pytest.mark.parametrize("key", [None, "", "   "])
def test_refuses_to_start_without_a_key(key):
    env = os.environ.copy()
    env.pop("EMBED_ALLOW_NO_KEY", None)
    if key is None:
        env.pop("EMBED_API_KEY", None)
    else:
        env["EMBED_API_KEY"] = key
    proc = subprocess.run(
        [sys.executable, "-c", "import main"],
        cwd=os.path.dirname(os.path.abspath(main.__file__)),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert proc.returncode != 0
    assert "EMBED_API_KEY" in proc.stderr
    for flag in ("false", "1"):
        with pytest.raises(RuntimeError):
            main._load_api_key({"EMBED_API_KEY": "  ", "EMBED_ALLOW_NO_KEY": flag})


def test_local_mode_starts_without_a_key(monkeypatch):
    assert main._load_api_key({"EMBED_ALLOW_NO_KEY": "true"}) == ""
    monkeypatch.setattr(main, "API_KEY", "")
    assert client.post("/embed-text", json={"text": "frame"}).status_code == 200


def test_rejects_a_wrong_or_non_ascii_key():
    body = {"texts": ["frame"]}
    wrong = client.post("/embed-text-batch", json=body, headers={"X-Embed-Key": "wrong"})
    non_ascii = client.post(
        "/embed-text-batch", json=body, headers={"X-Embed-Key": "clé".encode("utf-8")}
    )
    assert wrong.status_code == 401
    assert non_ascii.status_code == 401
    assert main._load_api_key({"EMBED_API_KEY": " k "}) == " k "


# What the live service answered on December 24, 2026 (torch 2.16.0, transformers
# 5.20.2), as little-endian 16-bit floats. Stored library vectors depend on these:
# if a package update fails this test, do not refresh the values to make it pass.
FIXED_QUERY = "framed wall art print"
FIXED_PICTURE_VECTOR = (
    "qx77qCejTKLWNB+k3yXhF+sndxqroYCk66UFnxEWsiKsnoCiKRHMHGqkfSU1J4Med6Fan/Ih2B0aJ94ktaW9oNwfKyMup04nwCQ6"
    "oDCkaZUFILMUyhq4klYZXCA5oEijp6PxqOUiYaLUKBImvKMsJpEkwqWCoASKMSaqnBagbh1/p/mnkabIpcEhkJGqox+kSShkpAoh"
    "YCQwImwjmJKCpcGds58PqIqdsSUyGjSo5plRGGGV9aXTHDYleCZvgrsmVxyMiDOgZxfUNF0jFCCfGOMkVKGwpamNlpxWIq2kPwkr"
    "pTWk+pfVHiihVSZFpQMjpiFfJsMr9SiKIqYbAiDpJDqmNCPDFbmnQyfQm5wkkCMSKAkVw5gIo/4mN6RmpnYaRaqZolwhniGAnUaf"
    "OqPbH1mWrSLdlEykiaIlIxGpkCQ9HDAXLigdFe0nrKm5ICKf8xwMGvskCyipppgjxp7xkkoo7xoNnJggdiOvJR2kA6UBqTacKCc8"
    "mBAj/Z2ZH82kziY0ppCckRqPI00ZECVkHRSUJaODoAMirCSVJSUmnaZfn36iJKYaoesmUaUTm+OT1qCypl2aVCZhhRwkbQ7poBah"
    "ViGLpQ4ljiEQn1wluiJFqhcg7KOLGU6k/SIMHDyp7yiYGTQZqqMGKB+aWCJqHgOe4KZepHSdLKnXHKogjhE/H8um254qFBKlxqUl"
    "pRGjGBr+GZimViQNGm6a0qSsn0qeK6LdoScbYCAbnLSXFZrHJbOX95b7G7Al+yBkEp2dYCZaIroeop35HB+kJabXp7ScSyDmpOgl"
    "+KbzH58gIyGLJ1IH16EiJcqn7h25HWOhEpXHJpWT9aB5qDGopaZ/oIQmICXTFEMh/B0YnZWm7CeYnfWbg5xKpaUiIyUUIXak9yB0"
    "JKGRlR7kJ4sWVKb8D9qiRiCXI1olYp1vHSYJqKJmoIWgAiJvHaKkPp4eJOGkuiOeIKcllRjIpwEg+xwcqDIUpx8mlEAkNapcJjsh"
    "Mh//CD0NfpgXldKkiiZEoNmmB6OkGtwh0J2GoDCb4aX4nAEhtiVSIYUmBpydHXKgx57ZIGssLZ6zo4UE2hRYpZKdgh+zGs0piqY3"
    "pmUkOyWPqI4q6KS2pbalhyBVqBOhiJ0rpE2m46RLpOKj15gHoxAfpyGzHSy1p6dsnYUWnB6EIaef9SBZGgegPJ7xILKheKQAmb+e"
    "SyNBnkAoLxfYJMuZcJ0gGsqj+SU4oAuZ1xngpIYpJQsyoHulq6GfocIifSNmmfoibaDMIu2l2hx/Dsqo455EJt8nRx+AEZucmhhx"
    "HlsiuyI9I8wkkac9JkCfdKSWJfAqKCeoHMwg1qLVJvSeUabUk3amqaXFJXmmXCODkMShOh/Goj+lOyrFkSycEaksH+OgtKT3JOGU"
    "Hhiap/6itaBHFMkpCqA6JR4hGhrbmhcadZOQHEsZ8iIsoSEgyqVgouEeSSjapBAlyhz7ovKfwKKZpBcgqBVtoqggw6DKIPSib6RT"
    "qWgglaQJHNcUkx2mqK6dHJhYmmKo/Qq0F+Og1hiHJJ0l7hlgn5UkERYQJhqdpiRYpegmNZzeoKQdwKScIhikK6l1pJsdXJvQHSqk"
    "TaYipJso+g1lpLglC6KjIzChWIB6ELIilKqyn4immB4DJnUgiadYJqOkHBqnI0AdKaJfHbU1pxfnITckCSCpKVqk8peVIzil+6Xx"
    "pzwef6aPH3cpAigkJAegWyNSpHqZ6iMCoD8aDAz9pJq4SZXFJTmkRJ0eKEEkbKP5llSIFh2wJrqp5hytIJimqRkZJaAgZ5DIorse"
    "LiYnnQAt0JUApcGnQKQZmnGk5KXxG+0b1CRsorAiLysDIdulPyDXn/KWMiDonCAjwSQqKMMZESU5oBwqXp1eJT8a2yIeHbGhQSWY"
    "JFIlyiY5qFioaxuJk6ikGqFFHoYmwZ0BpiamHKA9qDUdKxmeJoaim6ERGGamQZdqKMIfSaWbJfOTbpsQoPAHupwop6epLyZUmkAo"
    "4CVFo70oK6jSniejmiS9JRIdnCIZpyCZk6CPpKsfVaCPImmo"
)
FIXED_TEXT_VECTOR = (
    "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"
    "IwGoHZTeJCwqPx5iKTIpNRqkpUOr6yg="
)


def _unpack(encoded):
    raw = base64.b64decode(encoded)
    vector = struct.unpack(f"<{len(raw) // 2}e", raw)
    norm = math.sqrt(sum(x * x for x in vector))
    return [x / norm for x in vector]


def test_fixed_query_keeps_its_vector():
    body = client.post("/embed-text-batch", json={"texts": [FIXED_QUERY]}, headers=H).json()
    for name, actual, expected in (
        ("picture", body["vectors"][0], _unpack(FIXED_PICTURE_VECTOR)),
        ("text", body["text_vectors"][0], _unpack(FIXED_TEXT_VECTOR)),
    ):
        assert len(actual) == len(expected)
        similarity = _cos(actual, expected)
        print(f"{name} similarity {similarity:.7f}")
        assert similarity > 0.9999, f"{name} vector moved: {similarity:.7f}"
