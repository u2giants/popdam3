#!/usr/bin/env python3
"""Which saved database copies the contract-test check may use (#8092)."""
from __future__ import annotations

import contextlib
import io
import json
import re
import shutil
import subprocess
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

import contract_db_copy as copies

ROOT = Path(__file__).resolve().parents[1]


class CopyFixture(unittest.TestCase):
    def setUp(self):
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.root, self.temp = Path(held.name, "repo"), Path(held.name, "temp")
        for path in copies.CONTEXT:
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(path)
        self.migrations = self.root / "supabase/migrations"
        self.migrations.mkdir(parents=True)
        for n in (1, 2, 3, 5):
            (self.migrations / f"2026010100000{n}_x.sql").write_text(f"select {n};")
        self.make("A")
        self.make("B")

    def make(self, kind):
        """A copy whose records say: 1 and 2 applied, 3 failed, 5 is the retired original."""
        copy = self.temp / f"db-copy-{kind}"
        copy.mkdir(parents=True, exist_ok=True)
        names = [p.name for p in sorted(self.migrations.iterdir())]
        files = {copies.ARCHIVE: "archive", copies.APPLIED: "\n".join(names[:2]),
                 copies.FAILED: names[2], copies.SKIPPED: names[3]}
        if kind == "B":
            files[copies.FAILED_PASS2] = names[2]
        for name, text in files.items():
            (copy / name).write_text(text)
        context, migrations = copies.tree(self.root)
        self.write(kind, {"kind": kind, "made": int(time.time()), "context": context, "migrations": migrations,
                          "files": {n: copies.sha((copy / n).read_bytes()) for n in files}})

    def write(self, kind, manifest):
        (self.temp / f"db-copy-{kind}" / "manifest.json").write_text(json.dumps(manifest))

    def manifest(self, kind):
        return json.loads((self.temp / f"db-copy-{kind}" / "manifest.json").read_text())


