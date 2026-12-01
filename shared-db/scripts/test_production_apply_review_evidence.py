#!/usr/bin/env python3
"""Offline tests for immutable production-apply review evidence."""

import copy
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import production_apply_review_evidence as gate  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent

SHA = "0f42555c9dca23574a23fc6fe992cd0a716c5991"
ALLOWLIST = "20260812020000"
B9_ALLOWLIST = (
    "20260810010000,20260810020000,20260810030000,20260810050000,"
    "20260810060000,20260810070000,20260810080000,20260810090000,"
    "20260810100000,20260810110000,20260810120000,20260810130000,"
    "20260810160000,20260810170000"
)
RUN_ID = 123456789
ACTOR = "reviewer-login"
SOURCE_PR = 2716
SOURCE_HEAD = "1" * 40
WORK_ISSUE = 2493
PREVIEW_DIGEST = "sha256:" + "b" * 64


class ImportCompatibilityTests(unittest.TestCase):
    def test_repository_root_package_import_matches_workflow_context(self):
        result = subprocess.run(
            [sys.executable, "-c", "from scripts.production_apply_review_evidence import automatic_evidence"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


def evidence(**changes):
    data = {
        "schema_version": gate.SCHEMA_VERSION,
        "repository": gate.REPOSITORY,
        "workflow_file": gate.WORKFLOW_PATH,
        "workflow_run_id": RUN_ID,
        "workflow_run_attempt": 1,
        "reviewed_main_sha": SHA,
        "ordered_allowlist": [ALLOWLIST],
        "verdict": "APPROVE",
        "reviewer_actor": ACTOR,
        "reviewer_label": "independent reviewer",
        "created_at": "2026-08-12T16:00:00Z",
    }
    data.update(changes)
    return data


def zip_bytes(data=None, filename=gate.EVIDENCE_FILE):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(filename, gate.canonical_json(data or evidence()))
    return buffer.getvalue()


def governed_evidence(**changes):
    data = gate.automatic_evidence(
        run_id=RUN_ID,
        run_attempt=1,
        sha=SHA,
        allowlist=[ALLOWLIST],
        actor=ACTOR,
        source_pr=SOURCE_PR,
        source_pr_head=SOURCE_HEAD,
        work_issue=WORK_ISSUE,
        preview_run_id=RUN_ID,
        preview_artifact_digest=PREVIEW_DIGEST,
        created_at="2026-09-11T05:30:00Z",
    )
    data.update(changes)
    return data


class EvidenceTests(unittest.TestCase):
    def assert_rejected(self, **changes):
        with self.assertRaises(gate.EvidenceError):
            gate.validate_evidence(
                evidence(**changes), run_id=RUN_ID, run_attempt=1, sha=SHA,
                allowlist=[ALLOWLIST], reviewer_actor=ACTOR,
            )

    def test_strict_valid_evidence_passes(self):
        gate.validate_evidence(evidence(), run_id=RUN_ID, run_attempt=1, sha=SHA, allowlist=[ALLOWLIST], reviewer_actor=ACTOR)

    def test_unknown_missing_and_bad_schema_fail(self):
        self.assert_rejected(extra="no")
        data = evidence(); del data["verdict"]
        with self.assertRaises(gate.EvidenceError):
            gate.validate_evidence(data, run_id=RUN_ID, run_attempt=1, sha=SHA, allowlist=[ALLOWLIST], reviewer_actor=ACTOR)
        self.assert_rejected(schema_version="v2")

    def test_non_approve_and_wrong_actor_fail(self):
        self.assert_rejected(verdict="REQUEST_CHANGES")
        self.assert_rejected(reviewer_actor="someone-else")

    def test_wrong_sha_and_ordered_allowlist_fail(self):
        self.assert_rejected(reviewed_main_sha="1" * 40)
        expected = ["20260811070000", "20260812020000"]
        for actual in (
            list(reversed(expected)),
            expected[:1],
            expected + ["20260812030000"],
            [expected[0], expected[0], expected[1]],
        ):
            with self.subTest(actual=actual), self.assertRaises(gate.EvidenceError):
                gate.validate_evidence(
                    evidence(ordered_allowlist=actual), run_id=RUN_ID, run_attempt=1, sha=SHA,
                    allowlist=expected, reviewer_actor=ACTOR,
                )

    def test_run_id_attempt_time_and_label_are_strict(self):
        self.assert_rejected(workflow_run_id=RUN_ID + 1)
        self.assert_rejected(workflow_run_attempt=True)
        self.assert_rejected(created_at="yesterday")
        self.assert_rejected(reviewer_label="bad\nlabel")

    def test_request_rejects_url_path_bad_digest_sha_duplicates_and_order(self):
        bad = [
            ("https://github/run/1", "sha256:" + "a" * 64, SHA, ALLOWLIST),
            ("../1", "sha256:" + "a" * 64, SHA, ALLOWLIST),
            ("1", "a" * 64, SHA, ALLOWLIST),
            ("1", "sha256:" + "A" * 64, SHA, ALLOWLIST),
            ("1", "sha256:" + "a" * 64, "abc", ALLOWLIST),
            ("1", "sha256:" + "a" * 64, SHA, f"{ALLOWLIST},{ALLOWLIST}"),
            ("1", "sha256:" + "a" * 64, SHA, "20260812020000,not-a-version"),
        ]
        for args in bad:
            with self.subTest(args=args), self.assertRaises(gate.EvidenceError):
                gate.validate_request(*args)

    def test_b9_evidence_accepts_missing_already_applied_dependency(self):
        self.assertEqual(
            gate.validate_request("1", "sha256:" + "a" * 64, SHA, B9_ALLOWLIST),
            B9_ALLOWLIST.split(","),
        )
        self.assertNotIn("20260810180000", B9_ALLOWLIST)

    def test_run_metadata_and_artifact_selection_fail_closed(self):
        run = {
            "id": RUN_ID, "status": "completed", "conclusion": "success",
            "event": "workflow_dispatch", "head_sha": SHA, "path": gate.WORKFLOW_PATH,
            "repository": {"full_name": gate.REPOSITORY}, "actor": {"login": ACTOR},
        }
        run["run_attempt"] = 1
        self.assertEqual(gate.validate_run(run, RUN_ID, SHA), (ACTOR, 1, gate.WORKFLOW_PATH))
        for field, value in (("conclusion", "failure"), ("head_sha", "1" * 40), ("path", "wrong.yml")):
            changed = copy.deepcopy(run); changed[field] = value
            with self.assertRaises(gate.EvidenceError): gate.validate_run(changed, RUN_ID, SHA)
        with self.assertRaises(gate.EvidenceError): gate.select_artifact({"artifacts": []}, RUN_ID)
        with self.assertRaises(gate.EvidenceError): gate.select_artifact({"artifacts": [{"name": gate.ARTIFACT_NAME, "id": 1, "expired": True}]}, RUN_ID)

    def test_run_metadata_rejects_every_malformed_identity_field(self):
        valid = {
            "id": RUN_ID, "status": "completed", "conclusion": "success",
            "event": "workflow_dispatch", "head_sha": SHA, "path": gate.WORKFLOW_PATH,
            "repository": {"full_name": gate.REPOSITORY}, "actor": {"login": ACTOR},
            "run_attempt": 1,
        }
        bad_runs = (
            [],
            {**valid, "repository": []},
            {**valid, "repository": {"full_name": "other/repository"}},
            {**valid, "actor": []},
            {**valid, "actor": {}},
            {**valid, "actor": {"login": "   "}},
            {**valid, "run_attempt": True},
            {**valid, "run_attempt": 0},
        )
        for run in bad_runs:
            with self.subTest(run=run), self.assertRaises(gate.EvidenceError):
                gate.validate_run(run, RUN_ID, SHA)

    def test_artifact_selection_rejects_each_malformed_binding(self):
        valid = {
            "name": gate.ARTIFACT_NAME, "id": 77, "expired": False,
            "workflow_run": {"id": RUN_ID},
        }
        bad_payloads = (
            {"artifacts": {}},
            {"artifacts": [{**valid, "expired": None}]},
            {"artifacts": [{**valid, "id": "77"}]},
            {"artifacts": [{**valid, "workflow_run": []}]},
            {"artifacts": [{**valid, "workflow_run": {"id": RUN_ID + 1}}]},
        )
        for payload in bad_payloads:
            with self.subTest(payload=payload), self.assertRaises(gate.EvidenceError):
                gate.select_artifact(payload, RUN_ID)

    def test_non_list_artifacts_require_the_exact_malformed_refusal(self):
        for payload in ({"artifacts": {}}, {"artifacts": None}, {"artifacts": "x"}, {}, None, []):
            with self.subTest(payload=payload), self.assertRaisesRegex(
                gate.EvidenceError, "GitHub artifacts response is malformed"
            ):
                gate.select_artifact(payload, RUN_ID)

    def test_duplicate_keys_and_non_object_json_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            duplicate = Path(temp, "duplicate.zip")
            with zipfile.ZipFile(duplicate, "w") as archive:
                archive.writestr(gate.EVIDENCE_FILE, '{"verdict":"APPROVE","verdict":"DENY"}')
            with self.assertRaisesRegex(gate.EvidenceError, "duplicate JSON key 'verdict'"):
                gate.read_evidence(duplicate)

            non_object = Path(temp, "list.zip")
            with zipfile.ZipFile(non_object, "w") as archive:
                archive.writestr(gate.EVIDENCE_FILE, "[]\n")
            with self.assertRaises(gate.EvidenceError):
                gate.read_evidence(non_object)

    def test_end_to_end_verifies_digest_and_writes_canonical_json(self):
        blob = zip_bytes()
        digest = "sha256:" + hashlib.sha256(blob).hexdigest()
        run = {
            "id": RUN_ID, "status": "completed", "conclusion": "success",
            "event": "workflow_dispatch", "head_sha": SHA, "path": gate.WORKFLOW_PATH,
            "repository": {"full_name": gate.REPOSITORY}, "actor": {"login": ACTOR}, "run_attempt": 1,
        }
        def api(endpoint):
            return {"artifacts": [{"name": gate.ARTIFACT_NAME, "id": 77, "expired": False, "digest": digest, "workflow_run": {"id": RUN_ID}}]} if "artifacts" in endpoint else run
        def download(_artifact_id, path): path.write_bytes(blob)
        with tempfile.TemporaryDirectory() as temp:
            output = gate.verify(run_id_text=str(RUN_ID), expected_digest=digest, sha=SHA, allowlist_raw=ALLOWLIST, api=api, downloader=download, output_dir=Path(temp))
            self.assertEqual(output.read_text(encoding="utf-8"), gate.canonical_json(evidence()))

    def test_downloaded_digest_mismatch_fails(self):
        blob = zip_bytes()
        digest = "sha256:" + hashlib.sha256(blob).hexdigest()
        run = {"id": RUN_ID, "status": "completed", "conclusion": "success", "event": "workflow_dispatch", "head_sha": SHA, "path": gate.WORKFLOW_PATH, "repository": {"full_name": gate.REPOSITORY}, "actor": {"login": ACTOR}, "run_attempt": 1}
        def api(endpoint): return {"artifacts": [{"name": gate.ARTIFACT_NAME, "id": 77, "expired": False, "digest": digest, "workflow_run": {"id": RUN_ID}}]} if "artifacts" in endpoint else run
        with tempfile.TemporaryDirectory() as temp, self.assertRaises(gate.EvidenceError):
            gate.verify(run_id_text=str(RUN_ID), expected_digest=digest, sha=SHA, allowlist_raw=ALLOWLIST, api=api, downloader=lambda _id, path: path.write_bytes(b"wrong"), output_dir=Path(temp))

    def test_api_artifact_digest_mismatch_fails_before_download(self):
        blob = zip_bytes()
        digest = "sha256:" + hashlib.sha256(blob).hexdigest()
        run = {"id": RUN_ID, "status": "completed", "conclusion": "success", "event": "workflow_dispatch", "head_sha": SHA, "path": gate.WORKFLOW_PATH, "repository": {"full_name": gate.REPOSITORY}, "actor": {"login": ACTOR}, "run_attempt": 1}
        def api(endpoint): return {"artifacts": [{"name": gate.ARTIFACT_NAME, "id": 77, "expired": False, "digest": "sha256:" + "0" * 64, "workflow_run": {"id": RUN_ID}}]} if "artifacts" in endpoint else run
        with tempfile.TemporaryDirectory() as temp, self.assertRaises(gate.EvidenceError):
            gate.verify(run_id_text=str(RUN_ID), expected_digest=digest, sha=SHA, allowlist_raw=ALLOWLIST, api=api, downloader=lambda _id, path: self.fail("download must not start"), output_dir=Path(temp))

    def test_noncanonical_json_and_extra_artifact_file_fail(self):
        with tempfile.TemporaryDirectory() as temp:
            pretty = Path(temp, "pretty.zip")
            with zipfile.ZipFile(pretty, "w") as archive:
                archive.writestr(gate.EVIDENCE_FILE, json.dumps(evidence(), indent=2))
            with self.assertRaises(gate.EvidenceError):
                gate.read_evidence(pretty)
            extra = Path(temp, "extra.zip")
            with zipfile.ZipFile(extra, "w") as archive:
                archive.writestr(gate.EVIDENCE_FILE, gate.canonical_json(evidence()))
                archive.writestr("extra.txt", "no")
            with self.assertRaises(gate.EvidenceError):
                gate.read_evidence(extra)

    def test_automatic_evidence_is_strict_and_bound_to_preview(self):
        gate.validate_automatic_evidence(
            governed_evidence(), run_id=RUN_ID, run_attempt=1, sha=SHA,
            allowlist=[ALLOWLIST], workflow_actor=ACTOR,
        )
        for changes in (
            {"source_pr": 0},
            {"work_issue": 0},
            {"source_pr_head": "short"},
            {"preview_run_id": RUN_ID + 1},
            {"preview_artifact_digest": "not-a-digest"},
            {"evidence_kind": "caller-asserted"},
            {"extra": "forged"},
        ):
            with self.subTest(changes=changes), self.assertRaises(gate.EvidenceError):
                gate.validate_automatic_evidence(
                    governed_evidence(**changes), run_id=RUN_ID, run_attempt=1,
                    sha=SHA, allowlist=[ALLOWLIST], workflow_actor=ACTOR,
                )

    def test_automatic_run_uses_its_exact_artifact_and_schema(self):
        blob = zip_bytes(
            governed_evidence(), filename=gate.AUTOMATIC_EVIDENCE_FILE
        )
        digest = "sha256:" + hashlib.sha256(blob).hexdigest()
        run = {
            "id": RUN_ID, "status": "completed", "conclusion": "success",
            "event": "workflow_dispatch", "head_sha": SHA,
            "path": gate.AUTOMATIC_WORKFLOW_PATH,
            "repository": {"full_name": gate.REPOSITORY},
            "actor": {"login": ACTOR}, "run_attempt": 1,
        }
        def api(endpoint):
            if "artifacts" in endpoint:
                return {"artifacts": [{
                    "name": gate.AUTOMATIC_ARTIFACT_NAME, "id": 88,
                    "expired": False, "digest": digest,
                    "workflow_run": {"id": RUN_ID},
                }]}
            return run
        with tempfile.TemporaryDirectory() as temp:
            output = gate.verify(
                run_id_text=str(RUN_ID), expected_digest=digest, sha=SHA,
                allowlist_raw=ALLOWLIST, api=api,
                downloader=lambda _id, path: path.write_bytes(blob),
                output_dir=Path(temp),
            )
            self.assertEqual(output.name, gate.AUTOMATIC_EVIDENCE_FILE)
            self.assertEqual(
                output.read_text(encoding="utf-8"),
                gate.canonical_json(governed_evidence()),
            )


class WorkflowWiringTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.repo = Path(__file__).resolve().parents[1]
        cls.apply = (cls.repo / ".github/workflows/shared-supabase-migrations.yml").read_text(encoding="utf-8")

    def test_inputs_and_old_pointer_gate_are_replaced(self):
        self.assertIn("review_run_id:", self.apply)
        self.assertIn("review_artifact_digest:", self.apply)
        self.assertNotIn("review_reference:", self.apply)
        self.assertNotIn("production_apply_review_reference.py", self.apply)

    def test_verifier_runs_in_both_jobs_and_actions_read_is_least_privilege(self):
        self.assertEqual(self.apply.count("python scripts/production_apply_review_evidence.py"), 2)
        self.assertGreaterEqual(self.apply.count("actions: read"), 2)
        self.assertIn("environment: production", self.apply)

    def test_manual_review_evidence_workflow_is_retired(self):
        # plan_skinny-review.md rule 8.6 (popcre/ai-devops #2075): production is
        # promoted only by the automatic workflow; no manual verdict recorder remains.
        self.assertFalse((self.repo / ".github/workflows/production-apply-review-evidence.yml").exists())

    def test_production_lane_keeps_ledger_aware_guard(self):
        self.assertIn("production_migration_guard.py preflight", self.apply)
        self.assertIn("--remote-ledger", self.apply)

    def test_automatic_path_dispatches_only_after_governed_preview_evidence(self):
        self.assertIn("automatic-production-promotion:", self.apply)
        self.assertIn("needs: [validate, preview]", self.apply)
        self.assertNotIn("Migration guarded merge authorization", self.apply)
        self.assertIn('merge-base --is-ancestor "$SOURCE_MERGE_SHA" "$MAIN_SHA"', self.apply)
        self.assertIn("steps.preview_evidence.outputs.digest", self.apply)
        self.assertIn("automatic-production-apply-review-evidence", self.apply)
        self.assertIn("--resolve-admitted-issue-for-pr", self.apply)
        self.assertIn("work_issue:$work_issue", self.apply)
        self.assertIn('"${ADMIT_ARGS[@]}" --pr "$SOURCE_PR"', self.apply)
        self.assertIn('confirmation:("APPLY " + $sha)', self.apply)
        self.assertIn("ENGINEER ACTION REQUIRED", self.apply)
        self.assertIn("HISTORICAL_SOURCE_MAP", self.apply.split("automatic-production-promotion:", 1)[1].split("production-dry-run:", 1)[0])
        self.assertNotIn("--include-all", self.apply.split("automatic-production-promotion:", 1)[1].split("production-dry-run:", 1)[0])


class ArtifactDownloadRetryAndRefundSinkTests(unittest.TestCase):
    def test_download_artifact_zip_retries_transient_error_then_succeeds(self):
        calls = 0

        def fake_run(cmd, check=False, stdout=None, stderr=None):
            nonlocal calls
            calls += 1
            if calls < 3:
                raise subprocess.CalledProcessError(1, cmd)
            stdout.write(b"ok-zip")
            return subprocess.CompletedProcess(cmd, 0)

        with tempfile.TemporaryDirectory() as temp, \
                mock.patch.object(gate.subprocess, "run", side_effect=fake_run), \
                mock.patch.object(gate.time, "sleep") as sleepy:
            dest = Path(temp, "artifact.zip")
            gate.download_artifact_zip(123, dest)
            self.assertEqual(dest.read_bytes(), b"ok-zip")
            self.assertEqual(calls, 3)
            self.assertEqual(sleepy.call_count, 2)

    def test_download_artifact_zip_raises_after_three_failures(self):
        with tempfile.TemporaryDirectory() as temp, \
                mock.patch.object(gate.subprocess, "run", side_effect=subprocess.CalledProcessError(1, ["gh"])), \
                mock.patch.object(gate.time, "sleep") as sleepy, \
                self.assertRaises(subprocess.CalledProcessError):
            gate.download_artifact_zip(123, Path(temp, "artifact.zip"))
        self.assertEqual(sleepy.call_count, 2)

    def test_main_emits_infra_marker_and_writes_sink_only_on_gh_command_failure(self):
        argv = ["x", "--review-run-id", str(RUN_ID), "--expected-artifact-digest", "sha256:" + "a" * 64,
                "--commit-sha", SHA, "--allowlist", ALLOWLIST]
        with tempfile.TemporaryDirectory() as temp:
            sink = Path(temp, "refund.log")
            with mock.patch.object(sys, "argv", argv), \
                    mock.patch.dict("os.environ", {"REFUND_FAULT_EVIDENCE": str(sink)}), \
                    mock.patch.object(gate, "verify", side_effect=subprocess.CalledProcessError(1, ["gh", "api", "x"])), \
                    mock.patch("sys.stderr", new_callable=io.StringIO) as err:
                self.assertEqual(gate.main(), 1)
            self.assertIn("CI INFRASTRUCTURE:", err.getvalue())
            self.assertIn("NO MIGRATION WAS APPLIED", err.getvalue())
            self.assertIn("NO MIGRATION WAS APPLIED", sink.read_text(encoding="utf-8"))

            sink.unlink()
            with mock.patch.object(sys, "argv", argv), \
                    mock.patch.dict("os.environ", {"REFUND_FAULT_EVIDENCE": str(sink)}), \
                    mock.patch.object(gate, "verify", side_effect=gate.EvidenceError("bad digest")), \
                    mock.patch("sys.stderr", new_callable=io.StringIO) as err:
                self.assertEqual(gate.main(), 1)
            self.assertNotIn("CI INFRASTRUCTURE:", err.getvalue())
            self.assertFalse(sink.exists())


if __name__ == "__main__":
    unittest.main()
