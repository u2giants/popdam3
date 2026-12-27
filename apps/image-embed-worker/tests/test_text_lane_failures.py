"""Exercise the worker's failure routing without loading a GPU model or database."""
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest


@pytest.fixture
def worker(monkeypatch):
    directory = Path(__file__).resolve().parents[1]
    monkeypatch.syspath_prepend(str(directory))
    torch = SimpleNamespace(no_grad=lambda: lambda fn: fn)
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "transformers", SimpleNamespace(AutoModel=None, AutoProcessor=None))
    # Keep imports with substituted GPU dependencies local to this test.
    monkeypatch.delitem(sys.modules, "text_embedder", raising=False)
    spec = importlib.util.spec_from_file_location("worker_under_test", directory / "image_embed_poller.py")
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop("text_embedder", None)
    p = object.__new__(module.Poller)
    p.lane_batch = {}
    p.args = SimpleNamespace(text_batch=64)
    p.text_done = p.text_failed = p.text_stale = 0
    p.text_embedder = SimpleNamespace(embed=lambda texts: np.ones((len(texts), module.config.TEXT_DIM)))
    p.serve_query_lane_between_saves = lambda: None
    row = ("asset", "id", "document", "hash", module.config.TEXT_MODEL_STAMP, "lease", None, 1)
    p.claim_text_docs = lambda: [row, row]
    return p


@pytest.mark.parametrize("failure", ["model", "save", "mark"])
def test_systemic_failure_stops_batch(worker, failure, capsys):
    attempts = []

    def fail(*args):
        attempts.append(failure)
        raise OSError("unavailable")

    if failure == "model":
        worker.text_embedder.embed = fail
    elif failure == "save":
        worker.text_upsert = fail
    else:
        worker.text_embedder.embed = lambda texts: [np.zeros(1) for _ in texts]
        worker._run = fail
    assert worker.poll_text_lane() == "error"
    assert attempts == [failure]
    assert capsys.readouterr().out.count("text_lane_error") == 1


def test_row_constraint_error_allows_next_save(worker):
    class ConstraintError(Exception):
        sqlstate = "23514"

    results = iter([False, True])

    def save(*args):
        if not next(results):
            raise ConstraintError("row constraint")
        return True

    marks = []
    worker.text_upsert = save
    worker.text_mark_error = lambda row, msg, category: marks.append(category)
    assert worker.poll_text_lane() == "claimed"
    assert marks == ["transient"]
    assert worker.text_done == 1