class CopySelection(CopyFixture):
    def choose(self):
        self.said = io.StringIO()
        with contextlib.redirect_stdout(self.said):
            return copies.choose(self.root, self.temp)

    def test_identical_list_uses_the_finished_copy(self):
        self.assertEqual(self.choose(), "B")

    def test_new_migration_never_uses_the_finished_copy(self):
        (self.migrations / "20260101000006_new.sql").write_text("select 6;")
        self.assertEqual(self.choose(), "A")
        self.assertIn("newer migrations", self.said.getvalue())

    def test_finished_copy_filed_as_the_other_kind_is_refused(self):
        (self.migrations / "20260101000006_new.sql").write_text("select 6;")
        self.write("A", self.manifest("B"))
        self.assertEqual(self.choose(), "none")

    def test_edited_deleted_renamed_or_inserted_migration_is_refused(self):
        old = self.migrations / "20260101000002_x.sql"
        old.write_text("select 22;")
        self.assertEqual(self.choose(), "none")
        old.unlink()
        self.assertEqual(self.choose(), "none")
        renamed = self.migrations / "20260101000002_y.sql"
        renamed.write_text("select 2;")
        self.assertEqual(self.choose(), "none")
        renamed.rename(old)
        self.assertEqual(self.choose(), "B")
        (self.migrations / "20260101000004_late.sql").write_text("select 4;")
        self.assertEqual(self.choose(), "none")

    def test_copy_newer_than_this_checkout_is_refused(self):
        (self.migrations / "20260101000005_x.sql").unlink()
        self.assertEqual(self.choose(), "none")

    def test_any_changed_shaping_file_is_refused(self):
        for path in copies.CONTEXT:
            with self.subTest(path=path):
                (self.root / path).write_text("changed")
                self.assertEqual(self.choose(), "none")
                (self.root / path).write_text(path)
        self.assertEqual(self.choose(), "B")

    def test_any_damaged_file_is_refused(self):
        for name in self.manifest("B")["files"]:
            with self.subTest(name=name):
                for kind in "AB":
                    (self.temp / f"db-copy-{kind}" / name).write_text("damaged")
                # Only the finished copy carries the pass-2 record, so the other stays good.
                self.assertEqual(self.choose(), "A" if name == copies.FAILED_PASS2 else "none")
                self.make("A")
                self.make("B")

    def test_records_that_miss_repeat_or_invent_a_migration_are_refused(self):
        first = "20260101000001_x.sql"
        for applied in (first, f"{first} {first} 20260101000002_x.sql",
                        f"{first} 20260101000002_x.sql 20990101000000_never_ran.sql"):
            for kind in "AB":
                (self.temp / f"db-copy-{kind}" / copies.APPLIED).write_text(applied)
                manifest = self.manifest(kind)
                manifest["files"][copies.APPLIED] = copies.sha(applied.encode())
                self.write(kind, manifest)
            self.assertEqual(self.choose(), "none")
            self.assertIn("exactly once", self.said.getvalue())

    def test_old_or_future_copy_is_refused(self):
        for age, expected in ((11 * 3600, "B"), (13 * 3600, "none"), (-3600, "none")):
            for kind in "AB":
                self.write(kind, {**self.manifest(kind), "made": time.time() - age})
            self.assertEqual(self.choose(), expected)

    def test_missing_or_unreadable_copy_is_refused(self):
        for garbage in ({}, [], None, "x", {**self.manifest("A"), "migrations": []},
                        {**self.manifest("A"), "files": None}):
            self.write("A", garbage)
            self.write("B", garbage)
            self.assertEqual(self.choose(), "none")
        for kind in "AB":
            (self.temp / f"db-copy-{kind}" / "manifest.json").write_text("{")
        self.assertEqual(self.choose(), "none")
        for kind in "AB":
            (self.temp / f"db-copy-{kind}" / "manifest.json").unlink()
        self.assertEqual(self.choose(), "none")

    def test_lookups_find_the_parent_copy_and_stay_few(self):
        parent = copies.candidates(self.root)[0]
        for n in range(20):
            (self.migrations / f"202601020000{n:02}_new.sql").write_text(str(n))
            keys = copies.candidates(self.root)
            self.assertLessEqual(len(keys), copies.MAX_LOOKUPS)
            self.assertEqual(parent in keys, n + 1 < copies.MAX_LOOKUPS)


class CopyProvenance(CopyFixture):
    """Only a copy GitHub says main's push run made."""

    REPO = "popcre/shared-db"

    def setUp(self):
        super().setUp()
        self.made = {"id": 7, "event": "push", "path": copies.WORKFLOW, "head_branch": "main",
                     "repository": {"full_name": self.REPO}, "head_repository": {"full_name": self.REPO}}
        self.artifacts, self.zips = {}, {}
        for number, kind in enumerate("AB", 1):
            packed = io.BytesIO()
            with zipfile.ZipFile(packed, "w") as archive:
                for path in (self.temp / f"db-copy-{kind}").iterdir():
                    archive.write(path, path.name)
            name = f"contract-db-{kind}-{copies.candidates(self.root)[0]}"
            self.zips[number] = packed.getvalue()
            self.artifacts[name] = {"id": number, "name": name, "expired": False,
                                    "created_at": "2026-01-01T00:00:00Z",
                                    "digest": "sha256:" + copies.sha(self.zips[number]),
                                    "workflow_run": {"id": 7, "head_branch": "main"}}

    def api(self, path):
        if "/actions/runs/" in path:
            return json.dumps(self.made).encode()
        if path.endswith("/zip"):
            return self.zips[int(path.split("/")[-2])]
        found = self.artifacts.get(re.search(r"name=([^&]+)", path).group(1))
        return json.dumps({"artifacts": [found] if found else []}).encode()

    def choose(self):
        for kind in "AB":
            shutil.rmtree(self.temp / f"db-copy-{kind}", ignore_errors=True)
        self.said = io.StringIO()
        with contextlib.redirect_stdout(self.said):
            return copies.choose(self.root, self.temp, self.REPO, self.api)

    def test_copy_from_main_is_used(self):
        self.assertEqual(self.choose(), "B")
        (self.migrations / "20260101000006_new.sql").write_text("select 6;")
        self.assertEqual(self.choose(), "A")

    def test_perfect_copy_from_any_other_run_is_refused(self):
        for field, value in (("event", "pull_request"), ("event", "workflow_dispatch"), ("head_branch", "claude/x"),
                             ("path", ".github/workflows/other.yml"), ("id", 8),
                             ("head_repository", {"full_name": "someone/shared-db"}), ("head_repository", None)):
            with self.subTest(field=field, value=value):
                honest, self.made = self.made, {**self.made, field: value}
                self.assertEqual(self.choose(), "none")
                self.made = honest
        self.assertEqual(self.choose(), "B")

    def test_branch_artifact_expired_artifact_or_wrong_bytes_are_refused(self):
        for change in ({"workflow_run": {"id": 7, "head_branch": "claude/x"}}, {"workflow_run": None},
                       {"expired": True}, {"digest": "sha256:" + "0" * 64}, {"digest": None}):
            with self.subTest(change=change):
                honest = self.artifacts
                self.artifacts = {n: {**a, **change} for n, a in honest.items()}
                self.assertEqual(self.choose(), "none")
                self.artifacts = honest

    def test_github_failure_means_the_full_rebuild(self):
        def broken(path):
            raise subprocess.CalledProcessError(1, "gh")
        self.api = broken
        self.assertEqual(self.choose(), "none")


class WorkflowWiring(unittest.TestCase):
    """The rules the script cannot enforce by itself."""

    @classmethod
    def setUpClass(cls):
        text = (ROOT / copies.CONTEXT[0]).read_text(encoding="utf-8")
        cls.steps = {s.split("\n", 1)[0]: s for s in re.split(r"\n      - name: ", text)[1:]}

    def condition(self, name):
        return re.search(r"\n        if: (.*)", self.steps[name]).group(1)

    def test_every_shaping_file_exists(self):
        for path in copies.CONTEXT:
            self.assertTrue((ROOT / path).is_file(), path)

    def test_only_the_main_push_run_saves_and_it_never_reads(self):
        saving = [n for n, s in self.steps.items() if "contract_db_copy.py save" in s
                  or "steps.saveA.outputs.name" in s or "steps.saveB.outputs.name" in s or "pause-timers" in s]
        self.assertEqual(len(saving), 5)
        for name in saving:
            self.assertIn("github.event_name == 'push' && github.ref == 'refs/heads/main'", self.condition(name))
            self.assertIn("continue-on-error: true", self.steps[name])
            if "pause-timers" not in self.steps[name]:
                self.assertRegex(self.condition(name), r"steps\.(pause|saveA|saveB)\.outcome == 'success'$")
        self.assertIn("USE_SAVED_COPY: ${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') &&",
                      self.steps["Choose a saved copy, or the full rebuild"])

    def test_no_copy_travels_through_the_cache_a_pull_request_can_write(self):
        self.assertFalse([n for n, s in self.steps.items() if "actions/cache" in s])

    def test_pass_two_is_skipped_only_for_the_finished_copy(self):
        for name in ("Apply the captured pre-adoption baseline",
                     "Re-run the migrations that failed, now on the baseline (pass 2)"):
            self.assertTrue(self.condition(name).endswith("&& steps.copy.outputs.kind != 'B'"))

    def test_retirement_check_runs_before_copied_migrations_are_skipped(self):
        step = self.steps["Replay every migration, recording failures (pass 1)"]
        self.assertLess(step.index("UNIT6_RETIRED_SKIP_END"), step.index('"${COPIED[$base]:-}"'))


if __name__ == "__main__":
    unittest.main()
