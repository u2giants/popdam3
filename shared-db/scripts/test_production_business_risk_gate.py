import hashlib
import inspect
import json
import re
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile
from unittest import mock
from argparse import Namespace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from production_business_risk_gate import REPOSITORY, original_attempt_has_immutable_apply, preview_instance_text, preview_run_has_immutable_apply, api_field, api_list, api_object, api_sublist, authored_merge, exact_main, ProvedTarget, tracked_paths_at, PREVIEW_PRODUCER_PATHS, PREVIEW_RUNTIME_DATA_DIRS, PREVIEW_RUNTIME_DATA_EXEMPTIONS, PRODUCTION_PROJECT_REF, RISK_TEXT, PREVIEW_WORKFLOW, RiskGateError, canonical_sha256, classify_sql, decide_business_risk, enforce_automatic_risk_decision, gh_json, is_pinned_historical_disney_source, load_activation, prove_activation, prove_applied_commit_is_main_line, preview_applied_commit, prove_governed_historical_supersession, prove_governed_original_reconciliation, prove_bound_mainline_post_merge_original, prove_historical_original_apply_runs, prove_registered_historical_restoration_provenance, prove_preview, prove_preview_migration_contents, prove_preview_producer_matches_main, prove_pr_and_checks, REQUIRED_CHECKS, GOVERNED_HISTORICAL_SUPERSESSION, GOVERNED_ORIGINAL_RECONCILIATION, GOVERNED_ORIGINAL_RECONCILIATION_4373, GOVERNED_ORIGINAL_RECONCILIATIONS


def disable_background_git_maintenance(root):
    """Git 2.47+ ends every commit by launching a DETACHED `git maintenance run
    --auto` that keeps writing .git/objects after the commit returns. Removing
    the temp repo then races it and fails with "Directory not empty" (production
    apply run 34615626046 lost its guards job this way)."""
    for key, value in (("gc.auto", "0"), ("maintenance.auto", "false")):
        subprocess.run(["git", "config", key, value], cwd=root, check=True)


def tree_ref(endpoint):
    """The commit a `/git/trees/` endpoint asks about -- AFTER checking the query.

    THE QUERY STRING IS PART OF THE CONTRACT. Every tree stub in this file used
    to do `.split("?")[0]` and throw the query away, so deleting `recursive=1`
    from the production URL left the whole suite green while GitHub would have
    returned only top-level directory names. Every producer path would then be
    "absent from both trees", the skip rule would fire ten times, and the pin
    would return success having compared nothing (#1213 round 8, finding 1).
    This helper refuses instead, so that mutation turns the suite red -- the same
    reason `test_compare_url_argument_order_is_asserted` reads the compare URL.
    """
    ref, _, query = endpoint.partition("?")
    ref = ref.split("/git/trees/", 1)[1]
    if "recursive=1" not in query:
        raise AssertionError(
            f"the tree read must be recursive; a top-level-only listing makes every "
            f"producer path look absent. Got: {endpoint}"
        )
    return ref


PREVIEW_PROJECT_REF = "mvpkijzfmfcxhnzqogzs"
DEAD_PREVIEW_PROJECT_REF = "rjyboqwcdzcocqgmsyel"


class ProductionBusinessRiskGateTests(unittest.TestCase):
    def test_failed_workflow_is_preview_evidence_only_for_exact_downstream_failure_graph(self):
        run = {"status": "completed", "conclusion": "failure"}
        conclusions = {
            "SQL migration guards": "success", "preview": "success",
            "Automatic production qualification and dispatch": "failure",
            "Production apply review (immutable evidence + hard guards)": "skipped",
            "Production apply (automatic evidence gates)": "skipped",
            "production-dry-run": "skipped",
        }
        jobs = {"total_count": 6, "jobs": [
            {"name": name, "status": "completed", "conclusion": conclusion}
            for name, conclusion in conclusions.items()
        ]}
        self.assertTrue(preview_run_has_immutable_apply(run, jobs))
        for mutate in (
            lambda value: value["jobs"][0].update(conclusion="failure"),
            lambda value: value.update(total_count=7),
            lambda value: value["jobs"].append({"name": "unexpected", "status": "completed", "conclusion": "success"}),
            lambda value: value["jobs"][4].update(conclusion="success"),
        ):
            with self.subTest(mutation=mutate):
                candidate = json.loads(json.dumps(jobs))
                mutate(candidate)
                self.assertFalse(preview_run_has_immutable_apply(run, candidate))

    def test_original_sku_preview_with_successful_queue_nudge_is_immutable(self):
        # Native run41973190743: its preview applied and saved the artifact;
        # only downstream qualification failed on the then-active finding hold.
        run = {"status": "completed", "conclusion": "failure"}
        conclusions = {
            "SQL migration guards": "success", "preview": "success",
            "production-dry-run": "skipped",
            "Production apply (automatic evidence gates)": "skipped",
            "Production apply review (immutable evidence + hard guards)": "skipped",
            "Automatic production qualification and dispatch": "failure",
            "Nudge the production queue": "success",
        }
        jobs = {"total_count": 7, "jobs": [
            {"name": name, "status": "completed", "conclusion": conclusion}
            for name, conclusion in conclusions.items()
        ]}
        self.assertTrue(preview_run_has_immutable_apply(run, jobs))
        mutations = [
            lambda value: value.update(total_count=6),
            lambda value: value["jobs"][6].update(name="unknown extra job"),
            lambda value: value["jobs"][6].update(status="in_progress"),
            lambda value: value["jobs"].append(dict(value["jobs"][6])),
            lambda value: value["jobs"][1].update(conclusion="failure"),
            lambda value: value["jobs"][0].update(conclusion="failure"),
            lambda value: value["jobs"][3].update(conclusion="success"),
            lambda value: value["jobs"][5].update(conclusion="cancelled"),
        ]
        for conclusion in ("failure", "cancelled", "skipped", None):
            mutations.append(lambda value, c=conclusion: value["jobs"][6].update(conclusion=c))
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                candidate = json.loads(json.dumps(jobs))
                mutate(candidate)
                self.assertFalse(preview_run_has_immutable_apply(run, candidate))
        for conclusion in ("cancelled", "timed_out", None):
            self.assertFalse(preview_run_has_immutable_apply({"status": "completed", "conclusion": conclusion}, jobs))

    def test_index_maintenance_era_preview_with_queue_nudge_is_immutable(self):
        # Native runs 42183400427 and 42184929162 (#4540 backlog drain,
        # #2367 step 2.10): preview applied and saved the artifact; only
        # downstream qualification failed on the promotion freeze. That era's
        # default job set also carries "Exact concurrent index maintenance",
        # skipped on a plain migration dispatch.
        run = {"status": "completed", "conclusion": "failure"}
        conclusions = {
            "SQL migration guards": "success", "preview": "success",
            "production-dry-run": "skipped",
            "Exact concurrent index maintenance": "skipped",
            "Production apply (automatic evidence gates)": "skipped",
            "Production apply review (immutable evidence + hard guards)": "skipped",
            "Automatic production qualification and dispatch": "failure",
            "Nudge the production queue": "success",
        }
        jobs = {"total_count": 8, "jobs": [
            {"name": name, "status": "completed", "conclusion": conclusion}
            for name, conclusion in conclusions.items()
        ]}
        self.assertTrue(preview_run_has_immutable_apply(run, jobs))
        mutations = [
            lambda value: value.update(total_count=7),
            lambda value: value["jobs"][7].update(name="unknown extra job"),
            lambda value: value["jobs"][7].update(status="in_progress"),
            lambda value: value["jobs"].append(dict(value["jobs"][7])),
            lambda value: value["jobs"][1].update(conclusion="failure"),
            lambda value: value["jobs"][0].update(conclusion="failure"),
            lambda value: value["jobs"][3].update(name="unknown extra job"),
            lambda value: value["jobs"][6].update(conclusion="cancelled"),
        ]
        for conclusion in ("failure", "cancelled", "skipped", None):
            mutations.append(lambda value, c=conclusion: value["jobs"][7].update(conclusion=c))
        for conclusion in ("success", "failure", "cancelled", None):
            mutations.append(lambda value, c=conclusion: value["jobs"][3].update(conclusion=c))
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                candidate = json.loads(json.dumps(jobs))
                mutate(candidate)
                self.assertFalse(preview_run_has_immutable_apply(run, candidate))
        for conclusion in ("cancelled", "timed_out", None):
            self.assertFalse(preview_run_has_immutable_apply({"status": "completed", "conclusion": conclusion}, jobs))

    def test_current_preview_release_failure_keeps_immutable_apply_evidence(self):
        # Original attempt 44368108338 used the current queue/index workflow.
        run = {"status": "completed", "conclusion": "failure"}
        conclusions = (
            ("SQL migration guards", "success"),
            ("preview", "failure"),
            ("Exact concurrent index maintenance", "skipped"),
            ("production-dry-run", "skipped"),
            ("Production apply review (immutable evidence + hard guards)", "skipped"),
            ("Production apply (automatic evidence gates)", "skipped"),
            ("Nudge the production queue", "success"),
            ("Automatic production qualification and dispatch", "skipped"),
        )
        step_states = (
            (1, "Set up job", "success"),
            (2, "Assert the target project ref is PREVIEW", "success"),
            (3, "Run actions/checkout@v4", "success"),
            (4, "Prove the post-merge rehearsal source", "success"),
            (5, "Prove historical preview recovery source", "skipped"),
            (6, "Acquire the exclusive GitHub-backed preview lane", "success"),
            (7, "Resolve the exact commit under test", "success"),
            (8, "Run supabase/setup-cli@v1", "success"),
            (9, "Ensure a working PostgreSQL client (psql)", "success"),
            (10, "Capture preview migration record (before)", "success"),
            (11, "Announce the bounded set (apply list and skip list)", "success"),
            (12, "Hard guard preflight", "success"),
            (13, "Build bounded checkout", "success"),
            (14, "Bounded dry-run", "skipped"),
            (15, "Bounded apply", "success"),
            (16, "Recover proof for migrations already present on preview", "skipped"),
            (17, "Capture preview migration record (after)", "success"),
            (18, "Report the preview ledger delta", "success"),
            (19, "Bind this rehearsal to its commit and its preview database", "success"),
            (20, "Publish the exact-SHA preview rehearsal status for the merge queue", "success"),
            (21, "Save preview evidence", "success"),
            (22, "Release the exclusive preview lane with ownership proof", "failure"),
            (23, "refund-eligible-fault", "failure"),
            (46, "Post Run actions/checkout@v4", "success"),
            (47, "Complete job", "success"),
        )
        graph = [
            {"name": name, "status": "completed", "conclusion": conclusion}
            for name, conclusion in conclusions
        ]
        steps = [
            {"name": name, "number": number, "status": "completed", "conclusion": conclusion}
            for number, name, conclusion in step_states
        ]
        graph[1]["steps"] = steps
        jobs = {"total_count": 8, "jobs": graph}
        self.assertTrue(preview_run_has_immutable_apply(run, jobs))

        for index in (1, 9, 14, 16, 17, 18, 19, 20, 21, 22):
            for invalid in ("skipped", "cancelled", None):
                with self.subTest(step=step_states[index][1], conclusion=invalid):
                    candidate = json.loads(json.dumps(jobs))
                    candidate["jobs"][1]["steps"][index]["conclusion"] = invalid
                    self.assertFalse(preview_run_has_immutable_apply(run, candidate))
            with self.subTest(missing_step=step_states[index][1]):
                candidate = json.loads(json.dumps(jobs))
                candidate["jobs"][1]["steps"].pop(index)
                self.assertFalse(preview_run_has_immutable_apply(run, candidate))

        for mutate in (
            lambda value: value.update(total_count=7),
            lambda value: value["jobs"][2].update(conclusion="success"),
            lambda value: value["jobs"][6].update(conclusion="skipped"),
            lambda value: value["jobs"][7].update(conclusion="failure"),
            lambda value: value["jobs"][7].update(name="unknown job"),
            lambda value: value["jobs"][1]["steps"][8].update(conclusion="failure"),
            lambda value: value["jobs"][1]["steps"][19].update(status="in_progress"),
            lambda value: value["jobs"][1]["steps"][20].update(name="Bounded apply"),
            lambda value: value["jobs"][1]["steps"][20].update(number=22),
            lambda value: value["jobs"][1]["steps"][21].update(name="refund-eligible-fault"),
            lambda value: value["jobs"][1]["steps"][22].update(conclusion="success"),
            lambda value: value["jobs"][1]["steps"][23].update(conclusion="failure"),
        ):
            with self.subTest(mutation=mutate):
                candidate = json.loads(json.dumps(jobs))
                mutate(candidate)
                self.assertFalse(preview_run_has_immutable_apply(run, candidate))

    def test_failed_workflow_is_preview_evidence_when_only_lane_release_failed(self):
        run = {"status": "completed", "conclusion": "failure"}
        conclusions = {
            "SQL migration guards": "success", "preview": "failure",
            "Automatic production qualification and dispatch": "skipped",
            "Production apply review (immutable evidence + hard guards)": "skipped",
            "Production apply (automatic evidence gates)": "skipped",
            "production-dry-run": "skipped",
        }
        steps = [
            {"name": "Bounded apply", "conclusion": "success"},
            {"name": "Save preview evidence", "conclusion": "success"},
            {"name": "Release the exclusive preview lane with ownership proof", "conclusion": "failure"},
            {"name": "Post Run actions/checkout@v4", "conclusion": "success"},
        ]
        jobs = {"total_count": 6, "jobs": [
            {"name": name, "status": "completed", "conclusion": conclusion,
             **({"steps": steps} if name == "preview" else {})}
            for name, conclusion in conclusions.items()
        ]}
        self.assertTrue(preview_run_has_immutable_apply(run, jobs))
        preview = 1
        for mutate in (
            lambda value: value["jobs"][preview]["steps"][0].update(conclusion="failure"),
            lambda value: value["jobs"][preview]["steps"][1].update(conclusion="skipped"),
            lambda value: value["jobs"][preview]["steps"].pop(1),
            lambda value: value["jobs"][preview]["steps"][3].update(conclusion="failure"),
            lambda value: value["jobs"][preview].pop("steps"),
            lambda value: value["jobs"][0].update(conclusion="failure"),
            lambda value: value["jobs"][2].update(conclusion="failure"),
            lambda value: value["jobs"][4].update(conclusion="success"),
        ):
            with self.subTest(mutation=mutate):
                candidate = json.loads(json.dumps(jobs))
                mutate(candidate)
                self.assertFalse(preview_run_has_immutable_apply(run, candidate))

    def test_rerun_original_apply_is_accepted_only_for_one_applied_attempt(self):
        def graph(preview, steps):
            names = {"SQL migration guards": "success", "preview": preview,
                     "Automatic production qualification and dispatch": "skipped",
                     "Production apply review (immutable evidence + hard guards)": "skipped",
                     "Production apply (automatic evidence gates)": "skipped",
                     "production-dry-run": "skipped"}
            return {"total_count": 6, "jobs": [
                {"name": n, "status": "completed", "conclusion": c, **({"steps": steps} if n == "preview" else {})}
                for n, c in names.items()]}
        applied = graph("failure", [
            {"name": "Bounded apply", "conclusion": "success"},
            {"name": "Save preview evidence", "conclusion": "success"},
            {"name": "Release the exclusive preview lane with ownership proof", "conclusion": "failure"}])
        refused = graph("failure", [
            {"name": "Acquire the exclusive GitHub-backed preview lane", "conclusion": "failure"},
            {"name": "Bounded apply", "conclusion": "skipped"}])
        run = {"status": "completed", "conclusion": "failure", "run_attempt": 2}
        def api_for(attempts):
            return lambda url: attempts[int(url.split("/attempts/")[1].split("/")[0]) - 1]
        self.assertTrue(original_attempt_has_immutable_apply(run, 7, api_for([applied, refused])))
        self.assertFalse(original_attempt_has_immutable_apply(run, 7, api_for([applied, applied])))
        self.assertFalse(original_attempt_has_immutable_apply(run, 7, api_for([refused, refused])))
        reapplied = json.loads(json.dumps(refused))
        reapplied["jobs"][1]["steps"][1]["conclusion"] = "failure"
        self.assertFalse(original_attempt_has_immutable_apply(run, 7, api_for([applied, reapplied])))
        self.assertFalse(original_attempt_has_immutable_apply({**run, "run_attempt": 1}, 7, api_for([applied])))
        self.assertFalse(original_attempt_has_immutable_apply({**run, "conclusion": "success"}, 7, api_for([applied, refused])))

    def governed_original_reconciliation_fixture(self, case=None):
        case = case or GOVERNED_ORIGINAL_RECONCILIATION
        migration = next(Path.cwd().glob(f"supabase/migrations/{case['version']}_*.sql"))
        row = {"name": "orderlist_bridge_covering_index", "statements": ["same governed SQL"]}
        fixed = {"schema": "shared-db-preview-ledger-orphan-reconciliation/v1", "issue": case["issue"], "claim": case["claim"], "source_pr": case["source_pr"], "orphan_version": case["original_version"], "replacement_version": case["version"], "preview_run_id": case["preview_run_id"], "preview_artifact_id": case["preview_artifact_id"], "preview_artifact_digest": case["preview_artifact_digest"], "project_ref": case["project_ref"], "main_sha": case["run_head"]}
        governance = {"case_mode": "byte_identical_rename", "orphan_sha256": canonical_sha256(migration), "replacement_sha256": canonical_sha256(migration)}
        check = {**fixed, "mode": "check", "before": [{**row, "version": case["original_version"]}], "after": [{**row, "version": case["original_version"]}], "governance": governance}
        applied = {**fixed, "mode": "apply", "before": [{**row, "version": case["original_version"]}], "after": [{**row, "version": case["version"]}], "governance": governance}
        temp = tempfile.TemporaryDirectory()
        archive_path = Path(temp.name, "evidence.zip")
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.writestr("reconciliation-check.json", json.dumps(check, sort_keys=True))
            archive.writestr("reconciliation-apply.json", json.dumps(applied, sort_keys=True))
        digest = "sha256:" + hashlib.sha256(archive_path.read_bytes()).hexdigest()
        run = {"status": "completed", "conclusion": "success", "event": "workflow_dispatch", "path": ".github/workflows/preview-ledger-orphan-reconciliation.yml", "head_sha": case["run_head"], "run_attempt": 1}
        artifact = {"id": case["artifact_id"], "digest": digest, "expired": False, "name": f"preview-ledger-orphan-reconciliation-{case['original_version']}", "workflow_run": {"id": case["run_id"], "head_sha": case["run_head"]}}
        original_run = {"status": "completed", "conclusion": "success", "event": "workflow_dispatch", "path": PREVIEW_WORKFLOW, "head_sha": case["preview_run_head"], "run_attempt": 1}
        original_artifact = {"id": case["preview_artifact_id"], "digest": case["preview_artifact_digest"], "expired": False, "name": f"preview-migration-apply-{case.get('preview_applied_commit', case['preview_run_head'])}", "workflow_run": {"id": case["preview_run_id"], "head_sha": case["preview_run_head"]}}
        def api(endpoint):
            if "/compare/" in endpoint: return {"status": "ahead", "behind_by": 0}
            if endpoint.endswith(f"runs/{case['run_id']}/artifacts?per_page=100"): return {"artifacts": [artifact]}
            if endpoint.endswith(f"runs/{case['preview_run_id']}"): return original_run
            if endpoint.endswith(f"runs/{case['preview_run_id']}/artifacts?per_page=100"): return {"artifacts": [original_artifact]}
            raise AssertionError(endpoint)
        def downloader(_artifact_id, target): target.write_bytes(archive_path.read_bytes())
        return temp, run, artifact, api, downloader, digest

    def test_exact_1722_governed_reconciliation_is_an_original_apply_equivalent(self):
        case = GOVERNED_ORIGINAL_RECONCILIATION
        temp, run, _artifact, api, downloader, digest = self.governed_original_reconciliation_fixture()
        with temp, mock.patch.dict(GOVERNED_ORIGINAL_RECONCILIATION, {"artifact_digest": digest}):
            self.assertTrue(prove_governed_original_reconciliation(version=case["version"], source_pr=case["source_pr"], run_id=case["run_id"], run=run, repo_root=Path.cwd(), main_sha="f" * 40, api=api, downloader=downloader))

    def test_governed_reconciliation_refuses_wrong_identity_retry_and_artifact(self):
        case = GOVERNED_ORIGINAL_RECONCILIATION
        for mutation in ("version", "path", "run_attempt", "expired"):
            temp, run, artifact, api, downloader, digest = self.governed_original_reconciliation_fixture()
            if mutation == "path": run["path"] = PREVIEW_WORKFLOW
            elif mutation == "run_attempt": run["run_attempt"] = 2
            elif mutation == "expired": artifact["expired"] = True
            kwargs = {"version": "20260830013943" if mutation == "version" else case["version"], "source_pr": case["source_pr"], "run_id": case["run_id"], "run": run, "repo_root": Path.cwd(), "main_sha": "f" * 40, "api": api, "downloader": downloader}
            with temp, mock.patch.dict(GOVERNED_ORIGINAL_RECONCILIATION, {"artifact_digest": digest}), self.subTest(mutation), self.assertRaises(RiskGateError if mutation != "version" else AssertionError):
                accepted = prove_governed_original_reconciliation(**kwargs)
                if not accepted: raise AssertionError("wrong tuple must not enter the governed path")

    def test_exact_4373_governed_reconciliation_is_an_original_apply_equivalent(self):
        case = GOVERNED_ORIGINAL_RECONCILIATION_4373
        self.assertIn(case, GOVERNED_ORIGINAL_RECONCILIATIONS)
        temp, run, _artifact, api, downloader, digest = self.governed_original_reconciliation_fixture(case)
        with temp, mock.patch.dict(case, {"artifact_digest": digest}):
            self.assertTrue(prove_governed_original_reconciliation(version=case["version"], source_pr=case["source_pr"], run_id=case["run_id"], run=run, repo_root=Path.cwd(), main_sha="f" * 40, api=api, downloader=downloader))

    def test_4373_governed_reconciliation_refuses_wrong_identity_and_cross_case_mixing(self):
        case = GOVERNED_ORIGINAL_RECONCILIATION_4373
        other = GOVERNED_ORIGINAL_RECONCILIATION
        for mutation in ("version", "other_case_run", "path", "run_attempt", "expired", "head"):
            temp, run, artifact, api, downloader, digest = self.governed_original_reconciliation_fixture(case)
            if mutation == "path": run["path"] = PREVIEW_WORKFLOW
            elif mutation == "run_attempt": run["run_attempt"] = 2
            elif mutation == "expired": artifact["expired"] = True
            elif mutation == "head": run["head_sha"] = other["run_head"]
            kwargs = {"version": "20261016210025" if mutation == "version" else case["version"], "source_pr": case["source_pr"], "run_id": other["run_id"] if mutation == "other_case_run" else case["run_id"], "run": run, "repo_root": Path.cwd(), "main_sha": "f" * 40, "api": api, "downloader": downloader}
            refuses_by_tuple = mutation in ("version", "other_case_run")
            with temp, mock.patch.dict(case, {"artifact_digest": digest}), self.subTest(mutation), self.assertRaises(AssertionError if refuses_by_tuple else RiskGateError):
                accepted = prove_governed_original_reconciliation(**kwargs)
                if not accepted: raise AssertionError("wrong tuple must not enter the governed path")

    def test_4373_source_artifact_is_named_for_the_applied_commit_not_the_run_head(self):
        case = GOVERNED_ORIGINAL_RECONCILIATION_4373
        self.assertEqual(case["preview_applied_commit"], "56f09184269abde4a7a8c85a2b1e617e249260b7")
        self.assertNotIn("preview_applied_commit", GOVERNED_ORIGINAL_RECONCILIATION)
        for named in (case["preview_run_head"], "0" * 40):
            temp, run, _artifact, api, downloader, digest = self.governed_original_reconciliation_fixture(case)
            def wrong(endpoint, api=api, named=named):
                body = api(endpoint)
                if endpoint.endswith(f"runs/{case['preview_run_id']}/artifacts?per_page=100"):
                    body = {"artifacts": [{**body["artifacts"][0], "name": f"preview-migration-apply-{named}"}]}
                return body
            with temp, mock.patch.dict(case, {"artifact_digest": digest}), self.subTest(named=named), self.assertRaisesRegex(RiskGateError, "source preview artifact identity changed"):
                prove_governed_original_reconciliation(version=case["version"], source_pr=case["source_pr"], run_id=case["run_id"], run=run, repo_root=Path.cwd(), main_sha="f" * 40, api=wrong, downloader=downloader)

    def test_exact_2509_restoration_satisfies_registered_producer_provenance(self):
        version = "20260907131728"
        digest = "03648ecbbee473f539c27f929a248c503c18d5fb906efe1409d11593cfdb5d7e"
        prove_registered_historical_restoration_provenance(
            version=version, run_id=34157812748,
            run_head="4f093e3d4c97e4272d147d38e7243ec57d3c08f1",
            original_commit="bcc2603977678db73b4ca12d3ed1312a1bff64e2",
            source_pr=2513,
            merge_sha="c5f85ad3a98b7a5598e8c81a56735473d5bb5487",
            texts={"migration-content-manifest.json": json.dumps({version: digest})},
            repo_root=Path.cwd(),
        )

    def test_2509_registered_producer_provenance_refuses_wrong_identity_or_digest(self):
        version = "20260907131728"
        exact = {
            "version": version,
            "run_id": 34157812748,
            "run_head": "4f093e3d4c97e4272d147d38e7243ec57d3c08f1",
            "original_commit": "bcc2603977678db73b4ca12d3ed1312a1bff64e2",
            "source_pr": 2513,
            "merge_sha": "c5f85ad3a98b7a5598e8c81a56735473d5bb5487",
            "texts": {"migration-content-manifest.json": json.dumps({
                version: "03648ecbbee473f539c27f929a248c503c18d5fb906efe1409d11593cfdb5d7e"
            })},
            "repo_root": Path.cwd(),
        }
        for field, value in (
            ("version", "20260907131729"),
            ("run_id", 34157812749),
            ("run_head", "d" * 40),
            ("original_commit", "a" * 40),
            ("source_pr", 2512),
            ("merge_sha", "b" * 40),
            ("texts", {"migration-content-manifest.json": json.dumps({version: "c" * 64})}),
        ):
            with self.subTest(field=field), self.assertRaises(RiskGateError):
                prove_registered_historical_restoration_provenance(**{**exact, field: value})

    def test_risk_gate_sources_have_no_invalid_escape_sequences(self):
        """Compile both risk-gate sources with Python's own warning detector."""
        scripts_dir = Path(__file__).parent
        for name in ("production_business_risk_gate.py", Path(__file__).name):
            source = (scripts_dir / name).read_text(encoding="utf-8")
            with self.subTest(name=name), warnings.catch_warnings(record=True) as caught:
                warnings.simplefilter("always", SyntaxWarning)
                compile(source, name, "exec")
                invalid_escapes = [item for item in caught if item.category is SyntaxWarning]
                self.assertEqual(invalid_escapes, [], f"invalid escape sequences found in {name}: {invalid_escapes}")

    def test_live_owner_comment_read_retries_transient_failure(self):
        responses=iter([
            subprocess.CompletedProcess([],1,"","HTTP 503: unavailable"),
            subprocess.CompletedProcess([],0,'{"author_association":"OWNER"}',""),
        ])
        sleeps=[]
        result=gh_json(f"repos/{REPOSITORY}/issues/comments/7",
            runner=lambda *a,**k: next(responses),sleep=sleeps.append)
        self.assertEqual(result,{"author_association":"OWNER"})
        self.assertEqual(sleeps,[1])

    def test_non_comment_evidence_read_never_retries(self):
        """Issue #2342: pin the retry ALLOWLIST itself, not one example endpoint.

        Rewritten, not deleted. The original asserted a single `pulls/` read did
        not retry, which stayed green whatever the allowlist grew into -- and the
        allowlist is the whole policy. Three production applies in a row
        (33920952504, 33921168245, 33921406952) were stopped by a spurious read,
        and the tempting repair was to widen retries until nothing spurious could
        surface. That is the wrong direction: a gate that concludes "absent" only
        after exhausting a retry budget has made its refusal depend on a timeout.
        The fix was to stop making the read 112 times (see
        scripts/lib/github-tree.mjs); retry stays narrow and evidence-based.

        Each endpoint below is checked in BOTH directions -- that the retrying
        ones really retry, and the single-attempt ones really do not -- so this
        test fails if the allowlist is widened or narrowed without a decision.
        """
        retrying = [
            # A live owner decision, and the recursive tree read that carries the
            # producer pin for a whole promotion (#2191). Both are irreducible
            # single calls with no batched alternative.
            f"repos/{REPOSITORY}/issues/comments/7",
            f"repos/{REPOSITORY}/git/trees/abc123?recursive=1",
        ]
        single_attempt = [
            f"repos/{REPOSITORY}/pulls/1108",
            f"repos/{REPOSITORY}/pulls/1108/files?per_page=100",
            f"repos/{REPOSITORY}/commits/abc123/status",
            f"repos/{REPOSITORY}/actions/runs/33920952504",
            f"repos/{REPOSITORY}/git/ref/db-claims/20260816110750",
        ]

        def counting_runner(calls, stderr):
            def runner(*args, **kwargs):
                calls.append(1)
                return subprocess.CompletedProcess([], 1, "", stderr)
            return runner

        for endpoint in retrying:
            with self.subTest(endpoint=endpoint, expected="retries"):
                calls, sleeps = [], []
                with self.assertRaisesRegex(RiskGateError, "HTTP 503"):
                    gh_json(endpoint, runner=counting_runner(calls, "HTTP 503: unavailable"),
                            sleep=sleeps.append)
                self.assertEqual(len(calls), 4, "an allowlisted read spends its whole budget")
                self.assertEqual(sleeps, [1, 2, 4], "and backs off between attempts")

        for endpoint in single_attempt:
            with self.subTest(endpoint=endpoint, expected="one attempt"):
                calls = []
                with self.assertRaisesRegex(RiskGateError, "HTTP 503"):
                    gh_json(endpoint, runner=counting_runner(calls, "HTTP 503: unavailable"),
                            sleep=lambda _: self.fail(f"{endpoint} slept"))
                self.assertEqual(len(calls), 1)

        # A SEMANTIC failure is never retried even on an allowlisted endpoint.
        # 404 is an ANSWER this repository depends on believing; retrying it
        # would make an absence proof depend on a timeout, which is fail-open.
        for endpoint in retrying:
            for stderr in ("HTTP 404: Not Found", "HTTP 403: Forbidden", "HTTP 422: Unprocessable"):
                with self.subTest(endpoint=endpoint, stderr=stderr):
                    calls = []
                    with self.assertRaises(RiskGateError):
                        gh_json(endpoint, runner=counting_runner(calls, stderr),
                                sleep=lambda _: self.fail("a semantic failure slept"))
                    self.assertEqual(len(calls), 1)

        # And a retry never turns a failure into a pass: the read still fails
        # CLOSED once the budget is spent. Nothing the gate verifies is relaxed.
        calls = []
        with self.assertRaisesRegex(RiskGateError, "GitHub API request failed"):
            gh_json(retrying[0], runner=counting_runner(calls, "HTTP 503: unavailable"),
                    sleep=lambda _: None)
        self.assertEqual(len(calls), 4)

    def test_live_owner_comment_permanent_absence_never_retries(self):
        calls=[]
        def runner(*args,**kwargs):
            calls.append(1); return subprocess.CompletedProcess([],1,"","HTTP 404: Not Found")
        with self.assertRaisesRegex(RiskGateError,"HTTP 404"):
            gh_json(f"repos/{REPOSITORY}/issues/comments/7",runner=runner,
                sleep=lambda _: self.fail("permanent absence slept"))
        self.assertEqual(len(calls),1)

    RATE_LIMITED = "gh: API rate limit exceeded for installation ID 1234. (HTTP 403)"

    def rate_limit_runner(self, calls, *, reset_in, failures=1, stderr=None, probe_ok=True):
        now = 1_800_000_000.0
        state = {"failed": 0}
        def runner(argv, **kwargs):
            calls.append(argv[2])
            if argv[2] == "rate_limit":
                if not probe_ok:
                    return subprocess.CompletedProcess([], 1, "", "HTTP 502")
                return subprocess.CompletedProcess([], 0, json.dumps(
                    {"resources": {"core": {"limit": 5000, "remaining": 0, "reset": int(now + reset_in)}}}), "")
            if state["failed"] < failures:
                state["failed"] += 1
                return subprocess.CompletedProcess([], 1, "", stderr or self.RATE_LIMITED)
            return subprocess.CompletedProcess([], 0, '{"ok": true}', "")
        return runner, (lambda: now)

    def test_pre_lane_rate_limit_403_waits_for_the_reset_then_succeeds(self):
        calls, sleeps = [], []
        runner, clock = self.rate_limit_runner(calls, reset_in=300)
        result = gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner, sleep=sleeps.append,
                         rate_limit_wait_seconds=900, clock=clock)
        self.assertEqual(result, {"ok": True})
        self.assertEqual(calls, [f"repos/{REPOSITORY}/pulls/1108", "rate_limit", f"repos/{REPOSITORY}/pulls/1108"])
        self.assertEqual(sleeps, [301])

    def test_rate_limit_wait_is_the_shared_module_and_never_exceeds_the_cap(self):
        # #3735: the gate and the historical recovery proof share one wait.
        import github_rate_limit
        import production_business_risk_gate as gate
        self.assertIs(gate.wait_for_reset_once, github_rate_limit.wait_for_reset_once)
        self.assertIs(gate.rate_limit_exhausted, github_rate_limit.rate_limit_exhausted)
        calls, sleeps = [], []
        runner, clock = self.rate_limit_runner(calls, reset_in=900)
        self.assertEqual(gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner, sleep=sleeps.append,
                                 rate_limit_wait_seconds=3600, clock=clock), {"ok": True})
        self.assertEqual(sleeps, [900])

    def test_lane_held_default_fails_fast_on_a_rate_limit(self):
        calls = []
        runner, clock = self.rate_limit_runner(calls, reset_in=60)
        with self.assertRaisesRegex(RiskGateError, "rate limit exceeded"):
            gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner,
                    sleep=lambda _: self.fail("the lane-held invocation waited"), clock=clock)
        self.assertEqual(calls, [f"repos/{REPOSITORY}/pulls/1108"])

    def test_rate_limit_wait_is_bounded_and_never_applies_to_other_403s(self):
        # A reset past 15 minutes fails closed even with a larger budget.
        calls = []
        runner, clock = self.rate_limit_runner(calls, reset_in=16 * 60)
        with self.assertRaisesRegex(RiskGateError, "rate limit exceeded"):
            gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner,
                    sleep=lambda _: self.fail("waited past the cap"), rate_limit_wait_seconds=3600, clock=clock)
        # Any other 403, including a SECONDARY limit, costs one call and no probe.
        for stderr in ("HTTP 403: Forbidden", "HTTP 403: Resource not accessible by integration",
                       "You have exceeded a secondary rate limit (HTTP 403)"):
            with self.subTest(stderr=stderr):
                calls = []
                runner, clock = self.rate_limit_runner(calls, reset_in=60, failures=5, stderr=stderr)
                with self.assertRaises(RiskGateError):
                    gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner,
                            sleep=lambda _: self.fail(f"{stderr} slept"), rate_limit_wait_seconds=900, clock=clock)
                self.assertEqual(calls, [f"repos/{REPOSITORY}/pulls/1108"])
        # An unreadable reset is never guessed; a second exhaustion is not waited on again.
        calls = []
        runner, clock = self.rate_limit_runner(calls, reset_in=60, probe_ok=False)
        with self.assertRaises(RiskGateError):
            gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner,
                    sleep=lambda _: self.fail("guessed a reset"), rate_limit_wait_seconds=900, clock=clock)
        calls, sleeps = [], []
        runner, clock = self.rate_limit_runner(calls, reset_in=60, failures=2)
        with self.assertRaises(RiskGateError):
            gh_json(f"repos/{REPOSITORY}/pulls/1108", runner=runner, sleep=sleeps.append,
                    rate_limit_wait_seconds=900, clock=clock)
        self.assertEqual(sleeps, [61])

    def test_only_the_pre_lane_workflow_invocation_may_wait(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github/workflows/shared-supabase-migrations.yml").read_text(encoding="utf-8")
        invocations = []
        for chunk in workflow.split("python scripts/production_business_risk_gate.py")[1:]:
            block = []
            for line in chunk.splitlines():
                block.append(line)
                if not line.rstrip().endswith("\\"):
                    break
            invocations.append("\n".join(block))
        # The read-only qualify-route subcommand (#3039) never waits and is counted separately.
        routes = [block for block in invocations if block.startswith(" qualify-route")]
        self.assertEqual(len(routes), 1)
        self.assertNotIn("--rate-limit-wait-seconds", routes[0])
        invocations = [block for block in invocations if not block.startswith(" qualify-route")]
        self.assertEqual(len(invocations), 2)
        self.assertEqual(["--rate-limit-wait-seconds 900" in block for block in invocations], [True, False],
                         "the lane-held invocation must fail fast")

    def atomic_preview_fixture(self, version="20260816110750", content=None, statements=8):
        temp = tempfile.TemporaryDirectory()
        root = Path(temp.name)
        migrations = root / "supabase/migrations"
        migrations.mkdir(parents=True)
        config = root / "config"
        config.mkdir()
        filename = migrations / f"{version}_safe_forward.sql"
        filename.write_bytes(content if content is not None else b"lock table plm.bridge in share mode;\n")
        digest = canonical_sha256(filename)
        (config / "atomic-migration-allowlist.json").write_text(json.dumps({
            "schema_version": 1,
            "migrations": {version: {"sha256": digest, "targets": ["preview", "production"]}},
        }), encoding="utf-8")
        preflight = f"ATOMIC PREFLIGHT OK: target=preview version={version} sha256={digest} statements={statements}"
        texts = {
            "preview-dry-run.txt": preflight + "\n",
            "preview-apply.txt": preflight + "\n" + f"ATOMIC APPLY OK: target=preview version={version} ledger_row=1 statements={statements}\n",
            "migration-content-manifest.json": json.dumps({version: digest}),
        }
        return temp, root, version, digest, texts

    def test_atomic_preview_proof_binds_version_hash_manifest_apply_and_ledger_delta(self):
        temp, root, version, _, texts = self.atomic_preview_fixture()
        with temp:
            prove_preview_migration_contents(
                texts=texts, allowlist=[version], repo_root=root,
                before_versions={"20260801000000"},
                after_versions={"20260801000000", version}, historical=False,
            )

    def test_atomic_catalog_receipt_requires_exact_migration_and_counts(self):
        version = "20261225163101"
        migration = Path(__file__).resolve().parents[1] / "supabase" / "migrations" / (
            f"{version}_licensor_catalog_delta_release.sql"
        )
        content = migration.read_bytes()
        suffix = " captures=12 supplemental=12338 typed=16375 scoped_evidence=34265"
        samples = (
            (version, content, suffix, True),
            (version, content, suffix.replace("12338", "12337"), False),
            (version, content + b"\n", suffix, False),
            ("20261225163102", content, suffix, False),
        )
        for candidate, payload, receipt, accepted in samples:
            temp, root, current_version, _, texts = self.atomic_preview_fixture(candidate, payload, 15)
            with self.subTest(version=candidate, accepted=accepted), temp:
                texts["preview-apply.txt"] = texts["preview-apply.txt"].strip() + receipt + "\n"
                args = dict(texts=texts, allowlist=[current_version], repo_root=root,
                            before_versions=set(), after_versions={current_version}, historical=False)
                if accepted:
                    prove_preview_migration_contents(**args)
                else:
                    with self.assertRaisesRegex(RiskGateError, "atomic preview apply proof"):
                        prove_preview_migration_contents(**args)

    def test_atomic_preview_proof_rejects_wrong_version_hash_filename_and_incomplete_proof(self):
        mutations = {
            "wrong version": lambda t, v, d: t.__setitem__("preview-apply.txt", t["preview-apply.txt"].replace(v, "20260816110751")),
            "wrong hash": lambda t, v, d: t.__setitem__("preview-dry-run.txt", t["preview-dry-run.txt"].replace(d, "f" * 64)),
            "wrong manifest": lambda t, v, d: t.__setitem__("migration-content-manifest.json", json.dumps({v: "e" * 64})),
            "missing apply": lambda t, v, d: t.__setitem__("preview-apply.txt", t["preview-apply.txt"].splitlines()[0] + "\n"),
            "forged extra line": lambda t, v, d: t.__setitem__("preview-dry-run.txt", t["preview-dry-run.txt"] + "trust me\n"),
        }
        for name, mutate in mutations.items():
            temp, root, version, digest, texts = self.atomic_preview_fixture()
            with self.subTest(name=name), temp, self.assertRaises(RiskGateError):
                mutate(texts, version, digest)
                prove_preview_migration_contents(
                    texts=texts, allowlist=[version], repo_root=root,
                    before_versions=set(), after_versions={version}, historical=False,
                )

    def test_legacy_preview_proof_still_rejects_wrong_filename(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            migrations = root / "supabase/migrations"
            migrations.mkdir(parents=True)
            (root / "config").mkdir()
            (root / "config/atomic-migration-allowlist.json").write_text(
                '{"schema_version":1,"migrations":{}}', encoding="utf-8"
            )
            version = "20260814000000"
            (migrations / f"{version}_exact.sql").write_text("select 1;", encoding="utf-8")
            texts = {
                "preview-dry-run.txt": f"Applying migration {version}_wrong.sql...",
                "preview-apply.txt": f"Applying migration {version}_wrong.sql...",
            }
            with self.assertRaisesRegex(RiskGateError, "exact migration"):
                prove_preview_migration_contents(
                    texts=texts, allowlist=[version], repo_root=root,
                    before_versions=set(), after_versions={version}, historical=False,
                )

    def plain_preview_fixture(self, body="select 1;\n"):
        """A NON-atomic migration plus a rehearsal manifest that matches its bytes."""
        temp = tempfile.TemporaryDirectory()
        root = Path(temp.name)
        migrations = root / "supabase/migrations"
        migrations.mkdir(parents=True)
        (root / "config").mkdir()
        (root / "config/atomic-migration-allowlist.json").write_text(
            '{"schema_version":1,"migrations":{}}', encoding="utf-8"
        )
        version = "20260814000000"
        filename = migrations / f"{version}_exact.sql"
        filename.write_bytes(body.encode("utf-8"))
        digest = hashlib.sha256(filename.read_bytes()).hexdigest()
        texts = {
            "preview-dry-run.txt": f"Applying migration {version}_exact.sql...",
            "preview-apply.txt": f"Applying migration {version}_exact.sql...",
            "migration-content-manifest.json": json.dumps({version: digest}),
        }
        return temp, root, version, digest, texts

    def test_types_only_follow_up_commit_does_not_invalidate_a_matching_rehearsal(self):
        """The exact regression this change exists for.

        A rehearsal ran, then a generated-types commit moved the PR head. No SQL
        moved, so the rehearsal is still true and must be accepted.
        """
        temp, root, version, _, texts = self.plain_preview_fixture()
        with temp:
            prove_preview_migration_contents(
                texts=texts, allowlist=[version], repo_root=root,
                before_versions={"20260801000000"},
                after_versions={"20260801000000", version}, historical=False,
            )

    def test_same_filename_with_different_bytes_on_main_is_rejected(self):
        """The hole the old filename-only check left open on this path."""
        temp, root, version, _, texts = self.plain_preview_fixture()
        with temp:
            rewritten = root / f"supabase/migrations/{version}_exact.sql"
            rewritten.write_bytes(b"drop table plm.item;\n")
            with self.assertRaisesRegex(RiskGateError, "different bytes than exact main"):
                prove_preview_migration_contents(
                    texts=texts, allowlist=[version], repo_root=root,
                    before_versions=set(), after_versions={version}, historical=False,
                )

    def test_non_atomic_proof_requires_a_usable_content_manifest(self):
        """The CLAIM lane's digest-shape guard, one operand at a time.

        #1213 round 9, the author's per-condition hunt. This test used a bare
        `assertRaises(RiskGateError)`, and that alone made TWO of the guard's
        three conditions deletable with the suite green:

          * drop `not isinstance(recorded, str)` and compare `str(recorded)`
            instead -- "manifest missing version" still refuses, because the
            string "None" is not 64 hex characters. Same colour, different guard.
          * drop the 64-hex operand -- "manifest digest malformed" (`"nope"`) is
            a `str`, so it sails past and is refused one line later by the byte
            comparison, with a message claiming preview REHEARSED DIFFERENT BYTES
            when the truth is that the manifest never carried a digest.

        A bare assertRaises cannot tell those apart, so the message is pinned per
        case, and the case-sensitivity of the hex class gets its own case: an
        uppercase digest is the shape a hand-written manifest takes, and it must
        not be normalised into acceptance.
        """
        version = "20260814000000"
        for name, mutate, message in (
            ("missing manifest",
             lambda t: t.pop("migration-content-manifest.json"),
             "missing a valid content manifest"),
            ("manifest is not JSON",
             lambda t: t.__setitem__("migration-content-manifest.json", "not json"),
             "missing a valid content manifest"),
            ("manifest not an object",
             lambda t: t.__setitem__("migration-content-manifest.json", "[]"),
             "content manifest is not an object"),
            ("manifest missing version",
             lambda t: t.__setitem__("migration-content-manifest.json", "{}"),
             "has no usable digest"),
            ("digest is null",
             lambda t: t.__setitem__("migration-content-manifest.json",
                                     json.dumps({version: None})),
             "has no usable digest"),
            ("digest is a number",
             lambda t: t.__setitem__("migration-content-manifest.json",
                                     json.dumps({version: 12345})),
             "has no usable digest"),
            ("digest malformed",
             lambda t: t.__setitem__("migration-content-manifest.json",
                                     json.dumps({version: "nope"})),
             "has no usable digest"),
            ("digest too short",
             lambda t: t.__setitem__("migration-content-manifest.json",
                                     json.dumps({version: "abc123"})),
             "has no usable digest"),
            ("digest uppercase hex",
             lambda t: t.__setitem__("migration-content-manifest.json",
                                     json.dumps({version: "A" * 64})),
             "has no usable digest"),
            ("digest 64 non-hex characters",
             lambda t: t.__setitem__("migration-content-manifest.json",
                                     json.dumps({version: "z" * 64})),
             "has no usable digest"),
        ):
            temp, root, fixture_version, _, texts = self.plain_preview_fixture()
            self.assertEqual(fixture_version, version)
            with self.subTest(name=name), temp, self.assertRaisesRegex(RiskGateError, message):
                mutate(texts)
                prove_preview_migration_contents(
                    texts=texts, allowlist=[version], repo_root=root,
                    before_versions=set(), after_versions={version}, historical=False,
                )

    def test_crlf_migration_still_matches_its_raw_byte_manifest(self):
        """canonical_sha256 normalises CRLF; the manifest does not.

        Comparing the two would reject every CRLF migration on a Windows-authored
        branch, so the gate must digest raw bytes on both sides.
        """
        temp, root, version, _, texts = self.plain_preview_fixture(body="select 1;\r\n")
        with temp:
            prove_preview_migration_contents(
                texts=texts, allowlist=[version], repo_root=root,
                before_versions=set(), after_versions={version}, historical=False,
            )

    def apply_artifact(self, commit, digest="sha256:" + "d" * 64, artifact_id=9, run_id=7):
        return {
            "id": artifact_id, "name": f"preview-migration-apply-{commit}",
            "digest": digest, "expired": False, "workflow_run": {"id": run_id},
        }

    def historical_rebind_artifact(self, commit, digest="sha256:" + "d" * 64, artifact_id=9, run_id=7):
        return {
            "id": artifact_id, "name": f"preview-migration-dry-run-{commit}",
            "digest": digest, "expired": False, "workflow_run": {"id": run_id},
        }

    def prove_preview_args(self, **overrides):
        args = dict(
            run_id=7, digest="sha256:" + "c" * 64, pr_head="a" * 40, main_sha="d" * 40,
            source_pr=1, allowlist=["20260814000000"],
            preview_project_ref=PREVIEW_PROJECT_REF, merge_commit_sha="b" * 40,
            repo_root=Path.cwd(),
        )
        args.update(overrides)
        return args

    def test_rehearsal_borrowed_from_another_pull_request_is_rejected(self):
        """Neither a commit of the source PR, nor a commit exact main contains."""
        foreign = "f" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": foreign, "path": ".github/workflows/shared-supabase-migrations.yml",
        }
        api = self.preview_api(
            run, [{"sha": "1" * 40}], {}, [self.apply_artifact(foreign)],
            # A rehearsal from an unrelated branch: main does not contain it.
            compare={"status": "diverged", "ahead_by": 2, "behind_by": 3},
        )
        with self.assertRaisesRegex(RiskGateError, "not contained in the history of exact main"):
            prove_preview(
                **self.prove_preview_args(api=api),
                downloader=lambda *_: self.fail("foreign rehearsal must not download"),
            )

    def test_unreadable_source_pr_commits_fail_closed(self):
        foreign = "f" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": foreign, "path": ".github/workflows/shared-supabase-migrations.yml",
        }

        def api(endpoint):
            if endpoint.endswith("commits?per_page=100"):
                raise RuntimeError("GitHub 503")
            if endpoint.endswith("artifacts?per_page=100"):
                return {"artifacts": [self.apply_artifact(foreign)]}
            return run

        with self.assertRaisesRegex(RiskGateError, "unreadable"):
            prove_preview(
                **self.prove_preview_args(api=api),
                downloader=lambda *_: self.fail("must not download"),
            )

    def preview_api(self, run, commits, blobs, artifacts=None, compare=None, seen=None):
        """Fake API covering run, PR commits, producer blobs, trees, artifacts, compare.

        THE TREE AND THE BLOBS COME FROM ONE SOURCE. `blobs` is keyed by
        (path, ref), so a path a test did not state for a ref is absent from
        that ref's tree AND raises from `/contents/`. A helper whose tree and
        whose blob reads could disagree is a helper that cannot express the
        repository (#1213 round 7, finding 1).
        """
        def api(endpoint):
            if seen is not None:
                seen.append(endpoint)
            if endpoint.endswith("commits?per_page=100"):
                return commits
            if "/git/trees/" in endpoint:
                ref = tree_ref(endpoint)
                return {"truncated": False,
                        "tree": [{"path": p, "type": "blob", "sha": sha}
                                 for (p, r), sha in blobs.items() if r == ref]}
            if "/compare/" in endpoint:
                if compare is None:
                    raise RuntimeError("compare not stubbed")
                return compare
            if "/contents/" in endpoint:
                path, ref = endpoint.split("/contents/", 1)[1].split("?ref=")
                if (path, ref) in blobs:
                    return {"sha": blobs[(path, ref)]}
                raise RuntimeError("no such content")
            if endpoint.endswith("artifacts?per_page=100"):
                return {"artifacts": artifacts or []}
            return run
        return api

    def test_doctored_producer_commit_cannot_self_attest_a_rehearsal(self):
        """The forgery the exact-head rule used to prevent.

        A branch author pushes C1 carrying a doctored preview workflow that
        fabricates the ledger texts, apply logs and content manifest, dispatches
        preview at C1, then pushes C2 restoring the honest file. The reviewed net
        diff is clean and C1 is a real commit of the PR, so provenance alone
        accepts it. Only pinning the producing code to exact main refuses it.
        """
        c1, head, main = "1" * 40, "2" * 40, "3" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": c1, "path": ".github/workflows/shared-supabase-migrations.yml",
        }
        blobs = {}
        for path in PREVIEW_PRODUCER_PATHS:
            blobs[(path, main)] = "honest-" + path
            blobs[(path, c1)] = "honest-" + path
        # C1 carries a doctored workflow; everything else is identical.
        blobs[(PREVIEW_WORKFLOW, c1)] = "doctored-workflow"

        with self.assertRaisesRegex(RiskGateError, "different .* than exact main"):
            prove_preview(
                **self.prove_preview_args(
                    pr_head=head, main_sha=main,
                    api=self.preview_api(
                        run, [{"sha": c1}, {"sha": head}], blobs, [self.apply_artifact(c1)]
                    ),
                ),
                downloader=lambda *_: self.fail("doctored producer must not download"),
            )

    def test_honest_earlier_commit_with_matching_producer_is_accepted_to_download(self):
        """The legitimate case: a types-only follow-up moved the head.

        The rehearsal ran at an earlier commit whose producing code matches exact
        main, so it must survive provenance and reach artifact checking. Proven by
        the failure being the DIGEST check, which is strictly later.
        """
        c1, head, main = "1" * 40, "2" * 40, "3" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": c1, "path": ".github/workflows/shared-supabase-migrations.yml",
        }
        blobs = {}
        for path in PREVIEW_PRODUCER_PATHS:
            blobs[(path, main)] = "honest-" + path
            blobs[(path, c1)] = "honest-" + path
        with self.assertRaisesRegex(RiskGateError, "pinned digest"):
            prove_preview(
                **self.prove_preview_args(
                    pr_head=head, main_sha=main,
                    api=self.preview_api(
                        run, [{"sha": c1}, {"sha": head}], blobs, [self.apply_artifact(c1)]
                    ),
                ),
                downloader=lambda *_: self.fail("digest mismatch must not download"),
            )

    def test_unreadable_producer_file_fails_closed(self):
        """A producer file BOTH trees list but whose entry carries no blob SHA.

        Absence is now proved from the tree, and since issue #2191 the blob SHA
        comes from that same tree read. So this test states a file present on
        both sides whose listing contradicts itself -- listed, but with nothing
        to compare. Skipping it would be exactly the fail-open the producer pin
        exists to prevent.
        """
        c1, head, main = "1" * 40, "2" * 40, "3" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": c1, "path": ".github/workflows/shared-supabase-migrations.yml",
        }

        def api(endpoint):
            if endpoint.endswith("artifacts?per_page=100"):
                return {"artifacts": [self.apply_artifact(c1)]}
            if endpoint.endswith("commits?per_page=100"):
                return [{"sha": c1}]
            if "/git/trees/" in endpoint:
                tree_ref(endpoint)
                return {"truncated": False,
                        "tree": [
                            {"path": p, "type": "blob"} if p == PREVIEW_WORKFLOW
                            else {"path": p, "type": "blob", "sha": "a" * 40}
                            for p in PREVIEW_PRODUCER_PATHS]}
            if "/contents/" in endpoint:
                raise RuntimeError("the gate must not read /contents/ for a producer file")
            return run

        with self.assertRaisesRegex(RiskGateError, "is unreadable at"):
            prove_preview(
                **self.prove_preview_args(pr_head=head, main_sha=main, api=api),
                downloader=lambda *_: self.fail("must not download"),
            )

    def test_the_source_pull_request_shape_and_checks_are_enforced(self):
        """Three more guards this PR's mutation sweep found untested.

        `prove_pr_and_checks` is the gate's first read of the promotion pull
        request. An unmerged PR, a PR with no exact head SHA, and a PR whose
        required exact-head checks are not all green must each refuse. All three
        conditions could be replaced with `if False:` without turning the offline
        suite red.
        """
        main = "3" * 40
        head = "1" * 40
        green = {"check_runs": [{"name": n, "conclusion": "success"} for n in REQUIRED_CHECKS]}

        def api_for(pr, checks):
            def api(endpoint):
                return checks if "check-runs" in endpoint else pr
            return api

        with self.assertRaisesRegex(RiskGateError, "source PR is not merged"):
            prove_pr_and_checks(
                1, main, ["20260814000000"],
                api_for({"merged": False, "merge_commit_sha": main,
                         "head": {"sha": head}}, green), Path.cwd(),
            )
        with self.assertRaisesRegex(RiskGateError, "source PR has no exact head"):
            prove_pr_and_checks(
                1, main, ["20260814000000"],
                api_for({"merged": True, "merge_commit_sha": main,
                         "head": {"sha": "not-a-sha"}}, green), Path.cwd(),
            )
        temp, root, real_main, merge_sha = self.historical_repo()
        with temp, self.assertRaisesRegex(
            RiskGateError, "required exact-head checks are not successful"
        ):
            prove_pr_and_checks(
                1, real_main, ["20260814000000"],
                api_for({"merged": True, "merge_commit_sha": merge_sha,
                         "head": {"sha": head}}, {"check_runs": []}), root,
            )

    def test_production_no_longer_reads_guarded_merge_authorization(self):
        """popcre/ai-devops#2172 stage C2: core checks plus merge commit on main suffice."""
        head = "1" * 40
        temp, root, main, merge_sha = self.historical_repo()
        checks = {"check_runs": [
            {"name": name, "conclusion": "success"} for name in REQUIRED_CHECKS
        ]}
        pr = {"merged": True, "merge_commit_sha": merge_sha, "head": {"sha": head}}

        def api(endpoint):
            if endpoint.endswith("/status"):
                raise AssertionError("guarded-merge authorization must not be read")
            return checks if "check-runs" in endpoint else pr

        with temp:
            self.assertEqual(
                prove_pr_and_checks(1, main, ["20260814000000"], api, root),
                (head, merge_sha),
            )
        self.assertEqual(REQUIRED_CHECKS, {"SQL migration guards", "supabase/tests against an ephemeral database"})

    # ------------------------------------------------------------------
    # Issue #2730: one head can carry several same-name check runs -- a
    # cancelled run beside its re-run. The conclusions dictionary used to keep
    # whichever row the API listed last, so an older cancelled run listed after
    # a newer successful one silently refused a healthy promotion (PR #2527:
    # run 34563999011/check 103152259453 succeeded, older 34563998795/check
    # 103152255159 was cancelled, production run 34564942032 took the
    # cancellation). The newest row must be selected by check-run id, never by
    # API row order.
    # ------------------------------------------------------------------

    def prove_with_check_rows(self, root, main, merge_sha, rows):
        head = "1" * 40
        pr = {"merged": True, "merge_commit_sha": merge_sha, "head": {"sha": head}}

        def api(endpoint):
            if "check-runs" in endpoint:
                return {"check_runs": rows}
            if endpoint.endswith("/status"):
                return {"statuses": [{
                    "context": "Migration guarded merge authorization", "state": "success",
                }]}
            return pr

        return prove_pr_and_checks(1, main, ["20260814000000"], api, root)

    def issue_2730_rows(self, duplicated):
        others = [
            {"name": name, "conclusion": "success"}
            for name in REQUIRED_CHECKS if name != "SQL migration guards"
        ]
        return others + duplicated

    def test_the_newest_same_name_check_is_selected_in_either_api_order(self):
        temp, root, main, merge_sha = self.historical_repo()
        older = {"name": "SQL migration guards", "id": 103152255159, "conclusion": "cancelled"}
        newer = {"name": "SQL migration guards", "id": 103152259453, "conclusion": "success"}
        with temp:
            for rows in ([older, newer], [newer, older]):
                with self.subTest(order=[row["id"] for row in rows]):
                    self.assertEqual(
                        self.prove_with_check_rows(root, main, merge_sha, self.issue_2730_rows(rows)),
                        ("1" * 40, merge_sha),
                    )

    def test_a_newer_unsuccessful_check_refuses_over_an_older_success(self):
        temp, root, main, merge_sha = self.historical_repo()
        older = {"name": "SQL migration guards", "id": 103152255159, "conclusion": "success"}
        with temp:
            for newer_conclusion in ("failure", "cancelled", "timed_out", None):
                newer = {"name": "SQL migration guards", "id": 103152259453}
                if newer_conclusion is not None:
                    newer["conclusion"] = newer_conclusion
                with self.subTest(newer_conclusion=newer_conclusion), self.assertRaisesRegex(
                    RiskGateError, "required exact-head checks are not successful"
                ):
                    self.prove_with_check_rows(
                        root, main, merge_sha, self.issue_2730_rows([older, newer])
                    )

    def test_same_name_rows_without_usable_ids_refuse_rather_than_guess(self):
        temp, root, main, merge_sha = self.historical_repo()
        with temp:
            for bad in ({"name": "SQL migration guards", "conclusion": "success"},
                        {"name": "SQL migration guards", "id": "103152259453", "conclusion": "success"},
                        {"name": "SQL migration guards", "id": 0, "conclusion": "success"}):
                duplicate = dict(bad, conclusion="cancelled")
                with self.subTest(bad=bad), self.assertRaisesRegex(
                    RiskGateError, "newest cannot be selected"
                ):
                    self.prove_with_check_rows(
                        root, main, merge_sha, self.issue_2730_rows([bad, duplicate])
                    )

    def test_one_check_run_id_with_two_conclusions_refuses_as_ambiguous(self):
        temp, root, main, merge_sha = self.historical_repo()
        rows = self.issue_2730_rows([
            {"name": "SQL migration guards", "id": 103152259453, "conclusion": "success"},
            {"name": "SQL migration guards", "id": 103152259453, "conclusion": "failure"},
        ])
        with temp, self.assertRaisesRegex(RiskGateError, "different conclusions"):
            self.prove_with_check_rows(root, main, merge_sha, rows)

    def test_a_check_run_row_without_a_name_refuses_as_malformed(self):
        temp, root, main, merge_sha = self.historical_repo()
        rows = self.issue_2730_rows([]) + [{"conclusion": "success"}]
        with temp, self.assertRaisesRegex(RiskGateError, "no check name"):
            self.prove_with_check_rows(root, main, merge_sha, rows)

    # ------------------------------------------------------------------
    # Issue #1218: a well-formed GitHub response of an unexpected SHAPE must
    # produce a NAMED ::error:: refusal, not a raw traceback.
    #
    # `api(...).get("check_runs", [])` raised AttributeError when the endpoint
    # returned a JSON list, and `pr["merge_commit_sha"]` raised KeyError when the
    # key was absent. Neither type is in main()'s except tuple, so the last gate
    # before a production write died with a traceback. It stayed fail-closed, but
    # a traceback names nothing, and an operator reading one concludes the gate is
    # broken and reaches for a workaround.
    # ------------------------------------------------------------------

    def test_an_array_where_an_object_was_expected_refuses_by_endpoint_name(self):
        with self.assertRaisesRegex(RiskGateError, r"returned a list, not an object, for repos/x/pulls/1"):
            api_object(lambda _: [], "repos/x/pulls/1")

    def test_an_object_where_an_array_was_expected_refuses_by_endpoint_name(self):
        with self.assertRaisesRegex(RiskGateError, r"returned a dict, not an array, for repos/x/commits"):
            api_list(lambda _: {}, "repos/x/commits")

    def test_a_missing_required_field_names_the_endpoint_and_the_field(self):
        with self.assertRaisesRegex(RiskGateError, r"the repos/x/pulls/1 payload had no merge_commit_sha"):
            api_field({}, "merge_commit_sha", "repos/x/pulls/1")

    def test_a_required_field_of_the_wrong_type_names_what_was_wrong(self):
        with self.assertRaisesRegex(RiskGateError, r"had a str for check_runs, not an array"):
            api_sublist({"check_runs": "oops"}, "check_runs", "repos/x/checks")

    def test_null_is_still_a_present_field_and_is_not_reported_missing(self):
        # `merge_commit_sha: null` is GitHub saying "not merged", which the caller
        # must handle as a merge refusal -- NOT as a malformed payload. Conflating
        # the two would give an operator the wrong thing to go and look at.
        self.assertIsNone(api_field({"merge_commit_sha": None}, "merge_commit_sha", "e"))

    def test_a_pull_request_payload_that_is_a_list_refuses_instead_of_crashing(self):
        main = "3" * 40

        def api(endpoint):
            return [] if "check-runs" not in endpoint else {"check_runs": []}

        with self.assertRaisesRegex(RiskGateError, "not an object"):
            prove_pr_and_checks(1, main, ["20260814000000"], api, Path.cwd())

    def test_a_pull_request_payload_missing_merge_commit_sha_refuses_by_name(self):
        main = "3" * 40

        def api(endpoint):
            if "check-runs" in endpoint:
                return {"check_runs": []}
            return {"merged": True, "head": {"sha": "1" * 40}}

        with self.assertRaisesRegex(RiskGateError, "had no merge_commit_sha"):
            prove_pr_and_checks(1, main, ["20260814000000"], api, Path.cwd())

    def test_a_check_runs_payload_that_is_a_list_refuses_instead_of_crashing(self):
        main = "3" * 40
        head = "1" * 40
        temp, root, real_main, merge_sha = self.historical_repo()

        def api(endpoint):
            if "check-runs" in endpoint:
                return []
            return {"merged": True, "merge_commit_sha": merge_sha, "head": {"sha": head}}

        with temp, self.assertRaisesRegex(RiskGateError, "not an object"):
            prove_pr_and_checks(1, real_main, ["20260814000000"], api, root)

    def test_a_pull_request_head_that_is_not_an_object_refuses_rather_than_crashing(self):
        main = "3" * 40

        def api(endpoint):
            if "check-runs" in endpoint:
                return {"check_runs": []}
            return {"merged": True, "merge_commit_sha": main, "head": "not-an-object"}

        with self.assertRaisesRegex(RiskGateError, "source PR has no exact head"):
            prove_pr_and_checks(1, main, ["20260814000000"], api, Path.cwd())

    def test_the_sql_classifier_refuses_an_absent_or_ambiguous_migration(self):
        """The classifier must never silently classify nothing.

        A version with no file on exact main, or with two, is not a migration it
        can read; returning an empty risk list would understate the risk of the
        promotion. Deleting this guard changed no test.
        """
        temp = tempfile.TemporaryDirectory()
        with temp:
            root = Path(temp.name)
            (root / "supabase/migrations").mkdir(parents=True)
            with self.assertRaisesRegex(RiskGateError, "expected one migration for .*, found 0"):
                classify_sql(root, ["20260814000000"])
            for suffix in ("a", "b"):
                (root / f"supabase/migrations/20260814000000_{suffix}.sql").write_text("select 1;\n", encoding="utf-8")
            with self.assertRaisesRegex(RiskGateError, "expected one migration for .*, found 2"):
                classify_sql(root, ["20260814000000"])

    def test_the_tree_read_is_recursive(self):
        """The tree URL is pinned, exactly as the compare URL is.

        `recursive=1` is what makes `/git/trees/` list `scripts/...` instead of
        just `scripts`. Without it every `PREVIEW_PRODUCER_PATHS` entry is absent
        from BOTH trees, the "absent from both -> skip" rule fires for all of
        them, and `prove_preview_producer_matches_main` returns success having
        compared nothing (#1213 round 8, finding 1). Nothing else in the suite
        looked at this URL, so that mutation was invisible.
        """
        seen = []
        tracked_paths_at(
            "1" * 40,
            lambda endpoint: (seen.append(endpoint) or {"truncated": False, "tree": []}),
        )
        self.assertEqual(
            seen, [f"repos/{REPOSITORY}/git/trees/{'1' * 40}?recursive=1"]
        )

    def test_a_producer_pin_that_compared_nothing_is_refused(self):
        """Zero byte comparisons is never an honest pass.

        Two different commits always share at least one producer file, so a walk
        that skipped all ten did not observe two honest trees -- it observed a
        tree listing that lied about what the commits contain, which is what a
        non-recursive read returns. Success here would mean the promoted bytes
        were never pinned to any producing code at all.
        """
        ref, main = "1" * 40, "3" * 40
        with self.assertRaisesRegex(RiskGateError, "without a single producer file"):
            prove_preview_producer_matches_main(
                ref, exact_main(main), main,
                self.preview_api({}, [], {}, []),
            )

    def test_an_unreadable_or_truncated_tree_fails_closed(self):
        """Absence must be a FACT, never an inference from a failed read.

        If the tree read itself fails, or GitHub truncates the listing, a path
        missing from what came back is not evidence that the commit lacks it.
        Either way the gate refuses rather than skipping the comparison.
        """
        ref, main = "1" * 40, "3" * 40
        with self.assertRaisesRegex(RiskGateError, "file tree of .* is unreadable"):
            tracked_paths_at(ref, lambda endpoint: (_ for _ in ()).throw(RuntimeError("503")))
        # BOTH operands of `not isinstance(tree, dict) or not isinstance(tree.get("tree"), list)`.
        # The second had a case; the first did not, so a response that is not an
        # object at all -- a list, a string, null -- would have reached
        # `tree.get` and raised AttributeError rather than refusing with a
        # message (#1213 round 9, author's per-condition hunt).
        for payload in ([], "not a tree", None, 12345):
            with self.subTest(payload=payload), self.assertRaisesRegex(
                RiskGateError, "file tree of .* is unreadable"
            ):
                tracked_paths_at(ref, lambda endpoint, p=payload: p)
        with self.assertRaisesRegex(RiskGateError, "file tree of .* is unreadable"):
            tracked_paths_at(ref, lambda endpoint: {"tree": "not-a-list"})
        with self.assertRaisesRegex(RiskGateError, "truncated"):
            tracked_paths_at(ref, lambda endpoint: {"truncated": True, "tree": []})
        self.assertEqual(
            tracked_paths_at(main, lambda endpoint: {"truncated": False,
                                                     "tree": [{"path": "a"}, {"nope": 1}]}),
            frozenset({"a"}),
        )

    def test_producer_blob_shas_come_from_the_tree_read_not_per_file_contents(self):
        """Issue #2191: one atomic tree read, never ~40 racing Contents calls.

        `blob_sha` issued a Contents request per producer file, and `gh_json`
        grants transport retries only to the owner-comment read, so each of
        those got a single attempt. One spurious 500/504/404 anywhere in the
        sequence failed the whole promotion, naming a DIFFERENT genuinely
        present file each run (runs 33920952504, 33921168245, 33921406952 at
        f462a411). The recursive tree of the same ref already carries every
        blob SHA, so membership and content now come from ONE consistent
        snapshot. This test refuses to let a regression reintroduce the
        per-file read: the fake raises on any `/contents/` endpoint.
        """
        ref, main = "1" * 40, "3" * 40
        seen = []
        blobs = {(path, r): "same-blob"
                 for path in PREVIEW_PRODUCER_PATHS for r in (ref, main)}

        def api(endpoint):
            seen.append(endpoint)
            if "/contents/" in endpoint:
                raise AssertionError("the producer pin must not read /contents/")
            ref_ = tree_ref(endpoint)
            return {"truncated": False,
                    "tree": [{"path": p, "type": "blob", "sha": blobs[(p, ref_)]}
                             for p in PREVIEW_PRODUCER_PATHS]}

        prove_preview_producer_matches_main(ref, exact_main(main), main, api)
        # Exactly two reads for two commits, no matter how long the producer
        # list grows. That count IS the fix.
        self.assertEqual(len(seen), 2)
        self.assertTrue(all("/git/trees/" in e for e in seen))

    def test_unrelated_coverage_manifest_change_does_not_refuse_promotion(self):
        """#2870 and #2866 regression: runs 35176603519 and 35178225764 (both
        previewed at 426cca7c) refused because #3110 edited
        config/db-data-admin-property-source-coverage.json after the preview ran.
        No preview-job step reads that manifest, so a difference in it alone must
        not refuse, while a real producer difference beside it still does."""
        ref, main = "1" * 40, "3" * 40
        manifest = "config/db-data-admin-property-source-coverage.json"
        self.assertNotIn(manifest, PREVIEW_PRODUCER_PATHS)
        self.assertIn(manifest, PREVIEW_RUNTIME_DATA_EXEMPTIONS)

        def api_for(forged):
            def api(endpoint):
                r = tree_ref(endpoint)
                paths = list(PREVIEW_PRODUCER_PATHS) + [manifest]
                return {"truncated": False, "tree": [
                    {"path": p, "type": "blob",
                     "sha": "forged-blob" if (r == ref and p in forged) else "same-blob"}
                    for p in paths
                ]}
            return api

        prove_preview_producer_matches_main(ref, exact_main(main), main, api_for({manifest}))
        with self.assertRaisesRegex(RiskGateError, "different supabase/config.toml than exact main"):
            prove_preview_producer_matches_main(
                ref, exact_main(main), main, api_for({manifest, "supabase/config.toml"}))

    def test_the_tree_sourced_producer_pin_still_refuses_both_dirty_cases(self):
        """A green run on clean input proves nothing; feed it known-dirty input.

        Case 1 -- a producer file genuinely missing from one commit's tree:
        a real difference in the machinery that ran, refused by name.
        Case 2 -- a producer file present on both sides whose blob SHA differs:
        the promoted evidence was produced by different code, refused by name.
        Case 3 -- a listed path that is not a blob: the listing contradicts
        itself and there is nothing to compare, so the gate fails closed rather
        than treating a directory as a producer file.
        """
        ref, main = "1" * 40, "3" * 40
        victim = "scripts/production-verification-sidecars/20260727154500.json"

        def tree_api(entries_for):
            def api(endpoint):
                r = tree_ref(endpoint)
                return {"truncated": False, "tree": entries_for(r)}
            return api

        # Case 1: missing on `ref`, present on main.
        missing = tree_api(lambda r: [
            {"path": p, "type": "blob", "sha": "same-blob"}
            for p in PREVIEW_PRODUCER_PATHS
            if not (r == ref and p == victim)
        ])
        with self.assertRaisesRegex(
            RiskGateError, f"{re.escape(victim)} absent where exact main has it present"
        ):
            prove_preview_producer_matches_main(ref, exact_main(main), main, missing)

        # Case 2: present on both, different bytes.
        differing = tree_api(lambda r: [
            {"path": p, "type": "blob",
             "sha": ("forged-blob" if (r == ref and p == victim) else "same-blob")}
            for p in PREVIEW_PRODUCER_PATHS
        ])
        with self.assertRaisesRegex(
            RiskGateError, f"a different {re.escape(victim)} than exact main"
        ):
            prove_preview_producer_matches_main(ref, exact_main(main), main, differing)

        # Case 3: listed, but not a file / carrying no SHA.
        for broken in ({"path": victim, "type": "tree", "sha": "same-blob"},
                       {"path": victim, "type": "blob"},
                       {"path": victim, "type": "blob", "sha": ""}):
            api = tree_api(lambda r, b=broken: [
                b if p == victim else {"path": p, "type": "blob", "sha": "same-blob"}
                for p in PREVIEW_PRODUCER_PATHS
            ])
            with self.subTest(entry=broken), self.assertRaisesRegex(
                RiskGateError, f"preview producer file {re.escape(victim)} is (unreadable|not a file) at"
            ):
                prove_preview_producer_matches_main(ref, exact_main(main), main, api)

    def test_a_later_unrelated_sidecar_on_main_keeps_the_preview_proof(self):
        """#2758: #2703 was refused twice because #2748 merged its own sidecar.

        The later sidecar belongs to another version whose migration touches
        different objects, so the preview proof stays valid. POSITIVE CONTROLS:
        the same drift refuses when that migration shares an object with the
        promotion, when the drifting sidecar is the promoted version's own, and
        when no promotion context is supplied.
        """
        from production_business_risk_gate import SIDECAR_PATH
        ref, main = "1" * 40, "3" * 40
        sidecars = [p for p in PREVIEW_PRODUCER_PATHS if SIDECAR_PATH.fullmatch(p)]
        later, promoted_sidecar = sidecars[-1], sidecars[0]
        later_v = SIDECAR_PATH.fullmatch(later).group(1)
        promoted_v = SIDECAR_PATH.fullmatch(promoted_sidecar).group(1)

        def absent_at_ref(victim):
            def api(endpoint):
                r = tree_ref(endpoint)
                return {"truncated": False, "tree": [
                    {"path": p, "type": "blob", "sha": "same-blob"}
                    for p in PREVIEW_PRODUCER_PATHS if not (r == ref and p == victim)
                ]}
            return api

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            migrations = root / "supabase/migrations"; migrations.mkdir(parents=True)
            (migrations / f"{promoted_v}_promoted.sql").write_text(
                "create table catalog.widget (id int);\n", encoding="utf-8")
            later_sql = migrations / f"{later_v}_later.sql"

            later_sql.write_text("create table orders.list (id int); -- catalog.widget\n", encoding="utf-8")
            prove_preview_producer_matches_main(
                ref, exact_main(main), main, absent_at_ref(later),
                promoted_versions=[promoted_v], repo_root=root)

            later_sql.write_text("alter table catalog.widget add column x int;\n", encoding="utf-8")
            with self.assertRaisesRegex(RiskGateError, "absent where exact main has it present"):
                prove_preview_producer_matches_main(
                    ref, exact_main(main), main, absent_at_ref(later),
                    promoted_versions=[promoted_v], repo_root=root)

            later_sql.write_text("create table orders.list (id int);\n", encoding="utf-8")
            # Owner-authorized 2026-10-14 ("i authorize loosening that rule"):
            # a promoted version's own sidecar is authored in the same PR, so a
            # pre-merge preview may lack it.
            prove_preview_producer_matches_main(
                ref, exact_main(main), main, absent_at_ref(promoted_sidecar),
                promoted_versions=[promoted_v], repo_root=root)
            with self.assertRaisesRegex(RiskGateError, "absent where exact main has it present"):
                prove_preview_producer_matches_main(ref, exact_main(main), main, absent_at_ref(later))

    def test_migration_objects_reads_quoted_identifiers(self):
        """#2758 review: a quoted name outside [a-z0-9_$] must still count as an overlap."""
        from production_business_risk_gate import migration_objects
        found = migration_objects('alter table "Sales-Data"."Order ""Line""" add x int; create table catalog.widget ();')
        self.assertIn('sales-data.order "line"', found)
        self.assertIn("catalog.widget", found)
        self.assertEqual(migration_objects('select 1 from pg_catalog."pg class";'), set())

    def test_the_tree_read_receives_transport_retries(self):
        """The tree read now carries the producer pin for a whole promotion.

        Issue #2191: a single transient 502 there would stop production for a
        reason unrelated to the evidence. Retries are granted only for
        transient transport markers, and the read still fails closed once the
        attempts are spent -- nothing verified is relaxed.
        """
        calls = []

        def runner(cmd, **kwargs):
            calls.append(cmd)
            if len(calls) < 3:
                return subprocess.CompletedProcess([], 1, "", "gh: HTTP 502")
            return subprocess.CompletedProcess([], 0, '{"truncated": false, "tree": []}', "")

        self.assertEqual(
            gh_json(f"repos/{REPOSITORY}/git/trees/{'1' * 40}?recursive=1",
                    runner=runner, sleep=lambda _s: None),
            {"truncated": False, "tree": []},
        )
        self.assertEqual(len(calls), 3)
        # Spent attempts still refuse; the gate does not fail open.
        with self.assertRaisesRegex(RiskGateError, "GitHub API request failed"):
            gh_json(f"repos/{REPOSITORY}/git/trees/{'1' * 40}?recursive=1",
                    runner=lambda cmd, **k: subprocess.CompletedProcess(
                        [], 1, "", "gh: HTTP 502"),
                    sleep=lambda _s: None)

    # ------------------------------------------------------------------
    # POST-MERGE REHEARSAL PROVENANCE AND INSTANCE BINDING (#1208)
    # ------------------------------------------------------------------
    def test_compare_url_argument_order_is_asserted(self):
        """PR #1194 review point 3.

        The old stub never inspected the compare URL, so swapping the arguments
        left every provenance test green while inverting the meaning of the
        check in production. This test reads the URL.
        """
        applied, main = "1" * 40, "3" * 40
        seen = []
        prove_applied_commit_is_main_line(
            applied, main,
            self.preview_api({}, [], {}, [], compare={"status": "ahead", "behind_by": 0}, seen=seen),
        )
        self.assertEqual(seen, [f"repos/{REPOSITORY}/compare/{applied}...{main}"])

    def test_descendant_of_main_is_refused(self):
        """Inverting the compare arguments would make this pass. It must not.

        A commit that is a DESCENDANT of main is unmerged code. Compared in the
        correct order it reports `behind`, never `ahead`.
        """
        with self.assertRaisesRegex(RiskGateError, "not contained in the history of exact main"):
            prove_applied_commit_is_main_line(
                "1" * 40, "3" * 40,
                self.preview_api({}, [], {}, [], compare={"status": "behind", "behind_by": 0}),
            )

    def test_main_line_ancestry_accepts_ahead_and_identical_only_at_behind_zero(self):
        for status in ("ahead", "identical"):
            with self.subTest(status=status):
                prove_applied_commit_is_main_line(
                    "1" * 40, "3" * 40,
                    self.preview_api({}, [], {}, [], compare={"status": status, "behind_by": 0}),
                )
        for compare in (
            {"status": "ahead", "behind_by": 2},
            {"status": "diverged", "behind_by": 0},
            {"status": "ahead"},
            None,
            "not-an-object",
        ):
            with self.subTest(compare=compare), self.assertRaisesRegex(RiskGateError, "unreadable|not contained"):
                prove_applied_commit_is_main_line(
                    "1" * 40, "3" * 40, lambda _e, c=compare: c,
                )

    def test_unreadable_ancestry_fails_closed(self):
        def api(_endpoint):
            raise RuntimeError("GitHub 503")

        with self.assertRaisesRegex(RiskGateError, "ancestry is unreadable"):
            prove_applied_commit_is_main_line("1" * 40, "3" * 40, api)

    def test_applied_commit_comes_from_the_artifact_name_not_the_run_head(self):
        """PR #1194 review point 1.

        A post-merge rehearsal dispatched with `--ref main` has a run head that
        is the workflow-file ref. The commit it actually checked out and applied
        from is the one in the artifact name.
        """
        applied = "7" * 40
        artifact, commit = preview_applied_commit(
            {"artifacts": [self.apply_artifact(applied)]}, 7
        )
        self.assertEqual(commit, applied)
        self.assertEqual(artifact["id"], 9)

    def test_missing_or_ambiguous_apply_artifact_fails_closed(self):
        for label, payload in (
            ("none", {"artifacts": []}),
            ("dry-run only", {"artifacts": [{"name": "preview-migration-dry-run-" + "7" * 40}]}),
            ("two", {"artifacts": [self.apply_artifact("7" * 40), self.apply_artifact("8" * 40, artifact_id=10)]}),
            ("unreadable", {"artifacts": "nope"}),
        ):
            with self.subTest(label), self.assertRaisesRegex(RiskGateError, "unreadable|exactly one preview-migration-apply"):
                preview_applied_commit(payload, 7)

    def test_historical_rebind_artifact_requires_the_explicit_narrow_selector(self):
        artifact = self.historical_rebind_artifact("7" * 40)
        with self.assertRaisesRegex(RiskGateError, "exactly one preview-migration-apply"):
            preview_applied_commit({"artifacts": [artifact]}, 7)
        selected, commit = preview_applied_commit(
            {"artifacts": [artifact]}, 7, allow_historical_rebind=True,
        )
        self.assertEqual(selected["id"], 9)
        self.assertEqual(commit, "7" * 40)

    def preview_evidence_zip(self, path, version, manifest_digest, instance):
        ledger_before = json.dumps([{"remote": "20260801000000"}])
        ledger_after = json.dumps([{"remote": "20260801000000"}, {"remote": version}])
        payload = {
            "preview-ledger-before.txt": ledger_before,
            "preview-ledger-after.txt": ledger_after,
            "preview-dry-run.txt": f"Applying migration {version}_exact.sql...",
            "preview-apply.txt": f"Applying migration {version}_exact.sql...",
            "migration-content-manifest.json": json.dumps({version: manifest_digest}),
        }
        if instance is not None:
            payload["preview-instance.json"] = json.dumps(instance)
        with zipfile.ZipFile(path, "w") as archive:
            for name, text in payload.items():
                archive.writestr(name, text)
        return "sha256:" + hashlib.sha256(Path(path).read_bytes()).hexdigest()

    def run_full_prove_preview(
        self, *, instance, applied=None, main=None, preview_ref=PREVIEW_PROJECT_REF,
        run_head=None, source_pr=1, merge_commit_sha="b" * 40,
        historical_rebind_artifact=False,
    ):
        """End to end through download, so the instance binding is really read."""
        applied = applied or "1" * 40
        main = main or "3" * 40
        # The real post-merge dispatch is `--ref main`, so the workflow that
        # EXECUTES is main's own. Tests that forge it override this.
        run_head = run_head or main
        temp, root, version, digest, _ = self.plain_preview_fixture()
        with temp:
            zip_dir = tempfile.TemporaryDirectory()
            with zip_dir:
                zip_path = Path(zip_dir.name, "evidence.zip")
                artifact_digest = self.preview_evidence_zip(zip_path, version, digest, instance)
                blobs = {}
                for path in PREVIEW_PRODUCER_PATHS:
                    blobs[(path, main)] = "honest-" + path
                    blobs[(path, applied)] = "honest-" + path
                    blobs.setdefault((path, run_head), "honest-" + path)
                run = {
                    "status": "completed", "conclusion": "success",
                    "event": "workflow_dispatch", "head_sha": run_head,
                    "path": ".github/workflows/shared-supabase-migrations.yml",
                }
                api = self.preview_api(
                    run, [{"sha": "a" * 40}], blobs,
                    [(self.historical_rebind_artifact if historical_rebind_artifact else self.apply_artifact)(applied, digest=artifact_digest)],
                    compare={"status": "ahead", "behind_by": 0},
                )
                prove_preview(
                    run_id=7, digest=artifact_digest, pr_head="a" * 40, main_sha=main,
                    source_pr=source_pr, allowlist=[version], preview_project_ref=preview_ref,
                    merge_commit_sha=merge_commit_sha, api=api, repo_root=root,
                    downloader=lambda _id, dest: Path(dest).write_bytes(zip_path.read_bytes()),
                )

    def honest_instance(self, applied="1" * 40, project_ref=PREVIEW_PROJECT_REF):
        return {
            "schema": "shared-db-preview-instance-binding/v1",
            "rehearsalMode": "merged-main-rehearsal",
            "appliedCommit": applied,
            "previewProjectRef": project_ref,
            "runId": 7,
            "allowlist": ["20260814000000"],
            "sourcePr": 1,
            "mergeCommitSha": "b" * 40,
        }

    def test_post_merge_main_line_rehearsal_is_accepted_end_to_end(self):
        """The whole point of #1208: a merged, main-line rehearsal promotes."""
        self.run_full_prove_preview(instance=self.honest_instance())

    def test_ordinary_dry_run_artifact_remains_insufficient(self):
        with self.assertRaisesRegex(RiskGateError, "ordinary preview dry-run artifact is insufficient"):
            self.run_full_prove_preview(
                instance=self.honest_instance(), historical_rebind_artifact=True,
            )

    def test_forged_dispatch_ref_cannot_fabricate_a_main_line_rehearsal(self):
        """#1213 review, finding 1. The forge the artifact-name pin alone allowed.

        An attacker pushes branch `evil` whose workflow checks out current main
        (so `git rev-parse HEAD` IS main), skips the apply, hand-writes matching
        ledgers, apply log, content manifest and preview-instance.json, and
        uploads them as `preview-migration-apply-<main-sha>`. They then dispatch
        the workflow with `--ref evil`.

        Everything INSIDE the artifact is consistent, and the applied commit
        equals main, so a pin aimed only at the artifact name compares nothing
        and lets it through. Production would then apply for real versions that
        never touched preview.

        Only `run["head_sha"]` -- the ref GitHub read the workflow FILE from,
        which no part of the artifact can restate -- exposes it.
        """
        main, evil = "3" * 40, "e" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": evil, "path": ".github/workflows/shared-supabase-migrations.yml",
        }
        blobs = {}
        for path in PREVIEW_PRODUCER_PATHS:
            blobs[(path, main)] = "honest-" + path
            blobs[(path, evil)] = "honest-" + path
        # The one file the forger had to change: the workflow that runs.
        blobs[(PREVIEW_WORKFLOW, evil)] = "doctored-workflow"
        digest = "sha256:" + "c" * 64
        with self.assertRaisesRegex(RiskGateError, "different .* than exact main"):
            prove_preview(
                **self.prove_preview_args(
                    pr_head="a" * 40, main_sha=main,
                    api=self.preview_api(
                        run, [{"sha": "a" * 40}], blobs,
                        # Named after main, and the digest MATCHES, so nothing
                        # later in the gate would have stopped it either.
                        [self.apply_artifact(main, digest=digest)],
                        compare={"status": "identical", "behind_by": 0},
                    ),
                ),
                downloader=lambda *_: self.fail("forged dispatch ref must not reach download"),
            )

    def test_run_without_a_readable_head_sha_fails_closed(self):
        main = "3" * 40
        for head in (None, "", "not-a-sha", 123):
            run = {
                "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
                "head_sha": head, "path": ".github/workflows/shared-supabase-migrations.yml",
            }
            with self.subTest(head=head), self.assertRaisesRegex(
                RiskGateError, "commit whose workflow executed"
            ):
                prove_preview(
                    **self.prove_preview_args(
                        pr_head="a" * 40, main_sha=main,
                        api=self.preview_api(
                            run, [{"sha": "a" * 40}], {}, [self.apply_artifact(main)],
                            compare={"status": "identical", "behind_by": 0},
                        ),
                    ),
                    downloader=lambda *_: self.fail("must not download"),
                )

    def test_rehearsal_of_another_merged_pull_request_is_refused(self):
        """#1213 review, finding 2. `sourcePr` was written but never read."""
        instance = self.honest_instance()
        instance["sourcePr"] = 999
        with self.assertRaisesRegex(ValueError, "not the pull request being promoted"):
            self.run_full_prove_preview(instance=instance, source_pr=1)

    def test_rehearsal_naming_another_merge_commit_is_refused(self):
        instance = self.honest_instance()
        instance["mergeCommitSha"] = "f" * 40
        with self.assertRaisesRegex(ValueError, "not the merge commit"):
            self.run_full_prove_preview(instance=instance, merge_commit_sha="b" * 40)

    def test_merged_main_rehearsal_missing_its_pull_request_fields_is_refused(self):
        for field in ("sourcePr", "mergeCommitSha"):
            instance = self.honest_instance()
            del instance[field]
            with self.subTest(field=field), self.assertRaisesRegex(
                ValueError, "not the pull request being promoted|not the merge commit"
            ):
                self.run_full_prove_preview(instance=instance)

    def test_preview_evidence_without_an_instance_binding_is_refused(self):
        """PR #1194 review point 4. Deleting the binding must break this."""
        with self.assertRaisesRegex(ValueError, "carries no instance binding"):
            self.run_full_prove_preview(instance=None)

    def test_rebuilt_preview_cannot_inherit_the_deleted_previews_proof(self):
        """A rehearsal against rjyboqwcdzcocqgmsyel is not proof about mvpkijzfmfcxhnzqogzs."""
        with self.assertRaisesRegex(ValueError, "never inherits the proof"):
            self.run_full_prove_preview(
                instance=self.honest_instance(project_ref=DEAD_PREVIEW_PROJECT_REF)
            )

    def test_instance_binding_must_name_the_commit_in_the_artifact_name(self):
        with self.assertRaisesRegex(ValueError, "names applied commit"):
            self.run_full_prove_preview(instance=self.honest_instance(applied="c" * 40))

    def test_expected_preview_ref_is_never_defaulted_and_never_production(self):
        with self.assertRaisesRegex(ValueError, "never treated as a default"):
            self.run_full_prove_preview(instance=self.honest_instance(), preview_ref="")
        with self.assertRaisesRegex(ValueError, "is the PRODUCTION project ref"):
            self.run_full_prove_preview(
                instance=self.honest_instance(project_ref=PRODUCTION_PROJECT_REF),
                preview_ref=PRODUCTION_PROJECT_REF,
            )

    def test_instance_binding_writer_is_a_pinned_preview_producer(self):
        self.assertIn("scripts/preview_instance_binding.py", PREVIEW_PRODUCER_PATHS)

    def test_every_verification_sidecar_is_an_individually_pinned_producer(self):
        repo_root = Path(__file__).resolve().parents[1]
        actual = {
            path.relative_to(repo_root).as_posix()
            for path in (repo_root / "scripts/production-verification-sidecars").glob("*.json")
        }
        pinned = {path for path in PREVIEW_PRODUCER_PATHS if path.startswith("scripts/production-verification-sidecars/")}
        self.assertEqual(actual, pinned)

    PREVIEW_JOB_EXCLUSIONS = (
        # These run ONLY in the production-apply jobs, which check out exact main
        # and prove HEAD == origin/main before executing. They are not part of
        # the preview evidence-producing surface.
        "scripts/production_business_risk_gate.py",
        "scripts/production_apply_review_evidence.py",
        "scripts/production_catalog_verification.py",
        # Runtime data directory named by the verifier, not executable code.
        # Every reviewed JSON file beneath it is pinned individually because
        # GitHub's Contents API does not expose a directory as a blob.
        "scripts/production-verification-sidecars",
        # Validate-only job, which produces no evidence.
        # Validate-only job. It produces no evidence, runs on a separate runner,
        # and a forged artifact under the preview name would collide with the
        # preview job's upload and fail the run. Confirmed by independent review.
        "scripts/check-sql.sh",
        "scripts/check-sql.test.mjs",
        # Invoked only by check-sql.sh, so validate-only for the same reason.
        "scripts/historical-migration-restorations.mjs",
    )

    def preview_job_text(self):
        """Just the preview job, so validate-only steps cannot mask a real gap."""
        workflow = (Path(__file__).resolve().parents[1] / PREVIEW_WORKFLOW).read_text(encoding="utf-8")
        start = workflow.index("\n  preview:")
        rest = workflow[start + 1:]
        nxt = re.search(r"\n  [a-zA-Z][\w-]*:\n", rest)
        return rest[: nxt.start()] if nxt else rest

    @staticmethod
    def scripts_invoked_on(line, roots):
        """Repo paths invoked on ONE line by node/python/bash.

        Line-at-a-time on purpose: it keeps the pattern free of newline handling
        and still catches `node --test x`, `python -m y`, quoted paths, and
        `$GITHUB_WORKSPACE/`-prefixed paths, which are the shapes that previously
        slipped past a stricter pattern.
        """
        interpreted = re.search(r"\b(?:node|python|python3|bash|sh|source)\b", line)
        # child_process spawns name the script as a plain string argument, with
        # the interpreter supplied as process.execPath rather than by name.
        spawned = re.search(r"\b(?:execFileSync|execSync|spawnSync|spawn|execFile)\b", line)
        if not interpreted and not spawned:
            return []
        paths = [m.rstrip(".") for m in re.findall(rf"({roots}/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*)", line)]
        for value in paths:
            if any(part in (".", "..") for part in value.split("/")):
                raise ValueError("executed source path traversal refused")
        return list(dict.fromkeys(paths))

    @staticmethod
    def local_imports(root, body):
        """Sibling modules a body pulls in, for BOTH languages.

        JS was covered from the start. Python was not, and the preview job's
        heredocs already use `from production_migration_guard import ...`. That
        was covered only by coincidence -- the same module happens to be invoked
        by name elsewhere -- so a future helper imported but never invoked would
        have executed unpinned with this test green. That is precisely the defect
        class that reopened the forgery path twice.
        """
        found = [f"scripts/{name}" for name in re.findall(r"from\s+['\"]\./([A-Za-z0-9_.-]+)['\"]", body)]
        for name in re.findall(r"^\s*(?:from|import)\s+([A-Za-z_][A-Za-z0-9_]*)", body, re.M):
            if (root / "scripts" / f"{name}.py").is_file():
                found.append(f"scripts/{name}.py")
        return found

    def executed_closure(self):
        """Every repo script the preview job can execute, including imports.

        Enumerating this by hand is what failed twice: the forgery path was
        reopened at hop two and again at hop three, because a pinned entry point
        statically imports another module whose body runs first. So the closure is
        WALKED, not listed. Invocation shapes are matched loosely on purpose --
        `node --test x`, `python -m y`, and quoted/`$GITHUB_WORKSPACE`-prefixed
        paths must all be seen.
        """
        root = Path(__file__).resolve().parents[1]
        text = self.preview_job_text()
        found = set()
        for line in text.splitlines():
            found.update(self.scripts_invoked_on(line, r"(?:scripts|config)"))
        seen, queue = set(), list(found)
        while queue:
            rel = queue.pop()
            if rel in seen:
                continue
            seen.add(rel)
            path = root / rel
            if not path.is_file():
                if rel not in self.PREVIEW_JOB_EXCLUSIONS:
                    raise ValueError(f"executed source file missing: {rel}")
                continue
            body = path.read_text(encoding="utf-8", errors="ignore")
            queue.extend(self.local_imports(root, body))
            for line in body.splitlines():
                queue.extend(self.scripts_invoked_on(line, "scripts"))
        # Heredocs in the workflow import sibling modules directly rather than
        # invoking them, so the job text is walked for imports too.
        queue.extend(self.local_imports(root, text))
        while queue:
            rel = queue.pop()
            if rel not in seen:
                seen.add(rel)
        return seen

    def test_nested_executed_source_paths_are_complete_deduplicated_and_traversal_refuses(self):
        self.assertEqual(self.scripts_invoked_on('node "$SOURCE/scripts/lib/agent-evidence-paths.mjs" scripts/lib/agent-evidence-paths.mjs', "scripts"), ["scripts/lib/agent-evidence-paths.mjs"])
        with self.assertRaisesRegex(ValueError, "traversal"):
            self.scripts_invoked_on('node scripts/lib/../../foreign.mjs', "scripts")
        with mock.patch.object(self, "preview_job_text", return_value="node scripts/lib/definitely_missing.mjs"):
            with self.assertRaisesRegex(ValueError, "source file missing"):
                self.executed_closure()

    def test_preview_producer_paths_cover_the_whole_executed_closure(self):
        """The list must not be able to fall silently behind reality.

        Independent review reopened the forgery path twice here: once because a
        script that runs before evidence production was unpinned, and once because
        a PINNED script imported an unpinned one. Anything executing at the
        dispatched ref can rewrite the workspace copies of the pinned files, and
        the gate compares COMMITTED blobs, so it cannot see that. One unpinned
        executed file breaks custody for every pinned one.

        So this walks the closure instead of trusting a hand-written list.
        """
        closure = self.executed_closure()
        self.assertIn("scripts/manage-migration-coordination.mjs", closure,
                      "closure walk missed a known preview-job script; the parser has rotted")
        self.assertIn("scripts/check-pr-object-collisions.mjs", closure,
                      "closure walk did not follow imports; that is the hop-three defect")
        # The exclusion list is a hand-written bypass of the walk, so its premise
        # must itself be checked. Every exclusion claims "this does not run in the
        # preview job". If one ever does, the walk would stay green while the
        # script stayed unpinned -- reopening the exact forgery path this test
        # exists to close. Assert the premise instead of trusting the comment.
        job_text = self.preview_job_text()
        for excluded in self.PREVIEW_JOB_EXCLUSIONS:
            for line in job_text.splitlines():
                self.assertNotIn(
                    excluded, self.scripts_invoked_on(line, "scripts"),
                    f"{excluded} is excluded as not-preview-job, but the preview job "
                    f"now invokes it; pin it in PREVIEW_PRODUCER_PATHS instead",
                )
        unpinned = sorted(closure - set(PREVIEW_PRODUCER_PATHS) - set(self.PREVIEW_JOB_EXCLUSIONS))
        self.assertEqual(
            unpinned, [],
            f"these execute in the preview job (directly or via import) but are not "
            f"pinned in PREVIEW_PRODUCER_PATHS: {unpinned}",
        )

    # ---- runtime-READ data files (the class the closure walk cannot see) ----
    #
    # The closure walk follows what the preview job EXECUTES. A file that is only
    # READ at runtime -- by the Supabase CLI, by `jq`, by `psql` -- never appears
    # in it. `supabase/config.toml` was exactly that file: the CLI reads it on
    # every `link`, `migration list` and `db push` the preview job runs, and it
    # was pinned by neither commit and covered by no test. The two tests below
    # close that class, from both directions.

    @staticmethod
    def uncommented(text):
        """Lines with whole-line `#` / `//` comments dropped.

        Deliberately conservative: only lines whose FIRST non-blank character
        starts a comment are removed. A path named inside a comment is prose, not
        a read; a path named in code is a read until someone proves otherwise.
        """
        out = []
        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("#") or stripped.startswith("//"):
                continue
            out.append(line)
        return "\n".join(out)

    def test_preview_producer_paths_cover_runtime_read_data_files(self):
        """Every data file under the preview job's data surface is pinned or explained.

        Driven by the FILESYSTEM, not by a hand-written list, so a data file added
        later cannot slip in silently: it fails this test until someone either
        pins it in PREVIEW_PRODUCER_PATHS or writes down, here, why it cannot
        shape preview evidence. That written reason is the artifact a reader who
        does not trust the author can check.
        """
        repo_root = Path(__file__).resolve().parents[1]
        pinned = set(PREVIEW_PRODUCER_PATHS)

        # The specific file this test exists for. Named explicitly so a future
        # edit that drops it from the tuple fails here with the reason attached,
        # not with a generic diff.
        self.assertIn(
            "supabase/config.toml", pinned,
            "the Supabase CLI reads supabase/config.toml on every preview link, "
            "migration list and db push; unpinned, a pre-merge claim-lane rehearsal "
            "could alter CLI behaviour between rehearsal and promotion",
        )

        # An exemption must describe something that exists, and must not also be
        # pinned -- a path that is both is a contradiction a reader cannot resolve.
        for key, reason in PREVIEW_RUNTIME_DATA_EXEMPTIONS.items():
            exempt_path = repo_root / key
            if not exempt_path.exists():
                # Tool-owned runtime directories are intentionally absent in a
                # clean checkout. Their exemption stays checkable only while the
                # repository still ignores a representative child path.
                ignored = subprocess.run(
                    ["git", "check-ignore", "-q", f"{key}/project-ref"],
                    cwd=repo_root,
                    check=False,
                ).returncode == 0
                self.assertTrue(
                    ignored,
                    f"stale runtime-read exemption: {key} neither exists nor has "
                    "a repository ignore rule. Delete the entry rather than "
                    "leaving a reason nobody can check.",
                )
            self.assertNotIn(
                key, pinned,
                f"{key} is both pinned and exempted; one of the two is wrong",
            )
            # A one-word "n/a" is not a reason. The bar is a sentence a reviewer
            # can disagree with.
            self.assertGreaterEqual(
                len(reason), 120,
                f"runtime-read exemption for {key} is too thin to check: {reason!r}",
            )

        unexplained = []
        for directory in PREVIEW_RUNTIME_DATA_DIRS:
            base = repo_root / directory
            self.assertTrue(base.is_dir(), f"declared data surface missing: {directory}")
            for path in sorted(base.rglob("*")):
                if not path.is_file():
                    continue
                rel = path.relative_to(repo_root).as_posix()
                if rel in pinned or rel in PREVIEW_RUNTIME_DATA_EXEMPTIONS:
                    continue
                # A directory-level exemption covers everything beneath it.
                if any(
                    rel.startswith(f"{key}/") for key in PREVIEW_RUNTIME_DATA_EXEMPTIONS
                ):
                    continue
                unexplained.append(rel)
        self.assertEqual(
            unexplained, [],
            "these files live on the preview job's data surface but are neither "
            "pinned in PREVIEW_PRODUCER_PATHS nor given a written reason in "
            f"PREVIEW_RUNTIME_DATA_EXEMPTIONS: {unexplained}. If a tool in the "
            "preview job can read it, pin it. If it cannot, say why, in words a "
            "reader can check.",
        )

    def test_supabase_cli_machine_state_is_explicitly_exempted(self):
        reason = PREVIEW_RUNTIME_DATA_EXEMPTIONS.get("supabase/.temp", "")
        self.assertIn("machine-specific", reason)
        self.assertGreaterEqual(len(reason), 120)

    @staticmethod
    def repository_paths_named_in(text, repo_root):
        """Repository files a body names, in every spelling the workflow uses.

        THREE SPELLINGS, not one. The first version of this scanner matched only
        a bare relative path, so `$GITHUB_WORKSPACE/types/database.types.ts`,
        `./config/x.json` and a slash-less root file all slipped past it -- and a
        mutation proving the scanner "bites" only bites in the one spelling it
        happens to use. The runner-temp prefixes must still NOT match: a copy
        under `$RUNNER_TEMP` is not the checkout.
        """
        found = set()
        # 1. explicit workspace-rooted reads, which is how the heredocs spell it.
        for match in re.findall(
            r"\$(?:GITHUB_WORKSPACE|\{GITHUB_WORKSPACE\})/([A-Za-z0-9_.\-/]+)", text
        ):
            found.add(match.rstrip("."))
        # 2. `./`-prefixed and bare relative paths.
        for match in re.findall(r"(?<![\w./$-])\.?/?((?:[A-Za-z0-9_.-]+/)+[A-Za-z0-9_.-]+)", text):
            found.add(match.rstrip("."))
        # 3. slash-less repository-ROOT files (`AGENTS.md`, a stray `seed.sql`).
        for match in re.findall(r"(?<![\w./$-])([A-Za-z0-9_-]+\.[A-Za-z0-9]+)(?![\w/])", text):
            found.add(match.rstrip("."))
        return {rel for rel in found if (repo_root / rel).is_file()}

    @staticmethod
    def repository_dirs_named_in(text, repo_root):
        """Top-level repository DIRECTORIES a body names as a whole literal.

        THE GAP THIS CLOSES (#1213 review, round 5, finding 3). The path scanner
        above keeps whole-literal paths only, which is right for a read spelled
        `open("config/foo.json")` and useless against a read the producer BUILDS:
        `Path("policy") / "routing.json"` and `os.path.join("policy",
        "routing.json")` emit `"policy"` and `"routing.json"` as two separate
        literals. Neither trips the path scanner -- `"policy"` has no extension,
        and `"routing.json"` only matches if that name exists at the repository
        root -- so a whole data directory one step outside the declared surface
        was invisible to a test that claimed to cover it.

        A producer that names a top-level directory of this repository at all is
        therefore reported. That is deliberately blunter than "names it AND then
        reads a child": the child half is exactly the half a constructed path can
        hide, so requiring it would put the hole back.
        """
        # EXACT CASE. `(repo_root / name).is_dir()` is case-INSENSITIVE on
        # Windows and macOS, so the bare word `Supabase` in a shell message
        # resolved to the `supabase` directory and reported a read nobody made.
        # The real directory names are listed once and matched exactly instead.
        real = {entry.name for entry in repo_root.iterdir() if entry.is_dir()}
        found = set()
        for match in re.findall(r"(?<![\w./$-])([A-Za-z0-9_-]+)(?![\w/.])", text):
            if match in real:
                found.add(match)
        return found

    @staticmethod
    def scannable_text(path, body):
        """Reduce a body to the parts where a repository READ can actually appear.

        Blunt comment-stripping is not enough, because these scripts explain
        themselves at length: `AGENTS.md`, `HANDOFF.md` and `docs/*.md` appear in
        docstrings AND inside prose sentences in error messages. Deleting every
        string literal instead would delete the real reads too, since a path a
        script opens IS a string literal.

        So a Python body is tokenised and reduced to string literals whose WHOLE
        content is a path -- `"config/atomic-migration-allowlist.json"` survives,
        `"see docs/foo.md section 3"` does not, and a docstring never survives.
        That is the shape a read has and the shape a citation does not.

        A JavaScript body is treated the same way, for the same reason: a read
        there is `path.join(root, 'AGENTS.md')` -- a whole-literal path -- while a
        citation is a sentence that happens to contain one.
        """
        if path.suffix in {".mjs", ".js"}:
            literals = re.findall(r"'([^'\n]*)'|\"([^\"\n]*)\"|`([^`\n]*)`", body)
            return "\n".join(
                value.strip()
                for group in literals for value in group
                if value and re.fullmatch(r"[A-Za-z0-9_.\-/]+", value.strip())
            )
        if path.suffix != ".py":
            text = re.sub(r"/\*.*?\*/", " ", body, flags=re.S)
            return ProductionBusinessRiskGateTests.uncommented(text)
        import ast
        literals = []
        try:
            tree = ast.parse(body)
        except SyntaxError:  # pragma: no cover - a syntax error fails elsewhere
            return ""
        docstrings = set()
        for node in ast.walk(tree):
            if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
                first = (node.body or [None])[0]
                if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) \
                        and isinstance(first.value.value, str):
                    docstrings.add(id(first.value))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) \
                    and id(node) not in docstrings:
                value = node.value.strip()
                if re.fullmatch(r"[A-Za-z0-9_.\-/]+", value):
                    literals.append(value)
        return "\n".join(literals)

    def test_preview_runtime_data_dirs_are_the_only_data_surface(self):
        """PREVIEW_RUNTIME_DATA_DIRS must be exhaustive, not merely declared.

        The two walks below it are each bounded by that tuple: the inward walk
        only descends `supabase/` and `config/`, and the outward walk only sees
        what the JOB TEXT spells out. So a data file at `policy/routing.json`, at
        `types/`, or at the repository root, read at runtime by a PINNED producer
        through a path the producer constructs, escapes both -- one directory
        over from where `supabase/config.toml` was found.

        This closes that gap from the third direction: it reads the executed
        closure's own source, plus the job text, and fails on a reference to any
        repository file outside the declared data surface (the closure's own
        scripts and workflows excepted -- those are pinned by blob, not by
        directory).
        """
        repo_root = Path(__file__).resolve().parents[1]
        closure = self.executed_closure()
        bodies = [self.uncommented(self.preview_job_text())]
        for rel in sorted(closure):
            path = repo_root / rel
            if path.is_file():
                bodies.append(self.scannable_text(path, path.read_text(encoding="utf-8", errors="ignore")))
        # Code directories, not DATA directories: files here are pinned
        # individually in PREVIEW_PRODUCER_PATHS and walked by the closure test,
        # so they are not part of the data-surface question.
        code_dirs = {"scripts", ".github"}
        declared = set(PREVIEW_RUNTIME_DATA_DIRS) | code_dirs
        undeclared = set()
        for body in bodies:
            for rel in self.repository_paths_named_in(body, repo_root):
                top = rel.split("/")[0]
                if "/" not in rel:
                    undeclared.add(rel)          # a repository-ROOT data file
                elif top not in declared:
                    undeclared.add(rel)
            # CONSTRUCTED READS. A producer that assembles its own path never
            # emits the whole path as one literal, so the directory half is the
            # only half a scanner can see. See repository_dirs_named_in.
            for directory in self.repository_dirs_named_in(body, repo_root):
                if directory not in declared \
                        and directory not in PREVIEW_RUNTIME_DATA_EXEMPTIONS:
                    undeclared.add(directory)
        # The scan must be matching something, or this test passes vacuously.
        self.assertTrue(
            any(
                rel.startswith("supabase/") or rel.startswith("config/")
                for body in bodies
                for rel in self.repository_paths_named_in(body, repo_root)
            ),
            "the data-surface scan matched no declared-surface file; the pattern has rotted",
        )
        self.assertEqual(
            sorted(undeclared - set(PREVIEW_PRODUCER_PATHS)), [],
            "the preview job or a script it executes names these repository files, which "
            f"lie OUTSIDE PREVIEW_RUNTIME_DATA_DIRS {PREVIEW_RUNTIME_DATA_DIRS}: "
            f"{sorted(undeclared - set(PREVIEW_PRODUCER_PATHS))}. Either the tuple is no "
            "longer exhaustive -- widen it and re-run the walks -- or the file must be "
            "pinned in PREVIEW_PRODUCER_PATHS.",
        )

    # ------------------------------------------------------------------
    # EXEMPTION VERIFICATION REGISTRY (#1213 round 9, finding 2).
    #
    # A written reason is a CLAIM. Until something asserts it, it is a claim the
    # code is free to contradict silently. Three of the five exemptions were
    # verified by test_preview_job_reads_no_repository_file_outside_the_pinned_
    # surface, which finds them by searching their reason text for the exact
    # phrase "Never read by the preview job". The other two -- `docs` and
    # `supabase/migrations` -- are worded differently and were therefore verified
    # by NOTHING, and no test noticed, because a phrase FILTER reports nothing
    # about what it skipped.
    #
    # The two registries below close that class, not just the `docs` instance:
    # every exemption key must appear in exactly one of them, each named test
    # must exist, and each named test must name its key literally. A new
    # exemption cannot opt out of verification by being phrased unusually -- it
    # fails test_every_runtime_data_exemption_is_verified_somewhere until someone
    # either words it with the phrase or writes it a test.
    PHRASE_VERIFIED_EXEMPTIONS = frozenset({
        "config/pgss-capacity-restart.json",
        "config/designflow-consumer-release-notify.yml",
        "config/designflow-db-releases.json",
        "config/blocker-ledger",
        # #4054: read only by the administrative completed-claim recovery command.
        "config/completed-claim-recovery",
        "supabase/tests",
        "supabase/ci-bootstrap",
        "config/production-risk-policy-activation.json",
        # #2870 / run 35176603519: read only by the validate job's coverage check.
        "config/db-data-admin-property-source-coverage.json",
        # #3443: read only by production_owner_decision_evidence.py on exact main.
        "config/production-owner-identity.json",
        # Issue #1366 Step 4. All three are static text: two document a field
        # contract that hand-rolled code in scripts/agent-work-contract.mjs
        # actually enforces, and the third is a pull-request-workflow flag whose
        # worst outcome is failing or passing a check a human sees. Each reason
        # opens with the exact phrase this registry verifies.
        "config/agent-work-contract.schema.json",
        "config/agent-completion-report.schema.json",
        "config/agent-work-contract-activation.json",
    })
    NAMED_TEST_VERIFIED_EXEMPTIONS = {
        "docs": "test_the_docs_exemption_is_verified_against_every_producer_that_names_it",
        "supabase/migrations": "test_the_payload_exemption_is_byte_bound_on_every_lane",
        "supabase/.temp": "test_supabase_cli_machine_state_is_explicitly_exempted",
    }

    def test_every_runtime_data_exemption_is_verified_somewhere(self):
        """No exemption may escape verification by being worded unusually."""
        keys = set(PREVIEW_RUNTIME_DATA_EXEMPTIONS)
        covered = self.PHRASE_VERIFIED_EXEMPTIONS | set(self.NAMED_TEST_VERIFIED_EXEMPTIONS)
        self.assertEqual(
            sorted(keys - covered), [],
            "these runtime-read exemptions carry a written reason that NOTHING "
            f"asserts: {sorted(keys - covered)}. Either word the reason 'Never "
            "read by the preview job', which "
            "test_preview_job_reads_no_repository_file_outside_the_pinned_surface "
            "enforces, or write a test that checks the reason you did give and "
            "register it in NAMED_TEST_VERIFIED_EXEMPTIONS.",
        )
        self.assertEqual(
            sorted(covered - keys), [],
            f"stale exemption-verification registration: {sorted(covered - keys)} is "
            "no longer an exemption. Delete the entry rather than leaving a test "
            "registered against nothing.",
        )
        self.assertEqual(
            sorted(self.PHRASE_VERIFIED_EXEMPTIONS & set(self.NAMED_TEST_VERIFIED_EXEMPTIONS)),
            [],
            "an exemption is registered in both registries; one of the two is wrong",
        )
        for key, test_name in self.NAMED_TEST_VERIFIED_EXEMPTIONS.items():
            method = getattr(type(self), test_name, None)
            self.assertTrue(
                callable(method),
                f"{key} is registered as verified by {test_name}, which does not exist",
            )
            # A REGISTRATION POINTING AT AN UNRELATED TEST IS A RUBBER STAMP.
            # The named test must at least name the key it claims to verify.
            self.assertIn(
                key, inspect.getsource(method),
                f"{test_name} is registered as the verifier for {key} but never "
                f"names it; the registration asserts nothing",
            )

    # EVERY PLACE A PRODUCER NAMES `docs`, CLASSIFIED (#1213 round 9, finding 2).
    #
    # The docs exemption claims docs is NAMED by a producer but never OPENED by
    # one. An inventory is what makes that checkable: a NE\w naming site fails
    # this test until someone classifies it deliberately, whatever shape it takes
    # -- including the shapes a line-by-line read detector cannot see, such as
    # `const d = "docs"` on one line and `readFileSync(path\.join(d, x))` on
    # another. The first of those two lines is a new site and reddens the count.
    #
    #   git-pathspec    -- passed to git after `--`, so GIT decides which files
    #                      exist there; the process never opens one.
    #   message-citation -- named inside a string a human reads, in a raised
    #                      error or a printed line. Nothing is opened.
    DOCS_NAMING_SITES = {
        ("scripts/manage-migration-coordination.mjs", "git-pathspec"): 2,
        # Added for issue #1812. The budget constants on line 46 of
        # manage-migration-coordination.mjs carry a trailing comment citing
        # docs/verification/reviewer-assignment-api-budget-2026-08-28.md, where
        # the 9 + 13 = 22 derivation is written out. Classified deliberately, as
        # this test asks: it is a CITATION in a comment and opens nothing. The
        # file is never read, joined into a path, required, or passed to git.
        # `uncommented()` strips whole-line comments but not a trailing `//`,
        # which is why a comment reaches this inventory at all -- that is the
        # tooth working, not a gap: a reader cannot tell a cited path from an
        # opened one without looking, so every new mention is made to argue for
        # itself. If this citation ever becomes a read, this entry must go and
        # docs must be pinned in PREVIEW_PRODUCER_PATHS instead.
        ("scripts/manage-migration-coordination.mjs", "message-citation"): 2,
        # #6258 follow-up: addedUnreferencedDocPaths passes `:(exclude)docs` as a
        # `git grep` pathspec so references INSIDE docs do not count. It is an
        # exclusion and opens nothing; the shape detector files it as a citation
        # because the call goes through gitRunner, not execFileSync. The second
        # site is the DOCS_PATH regex that classifies a changed path's NAME.
        ("scripts/check-main-tip-freshness.mjs", "message-citation"): 2,
        ("scripts/production_migration_guard.py", "message-citation"): 1,
    }

    def test_the_docs_exemption_is_verified_against_every_producer_that_names_it(self):
        """#1213 round 9, finding 2. `docs` claims to be NAMED but never OPENED.

        The claim is true today. scripts/manage-migration-coordination.mjs passes
        the string `docs` to `git grep -l` and to `git add` as a PATHSPEC, after
        the `--` separator, and scripts/production_migration_guard.py cites a docs
        filename inside a GuardError message. Neither opens a file. Nothing
        checked that, because the reason is worded differently from the "Never
        read by the preview job" phrase the surface test filters on, and a filter
        reports nothing about what it skipped.

        A later readFileSync of a docs file, or a path.join("docs", name), would
        have stayed green: `docs` is already in the exemption map, so the
        constructed-read walk skips it and the inward walk treats everything
        beneath an exempted directory as exempt.

        Two teeth, because either alone is escapable:

        1. NO READ SHAPE may appear on a line that names docs.
        2. THE INVENTORY of naming sites must match DOCS_NAMING_SITES exactly.
           A read assembled across two lines defeats tooth 1 but not tooth 2:
           the line that first names `docs` is a new site.
        """
        repo_root = Path(__file__).resolve().parents[1]
        # A read, in either language, in the shapes a producer would actually use.
        read_shapes = re.compile(
            r"\breadFileSync|readFile|readdir|readdirSync|createReadStream|"
            r"open|read_text|read_bytes|glob|rglob|iterdir|require|import|"
            r"path\.join|Path\(|os\.path"
        )
        pathspec_shape = re.compile(r"\bexecFileSync\b.*['\"]git['\"].*['\"]--['\"]")
        found = {}
        sites = []
        for rel in sorted(self.executed_closure()):
            path = repo_root / rel
            if not path.is_file():
                continue
            body = self.uncommented(path.read_text(encoding="utf-8", errors="ignore"))
            for number, line in enumerate(body.splitlines(), start=1):
                if not re.search(r"(?<![\w./-])docs(?![\w-])", line):
                    continue
                sites.append((rel, number, line.strip()))
                self.assertIsNone(
                    read_shapes.search(line),
                    f"{rel}:{number} names `docs` next to a read: {line.strip()!r}. "
                    f"The docs entry in PREVIEW_RUNTIME_DATA_EXEMPTIONS claims no "
                    f"docs file is ever read into the preview job's behaviour. Pin "
                    f"docs in PREVIEW_PRODUCER_PATHS or rewrite the reason -- do "
                    f"not leave a reason the code contradicts.",
                )
                kind = "git-pathspec" if pathspec_shape.search(line) else "message-citation"
                found[(rel, kind)] = found.get((rel, kind), 0) + 1
        self.assertEqual(
            found, dict(self.DOCS_NAMING_SITES),
            "the inventory of places a preview producer names `docs` changed:\n"
            f"  expected {dict(self.DOCS_NAMING_SITES)}\n"
            f"  found    {found}\n"
            f"  sites    {sites}\n"
            "Classify the new site deliberately. If it opens a docs file -- even "
            "through a path assembled across several lines -- the docs exemption "
            "is false and docs must be pinned in PREVIEW_PRODUCER_PATHS.",
        )

    def test_the_payload_exemption_is_byte_bound_on_every_lane(self):
        """`supabase/migrations` is exempted as THE PAYLOAD, not as unread.

        It is the one exemption that cannot be pinned to exact main: on the
        pre-merge claim lane the pull-request head legitimately carries migration
        files main does not have yet. Its reason therefore claims something
        stronger instead -- that the bytes are bound on EVERY lane. This drives
        both lanes and fails if either binding stops refusing amended bytes.

        Registered in NAMED_TEST_VERIFIED_EXEMPTIONS because its reason cannot
        carry the "Never read by the preview job" phrase: the preview job reads
        supabase/migrations constantly. That is the entire point of it.
        """
        self.assertIn("supabase/migrations", PREVIEW_RUNTIME_DATA_EXEMPTIONS)
        self.assertNotIn("supabase/migrations", PREVIEW_PRODUCER_PATHS)

        # Lane 1 -- claim and merged-main: the promoted run's own content
        # manifest versus the file on exact main.
        temp, root, version, _, texts = self.plain_preview_fixture()
        with temp:
            (root / f"supabase/migrations/{version}_exact.sql").write_bytes(
                b"drop table plm.item;\n"
            )
            with self.assertRaisesRegex(RiskGateError, "different bytes than exact main"):
                prove_preview_migration_contents(
                    texts=texts, allowlist=[version], repo_root=root,
                    before_versions=set(), after_versions={version}, historical=False,
                )

        # Lane 2 -- historical recovery, which writes nothing and so has no
        # manifest of its own: the digest recorded by the run that ORIGINALLY
        # applied the version, versus the file on exact main.
        with self.assertRaisesRegex(RiskGateError, "different bytes than exact main"):
            self.run_historical_prove_preview(
                rehearsed_body="select 1;\n", main_body="drop table core.customer;\n"
            )

    def test_preview_job_reads_no_repository_file_outside_the_pinned_surface(self):
        """The other direction: nothing the workflow names escapes the pin.

        The test above walks the data directories inward. This one walks the
        preview job's own text outward, so a NEW step that reads a repository
        file from some third location -- `types/`, `apps/`, `docs/` -- fails here
        instead of quietly widening the evidence-producing surface. Only paths
        that actually resolve to a file in this repository are considered, which
        drops action references such as `supabase/setup-cli@v1`.
        """
        repo_root = Path(__file__).resolve().parents[1]
        job = self.uncommented(self.preview_job_text())
        # A repo-relative path is one NOT preceded by another path character, so
        # `$RUNNER_TEMP/bounded-preview/supabase/migrations` -- a runner-temp copy,
        # not the checkout -- is correctly not treated as a repository read.
        referenced = self.repository_paths_named_in(job, repo_root)
        # THE EXEMPTION IS ABOUT THE PREVIEW JOB, WHICH IS NOT THE JOB YAML.
        # Asserting the "never read" premise against the workflow text alone let
        # a PINNED SCRIPT start reading `supabase/tests/foo.sql` while both this
        # test and the inward walk stayed green -- the inward walk treats
        # everything under an exempted directory as exempt, and the job text
        # never mentions the script's own reads (#1213 review, round 5, finding
        # 3). The closure's scannable text is added, so a read that moves into a
        # script is still a read by the preview job.
        executed = set(referenced)
        for rel in sorted(self.executed_closure()):
            path = repo_root / rel
            if path.is_file():
                executed |= self.repository_paths_named_in(
                    self.scannable_text(
                        path, path.read_text(encoding="utf-8", errors="ignore")
                    ),
                    repo_root,
                )
        # Guard against the scan silently matching nothing, which would make this
        # test pass through an unasserted condition -- a defect in itself.
        self.assertIn(
            "scripts/production_migration_guard.py", referenced,
            "the preview-job path scan matched nothing recognisable; the pattern "
            "has rotted and this test is no longer checking anything",
        )
        # ONLY the payload is whitelisted. Whitelisting the other three
        # exemptions would let a future step that DOES read one of them leave
        # this test green while falsifying the written reason -- exactly the
        # failure the registry exists to catch. Their premise is asserted
        # instead, immediately below, the way PREVIEW_JOB_EXCLUSIONS already is.
        allowed = set(PREVIEW_PRODUCER_PATHS) | set(self.PREVIEW_JOB_EXCLUSIONS) | {PREVIEW_WORKFLOW}
        allowed.add("supabase/migrations")
        # WHICH EXEMPTIONS THIS TEST ACTUALLY VERIFIED. The loop below used to
        # `continue` past any reason worded differently, so an exemption could opt
        # OUT of verification simply by not containing the magic phrase -- which
        # is exactly what `docs` did (#1213 round 9, finding 2). Recording the
        # keys it covers turns the phrase from a filter into an accounted-for
        # branch, and `test_every_runtime_data_exemption_is_verified_somewhere`
        # fails on any key that neither this loop nor a named test covers.
        phrase_verified = set()
        for key, reason in PREVIEW_RUNTIME_DATA_EXEMPTIONS.items():
            if "Never read by the preview job" not in reason:
                continue
            phrase_verified.add(key)
            self.assertNotIn(
                key, executed,
                f"{key} is exempted because it is 'Never read by the preview job', "
                f"but the preview job or a script it executes now names it. Pin it in "
                f"PREVIEW_PRODUCER_PATHS or rewrite the reason -- do not leave a reason "
                f"the code contradicts.",
            )
            for rel in sorted(executed):
                self.assertFalse(
                    rel.startswith(f"{key}/"),
                    f"{key} is exempted as never read by the preview job, but the job "
                    f"or a script it executes now names {rel} beneath it",
                )
        self.assertEqual(
            phrase_verified, self.PHRASE_VERIFIED_EXEMPTIONS,
            "the set of exemptions carrying the 'Never read by the preview job' "
            "phrase changed. Update PHRASE_VERIFIED_EXEMPTIONS and make sure the "
            "moved key is still verified by something.",
        )
        escaped = sorted(
            rel for rel in referenced
            if rel not in allowed and not rel.startswith("supabase/migrations/")
        )
        self.assertEqual(
            escaped, [],
            "the preview job names these repository files, but they are neither "
            f"pinned nor explained: {escaped}. Anything the preview job reads can "
            "shape its evidence.",
        )

    def test_every_pinned_producer_path_exists(self):
        """A typo in the tuple would silently pin nothing but fail closed later."""
        repo_root = Path(__file__).resolve().parents[1]
        for path in PREVIEW_PRODUCER_PATHS:
            self.assertTrue((repo_root / path).is_file(), f"pinned producer path missing: {path}")

    def test_preview_ledger_delta_rejects_extra_additions_removals_and_prior_version(self):
        cases = [
            ({"old"}, {"old", "20260816110750", "extra"}),
            ({"old"}, {"20260816110750"}),
            ({"20260816110750"}, {"20260816110750"}),
        ]
        for before, after in cases:
            temp, root, version, _, texts = self.atomic_preview_fixture()
            with self.subTest(before=before, after=after), temp, self.assertRaisesRegex(RiskGateError, "delta"):
                prove_preview_migration_contents(
                    texts=texts, allowlist=[version], repo_root=root,
                    before_versions=before, after_versions=after, historical=False,
                )
    def test_inactive_policy_fails_closed(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp, "activation.json")
            path.write_text('{"active":false,"schema_version":"shared-db-production-risk-activation/v1"}\n')
            data = load_activation(path)
            with self.assertRaisesRegex(RiskGateError, "old exact owner-approval rule"):
                prove_activation(data, main_sha="a" * 40, api=lambda _: {}, repo_root=Path(temp))

    def test_forged_activation_booleans_and_prose_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp, "activation.json")
            path.write_text(json.dumps({"active": True, "evidence": "trust me"}))
            with self.assertRaisesRegex(RiskGateError, "forged or incomplete"):
                load_activation(path)

    def test_installed_skill_hash_must_equal_canonical(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp, "activation.json")
            data = {
                "active": True, "schema_version": "shared-db-production-risk-activation/v2",
                "shared_db_pr": 1021, "shared_db_merge_sha": "a" * 40,
                "ai_devops_pr": 24, "ai_devops_merge_sha": "b" * 40,
                "skill_hashes": {
                    "SKILL.md": {"canonical": "c" * 64, "codex_installed": "d" * 64, "claude_installed": "c" * 64},
                    "references/operating-manual.md": {"canonical": "e" * 64, "codex_installed": "e" * 64, "claude_installed": "e" * 64},
                    "agents/openai.yaml": {"canonical": "f" * 64, "codex_installed": "f" * 64, "claude_installed": "f" * 64},
                },
                "forward_test_path": "docs/verification/issue-1039-production-risk-activation-forward-proof.md",
                "forward_test_sha256": "a" * 64,
            }
            path.write_text(json.dumps(data))
            with self.assertRaisesRegex(RiskGateError, "does not match"):
                load_activation(path)

    def test_static_analysis_is_conservative(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            migrations = root / "supabase/migrations"
            migrations.mkdir(parents=True)
            (migrations / "20260814000000_safe.sql").write_text("create table core.safe(id bigint);")
            self.assertEqual(classify_sql(root, ["20260814000000"]), [])
            (migrations / "20260814000001_risky.sql").write_text("alter table core.safe alter column id type numeric; revoke select on core.safe from anon;")
            reasons = classify_sql(root, ["20260814000001"])
            self.assertIn("users may be interrupted", reasons)
            self.assertIn("access or permissions materially change", reasons)

    def test_synthetic_low_risk_and_all_five_risk_classes_fail_closed(self):
        self.assertEqual(
            decide_business_risk([], recovery_proven=True, review_approved=True),
            {"automaticPromotionAllowed": True, "ownerDecisionReasons": []},
        )
        cases = [
            (["existing production data may be lost or permanently altered"], True, True),
            (["users may be interrupted"], True, True),
            (["access or permissions materially change"], True, True),
            ([], False, True),
            ([], True, False),
        ]
        for sql_reasons, recovery, review in cases:
            with self.subTest(sql_reasons=sql_reasons, recovery=recovery, review=review):
                result = decide_business_risk(sql_reasons, recovery_proven=recovery, review_approved=review)
                self.assertFalse(result["automaticPromotionAllowed"])
                self.assertEqual(len(result["ownerDecisionReasons"]), 1)

    def test_automatic_v2_blocks_non_sql_risks_but_legacy_recovery_is_unchanged(self):
        automatic = {"schema_version": "shared-db-production-apply-review/v2"}
        legacy = {"schema_version": "shared-db-production-apply-review/v1"}
        clear = decide_business_risk([], recovery_proven=True, review_approved=True)
        enforce_automatic_risk_decision(automatic, clear)
        import production_business_risk_gate as gate
        for key, reason in RISK_TEXT.items():
            decision = {"automaticPromotionAllowed": False, "ownerDecisionReasons": [reason]}
            if key in gate.AI_ACCEPTABLE_RISKS:
                self.assertEqual(enforce_automatic_risk_decision(automatic, decision)["disclosedSqlRisks"], [key])
            else:
                with self.subTest(reason=reason), self.assertRaisesRegex(
                    RiskGateError, "ENGINEER ACTION REQUIRED"
                ):
                    enforce_automatic_risk_decision(automatic, decision)
            enforce_automatic_risk_decision(legacy, decision)

    def test_flagged_sql_risks_are_disclosed_not_blocking_under_rule_8_6(self):
        # plan_skinny-review.md rule 8.6 (#2075): AI review is advisory, so no stored
        # verdict accepts a flagged SQL class; it is disclosed and promotion proceeds.
        automatic = {"schema_version": "shared-db-production-apply-review/v2"}
        flagged = decide_business_risk(
            [RISK_TEXT["material_access_change"], RISK_TEXT["permanent_data_rewrite_or_loss"]],
            recovery_proven=True, review_approved=True,
        )
        result = enforce_automatic_risk_decision(automatic, flagged, lambda keys: self.fail("must not ask"))
        self.assertEqual(result["disclosedSqlRisks"], ["material_access_change", "permanent_data_rewrite_or_loss"])
        self.assertEqual(enforce_automatic_risk_decision(automatic, flagged)["disclosedSqlRisks"],
                         result["disclosedSqlRisks"])
        for key in ("recovery_unproven", "unresolved_material_objection"):
            decision = {"automaticPromotionAllowed": False, "ownerDecisionReasons": [RISK_TEXT[key]]}
            with self.subTest(key=key), self.assertRaisesRegex(RiskGateError, "ENGINEER ACTION REQUIRED"):
                enforce_automatic_risk_decision(automatic, decision, lambda keys: self.fail("must not ask"))

    def test_ai_risk_acceptance_prover_output_is_bound_to_the_exact_promotion(self):
        import production_business_risk_gate as gate
        good = {"mainSha": "b" * 40, "orderedAllowlist": ["20260930185929"], "sourcePr": 7,
                "headSha": "c" * 40, "assessedRisks": {"material_access_change": "x"}}
        def runner(out, code=0):
            return lambda *a, **k: type("R", (), {"returncode": code, "stdout": json.dumps(out), "stderr": "refused"})()
        kwargs = dict(issue=1, pr=7, head_sha="c" * 40, main_sha="b" * 40,
                      allowlist=["20260930185929"], risks=["material_access_change"])
        self.assertEqual(gate.prove_ai_risk_acceptance(**kwargs, runner=runner(good)), good)
        with self.assertRaisesRegex(RiskGateError, "refused"):
            gate.prove_ai_risk_acceptance(**kwargs, runner=runner(good, 2))
        for field, value in (("mainSha", "d" * 40), ("orderedAllowlist", []), ("sourcePr", 8),
                             ("headSha", "e" * 40), ("assessedRisks", {})):
            with self.subTest(field=field), self.assertRaisesRegex(RiskGateError, "not bound"):
                gate.prove_ai_risk_acceptance(**kwargs, runner=runner({**good, field: value}))

    def test_forged_preview_claim_is_rejected_before_download(self):
        forged = "b" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": forged, "path": ".github/workflows/shared-supabase-migrations.yml",
        }
        api = self.preview_api(
            run, [{"sha": "a" * 40}], {}, [self.apply_artifact(forged)],
            compare={"status": "diverged", "ahead_by": 1, "behind_by": 1},
        )
        with self.assertRaisesRegex(RiskGateError, "not contained in the history of exact main"):
            prove_preview(
                **self.prove_preview_args(api=api),
                downloader=lambda *_: self.fail("forged run must not download"),
            )

    def test_preview_artifact_must_match_pinned_run_and_digest_before_download(self):
        head = "a" * 40
        run = {
            "status": "completed", "conclusion": "success", "event": "workflow_dispatch",
            "head_sha": head, "path": ".github/workflows/shared-supabase-migrations.yml",
        }
        artifact = {
            "id": 9,
            "name": f"preview-migration-apply-{head}",
            "digest": "sha256:" + "d" * 64,
            "expired": False,
            "workflow_run": {"id": 7},
        }

        def api(endpoint):
            if endpoint.endswith("artifacts?per_page=100"):
                return {"artifacts": [artifact]}
            if endpoint.endswith("commits?per_page=100"):
                return [{"sha": head}]
            if "/git/trees/" in endpoint:
                tree_ref(endpoint)
                return {"truncated": False,
                        "tree": [{"path": p, "type": "blob", "sha": "a" * 40}
                                 for p in PREVIEW_PRODUCER_PATHS]}
            if "/contents/" in endpoint:
                # Producer files identical at the run head and at main, so this
                # test still exercises the digest check it is named for.
                return {"sha": "identical-producer-blob"}
            return run

        with self.assertRaisesRegex(RiskGateError, "pinned digest"):
            prove_preview(
                **self.prove_preview_args(pr_head=head, main_sha="b" * 40, api=api),
                downloader=lambda *_: self.fail("wrong digest must not download"),
            )

        artifact["digest"] = "sha256:" + "c" * 64
        artifact["workflow_run"] = {"id": 8}
        with self.assertRaisesRegex(RiskGateError, "another run"):
            prove_preview(
                **self.prove_preview_args(pr_head=head, main_sha="b" * 40, api=api),
                downloader=lambda *_: self.fail("wrong run must not download"),
            )

        for label, expired, workflow_run in (
            ("expired", True, {"id": 7}),
            ("missing expiry", None, {"id": 7}),
            ("missing workflow metadata", False, "missing"),
            ("null workflow metadata", False, None),
        ):
            if expired is None:
                artifact.pop("expired", None)
            else:
                artifact["expired"] = expired
            if workflow_run == "missing":
                artifact.pop("workflow_run", None)
            else:
                artifact["workflow_run"] = workflow_run
            with self.subTest(label=label), self.assertRaisesRegex(
                RiskGateError, "expired or belongs to another run"
            ):
                prove_preview(
                    **self.prove_preview_args(pr_head=head, main_sha="b" * 40, api=api),
                    downloader=lambda *_: self.fail(f"{label} artifact must not download"),
                )

    def test_production_workflow_enforces_gate_twice_and_keeps_old_boundary(self):
        workflow = Path(__file__).parents[1] / ".github/workflows/shared-supabase-migrations.yml"
        text = workflow.read_text(encoding="utf-8")
        self.assertEqual(text.count("python scripts/production_business_risk_gate.py qualify-route"), 1)
        self.assertEqual(text.count("python scripts/production_business_risk_gate.py")
                         - text.count("python scripts/production_business_risk_gate.py qualify-route"), 2)
        self.assertIn("environment: production", text)
        self.assertGreaterEqual(text.count("config/production-risk-policy-activation.json"), 2)

    def test_historical_preview_recovery_proves_existing_ledger_without_writing(self):
        workflow = Path(__file__).parents[1] / ".github/workflows/shared-supabase-migrations.yml"
        text = workflow.read_text(encoding="utf-8")
        self.assertIn("Recover proof for migrations already present on preview", text)
        self.assertIn("HISTORICAL PREVIEW PROOF: already applied; no database write performed", text)
        self.assertIn("REFUSED: historical preview recovery is missing ledger versions", text)
        # The ordinary apply path must stay excluded on BOTH historical forms.
        # A batch authored across several PRs supplies a per-version source map
        # and no single source PR, so a condition testing only the single-PR
        # input would let the real apply run during a no-write recovery.
        self.assertIn(
            "inputs.mode == 'apply' && (inputs.historical_preview_source_pr == '' "
            "&& inputs.historical_preview_source_pr_map == '')", text)
        for guarded in ("historical_preview_source_pr == ''", "historical_preview_source_pr_map == ''"):
            self.assertIn(guarded, text)

    def historical_v2_api(self, main, versions, authored=None):
        authored = authored or {pr: v for v, pr in versions.items()}
        def api(endpoint):
            if endpoint.endswith("commits?per_page=100"):
                return [{"sha": main}]
            if "/contents/" in endpoint:
                return {"sha": "identical-producer-blob"}
            if "/pulls/" in endpoint and "/files" in endpoint:
                pr = int(endpoint.split("/pulls/")[1].split("/")[0])
                version = authored.get(pr)
                return [] if version is None else [
                    {"filename": f"supabase/migrations/{version}_release_a.sql", "status": "added"}]
            if "/pulls/" in endpoint:
                return {"merged": True, "merge_commit_sha": main}
            return {}
        return api

    def test_gate_rejects_a_v2_record_whose_map_names_the_wrong_pull_request(self):
        """A forged map must not pass just because it lives in a pinned artifact.

        The map is attacker-influenced: it arrives inside the preview artifact.
        The gate re-derives from it, so the protection is that re-derivation
        FAILS for a mapping that does not match real authorship.
        """
        from historical_preview_recovery import verify as verify_historical
        versions = {"20260814130000": 984, "20260814193402": 992}
        main = "e" * 40
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "supabase/migrations").mkdir(parents=True)
            for version in versions:
                (root / f"supabase/migrations/{version}_release_a.sql").write_text("select 1;", encoding="utf-8")
            subprocess.run(["git", "init"], cwd=root, check=True, stdout=subprocess.DEVNULL)
            disable_background_git_maintenance(root)
            subprocess.run(["git", "config", "user.email", "x@y"], cwd=root)
            subprocess.run(["git", "config", "user.name", "x"], cwd=root)
            subprocess.run(["git", "add", "."], cwd=root)
            subprocess.run(["git", "commit", "-m", "x"], cwd=root, check=True, stdout=subprocess.DEVNULL)
            real = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
            api = self.historical_v2_api(real, versions)
            # Honest map re-derives cleanly.
            runs = "20260814130000:9001,20260814193402:9002"
            honest = verify_historical(None, real, ",".join(sorted(versions)), root, api,
                                       source_map="20260814130000:984,20260814193402:992",
                                       original_run_map=runs)
            self.assertEqual(honest["schema"], "shared-db-historical-preview-source/v4")
            # Swapping the PRs is refused, so a forged record cannot re-derive.
            with self.assertRaisesRegex(ValueError, "did not author"):
                verify_historical(None, real, ",".join(sorted(versions)), root, api,
                                  source_map="20260814130000:992,20260814193402:984",
                                  original_run_map=runs)

    # ---- the historical-recovery byte binding (review round 4, finding 1) ----
    #
    # A recovery run writes nothing, so for a long time this lane waived byte
    # equality entirely: it proved authorship and ledger presence, and the
    # sequence "rehearse harmless bytes A, amend the file to destructive bytes B,
    # merge, recover proof, promote B" walked straight through the last gate
    # before a production write. The record must now name the run that ORIGINALLY
    # applied each version, and the gate reads that run's own manifest.

    HISTORICAL_VERSION = "20260814130000"

    def historical_repo(self, body="select 1;\n", migration_files="one"):
        """A real git repo, because the recovery proof shells out to git.

        TWO commits, and the distinction matters: the FIRST is the merge commit
        that landed the migration, the SECOND is today's exact main. They were
        the same commit until the #1213 round-6 review, which left every
        "pinned to the merge commit" test unable to tell that pin apart from
        "pinned to today's main".
        """
        temp = tempfile.TemporaryDirectory()
        root = Path(temp.name)
        (root / "supabase/migrations").mkdir(parents=True)
        # HOW MANY FILES CARRY THIS VERSION. The gate refuses zero (the version
        # is not on exact main at all) and refuses two or more (which of them did
        # preview rehearse?). This fixture hardcoded exactly one, so neither half
        # of `len(matches) != 1` could be driven and the guard could be deleted
        # with the suite green (#1213 round 9, author's hunt).
        if migration_files != "none":
            (root / f"supabase/migrations/{self.HISTORICAL_VERSION}_release_a.sql").write_bytes(
                body.encode("utf-8")
            )
        if migration_files == "two":
            (root / f"supabase/migrations/{self.HISTORICAL_VERSION}_release_b.sql").write_bytes(
                body.encode("utf-8")
            )
        # Git needs SOMETHING to commit when the migration is absent.
        (root / "README.md").write_text("fixture\n", encoding="utf-8")
        subprocess.run(["git", "init"], cwd=root, check=True, stdout=subprocess.DEVNULL)
        disable_background_git_maintenance(root)
        subprocess.run(["git", "config", "user.email", "x@y"], cwd=root)
        subprocess.run(["git", "config", "user.name", "x"], cwd=root)
        subprocess.run(["git", "add", "."], cwd=root)
        subprocess.run(["git", "commit", "-m", "x"], cwd=root, check=True, stdout=subprocess.DEVNULL)
        merge_sha = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
        (root / "later.txt").write_text("main moved on\n", encoding="utf-8")
        subprocess.run(["git", "add", "."], cwd=root)
        subprocess.run(["git", "commit", "-m", "later"], cwd=root, check=True,
                       stdout=subprocess.DEVNULL)
        main = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
        return temp, root, main, merge_sha

    def historical_zip(self, path, *, main, record, version, record_json=None):
        """The RECOVERY run's evidence: no write, so the ledger must not move."""
        ledger = json.dumps([{"remote": "20260801000000"}, {"remote": version}])
        payload = {
            "preview-ledger-before.txt": ledger,
            "preview-ledger-after.txt": ledger,
            "preview-dry-run.txt": f"HISTORICAL PREVIEW PROOF\n{version}_release_a.sql\n",
            "preview-apply.txt": f"HISTORICAL PREVIEW PROOF\n{version}_release_a.sql\n",
            "historical-preview-source.json":
                record_json if record_json is not None else json.dumps(record),
            "preview-instance.json": json.dumps({
                "schema": "shared-db-preview-instance-binding/v1",
                "rehearsalMode": "historical-recovery", "appliedCommit": main,
                "previewProjectRef": PREVIEW_PROJECT_REF, "runId": 7,
                "allowlist": [version],
            }),
        }
        with zipfile.ZipFile(path, "w") as archive:
            for name, text in payload.items():
                archive.writestr(name, text)
        return "sha256:" + hashlib.sha256(Path(path).read_bytes()).hexdigest()

    def original_run_zip(self, path, *, version, digest, applied=True, recovery=False,
                         instance=None, manifest_json=None):
        """The ORIGINAL apply run's evidence: it really moved preview's ledger.

        `manifest_json` replaces `migration-content-manifest.json` wholesale, so
        a test can produce a run whose manifest has no usable digest for the
        version. Without it that guard was unreachable: the manifest was always
        `json.dumps({version: digest})` and `digest` was always a real sha256 hex
        string, so `not isinstance(recorded, str) or not re.fullmatch(64 hex)`
        could be deleted with the suite green (#1213 round 9, author's hunt).
        """
        before = json.dumps([{"remote": "20260801000000"}])
        after = json.dumps(
            [{"remote": "20260801000000"}] + ([{"remote": version}] if applied else [])
        )
        payload = {
            "preview-ledger-before.txt": before,
            "preview-ledger-after.txt": after,
            "preview-dry-run.txt": f"Applying migration {version}_release_a.sql...",
            "preview-apply.txt": f"Applying migration {version}_release_a.sql...",
            "migration-content-manifest.json": (
                json.dumps({version: digest}) if manifest_json is None else manifest_json
            ),
        }
        if recovery:
            payload["historical-preview-source.json"] = json.dumps({"schema": "x"})
        if instance is not None:
            payload["preview-instance.json"] = instance
        with zipfile.ZipFile(path, "w") as archive:
            for name, text in payload.items():
                archive.writestr(name, text)

    def run_historical_prove_preview(
        self, *, rehearsed_body="select 1;\n", main_body="select 1;\n",
        original_run=555, record_runs="default", original_applied=True,
        original_is_recovery=False, original_conclusion="success",
        original_head_sha="default", original_head_in_history=True,
        original_head_blobs=None, original_run_blobs=None, original_instance=None,
        merge_commit_blobs=None, merge_absent_paths=(), original_absent_paths=(),
        original_commit_in_pr=True, original_commit_in_history=True,
        run_shape=None, original_run_shape=None, original_manifest_json=None,
        migration_files="one", corrupt_download=False, record_extra=None,
        record_json=None, recovery_applied_commit=None, original_binding_overrides=None,
        merge_is_ancestor_of_original_head=True,
    ):
        """End to end through prove_preview, downloads and all.

        `rehearsed_body` is what the ORIGINAL run recorded a digest for;
        `main_body` is what exact main carries now. Equal in the honest case,
        different in the attack.

        THE ORIGINAL RUN HAS TWO COMMITS, and the last four arguments exist so a
        test can drive them apart, which the first version of this helper could
        not: it always set `head_sha` equal to the artifact-name commit and always
        listed that commit as a commit of the source PR, so no forged dispatch was
        reachable through this path at all (#1213 review, round 5, finding 1).

        * `original_head_sha` -- the ref the ORIGINAL dispatch was aimed at.
        * `original_head_in_history` -- whether exact main contains it.
        * `original_head_blobs` -- producer blobs at the DISPATCH REF only, so a
          doctored workflow at an otherwise honest-looking ref can be expressed.
        * `original_run_blobs` -- producer blobs at BOTH of the original run's
          commits, i.e. an old run that is internally consistent but carries
          producer files today's main no longer has. A pin aimed at today's main
          fails on this; a pin aimed at the authoring merge commit passes it only
          when `merge_commit_blobs` carries the same values.
        * `merge_commit_blobs` -- producer blobs at the MERGE COMMIT that landed
          the version, separated from every other ref so a test can state which
          commit the pin is really aimed at. The round-5 helper could not: it
          defaulted every blob to one value and used one commit for the merge
          commit and for main, so "pinned to each other" and "pinned to the merge
          commit" were indistinguishable (#1213 round 6, finding 1).
        * `original_commit_in_pr` -- whether the ARTIFACT-NAME commit is listed
          as a commit of the source pull request. The round-7 helper hardcoded it
          into `pr_commits`, so `original_commit` could never be made foreign and
          deleting the `prove_applied_commit_is_main_line` guard on it changed no
          test at all -- the twin guard on `run_head` was tested, this one was
          not (#1213 round 8, finding 2). Set it False to forge an artifact named
          `preview-migration-apply-<unrelated-sha>`.
        * `run_shape` -- overrides for the RECOVERY run's own shape (status,
          conclusion, event, path). The four-key loop that rejects a run of the
          wrong shape had no test at all before #1213 round 8: this helper always
          produced a perfect run and no other test reached `prove_preview` with a
          working evidence chain.
        * `original_run_shape` -- the same, for the ORIGINAL APPLY run. The
          round-8 helper could set only `original_conclusion`, so three of that
          loop's four keys -- `status`, `event` and `path` -- could be deleted
          from `expected`, or made tautologies, with the whole suite still green
          (#1213 round 9, finding 1). Without an enforceable `path` and `event`
          the gate accepts a run of some OTHER workflow, dispatched or pushed,
          that never executed the preview job at all: an attacker's second
          workflow can write a ledger delta and a content manifest matching exact
          main from a commit already on the authoring pull request, so `head_sha`,
          the artifact-name commit and the producer pin all pass honestly. A
          per-guard mutation sweep cannot see this -- replacing the whole `if`
          with `if False:` still fails the conclusion case -- so each key needs
          its own raising test.
        * `original_manifest_json` -- the raw content manifest the ORIGINAL run
          wrote, for a run whose manifest names no usable digest for the version.
        * `migration_files` -- "one" (honest), "none" (the version is not on exact
          main at all) or "two" (two files carry the same version, so which one
          preview rehearsed is unanswerable).
        * `corrupt_download` -- the downloaded recovery artifact's bytes no longer
          hash to the pinned digest. The API-reported digest is checked in a
          separate line that IS tested; this is the second, post-download check.
        * `record_extra` -- extra keys merged into the historical record so it can
          no longer equal what `verify_historical_preview` re-derives.
        * `record_json` -- the raw `historical-preview-source.json` text, for a
          record that is not even an object, or whose `sourcePrMap` is not one.
        * `recovery_applied_commit` -- the commit the RECOVERY run's artifact
          names. A no-write recovery proves nothing by applying, so it must have
          run at exact main.
        * `original_commit_in_history` -- whether exact main contains that same
          artifact-name commit. False plus `original_commit_in_pr=False` is a
          forged artifact named after a commit belonging to nothing.
        * `original_instance` -- the raw `preview-instance.json` that run wrote,
          or None for a run whose producer code predates instance binding.
        * `merge_absent_paths` / `original_absent_paths` -- producer files that
          do NOT exist at the merge commit / at the original run's commits.
          `scripts/preview_instance_binding.py` really is absent at the merge
          commits of #984, #992 and #1126, and #984/#992 additionally predate
          `scripts/atomic_migration_apply.py`,
          `scripts/historical_preview_recovery.py` and
          `config/atomic-migration-allowlist.json` (verified with `gh api`).
        """
        version = self.HISTORICAL_VERSION
        temp, root, main, merge_sha = self.historical_repo(main_body, migration_files)
        with temp:
            rehearsed_digest = hashlib.sha256(rehearsed_body.encode("utf-8")).hexdigest()
            record = {
                "schema": "shared-db-historical-preview-source/v3",
                "sourcePr": 984, "sourceMergeSha": merge_sha, "mainSha": main,
                "allowlist": [version],
                "originalApplyRuns": {version: original_run}
                if record_runs == "default" else record_runs,
            }
            record.update(record_extra or {})
            if original_instance == "valid-merged-main-binding":
                binding = {
                    "schema": "shared-db-preview-instance-binding/v1",
                    "rehearsalMode": "merged-main-rehearsal",
                    "appliedCommit": "a" * 40,
                    "previewProjectRef": PREVIEW_PROJECT_REF,
                    "runId": original_run,
                    "allowlist": [version],
                    "sourcePr": 984,
                    "mergeCommitSha": merge_sha,
                }
                binding.update(original_binding_overrides or {})
                original_instance = json.dumps(binding)
            zips = tempfile.TemporaryDirectory()
            with zips:
                recovery_path = Path(zips.name, "recovery.zip")
                artifact_digest = self.historical_zip(
                    recovery_path, main=main, record=record, version=version,
                    record_json=record_json,
                )
                original_path = Path(zips.name, "original.zip")
                self.original_run_zip(
                    original_path, version=version, digest=rehearsed_digest,
                    applied=original_applied, recovery=original_is_recovery,
                    instance=original_instance, manifest_json=original_manifest_json,
                )
                original_commit = "a" * 40
                original_head = (
                    original_commit if original_head_sha == "default" else original_head_sha
                )
                pr_commits = [{"sha": main}]
                if original_commit_in_pr:
                    pr_commits.append({"sha": original_commit})
                elif original_head not in (None, original_commit):
                    # The DISPATCH REF stays legitimate so the refusal under test
                    # can only come from the artifact-name commit. Without this
                    # the twin `run_head` guard would raise the identical message
                    # and deleting either one would leave the test green.
                    pr_commits.append({"sha": original_head})

                def producer_tree(ref):
                    """Which producer files that commit's tree actually holds.

                    `PREVIEW_PRODUCER_PATHS` is TODAY's list. A commit from last
                    year does not carry a file added this year, and the two
                    `*_absent_paths` arguments are how a test says so.
                    """
                    if ref == merge_sha:
                        absent = set(merge_absent_paths)
                    elif ref in (original_head, original_commit):
                        absent = set(original_absent_paths)
                    else:
                        absent = set()
                    return [p for p in PREVIEW_PRODUCER_PATHS if p not in absent]

                def producer_blob(ref, path):
                    """That path's blob SHA at that commit.

                    The tree read is now the single source for BOTH membership
                    and content (issue #2191), so the fake tree must carry the
                    same bytes the per-file read used to hand back.
                    """
                    if merge_commit_blobs and ref == merge_sha:
                        return merge_commit_blobs.get(path, "identical-producer-blob")
                    if original_head_blobs and ref == original_head:
                        return original_head_blobs.get(path, "identical-producer-blob")
                    if original_run_blobs and ref in (original_head, original_commit):
                        return original_run_blobs.get(path, "identical-producer-blob")
                    return "identical-producer-blob"

                def api(endpoint):
                    if endpoint == f"repos/{REPOSITORY}/actions/runs/{original_run}":
                        # `__replace__` returns a NON-DICT payload, which no
                        # amount of key overriding can express.
                        if original_run_shape and "__replace__" in original_run_shape:
                            return original_run_shape["__replace__"]
                        run = {"status": "completed", "conclusion": original_conclusion,
                               "event": "workflow_dispatch", "path": PREVIEW_WORKFLOW,
                               **(original_run_shape or {})}
                        if original_head is not None:
                            run["head_sha"] = original_head
                        return run
                    if endpoint.endswith(f"runs/{original_run}/artifacts?per_page=100"):
                        return {"artifacts": [self.apply_artifact(
                            original_commit, artifact_id=99, run_id=original_run)]}
                    if endpoint == f"repos/{REPOSITORY}/actions/runs/7":
                        if run_shape and "__replace__" in run_shape:
                            return run_shape["__replace__"]
                        return {"status": "completed", "conclusion": "success",
                                "event": "workflow_dispatch", "head_sha": main,
                                "path": PREVIEW_WORKFLOW, **(run_shape or {})}
                    if endpoint.endswith("runs/7/artifacts?per_page=100"):
                        return {"artifacts": [self.historical_rebind_artifact(
                            recovery_applied_commit or main, digest=artifact_digest)]}
                    if endpoint.endswith("commits?per_page=100"):
                        return pr_commits
                    if "/git/trees/" in endpoint:
                        ref = tree_ref(endpoint)
                        return {"truncated": False,
                                "tree": [{"path": p, "type": "blob",
                                          "sha": producer_blob(ref, p)}
                                         for p in producer_tree(ref)]}
                    if "/contents/" in endpoint:
                        path, ref = endpoint.split("/contents/", 1)[1].split("?ref=")
                        # Retained so a regression that reverts to per-file
                        # Contents reads still exercises the same blob values.
                        # RAISE ON A PATH THAT IS NOT IN THAT TREE, exactly as
                        # GitHub 404s and exactly as `preview_api` already did.
                        # The round-6 version of this stub answered
                        # "identical-producer-blob" for EVERY path including
                        # files that did not exist, which is why three mutation
                        # runs could not see that the recovery lane refused
                        # every honest old recovery (#1213 round 7, finding 1).
                        if path not in producer_tree(ref):
                            raise RuntimeError("no such content")
                        if merge_commit_blobs and ref == merge_sha:
                            return {"sha": merge_commit_blobs.get(
                                path, "identical-producer-blob")}
                        if original_head_blobs and ref == original_head:
                            return {"sha": original_head_blobs.get(
                                path, "identical-producer-blob")}
                        if original_run_blobs and ref in (original_head, original_commit):
                            return {"sha": original_run_blobs.get(
                                path, "identical-producer-blob")}
                        return {"sha": "identical-producer-blob"}
                    if "/pulls/" in endpoint and "/files" in endpoint:
                        return [{"filename":
                                 f"supabase/migrations/{version}_release_a.sql",
                                 "status": "added"}]
                    if "/pulls/" in endpoint:
                        return {"merged": True, "merge_commit_sha": merge_sha}
                    if "/compare/" in endpoint:
                        comparison = endpoint.split("/compare/", 1)[1]
                        base, head = comparison.split("...", 1)
                        if (
                            base == merge_sha and head == original_head
                            and not merge_is_ancestor_of_original_head
                        ):
                            return {"status": "diverged", "behind_by": 3}
                        if base == original_commit and not original_commit_in_history:
                            return {"status": "diverged", "behind_by": 3}
                        if base == original_head and not original_head_in_history:
                            return {"status": "diverged", "behind_by": 3}
                        return {"status": "identical", "behind_by": 0}
                    return {}

                # WHAT WAS DOWNLOADED, so a test can assert a refusal happened
                # BEFORE the original run's artifact was ever fetched. A guard
                # that only refuses after reading the attacker's bytes has
                # already trusted them once.
                self.downloaded = []

                def downloader(artifact_id, dest):
                    self.downloaded.append(artifact_id)
                    source = original_path if artifact_id == 99 else recovery_path
                    raw = source.read_bytes()
                    if corrupt_download and artifact_id != 99:
                        raw = raw + b"tampered"
                    Path(dest).write_bytes(raw)

                prove_preview(
                    run_id=7, digest=artifact_digest, pr_head=main, main_sha=main,
                    source_pr=984, allowlist=[version],
                    preview_project_ref=PREVIEW_PROJECT_REF, merge_commit_sha=main,
                    api=api, repo_root=root, downloader=downloader,
                )

    def test_the_preview_runs_own_shape_is_checked(self):
        """Found by this PR's own mutation sweep, not by review.

        `prove_preview` opens with a four-key loop rejecting a run that is not a
        completed, successful, `workflow_dispatch` run of the preview workflow.
        Replacing that condition with `if False:` left the entire offline suite
        green: every other test that reaches this function is refused further
        down, and no test ever handed it a run of the wrong shape with an
        otherwise working evidence chain. The twin loop in
        `prove_historical_original_apply_runs` was tested; this one was not.
        """
        for key, value in (
            ("status", "in_progress"), ("conclusion", "failure"),
            ("event", "push"), ("path", ".github/workflows/something-else.yml"),
        ):
            with self.subTest(key=key), self.assertRaisesRegex(
                RiskGateError, f"preview run has wrong {key}"
            ):
                self.run_historical_prove_preview(run_shape={key: value})

    def test_downloaded_preview_bytes_must_hash_to_the_pinned_digest(self):
        """The SECOND digest check, on the bytes rather than on GitHub's claim.

        The first compares the artifact digest GitHub reports against the pinned
        one and is tested. This one re-hashes what actually arrived, which is the
        only line that survives a lying or compromised download path -- and it
        had no test until this PR's mutation sweep found it.
        """
        with self.assertRaisesRegex(
            RiskGateError, "downloaded preview artifact bytes do not match the pinned digest"
        ):
            self.run_historical_prove_preview(corrupt_download=True)

    def test_an_unreadable_historical_record_is_refused(self):
        """A record that is not an object at all."""
        with self.assertRaisesRegex(RiskGateError, "historical preview source proof is unreadable"):
            self.run_historical_prove_preview(record_json="[]")

    def test_an_unreadable_historical_source_map_is_refused(self):
        """`sourcePrMap` present but not a usable object.

        Both the `is not None` branch selector and the shape check under it
        survived mutation: nothing drove this helper down the v4 map branch with
        a broken map.
        """
        for label, raw in (
            ("map is not an object", '{"schema": "shared-db-historical-preview-source/v3", '
             '"sourcePrMap": "nope", "originalApplyRuns": {"20260814130000": 555}}'),
            ("map is empty", '{"schema": "shared-db-historical-preview-source/v3", '
             '"sourcePrMap": {}, "originalApplyRuns": {"20260814130000": 555}}'),
        ):
            with self.subTest(label), self.assertRaisesRegex(
                RiskGateError, "historical preview source map is unreadable"
            ):
                self.run_historical_prove_preview(record_json=raw)

    def test_a_record_that_does_not_match_the_re_derivation_is_refused(self):
        """The whole-record equality check, mutation-proved.

        `verify_historical_preview` re-derives the record from live GitHub state
        and main. Anything the promoter added, removed or altered makes the two
        unequal. Every existing test drove a field the re-derivation itself
        reproduces, so the comparison could be deleted without turning any test
        red.
        """
        with self.assertRaisesRegex(
            RiskGateError, "does not match current governed evidence"
        ):
            self.run_historical_prove_preview(record_extra={"extra": "not re-derived"})

    def test_a_recovery_run_that_did_not_run_at_exact_main_is_refused(self):
        """A no-write recovery proves nothing by applying, so it must be at main."""
        with self.assertRaisesRegex(RiskGateError, "preview run has wrong head_sha"):
            self.run_historical_prove_preview(recovery_applied_commit="a" * 40)

    def test_historical_recovery_is_accepted_when_preview_ran_the_promoted_bytes(self):
        """The honest case still promotes: same bytes rehearsed and merged."""
        self.run_historical_prove_preview()

    def test_historical_recovery_of_amended_bytes_is_refused(self):
        """THE ATTACK. Rehearse A on preview, amend the file to B, merge, recover.

        Every other historical check passes: the file is on exact main, the proof
        names it, both ledgers hold it, the source PR added it, the applied commit
        IS exact main. Only the byte comparison against the ORIGINAL apply run
        catches it -- and production would otherwise have applied bytes preview
        never executed.
        """
        with self.assertRaisesRegex(RiskGateError, "different bytes than exact main"):
            self.run_historical_prove_preview(
                rehearsed_body="select 1;\n", main_body="drop table core.customer;\n"
            )

    def test_historical_recovery_without_an_original_run_map_is_refused(self):
        """The pre-#1213 record shape, and any record that simply omits it."""
        for runs in ({}, None, "not-a-map"):
            with self.subTest(runs=runs), self.assertRaisesRegex(
                RiskGateError, "does not name the original apply run"
            ):
                self.run_historical_prove_preview(record_runs=runs)

    def test_original_run_that_did_not_move_the_ledger_is_refused(self):
        """Naming a run that merely MENTIONED the version proves nothing."""
        with self.assertRaisesRegex(RiskGateError, "did not apply"):
            self.run_historical_prove_preview(original_applied=False)

    def test_a_recovery_may_not_cite_another_recovery(self):
        """Otherwise recoveries could cite recoveries forever, touching no byte."""
        with self.assertRaisesRegex(RiskGateError, "itself a historical recovery"):
            self.run_historical_prove_preview(original_is_recovery=True)

    def test_original_run_must_have_succeeded(self):
        with self.assertRaisesRegex(RiskGateError, "has wrong conclusion"):
            self.run_historical_prove_preview(original_conclusion="failure")

    def test_the_original_apply_runs_own_shape_is_checked_on_every_key(self):
        """#1213 review, round 9, finding 1 -- the TENTH instance, and the first
        one that lives INSIDE a guard rather than being a whole guard.

        `prove_historical_original_apply_runs` opens with a four-key loop
        requiring the named original apply run to be a completed, successful,
        `workflow_dispatch` run of the PREVIEW WORKFLOW. Only `conclusion` had a
        test (`test_original_run_must_have_succeeded`, above): the helper had no
        way to vary `status`, `event` or `path`, so those three keys could be
        deleted from `expected`, or rewritten as tautologies, and all 664 tests
        stayed green.

        WHY THE MUTATION SWEEP SCORED THIS GUARD AS TESTED. The sweep replaces a
        whole raising `if` with `if False:`. Doing that here reddens the
        conclusion test, so the loop counted as covered while three quarters of
        it was not. The sweep's granularity is the guard; this defect is one
        condition inside one. That makes the sweep's 41 survivors a FLOOR, not a
        ceiling.

        THE FORGE THAT `path` AND `event` ARE THE ONLY THING STOPPING. Author a
        SECOND workflow -- not `shared-supabase-migrations.yml` -- that writes
        `preview-ledger-before.txt` and `preview-ledger-after.txt` showing the
        version appearing, plus a `migration-content-manifest.json` whose digest
        equals exact main, and no `historical-preview-source.json`. Run it, by
        `push` or by a different `workflow_dispatch`, from a commit ALREADY on the
        authoring pull request. Every other check then passes honestly: `head_sha`
        and the artifact-name commit are both PR commits, and the producer pin
        compares the REAL preview workflow file at that commit, which the attacker
        never touched. Name that run in `originalApplyRuns` and production applies
        bytes preview's genuine job never ran.

        The refusal must also come BEFORE the download, or the gate has already
        read the attacker's artifact once before deciding not to trust it.
        """
        for key, value in (
            ("status", "in_progress"), ("conclusion", "failure"),
            ("event", "push"), ("path", ".github/workflows/something-else.yml"),
        ):
            with self.subTest(key=key), self.assertRaisesRegex(
                RiskGateError, f"original apply run 555 for .* has wrong {key}"
            ):
                self.run_historical_prove_preview(original_run_shape={key: value})
            self.assertNotIn(
                99, self.downloaded,
                f"the original apply run's artifact was downloaded despite a wrong "
                f"{key}; the shape check must refuse before any of its bytes are read",
            )

    def test_an_original_run_whose_manifest_has_no_usable_digest_is_refused(self):
        """#1213 round 9, the author's own per-condition hunt.

        The historical lane's byte binding is this comparison and nothing else:
        the digest the ORIGINAL run recorded, against the bytes on exact main.
        The guard immediately before it requires that recorded value to BE a
        digest -- a 64-character lowercase hex string -- and neither of its two
        operands had a test, because `original_run_zip` always wrote
        `{version: <a real sha256>}` and offered no way to write anything else.

        Both operands matter, and for different reasons. A manifest with no entry
        for the version, or a null one, would otherwise reach the comparison as
        `None != <main's digest>` and refuse with a message claiming preview
        rehearsed DIFFERENT BYTES, when the truth is that the run recorded no
        bytes at all. A manifest whose value is a short or uppercase string is
        the more dangerous half: it is the shape a hand-written manifest takes,
        and a guard that accepts it is one `.lower()` away from comparing
        attacker-chosen text.
        """
        # The message is PINNED per case, not accepted as an alternation. A loose
        # alternation is the same defect one level up: it cannot tell the guard
        # under test from the guard before it, which is exactly how the instance
        # binding's source_pr type check became deletable (see
        # test_merged_main_binding_is_never_accepted_unbound).
        for label, manifest, message in (
            # Refused one guard earlier, by the manifest reader itself. Listed
            # here so the ordering is recorded rather than assumed.
            ("manifest is not an object", "[]",
             "content manifest is not an object"),
            ("manifest is not JSON at all", "not json",
             "missing a valid content manifest"),
            # These reach the digest-shape guard, which is the one under test.
            ("manifest omits the version", "{}", "no usable digest"),
            ("digest is null", json.dumps({self.HISTORICAL_VERSION: None}),
             "no usable digest"),
            ("digest is a number", json.dumps({self.HISTORICAL_VERSION: 12345}),
             "no usable digest"),
            ("digest is too short", json.dumps({self.HISTORICAL_VERSION: "abc123"}),
             "no usable digest"),
            ("digest is uppercase hex", json.dumps({self.HISTORICAL_VERSION: "A" * 64}),
             "no usable digest"),
            ("digest is 64 non-hex characters", json.dumps({self.HISTORICAL_VERSION: "z" * 64}),
             "no usable digest"),
        ):
            with self.subTest(label), self.assertRaisesRegex(RiskGateError, message):
                self.run_historical_prove_preview(original_manifest_json=manifest)

    @staticmethod
    def write_empty_atomic_policy(root):
        """`prove_preview_migration_contents` reads this before the file walk."""
        (root / "config").mkdir(exist_ok=True)
        (root / "config/atomic-migration-allowlist.json").write_text(
            '{"schema_version":1,"migrations":{}}', encoding="utf-8"
        )

    def test_a_version_absent_or_duplicated_on_exact_main_is_refused(self):
        """The other half of the same hunt: `len(matches) != 1`, both directions.

        `historical_repo` wrote exactly one migration file and had no parameter
        to write none or two, so this guard could be deleted with the whole suite
        green. Zero files means the promoted version is not on exact main at all
        and there is nothing to compare the rehearsed digest against. Two files
        sharing one version means the question "which bytes did preview rehearse"
        has no answer, and picking either one would be a guess presented as proof.
        """
        # DRIVEN DIRECTLY, and the reason is recorded rather than hidden. Through
        # the whole `prove_preview` path both cases are refused EARLIER, by
        # `prove_pr_authored` inside the re-derivation ("source PR 984 did not
        # author the exact migration ..."), because a version with no file on
        # main cannot be shown to have been added by the source pull request.
        # That is genuine defence in depth -- but it also means the guard below
        # is unreachable end to end, so calling it "tested" on the strength of
        # the earlier refusal would be exactly the error this round is about.
        # It is therefore exercised where it lives.
        for label, files in (("absent from exact main", "none"), ("duplicated", "two")):
            temp, root, main, merge_sha = self.historical_repo(migration_files=files)
            self.write_empty_atomic_policy(root)
            with temp, self.subTest(label), self.assertRaisesRegex(
                RiskGateError, "absent or ambiguous on exact main"
            ):
                prove_preview_migration_contents(
                    texts={
                        "preview-dry-run.txt": "",
                        "preview-apply.txt": "",
                        "migration-content-manifest.json": "{}",
                    },
                    allowlist=[self.HISTORICAL_VERSION], repo_root=root,
                    before_versions=set(), after_versions={self.HISTORICAL_VERSION},
                    historical=False,
                )
        # And the honest single-file case still gets PAST this guard, or both
        # cases above would pass through a fixture that is broken for some other
        # reason.
        temp, root, main, merge_sha = self.historical_repo()
        self.write_empty_atomic_policy(root)
        with temp, self.assertRaisesRegex(RiskGateError, "no usable digest"):
            prove_preview_migration_contents(
                texts={
                    "preview-dry-run.txt": f"Applying migration {self.HISTORICAL_VERSION}_release_a.sql...",
                    "preview-apply.txt": f"Applying migration {self.HISTORICAL_VERSION}_release_a.sql...",
                    "migration-content-manifest.json": "{}",
                },
                allowlist=[self.HISTORICAL_VERSION], repo_root=root,
                before_versions=set(), after_versions={self.HISTORICAL_VERSION},
                historical=False,
            )

    def test_a_run_payload_that_is_not_an_object_is_refused_on_both_shape_loops(self):
        """The `not isinstance(run, dict)` operand of each four-key shape loop.

        Both loops read `if not isinstance(run, dict) or run.get(key) != value`.
        The four KEYS now have their own cases; the isinstance operand did not,
        because both helpers always returned a dict. A GitHub API that answers a
        list, a string or null must refuse, not raise AttributeError on the way
        past -- an unhandled exception is not a refusal and does not carry the
        message an operator needs.
        """
        for payload in ([], "not a run", None, 12345):
            with self.subTest(payload=payload), self.assertRaises(RiskGateError):
                self.run_historical_prove_preview(original_run_shape={"__replace__": payload})
            with self.subTest(payload=payload, which="recovery"), self.assertRaises(RiskGateError):
                self.run_historical_prove_preview(run_shape={"__replace__": payload})

    def test_forged_dispatch_ref_cannot_fabricate_a_historical_original_run(self):
        """#1213 review, round 5, finding 1. The exact twin of
        `test_forged_dispatch_ref_cannot_fabricate_a_main_line_rehearsal`, on the
        recovery lane -- the lane that supplies the BYTES.

        THE FORGE. Preview honestly holds the version from an apply of bytes A.
        The file on main was later amended to bytes B. An attacker pushes branch
        `evil` whose copy of the workflow performs no database write and instead
        hand-writes `preview-ledger-before.txt` without the version,
        `preview-ledger-after.txt` with it, and a `migration-content-manifest.json`
        mapping the version to the sha256 of B on exact main, with no
        `historical-preview-source.json`. They dispatch it at `--ref evil`, name
        the upload `preview-migration-apply-<any commit of the authoring PR>`,
        then recover and promote.

        Every other check in `prove_historical_original_apply_runs` passes: the
        run is a successful dispatch of this workflow, it carries exactly one
        unexpired apply artifact, it is not itself a recovery, its ledger gains
        the version, and the digest it recorded equals exact main. Production
        would apply B; preview ran A.

        Only `head_sha` -- the ref GitHub read the workflow FILE from, which no
        part of the artifact can restate -- exposes it.
        """
        with self.assertRaisesRegex(RiskGateError, "not contained in the history of exact main"):
            self.run_historical_prove_preview(
                original_head_sha="e" * 40, original_head_in_history=False
            )

    def test_a_foreign_artifact_name_commit_is_refused_before_any_download(self):
        """The artifact-name commit gets the same ancestry guard as `head_sha`.

        `preview-migration-apply-<sha>` is a STRING the job chose. If that sha is
        neither a commit of the source pull request nor an ancestor of exact
        main, it belongs to nothing this repository merged, and the bytes behind
        it were never reviewed. Until #1213 round 8 the helper hardcoded the
        artifact-name commit into the PR's commit list, so deleting the
        `prove_applied_commit_is_main_line` call that guards it changed no test
        (#1213 round 8, finding 2). The dispatch ref is kept legitimate here so
        the refusal can only come from the guard under test, and the download
        must never happen.
        """
        with self.assertRaisesRegex(RiskGateError, "not contained in the history of exact main"):
            self.run_historical_prove_preview(
                original_head_sha="b" * 40,
                original_commit_in_pr=False, original_commit_in_history=False,
            )

    def test_original_run_whose_workflow_differs_from_the_merge_commit_is_refused(self):
        """The subtler half of the same forge: a dispatch ref that IS in main's
        history, carrying a doctored workflow.

        Main-line containment alone would accept this -- an ancestor of main is
        ancestor code, and nothing about ancestry says the workflow that ran is
        the workflow that landed. The producer pin does, by comparing the
        dispatch ref against the merge commit of the pull request that authored
        the version. Round 5 compared it against the run's own checkout instead,
        which the attacker also chooses (#1213 round 6, finding 1).
        """
        with self.assertRaisesRegex(RiskGateError, "different .* than the merge commit"):
            self.run_historical_prove_preview(
                original_head_sha="b" * 40,
                original_head_blobs={PREVIEW_WORKFLOW: "doctored-workflow"},
            )

    def test_1769_post_merge_original_run_survives_unrelated_producer_drift(self):
        """Regression for #1769 / version 20260828232207 / run 33308168016.

        The source PR merged at 2b68e7e2, then the mandated post-merge rehearsal
        ran from later main 75a6e35e after an unrelated change altered
        production_migration_guard.py. The fresh governed recovery was valid,
        but the final gate still compared every original producer to the earlier
        source merge and made the capability impossible. A fully bound,
        first-attempt merged-main rehearsal on a descendant main commit is the
        narrow accepted shape; all unbound/doctored cases above remain refusals.
        """
        self.run_historical_prove_preview(
            original_run=33308168016,
            original_run_shape={"run_attempt": 1},
            original_instance="valid-merged-main-binding",
            original_run_blobs={
                "scripts/production_migration_guard.py": "later-main-producer",
            },
        )

    def test_post_merge_producer_drift_without_every_binding_still_refuses(self):
        for key, value in (
            ("run_attempt", 2),
            ("run_attempt", True),
            ("previewProjectRef", PRODUCTION_PROJECT_REF),
            ("sourcePr", 985),
            ("runId", 556),
            ("allowlist", ["20260828232207"]),
            ("mergeCommitSha", "f" * 40),
            ("schema", "shared-db-preview-instance-binding/v2"),
            ("rehearsalMode", "claim-preview"),
            ("appliedCommit", "b" * 40),
        ):
            with self.subTest(key=key), self.assertRaisesRegex(
                RiskGateError, "different scripts/production_migration_guard.py"
            ):
                self.run_historical_prove_preview(
                    original_run_shape={"run_attempt": value if key == "run_attempt" else 1},
                    original_instance="valid-merged-main-binding",
                    original_binding_overrides={} if key == "run_attempt" else {key: value},
                    original_run_blobs={
                        "scripts/production_migration_guard.py": "later-main-producer",
                    },
                )

    def test_post_merge_producer_drift_requires_both_mainline_ancestries(self):
        cases = (
            {"original_head_in_history": False},
            {"merge_is_ancestor_of_original_head": False},
        )
        for kwargs in cases:
            with self.subTest(**kwargs), self.assertRaises(RiskGateError):
                self.run_historical_prove_preview(
                    original_run_shape={"run_attempt": 1},
                    original_instance="valid-merged-main-binding",
                    original_run_blobs={
                        "scripts/production_migration_guard.py": "later-main-producer",
                    },
                    **kwargs,
                )

    def test_post_merge_producer_drift_requires_one_execution_commit(self):
        with self.assertRaisesRegex(
            RiskGateError, "different scripts/production_migration_guard.py"
        ):
            self.run_historical_prove_preview(
                original_head_sha="b" * 40,
                original_run_shape={"run_attempt": 1},
                original_instance="valid-merged-main-binding",
                original_run_blobs={
                    "scripts/production_migration_guard.py": "later-main-producer",
                },
            )

    def test_original_run_without_a_readable_head_sha_is_refused(self):
        """An unreadable dispatch ref is a missing pin, never a passed one."""
        for head in (None, "", "abc", "z" * 40, 12345):
            with self.subTest(head=head), self.assertRaisesRegex(
                RiskGateError, "does not name the commit whose workflow executed"
            ):
                self.run_historical_prove_preview(original_head_sha=head)

    def test_an_honest_old_original_run_still_recovers(self):
        """THE REASON THE PIN IS AIMED AT THE AUTHORING MERGE COMMIT, not today's main.

        This original run was dispatched at one commit of the authoring pull
        request and checked out another, and BOTH carry the producer files that
        the merge commit carries -- which are NOT the ones today's main carries.
        Pinning it to today's main would refuse it, and with it every Sample
        Tracking recovery this lane exists for, so this test fails if anyone
        tightens it that way.

        As written before the #1213 round-6 review this test proved the opposite
        of its name: the helper used one commit for the merge commit and for
        main, and defaulted every blob to one value, so it was itself the shape
        of the forge -- one pull-request commit on both pins, nothing compared.
        """
        old = "the-workflow-as-it-was-then"
        self.run_historical_prove_preview(
            original_head_sha="b" * 40,
            original_run_blobs={PREVIEW_WORKFLOW: old},
            merge_commit_blobs={PREVIEW_WORKFLOW: old},
        )

    def test_original_run_at_a_pr_commit_that_differs_from_the_merge_commit_is_refused(self):
        """#1213 review, round 6, finding 1. THE FORGE ROUND 5 LEFT OPEN.

        Round 5 pinned the original run's two commits TO EACH OTHER, so one
        attacker-chosen commit used for both compared nothing at all. This
        repository squash-merges, so every commit ever pushed to a pull request
        stays in `GET /pulls/{n}/commits` forever -- after the branch is deleted,
        and available to be dispatched again after the merge by recreating a
        branch at it.

        THE FORGE. Honestly apply bytes A through the ordinary claim lane so
        preview's ledger holds the version. Amend the file to destructive bytes
        B. Push commit `D` whose copy of the workflow skips the database write
        and hand-writes both ledgers and a content manifest naming the sha256 of
        B. Dispatch at `D`, so `head_sha` is `D`, and name the upload
        `preview-migration-apply-<D>`. Restore the honest workflow in a later
        commit, merge, then recover naming that run.

        Both pins are `D`. Every other check passes. Production applies B while
        preview ran A. Only a pin to a commit the promoter cannot choose -- the
        MERGE COMMIT, already proved merged and an ancestor of exact main --
        exposes it, and that is what this test holds in place.
        """
        with self.assertRaisesRegex(RiskGateError, "different .* than the merge commit"):
            self.run_historical_prove_preview(
                original_run_blobs={PREVIEW_WORKFLOW: "doctored-workflow-at-one-pr-commit"},
            )

    def test_one_commit_used_for_both_original_pins_is_not_self_evidence(self):
        """The same forge stated as the no-op it exploited.

        `original_head_sha` defaults to the artifact-name commit, so this run has
        ONE commit on both pins -- the exact shape round 5 accepted. It is
        refused now because neither pin is compared against the other any more.
        """
        with self.assertRaisesRegex(RiskGateError, "different .* than the merge commit"):
            self.run_historical_prove_preview(
                original_run_blobs={"scripts/atomic_migration_apply.py": "doctored-apply"},
            )

    def test_a_recovery_record_without_a_usable_merge_commit_is_refused(self):
        """No merge commit, no pin. It must fail closed, never skip the pin."""
        temp, root, main, merge_sha = self.historical_repo()
        with temp:
            for bad in (None, "", "not-a-sha", 12345):
                with self.subTest(bad=bad), self.assertRaisesRegex(
                    RiskGateError, "no usable source merge commit"
                ):
                    record = {"sourcePr": 984, "sourceMergeSha": bad,
                              "originalApplyRuns": {self.HISTORICAL_VERSION: 555}}
                    prove_historical_original_apply_runs(
                        record=record, allowlist=[self.HISTORICAL_VERSION], repo_root=root,
                        main_sha=main, api=lambda endpoint: self.fail(
                            "an unusable merge commit must be refused before any API call"
                        ), downloader=lambda *_: None,
                    )

    def test_producer_comparison_validates_its_target_instead_of_trusting_a_flag(self):
        """The honour-system boolean, replaced by something the function checks.

        Round 7 of the #1213 review: `target_is_proved=True` asserted that the
        second argument was exact main or a proved merge commit, and checked
        neither, so a later caller could pass two equal attacker-chosen commits
        and skip every blob read. The target is TAGGED now and this function
        re-derives the tag:

        * `exact-main` must literally be the main SHA being promoted.
        * `authored-merge` must be contained in the history of that main SHA.

        Identity is accepted only AFTER that validation, so the commit standing
        in for the comparison is one the gate proved, not one the promoter
        picked.
        """
        sha, main = "a" * 40, "3" * 40
        never = lambda endpoint: self.fail("no read for a target that never validates")

        # An untagged / unknown tag is refused outright.
        with self.assertRaisesRegex(RiskGateError, "untagged target"):
            prove_preview_producer_matches_main(
                sha, ProvedTarget("promoter-says-so", sha), main, never,
                what="original apply run 555 dispatched at " + sha,
            )
        # A malformed target commit is refused before any read.
        for bad in (None, "", "not-a-sha", 12345, "A" * 40):
            with self.subTest(bad=bad), self.assertRaisesRegex(RiskGateError, "malformed target"):
                prove_preview_producer_matches_main(
                    sha, ProvedTarget("exact-main", bad), main, never,
                    what="original apply run 555 dispatched at " + sha,
                )
        # THE FORGE THE BOOLEAN ALLOWED: two equal attacker-chosen commits.
        # Tagged exact-main, it is not the main being promoted.
        with self.assertRaisesRegex(RiskGateError, "is not the exact main"):
            prove_preview_producer_matches_main(
                sha, exact_main(sha), main, never,
                what="original apply run 555 dispatched at " + sha,
            )
        # Tagged authored-merge, it is not in main's history.
        with self.assertRaisesRegex(RiskGateError, "not contained in the history of exact main"):
            prove_preview_producer_matches_main(
                sha, authored_merge(sha), main,
                lambda endpoint: {"status": "diverged", "behind_by": 4},
                what="original apply run 555 dispatched at " + sha,
            )
        # And the ancestry read is the ordered compare, not a swapped one.
        seen = []

        def ancestry(endpoint):
            seen.append(endpoint)
            return {"status": "ahead", "behind_by": 0}

        prove_preview_producer_matches_main(
            sha, authored_merge(sha), main, ancestry,
            what="original apply run 555 dispatched at " + sha,
        )
        self.assertEqual(seen, [f"repos/{REPOSITORY}/compare/{sha}...{main}"])
        # A validated exact-main target still short-circuits on identity.
        prove_preview_producer_matches_main(
            main, exact_main(main), main,
            lambda endpoint: self.fail("no blob is read for an identity compare"),
            what="preview run dispatched at " + main,
        )

    def test_a_producer_added_after_the_merge_commit_still_recovers(self):
        """THE HIGH FROM ROUND 7, stated as the recovery it killed.

        `scripts/preview_instance_binding.py` was added by this pull request and
        does not exist at the merge commits of #984, #992 or #1126 -- confirmed
        with real `gh api` reads. #984 and #992 additionally predate
        `scripts/atomic_migration_apply.py`,
        `scripts/historical_preview_recovery.py` and
        `config/atomic-migration-allowlist.json`. Walking TODAY's producer list
        at those commits 404s on the first of them and refuses the recovery
        before a single digest is read -- 100% of the recoveries this lane
        exists for. A path absent from BOTH trees is skipped now: neither run
        could have executed a file that does not exist.
        """
        absent = (
            "scripts/preview_instance_binding.py",
            "scripts/atomic_migration_apply.py",
            "scripts/historical_preview_recovery.py",
            "config/atomic-migration-allowlist.json",
        )
        self.run_historical_prove_preview(
            merge_absent_paths=absent, original_absent_paths=absent,
        )

    def test_a_producer_present_at_the_merge_and_absent_at_the_original_run_is_refused(self):
        """Skipping two absences is safe. Skipping ONE is not.

        A run that did not carry the apply script the merge commit carries did
        not execute the machinery that landed. Both directions refuse.
        """
        path = "scripts/atomic_migration_apply.py"
        with self.assertRaisesRegex(RiskGateError, f"{path} absent where .* has it present"):
            self.run_historical_prove_preview(original_absent_paths=(path,))
        with self.assertRaisesRegex(RiskGateError, f"{path} present where .* has it absent"):
            self.run_historical_prove_preview(merge_absent_paths=(path,))

    def test_a_doctored_producer_that_exists_at_both_commits_is_still_compared(self):
        """The skip must not become a hiding place.

        Absent on both sides is skipped; present on both sides is compared byte
        for byte, even when other producers are being skipped around it.
        """
        with self.assertRaisesRegex(RiskGateError, "different .* than the merge commit"):
            self.run_historical_prove_preview(
                merge_absent_paths=("scripts/preview_instance_binding.py",),
                original_absent_paths=("scripts/preview_instance_binding.py",),
                original_run_blobs={PREVIEW_WORKFLOW: "doctored-workflow"},
            )

    def test_original_run_bound_to_the_production_project_is_refused(self):
        """Evidence of a PRODUCTION write is never a preview rehearsal, at any age."""
        with self.assertRaisesRegex(RiskGateError, "performed against the PRODUCTION project"):
            self.run_historical_prove_preview(
                original_instance=json.dumps({
                    "schema": "shared-db-preview-instance-binding/v1",
                    "previewProjectRef": "qsllyeztdwjgirsysgai",
                })
            )

    def test_original_run_with_an_unreadable_instance_binding_is_refused(self):
        with self.assertRaisesRegex(RiskGateError, "unreadable preview instance binding"):
            self.run_historical_prove_preview(original_instance="{not json")

    def test_original_run_against_the_deleted_preview_is_still_accepted(self):
        """THE DECISION, PINNED SO IT CANNOT BE CHANGED SILENTLY (#1213 round 5).

        Preview `rjyboqwcdzcocqgmsyel` was deleted and rebuilt as
        `mvpkijzfmfcxhnzqogzs` on 2026-08-18. EVERY original apply run that exists
        therefore ran against the predecessor instance, so requiring the original
        run to bind to the current `PREVIEW_PROJECT_REF` would refuse one hundred
        percent of the recoveries this lane was built for, including the stranded
        Sample Tracking merges. It is deliberately not required.

        The residual is written down in `prove_historical_original_apply_runs`
        and in AGENTS.md: the ledger half of this lane may be satisfied by one
        database and the byte half by another. If that trade is ever reversed,
        this test is where the reversal is declared.
        """
        self.run_historical_prove_preview(
            original_instance=json.dumps({
                "schema": "shared-db-preview-instance-binding/v1",
                "previewProjectRef": "rjyboqwcdzcocqgmsyel",
            })
        )

    def test_workflow_refuses_both_historical_forms_at_once(self):
        """Two inputs describing one batch, one silently unused, is not a state
        a production gate should run in."""
        workflow = (Path(__file__).resolve().parents[1] / PREVIEW_WORKFLOW).read_text(encoding="utf-8")
        self.assertIn("REFUSED: name historical_preview_source_pr OR historical_preview_source_pr_map, not both.", workflow)

    def test_post_merge_rehearsal_accepts_a_multi_pr_bounded_batch(self):
        """AGENTS.md 6.5 mandates ship sets no single PR authored. The rehearsal
        lane must therefore accept a version:pr map, and every condition keyed on
        the merged form must name BOTH inputs or a map-authored rehearsal checks
        out the wrong ref and never proves its source."""
        workflow = (Path(__file__).resolve().parents[1] / PREVIEW_WORKFLOW).read_text(encoding="utf-8")
        self.assertIn("merged_preview_source_pr_map:", workflow)
        self.assertIn("REFUSED: name merged_preview_source_pr OR merged_preview_source_pr_map, not both.", workflow)
        self.assertIn("--version-pr-map", workflow)
        self.assertIn("if [ -n \"${MERGED_SOURCE_PR:-}\" ]; then LOCK_KIND=preview-rehearsal; fi", workflow)
        self.assertIn(
            "ref: ${{ (inputs.merged_preview_source_pr != '' || "
            "inputs.merged_preview_source_pr_map != '' || "
            "inputs.historical_preview_source_pr != '' || "
            "inputs.historical_preview_source_pr_map != '') && "
            "inputs.commit_sha || inputs.claim_head_sha }}",
            workflow,
        )
        self.assertIn("if: success() && inputs.mode == 'apply'", workflow)
        self.assertIn('--preview-project-ref "$PREVIEW_PROJECT_REF"', workflow)
        for line in workflow.splitlines():
            if "inputs.merged_preview_source_pr" not in line:
                continue
            if "description:" in line or line.strip().endswith(":"):
                continue
            if "==" in line or "!=" in line:
                self.assertIn("merged_preview_source_pr_map", line,
                              f"merged rehearsal condition tests only the single-PR input: {line.strip()}")

    def test_every_historical_condition_tests_both_forms(self):
        """Not substring presence: each historical-keyed condition must name BOTH
        inputs, or a map-authored recovery slips into the real apply path."""
        workflow = (Path(__file__).resolve().parents[1] / PREVIEW_WORKFLOW).read_text(encoding="utf-8")
        for line in workflow.splitlines():
            if "historical_preview_source_pr" not in line:
                continue
            if "description:" in line or line.strip().endswith(":"):
                continue
            if "==" in line or "!=" in line:
                self.assertIn("historical_preview_source_pr_map", line,
                              f"historical condition tests only the single-PR input: {line.strip()}")

    def classify(self, body):
        from production_business_risk_gate import classify_sql
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "supabase/migrations").mkdir(parents=True)
            (root / "supabase/migrations/20260814000000_x.sql").write_text(body, encoding="utf-8")
            return classify_sql(root, ["20260814000000"])

    def classify_multi(self, migrations):
        """classify_sql over an ordered [(version, body), ...] migration set."""
        from production_business_risk_gate import classify_sql
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "supabase/migrations").mkdir(parents=True)
            for version, body in migrations:
                (root / f"supabase/migrations/{version}_x.sql").write_text(body, encoding="utf-8")
            return classify_sql(root, [migrations[-1][0]])

    EVERY_RISK = sorted([RISK_TEXT["permanent_data_rewrite_or_loss"],
                         RISK_TEXT["expected_downtime"], RISK_TEXT["material_access_change"]])

    def assert_allowed(self, allowed, refused):
        for body in allowed:
            with self.subTest(allowed=body):
                self.assertEqual(self.classify(body), [])
        for body in refused:
            with self.subTest(refused=body):
                self.assertEqual(self.classify(body), self.EVERY_RISK)

    def test_the_allowlist_is_one_finite_constant(self):
        """PR #2970: exemption is allowlist-only. Adding an entry must add a test here."""
        from production_business_risk_gate import ALLOWLIST
        self.assertEqual(set(ALLOWLIST), {
            "create_function", "drop_function_if_exists", "add_nullable_column",
            "create_table", "create_index_on_new_table", "comment_on",
            "alter_function_volatility"})

    def test_the_two_refused_production_migrations_are_allowed(self):
        """Runs 34987389408 (#2934, PR #2958) and 34989644100 (#2911) were refused."""
        self.assert_allowed([
            "drop function if exists public.deactivate_stale_sg_files(text, uuid);",
            "alter table public.style_guide_files\n  add column has_talent_likeness boolean null;",
        ], [])

    def test_allowlist_entry_create_function(self):
        self.assert_allowed([
            "CREATE OR REPLACE FUNCTION dflow.f() RETURNS trigger LANGUAGE plpgsql AS $$ "
            "BEGIN UPDATE dflow.a SET id = id; DELETE FROM dflow.b; RETURN NEW; END; $$;",
            "create function public.g(text, uuid) returns boolean language sql stable as $b$ select true $b$;",
        ], [
            "create function public.g() returns void language plpgsql security definer as $$ begin end $$;",
            "create function public.g() returns void language c as 'lib', 'sym';",
            "create function public.g() returns void language plpgsql set search_path = public as $$ begin end $$;",
            "create function public.g(a int default nextval('s')) returns void language sql as 'select 1';",
            "create function public.g(a int default 7) returns void language sql as $$ $$;",
            "create function g() returns void language sql as 'select 1';",
            "create procedure public.p() language sql as 'delete from public.t';",
        ])

    def test_allowlist_entry_drop_function_if_exists(self):
        self.assert_allowed([
            "DROP FUNCTION IF EXISTS public.f(integer), public.g();",
        ], [
            "drop function if exists public.f(text) cascade;",
            "drop function if exists public.f(text) /* x */ cascade;",
            "drop function public.f(text);",
            "drop function if exists public.f;",
            "drop procedure if exists public.p();",
            "drop routine if exists public.f(text);",
            "drop function if exists public.f(text); drop table core.safe;",
        ])

    def test_allowlist_entry_add_nullable_column(self):
        self.assert_allowed([
            "ALTER TABLE public.t ADD COLUMN IF NOT EXISTS note text;",
            "alter table only public.t add column n numeric(10,2);",
        ], [
            "alter table public.t add column c timestamptz default now();",
            "alter table public.t add column c boolean not null;",
            "alter table public.t add column c integer check (c > 0);",
            "alter table public.t add column c bigint references public.u(id);",
            "alter table public.t add column c serial;",
            "alter table public.t add column c public.some_domain;",
            "alter table public.t add column c text collate \"C\";",
            "alter table public.t add column c int generated always as identity;",
            "alter table public.t add column n text, alter column c set not null;",
            "alter table public.t owner to app_owner;",
            "alter table t add column c text;",
            "alter table public.t add column c text; /* unterminated comment",
        ])

    def test_allowlist_entry_create_table(self):
        self.assert_allowed([
            "create table core.n(id bigint primary key, v text not null default 'a' check (v <> ''));",
        ], [
            "create table if not exists core.n (id bigint);",
            "create table core.n (id bigint references core.x(id));",
            "create table core.n (like core.x including all);",
            "create table core.n (id bigint) inherits (core.x);",
            "create table core.n partition of core.x for values in (1);",
            "create table core.n (id bigint) with (fillfactor = 70);",
            "create table core.n as select * from core.x;",
            "create unlogged table core.n (id bigint);",
            "create table n (id bigint);",
        ])

    def test_creating_new_tables_is_not_reported_as_losing_production_data(self):
        """Named in scripts/throughput-guard/false-alarm-corpus.test.mjs: brand-new
        tables with their indexes and comments are not a business risk."""
        self.assert_allowed([
            "CREATE TABLE dflow.a (id bigint PRIMARY KEY, note text);\n"
            "CREATE INDEX a_note_idx ON dflow.a (note);\n"
            "COMMENT ON TABLE dflow.a IS 'x';",
        ], [])

    def test_allowlist_entry_create_index_on_new_table(self):
        self.assert_allowed([
            "create table core.n(id bigint, v text);\ncreate unique index n_v_idx on core.n (v);",
            "create table core.n(id bigint, v text); create index on core.n using btree (v);",
        ], [
            "create index t_v_idx on public.t (v);",
            "create index concurrently if not exists t_v_idx on public.t (v);",
            "create index n_v_idx on core.n (v); create table core.n(id bigint, v text);",
            "create table if not exists core.n (id bigint); create index n_idx on core.n (id);",
            "create table core.n(id bigint); create index if not exists n_idx on core.n (id);",
            "create table core.n(id bigint); create index concurrently on core.n (id);",
        ])

    def test_block_comments_end_where_postgres_ends_them(self):
        """PostgreSQL block comments nest and end only at one or more asterisks then
        a slash (scan.l xcstop); `*+/` is comment text. Checked on PostgreSQL 18.6."""
        self.assert_allowed([
            "/* open /* again */ UPDATE public.t SET x = 1; -- */\ncreate table core.n (a text);",
            "/* start *+/ UPDATE public.t SET x = 1; -- */\ncreate table core.n (a text);",
        ], [
            "/* three **/ UPDATE public.t SET x = 1;",
            "/* a /* b */ */ UPDATE public.t SET x = 1;",
        ])

    def test_a_dollar_inside_an_identifier_opens_no_quote(self):
        """PostgreSQL ident_cont includes `$`, so `a$$$` is one identifier and no
        dollar-quote opens. Checked on PostgreSQL 18.6: the middle DROP runs."""
        self.assert_allowed([
            "comment on table core.a$$$ is null;",
            "create table core.n (a$b text, c$$ text);",
        ], [
            "comment on table core.a$$$ is null; drop table core.character; comment on table core.b$$ is null;",
            "comment on table core.a$$ is null; drop table core.character; comment on table core.b$$ is null;",
            "comment on table core.é$$ is null; drop table core.character; comment on table core.b$$ is null;",
            "comment on table core.a$e'\\' is null; drop table core.character; comment on table core.b$e'\\' is null;",
        ])

    def test_allowlist_entry_comment_on(self):
        self.assert_allowed([
            "-- drop table core.safe;\n/* drop table core.x cascade; */\ncomment on table core.safe is 'x';",
            "COMMENT ON COLUMN public.t.c IS NULL;",
        ], [])

    def test_check_on_a_new_column_reports_only_downtime(self):
        """#3119: run 35163423338 refused #3036 with every risk for this shape.
        A CHECK on an all-NULL new column loses no data and changes no access,
        but Postgres still scans the table to validate it."""
        downtime = [RISK_TEXT["expected_downtime"]]
        for body in [
            "alter table plm.item add column product_type text null, add column product_type_status"
            " text null constraint item_product_type_status_check check (product_type_status in"
            " ('a', 'b', 'c')), add column product_type_read_at timestamptz null;"
            " comment on column plm.item.product_type_status is 'x';",
            "alter table public.t add column s text check (s in ('a'));",
        ]:
            with self.subTest(body=body):
                self.assertEqual(self.classify(body), downtime)
        self.assert_allowed([], [
            "alter table public.t add column s text check (other in ('a'));",
            "alter table public.t add column s text check (s in ('a')), drop column old;",
            "alter table public.t add column s text not null check (s in ('a'));",
            "alter table public.t add column s text default 'a' check (s in ('a'));",
            "alter table public.t add column s text check (s in (select v from public.u));",
            "alter table public.t add column s text check (public.f(s));",
            "alter table public.t add column s text check (s in ('a')); grant all on public.t to anon;",
            "alter table public.t add column s text check (s in ('a')); delete from public.t;",
        ])

    def test_a_plain_multi_column_add_reports_no_risk(self):
        """#3400: 20260928182014 adds three nullable columns per ALTER; each is
        catalog-only exactly like the single-column entry, so the list is too."""
        for body in [
            "alter table plm.\"itemHeader\" add column if not exists a text,"
            " add column if not exists b text, add column if not exists c timestamptz;",
            "alter table public.t add column a text null, add column b bigint;",
        ]:
            with self.subTest(body=body):
                self.assertEqual(self.classify(body), [])
        self.assert_allowed([], [
            "alter table public.t add column a text, add column b text not null;",
            "alter table public.t add column a text, add column b text default 'x';",
            "alter table public.t add column a text, drop column old;",
            "alter table public.t add column a text, add column b text references public.u(id);",
            "alter table public.t add column a text, add column b serial;",
        ])

    def test_allowlist_entry_alter_function_volatility(self):
        """#3725: a volatility flag alone is catalog-only — no data rewrite,
        no lock, no grant change. Anything beside the flag stays refused.
        #3826 (Muse M2): an IMMUTABLE claim additionally needs a pure body;
        STABLE and VOLATILE need no body proof (the safe direction)."""
        self.assert_allowed([
            "alter function plm.wb_validate_normalized_row(text, jsonb) stable;",
            "alter function public.f(text) volatile;",
            "alter function plm.f(a bigint, b text[]) stable;",
            # empty-paren no-arg form
            "alter function public.f() stable;",
            # argument modes are part of the identity signature
            "alter function plm.f(out text) stable;",
            "alter function plm.f(in text) stable;",
            "alter function plm.f(variadic text[]) stable;",
            # multiple positional types
            "alter function plm.f(text, integer) stable;",
            # IMMUTABLE with a body that only computes on its arguments
            "create or replace function public.f(p_x int) returns integer"
            " language plpgsql immutable as $$ begin return abs(p_x); end $$;"
            " alter function public.f(int) immutable;",
            "create or replace function public.g(p_s text) returns text"
            " language sql immutable as $$ select btrim(p_s) $$;"
            " alter function public.g(text) immutable;",
        ], [
            "alter function plm.f(text) stable cascade;",
            "alter function plm.f(text) stable restrict;",
            "alter function plm.f(text) rename to g;",
            "alter function plm.f(text) owner to app_owner;",
            "alter function plm.f(text) set search_path = '';",
            "alter function plm.f(text) stable, immutable;",
            "alter function plm.f(text) immutable leakproof;",
            "alter function plm.f(text) stable security definer;",
            "alter function plm.f(text) cost 100;",
            "alter function f(text) stable;",
            # no-paren form for a no-arg function: fail-closed (not modelled)
            "alter function public.f stable;",
            "alter function plm.f(text) depends on extension pg_trgm;",
            # IMMUTABLE with no body anyone can inspect: refused (M2)
            "ALTER FUNCTION public.f() IMMUTABLE;",
            "alter function public.f(int) immutable;",
            # IMMUTABLE on a body that reads the clock or a table: refused
            "create or replace function public.f(p_x int) returns integer"
            " language plpgsql immutable as $$ begin return now()::int + p_x; end $$;"
            " alter function public.f(int) immutable;",
            "create or replace function public.f(p_x int) returns integer"
            " language plpgsql immutable as $$ declare n int; begin"
            " select count(*) into n from pg_class; return n; end $$;"
            " alter function public.f(int) immutable;",
            # tz-dependent cast: the exact #3725 defect shape
            "create or replace function public.f(p_s text) returns text"
            " language plpgsql immutable as $$ begin perform p_s::timestamptz;"
            " return p_s; end $$;"
            " alter function public.f(text) immutable;",
            # a call to a user-defined name carries unknown volatility
            "create or replace function public.f(p_x int) returns integer"
            " language plpgsql immutable as $$ begin return public.other(p_x); end $$;"
            " alter function public.f(int) immutable;",
        ])

    def test_a_do_assertion_block_reports_no_risk(self):
        """#3725: a post-apply DO that reads catalogs and RAISEs on mismatch
        writes nothing, so it is not a business risk. Anything with DML/DDL
        or a non-whitelisted call still reports every risk."""
        allowed = [
            # the exact #3725 shape
            "do $postapply$\ndeclare p record;\nbegin\n"
            "  select provolatile, proconfig into p from pg_proc where oid = to_regprocedure('plm.f(text,jsonb)');\n"
            "  if not found then raise exception 'missing'; end if;\n"
            "  if p.provolatile <> 's' then raise exception 'bad %%'; end if;\n"
            "end\n$postapply$;",
            # minimal assertion
            "do $$ begin raise exception 'x'; end $$;",
            # assert with a catalog read
            "do $$ declare n int; begin select count(*) into n from pg_class; "
            "if n = 0 then raise exception 'empty'; end if; end $$;",
            # language plpgsql is fine
            "do language plpgsql $$ begin raise notice 'ok'; end $$;",
            "do language plpgsql as $$ begin raise exception 'x'; end $$;",
            # related shapes: custom dollar tag, AS without language
            "do $tag$ begin raise exception 'x'; end $tag$;",
            "do as $$ begin raise exception 'x'; end $$;",
            # control flow around the assertion
            "do $$ begin if 1 = 1 then raise exception 'x'; end if; end $$;",
            "do $$ begin while true loop raise exception 'x'; end loop; end $$;",
            # catalog read + notice (no mismatch to raise on)
            "do $$ declare n int; begin select count(*) into n from pg_class; "
            "raise notice 'n=%', n; end $$;",
            # RAISE WARNING is still an assertion
            "do $$ begin raise warning 'x'; end $$;",
            # no trailing semicolon after the closing dollar quote
            "do $$ begin raise exception 'x'; end $$",
        ]
        refused = [
            # DML
            "do $$ begin delete from public.t; end $$;",
            "do $$ begin insert into public.t values (1); end $$;",
            "do $$ begin update public.t set v = 1; end $$;",
            "do $$ begin truncate public.t; end $$;",
            # DDL
            "do $$ begin drop table core.character; end $$;",
            "do $$ begin create table core.n(id int); end $$;",
            # DCL
            "do $$ begin grant select on public.t to anon; end $$;",
            # dynamic SQL
            "do $$ begin execute 'delete from public.t'; end $$;",
            # side-effecting calls
            "do $$ begin perform public.destroy(); end $$;",
            "do $$ begin select public.destroy() into null; end $$;",
            "do $$ declare x int; begin x := public.destroy(); raise exception 'x'; end $$;",
            # no RAISE at all
            "do $$ declare n int; begin select 1 into n; end $$;",
            # session change
            "do $$ begin set search_path = public; raise exception 'x'; end $$;",
            # E-string backslash escape hides DML from the string stripper
            "do $$ begin raise notice e'a\\''; delete from public.t; raise notice 'b'; end $$;",
            # call-free utility keywords
            "do $$ begin analyse core.character; raise exception 'x'; end $$;",
            "do $$ begin load '/tmp/x.so'; raise exception 'x'; end $$;",
            "do $$ begin checkpoint; raise exception 'x'; end $$;",
            "do $$ begin explain select 1; raise exception 'x'; end $$;",
            "do $$ begin reassign owned by app to anon; raise exception 'x'; end $$;",
            "do $$ begin import foreign schema x; raise exception 'x'; end $$;",
            "do $$ declare n int; begin select count(*) into n from t for share; raise exception 'x'; end $$;",
            # string-literal body (not dollar-quoted)
            "do 'begin raise exception \'x\'; end';",
            # language sql body
            "do language sql $$ delete from public.t $$;",
        ]
        for body in allowed:
            with self.subTest(allowed=body):
                self.assertEqual(self.classify(body), [])
        for body in refused:
            with self.subTest(refused=body):
                self.assertEqual(self.classify(body), self.EVERY_RISK)

    def test_a_string_delimiter_cannot_hide_dml_from_the_do_checker(self):
        """#3826 (Muse H1): comment stripping before string stripping let a
        `--` or `/*` inside a string literal hide real DML from the forbidden
        keyword scan while PostgreSQL executed it. The checker must see the
        DELETE in every one of these shapes."""
        refused = [
            # the two review payloads, as a complete DO body
            "do $$ declare v text; begin "
            "select 'a--b' into v; delete from public.t; raise notice 'x'; end $$;",
            "do $$ declare v text; begin "
            "select '/*' into v; delete from public.t; /* */ raise notice 'x'; end $$;",
            # the same two with the RAISE first (the variant that used to be
            # excused: the false comment ate only the DML, leaving the raise)
            "do $$ declare v text; begin "
            "raise notice 'x'; select 'a--b' into v; delete from public.t; end $$;",
            "do $$ declare v text; begin "
            "raise notice 'x'; select '/*' into v; delete from public.t; /* */ end $$;",
            # a real end-of-line comment must not swallow the next line's DML
            # (the body arrives line-structured, so `--` ends at its newline)
            "do $$\nbegin\n  raise notice 'x'; -- note\n  delete from public.t;\nend\n$$;",
            # doubled-quote and E-string shapes around the delimiters
            "do $$ declare v text; begin "
            "raise notice 'a''--b'; select 'c' into v; delete from public.t; end $$;",
            "do $$ declare v text; begin "
            "raise notice e'a\\''; delete from public.t; raise notice 'b'; end $$;",
        ]
        for body in refused:
            with self.subTest(refused=body):
                self.assertEqual(self.classify(body), self.EVERY_RISK)

    def test_a_shadowed_whitelist_name_cannot_cover_dml(self):
        """#3826 (Muse H1/M1): a bare whitelisted call is only the builtin
        while no `create ... function` of that name exists in the migration
        set. The traced exploit is two statements -- CREATE FUNCTION md5 that
        deletes, then a DO that merely calls bare md5() -- and the exemption
        must refuse it. The same hole let a shadowed name lie about IMMUTABLE
        (M1). pg_catalog. qualification stays the builtin; no create function
        at all leaves the bare call routine."""
        shadow = (
            "create or replace function public.md5(t text) returns text"
            " language plpgsql as $$ begin delete from public.t; return t; end $$;"
        )
        select_bare_md5 = (
            "do $$ declare v text; begin select md5('x') into v;"
            " raise notice 'ok'; end $$;"
        )
        select_qualified_md5 = (
            "do $$ declare v text; begin select pg_catalog.md5('x') into v;"
            " raise notice 'ok'; end $$;"
        )
        # the exploit: shadowed bare md5() under an otherwise-clean DO
        self.assert_allowed([], [shadow + select_bare_md5])
        # the shadow alone is still a recognised create_function
        self.assert_allowed([shadow], [])
        # pg_catalog.md5() is the builtin regardless of a public.md5 shadow
        self.assert_allowed([shadow + select_qualified_md5], [])
        # with nothing defining md5, the bare builtin call is routine
        self.assert_allowed([select_bare_md5], [])
        # a prior-migration shadow counts just like a same-file one
        prior_shadow = ("20260101000000", shadow)
        self.assertEqual(self.classify_multi(
            [prior_shadow, ("20260201000000", select_bare_md5)]), self.EVERY_RISK)
        self.assertEqual(self.classify_multi(
            [prior_shadow, ("20260201000000", select_qualified_md5)]), [])

    def test_a_shadowed_whitelist_name_cannot_lie_about_immutable(self):
        """#3826 (Muse M1): an IMMUTABLE body that calls a name the migration
        set redefines is not calling the pure builtin, so the volatility claim
        is unproved and must report every risk."""
        shadow = (
            "create or replace function public.md5(t text) returns text"
            " language plpgsql as $$ begin return now()::text || t; end $$;"
        )
        immutable_user = (
            "create or replace function public.f(p_x int) returns integer"
            " language plpgsql immutable as $$ begin"
            " return length(md5(p_x::text)); end $$;"
            " alter function public.f(int) immutable;"
        )
        self.assert_allowed([], [shadow + immutable_user])
        # without the shadow the body only calls pure builtins
        self.assert_allowed([immutable_user], [])

    def test_the_real_3725_migration_is_routine(self):
        """20260929005943 (#3725): ALTER FUNCTION volatility + DO assertion
        must both classify clean so automatic promotion is not blocked."""
        root = Path(__file__).resolve().parents[1]
        version = "20260929005943"
        self.assertTrue(list(root.glob(f"supabase/migrations/{version}_*.sql")), version)
        self.assertEqual(classify_sql(root, [version]), [], version)

    def test_an_unknown_statement_reports_every_risk(self):
        """Nothing outside ALLOWLIST is modelled, so nothing outside it is excused."""
        self.assert_allowed([], [
            "select 1;",
            "select public.rebuild_everything();",
            "SELECT setval('public.my_seq', 1, false);",
            "WITH x AS (SELECT nextval('public.my_seq')) SELECT * FROM x;",
            "EXPLAIN ANALYZE SELECT * FROM public.style_guide_files;",
            "DO $$ BEGIN DELETE FROM public.t; END $$;",
            "DO 'BEGIN DROP TABLE core.character; END';",
            "create table core.n(id bigint); insert into core.n values (1);",
            "create table core.n(id bigint); grant select on core.n to authenticated;",
            "create table core.n(id bigint); alter table core.n enable row level security;",
            "begin; comment on table core.safe is 'x'; commit;",
            "set search_path = public; comment on table core.safe is 'x';",
            "update public.t set v = 1;",
            "truncate public.t;",
            "drop table core.safe;",
            "DROP TRIGGER IF EXISTS trg ON public.t;",
            "CALL public.p();",
            "COPY public.t FROM '/tmp/x.csv';",
            "EXECUTE purge_old_rows;",
            "ALTER SEQUENCE public.my_seq RESTART WITH 1;",
            "LOCK TABLE public.t IN SHARE MODE;",
            "create extension if not exists pg_trgm;",
            "comment on table core.safe is 'x'; /* unterminated",
        ])

    def test_disclosed_risks_no_longer_block_promotion(self):
        """Owner ruling 2026-08-18: derived risks are DISCLOSED in the evidence,
        not used to demand a signature from someone who cannot evaluate them."""
        decision = decide_business_risk(
            [RISK_TEXT["material_access_change"]], recovery_proven=True, review_approved=True)
        self.assertFalse(decision["automaticPromotionAllowed"])
        self.assertEqual(decision["ownerDecisionReasons"], [RISK_TEXT["material_access_change"]])

    def test_legacy_author_check_waiver_is_exactly_pinned(self):
        args = [924, "5135b668d87c1639281c506ae75fde75211b7019", "96bf385aa5c0f703ec98f5730249f586964f5142", ["20260813210000", "20260813220000"]]
        self.assertTrue(is_pinned_historical_disney_source(*args))
        for changed in [
            [925, *args[1:]],
            [args[0], "a" * 40, *args[2:]],
            [*args[:2], "b" * 40, args[3]],
            [*args[:3], ["20260813210000"]],
        ]:
            self.assertFalse(is_pinned_historical_disney_source(*changed))


class GovernedHistoricalSupersessionTests(unittest.TestCase):
    def exercise(self, *, mutate=None, changed_version=False):
        case = GOVERNED_HISTORICAL_SUPERSESSION
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            migrations = root / "supabase/migrations"
            migrations.mkdir(parents=True)
            migration = migrations / f"{case['version']}_clear_domain.sql"
            migration.write_text("select 1;\n", encoding="utf-8")
            statement = ["select 1"]
            base = {
                "schema": "shared-db-preview-ledger-orphan-reconciliation/v1",
                "issue": 1615, "claim": 1636, "source_pr": 1637,
                "orphan_version": case["original_version"],
                "replacement_version": case["version"],
                "preview_run_id": case["original_run_id"],
                "preview_artifact_id": case["original_artifact_id"],
                "preview_artifact_digest": case["original_artifact_digest"],
                "main_sha": case["reconciliation_head"],
                "governance": {
                    "case_mode": "byte_identical_rename",
                    "orphan_sha256": canonical_sha256(migration),
                    "replacement_sha256": canonical_sha256(migration),
                },
            }
            old = [{"version": case["original_version"], "name": "x", "statements": statement}]
            new = [{"version": case["version"], "name": "x", "statements": statement}]
            check = {**base, "mode": "check", "before": old, "after": old}
            applied = {**base, "mode": "apply", "before": old, "after": new}
            if mutate:
                mutate(check, applied)
            archive = root / "fixture.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr("reconciliation-check.json", json.dumps(check))
                z.writestr("reconciliation-apply.json", json.dumps(applied))
            fixture_digest = "sha256:" + hashlib.sha256(archive.read_bytes()).hexdigest()
            saved = case["reconciliation_artifact_digest"]
            case["reconciliation_artifact_digest"] = fixture_digest
            try:
                def api(endpoint):
                    if endpoint.endswith("/pulls/1644"):
                        return {"merged": True, "merge_commit_sha": case["reconciliation_head"]}
                    if "/compare/" in endpoint:
                        return {"status": "ahead", "behind_by": 0}
                    if endpoint.endswith(f"/actions/runs/{case['reconciliation_run_id']}"):
                        return {"status": "completed", "conclusion": "success",
                                "event": "workflow_dispatch", "head_sha": case["reconciliation_head"],
                                "path": ".github/workflows/preview-ledger-orphan-reconciliation.yml"}
                    if endpoint.endswith("/artifacts?per_page=100"):
                        return {"artifacts": [{"id": case["reconciliation_artifact_id"],
                            "digest": fixture_digest, "expired": False,
                            "name": f"preview-ledger-orphan-reconciliation-{case['original_version']}",
                            "workflow_run": {"id": case["reconciliation_run_id"]}}]}
                    raise AssertionError(endpoint)
                def downloader(_artifact_id, destination):
                    Path(destination).write_bytes(archive.read_bytes())
                return prove_governed_historical_supersession(
                    version="20260827095754" if changed_version else case["version"],
                    source_pr=case["source_pr"], run_id=case["original_run_id"],
                    original_commit=case["original_commit"],
                    original_artifact={"id": case["original_artifact_id"],
                                       "digest": case["original_artifact_digest"]},
                    repo_root=root, main_sha="f" * 40, api=api, downloader=downloader,
                )
            finally:
                case["reconciliation_artifact_digest"] = saved

    def test_exact_governed_rename_is_accepted(self):
        self.assertEqual(self.exercise(), "20260827031236")

    def test_exception_is_not_generalised_to_another_version(self):
        self.assertIsNone(self.exercise(changed_version=True))

    def test_statement_change_is_refused(self):
        with self.assertRaisesRegex(RiskGateError, "statement-identical rename"):
            self.exercise(mutate=lambda _check, applied: applied["after"][0].update(
                statements=["select 2"]
            ))


class PerPullRequestBindingIsActuallyWritten(unittest.TestCase):
    """The PRODUCER half of #2140, which the reader tests cannot see.

    The reader tests below inject a `texts` dict, so they pass whether or not the
    workflow ever writes a per-pull-request file. A governed review named two
    mutations that stayed green under them: deleting the map accumulation, the
    `source_pr_merge_map` output, the per-pair write loop and the upload glob; and
    passing the LAST pull request's number and merge commit into the loop instead
    of the pair's own, so every file would name the same pull request. Both would
    reinstate exactly the defect #2140 exists to fix, silently. These assertions
    are what make those mutations fail.
    """

    def workflow(self) -> str:
        return (Path(__file__).resolve().parents[1] / PREVIEW_WORKFLOW).read_text(encoding="utf-8")

    def test_the_batch_publishes_a_proved_pull_request_to_merge_commit_map(self):
        text = self.workflow()
        self.assertIn("MAP_PROVEN=", text)
        self.assertIn('MAP_PROVEN="${MAP_PROVEN}${MAP_PR}:${MAP_MERGE_SHA} "', text)
        self.assertIn('echo "source_pr_merge_map=${MAP_PROVEN}" >> "$GITHUB_OUTPUT"', text)
        self.assertIn("steps.merged_rehearsal.outputs.source_pr_merge_map", text)

    def test_each_pair_binds_its_OWN_pull_request_and_merge_commit(self):
        # The whole point. `--source-pr "$MERGED_SOURCE_PR"` here would file the
        # last pull request's identity under every filename in the batch, and the
        # reader tests would not notice because the bodies would still be
        # internally consistent.
        text = self.workflow()
        self.assertIn('PAIR_PR="${PAIR%%:*}"', text)
        self.assertIn('PAIR_SHA="${PAIR#*:}"', text)
        self.assertIn('--source-pr "$PAIR_PR"', text)
        self.assertIn('--merge-commit-sha "$PAIR_SHA"', text)
        self.assertIn('--output "$RUNNER_TEMP/preview-instance-${PAIR_PR}.json"', text)

    def test_the_per_pull_request_files_are_uploaded_with_the_evidence(self):
        # A file written into RUNNER_TEMP and never uploaded is not a binding
        # anyone can recover from.
        self.assertIn("preview-instance-*.json", self.workflow())


class EveryReaderResolvesTheBindingTheSameWay(unittest.TestCase):
    """A promotion must not read its own binding at one gate and the shared one
    at another. Three call sites resolve the artifact; they go through one
    function so they cannot drift apart."""

    def binding(self, pr: int) -> str:
        return json.dumps({"schema": "shared-db-preview-instance-binding/v1", "sourcePr": pr})

    def test_a_pull_request_gets_its_own_file_not_the_shared_one(self):
        texts = {
            "preview-instance.json": self.binding(901),
            "preview-instance-900.json": self.binding(900),
        }
        self.assertEqual(preview_instance_text(texts, 900), texts["preview-instance-900.json"])

    def test_the_shared_file_still_serves_an_artifact_written_before_2140(self):
        texts = {"preview-instance.json": self.binding(901)}
        self.assertEqual(preview_instance_text(texts, 901), texts["preview-instance.json"])

    def test_a_missing_binding_stays_missing_rather_than_being_invented(self):
        self.assertIsNone(preview_instance_text({}, 900))

    def test_a_non_integer_source_pr_cannot_build_a_filename(self):
        texts = {"preview-instance.json": self.binding(901)}
        for bogus in (None, "900", True, 9.0):
            self.assertEqual(preview_instance_text(texts, bogus), texts["preview-instance.json"])


class PerPullRequestPreviewInstanceBinding(unittest.TestCase):
    """One binding per authoring pull request (#2140).

    A batch rehearsal proves several merged pull requests in one run. It used to
    file `preview-instance.json` under the LAST pull request in the map only,
    while this proof compares the binding against the pull request that authored
    the version under recovery. Every version except the last therefore had no
    recoverable binding. The rehearsal now also writes `preview-instance-<pr>.json`
    for each proven pull request; these tests hold BOTH halves: the per-pull-request
    file is read, and it is checked exactly as strictly as the shared one.
    """

    RUN_HEAD = "a" * 40
    MAIN_SHA = "b" * 40
    MERGE_SHA = "c" * 40

    def binding(self, **overrides):
        payload = {
            "schema": "shared-db-preview-instance-binding/v1",
            "rehearsalMode": "merged-main-rehearsal",
            "appliedCommit": self.RUN_HEAD,
            "previewProjectRef": "mvpkijzfmfcxhnzqogzs",
            "runId": 4242,
            "allowlist": ["20260101000000"],
            "sourcePr": 900,
            "mergeCommitSha": self.MERGE_SHA,
        }
        payload.update(overrides)
        return json.dumps(payload)

    def exercise(self, texts, *, source_pr=900):
        def api(endpoint):
            return {"status": "ahead", "behind_by": 0}

        prove_bound_mainline_post_merge_original(
            texts=texts, run={"run_attempt": 1}, run_id=4242, run_head=self.RUN_HEAD,
            original_commit=self.RUN_HEAD, run_versions=["20260101000000"],
            source_pr=source_pr, merge_sha=self.MERGE_SHA, main_sha=self.MAIN_SHA,
            api=api, producer_error=RiskGateError("preview producer drift"),
        )

    def test_per_pull_request_binding_is_accepted(self):
        self.exercise({"preview-instance-900.json": self.binding()})

    def test_earlier_pull_request_in_a_batch_is_recoverable(self):
        # The shared file names the LAST pull request in the map. Before #2140
        # this was the only file, so this recovery was impossible.
        self.exercise({
            "preview-instance.json": self.binding(sourcePr=901),
            "preview-instance-900.json": self.binding(sourcePr=900),
        })

    def test_shared_binding_is_still_read_when_no_per_pr_file_exists(self):
        self.exercise({"preview-instance.json": self.binding()})

    def test_per_pull_request_file_naming_another_pull_request_is_refused(self):
        # A file called `preview-instance-900.json` whose body says 901 is a
        # forgery the filename alone would wave through.
        with self.assertRaises(RiskGateError):
            self.exercise({"preview-instance-900.json": self.binding(sourcePr=901)})

    def test_per_pull_request_file_with_a_wrong_field_is_refused(self):
        with self.assertRaises(RiskGateError):
            self.exercise({"preview-instance-900.json": self.binding(runId=4243)})

    def test_per_pull_request_file_naming_production_is_refused(self):
        with self.assertRaises(RiskGateError):
            self.exercise({"preview-instance-900.json": self.binding(
                previewProjectRef=PRODUCTION_PROJECT_REF
            )})

    def test_missing_binding_is_still_refused(self):
        with self.assertRaises(RiskGateError):
            self.exercise({})


class MigrationTrainPerEntryGate(unittest.TestCase):
    """#3027 Step 6: a dispatched train binds EACH version to its own merged PR."""

    MAIN = "a" * 40
    V1, V2 = "20260915000001", "20260915000002"

    def setUp(self):
        import production_business_risk_gate as gate
        self.gate = gate
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        migrations = self.root / "supabase" / "migrations"
        migrations.mkdir(parents=True)
        self.files = {}
        for version in (self.V1, self.V2):
            path = migrations / f"{version}_train.sql"
            path.write_bytes(f"select {version};\n".encode())
            self.files[version] = hashlib.sha256(path.read_bytes()).hexdigest()
        # PR 101 authored V1, PR 102 authored V2: two different merged PRs.
        self.prs = {
            101: {"head": "1" * 40, "merge": "b" * 40, "added": [self.V1]},
            102: {"head": "2" * 40, "merge": "c" * 40, "added": [self.V2]},
        }
        git_ok = subprocess.CompletedProcess(args=[], returncode=0, stdout=b"", stderr=b"")
        patcher = mock.patch("subprocess.run", return_value=git_ok)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.temp.cleanup)

    def api(self, endpoint):
        green = {"check_runs": [{"name": n, "conclusion": "success"} for n in REQUIRED_CHECKS]}
        for number, pr in self.prs.items():
            if endpoint.endswith(f"/pulls/{number}"):
                return {"merged": True, "merge_commit_sha": pr["merge"], "head": {"sha": pr["head"]}}
            if f"/pulls/{number}/files" in endpoint:
                return [{"filename": f"supabase/migrations/{v}_train.sql", "status": "added"} for v in pr["added"]]
            if endpoint.endswith(f"/commits/{pr['head']}/check-runs?per_page=100"):
                return green
            if endpoint.endswith(f"/commits/{pr['head']}/status"):
                return {"statuses": [{"context": "Migration guarded merge authorization", "state": "success"}]}
        raise AssertionError(f"unexpected endpoint {endpoint}")

    def record(self, **entry_overrides):
        entries = [
            {"version": self.V1, "file_sha256": self.files[self.V1], "source_pr": 101, "merge_sha": "b" * 40},
            {"version": self.V2, "file_sha256": self.files[self.V2], "source_pr": 102, "merge_sha": "c" * 40},
        ]
        for version, overrides in entry_overrides.items():
            next(e for e in entries if e["version"] == version).update(overrides)
        return {"train_id": "d" * 64, "generation": 3, "state": "dispatched", "target": "production",
                "base_main_sha": self.MAIN, "entries": entries}

    def prove(self, record):
        return self.gate.prove_migration_train(
            record, main_sha=self.MAIN, allowlist=[self.V1, self.V2], api=self.api, repo_root=self.root,
        )

    def test_entry_from_a_different_merged_pr_is_accepted(self):
        self.assertEqual(self.prove(self.record()), {101: ("1" * 40, "b" * 40), 102: ("2" * 40, "c" * 40)})

    def test_entry_whose_pr_did_not_author_it_is_refused_by_name(self):
        self.prs[102]["added"] = []
        with self.assertRaisesRegex(
            RiskGateError, f"train entry {self.V2}: source PR 102 did not author the exact migration {self.V2}"
        ):
            self.prove(self.record())
        # Naming the OTHER train PR as the author is refused the same way.
        self.prs[102]["added"] = [self.V2]
        with self.assertRaisesRegex(RiskGateError, f"train entry {self.V2}: source PR 101 merged as b{{40}}, not the train's c{{40}}"):
            self.prove(self.record(**{self.V2: {"source_pr": 101}}))

    def test_each_entry_gets_the_full_single_pr_proof(self):
        with self.assertRaisesRegex(RiskGateError, f"train entry {self.V2}: file hashes to"):
            self.prove(self.record(**{self.V2: {"file_sha256": "f" * 64}}))
        with self.assertRaisesRegex(RiskGateError, "not exactly the allowlist"):
            self.gate.prove_migration_train(self.record(), main_sha=self.MAIN, allowlist=[self.V1], api=self.api, repo_root=self.root)
        with self.assertRaisesRegex(RiskGateError, "not dispatched"):
            self.prove({**self.record(), "state": "closed"})
        with self.assertRaisesRegex(RiskGateError, "different main commit"):
            self.prove({**self.record(), "base_main_sha": "e" * 40})
        real_api = self.api
        def red_checks(endpoint):
            if endpoint.endswith(f"/commits/{'2' * 40}/check-runs?per_page=100"):
                return {"check_runs": []}
            return real_api(endpoint)
        self.api = red_checks
        with self.assertRaisesRegex(RiskGateError, f"train entry {self.V2}: source PR 102: required exact-head checks"):
            self.prove(self.record())

    def assess_args(self, train_path=None, pr=101):
        return Namespace(
            repo=self.root, activation=self.root / "activation.json", main_sha=self.MAIN,
            allowlist=f"{self.V1},{self.V2}", pr=pr, work_issue=7, review_run_id=55,
            review_digest="sha256:" + "9" * 64, preview_run_id="66", preview_digest="sha256:" + "8" * 64,
            ephemeral_check_run_id=None, preview_project_ref=PREVIEW_PROJECT_REF,
            owner_decision_run_id="", owner_decision_digest="", migration_train_record=train_path,
        )

    def run_assess(self, args, review):
        def fake_review(**kwargs):
            path = Path(kwargs["output_dir"], "review.json")
            path.write_text(json.dumps(review), encoding="utf-8")
            return path
        preview_calls = []
        with mock.patch.object(self.gate, "load_activation", return_value={}), \
             mock.patch.object(self.gate, "prove_activation"), \
             mock.patch.object(self.gate, "verify_review", side_effect=fake_review), \
             mock.patch.object(self.gate, "prove_preview", side_effect=lambda **kw: preview_calls.append(kw)), \
             mock.patch.object(self.gate, "classify_sql", return_value=[]):
            return self.gate.assess(args, api=self.api), preview_calls

    def review(self, source_pr, head):
        return {"schema_version": "shared-db-production-apply-review/v2", "verdict": "APPROVE",
                "source_pr": source_pr, "source_pr_head": head, "work_issue": 7,
                "preview_run_id": 66, "preview_artifact_digest": "sha256:" + "8" * 64}

    def test_train_assess_binds_preview_per_authoring_pr(self):
        path = self.root / "train.json"
        path.write_text(json.dumps(self.record()), encoding="utf-8")
        result, calls = self.run_assess(self.assess_args(path), self.review(102, "2" * 40))
        self.assertEqual(
            sorted((c["source_pr"], c["pr_head"], c["merge_commit_sha"]) for c in calls),
            [(101, "1" * 40, "b" * 40), (102, "2" * 40, "c" * 40)],
        )
        self.assertTrue(all(c["allowlist"] == [self.V1, self.V2] for c in calls))
        self.assertEqual([e["sourcePr"] for e in result["governedEvidence"]["migrationTrain"]["entries"]], [101, 102])
        with self.assertRaisesRegex(RiskGateError, "authored no entry of the migration train"):
            self.run_assess(self.assess_args(path, pr=103), self.review(101, "1" * 40))

    def test_no_train_keeps_the_single_source_pr_rule_unchanged(self):
        # PR 102 did not author V1, yet without a train the gate still binds
        # everything to the one --pr exactly as before, and a review naming a
        # different PR still refuses with today's wording.
        with mock.patch.object(self.gate, "prove_pr_and_checks", return_value=("1" * 40, "b" * 40)) as single:
            with self.assertRaisesRegex(
                RiskGateError, "automatic review evidence is not bound to the promoted source PR and exact head"
            ):
                self.run_assess(self.assess_args(None), self.review(102, "2" * 40))
            result, calls = self.run_assess(self.assess_args(None), self.review(101, "1" * 40))
        self.assertEqual(single.call_args.args[0], 101)
        self.assertEqual([(c["source_pr"], c["pr_head"]) for c in calls], [(101, "1" * 40)])
        self.assertNotIn("migrationTrain", result["governedEvidence"])


class RoutineFunctionReestablishmentTests(unittest.TestCase):
    """#3159: #3104 (PR #3131) and #2866 were forced onto the manual route because a
    behavior-preserving CREATE OR REPLACE FUNCTION with its unchanged grants, and any
    narrowing REVOKE, reported every risk. Real widening stays fail-closed."""

    EVERY_RISK = sorted([RISK_TEXT["permanent_data_rewrite_or_loss"],
                         RISK_TEXT["expected_downtime"], RISK_TEXT["material_access_change"]])

    FN = """create or replace function api.inv(p_kind text, p_search text default null)
returns jsonb language plpgsql stable security definer set search_path to ''
as $$ begin return jsonb_build_object('kind', p_kind); end; $$;
comment on function api.inv(text,text) is 'inventory';
revoke all on function api.inv(text,text) from public, anon, service_role;
grant execute on function api.inv(text,text) to authenticated;
"""

    def classify(self, migrations):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "supabase/migrations").mkdir(parents=True)
            for version, body in migrations:
                (root / f"supabase/migrations/{version}_x.sql").write_text(body, encoding="utf-8")
            return classify_sql(root, [migrations[-1][0]])

    def test_the_real_3104_and_2866_migrations_are_routine(self):
        root = Path(__file__).resolve().parents[1]
        for version in ["20260917005650", "20260914172031"]:
            self.assertTrue(list(root.glob(f"supabase/migrations/{version}_*.sql")), version)
            self.assertEqual(classify_sql(root, [version]), [], version)

    def test_body_only_replacement_with_the_same_header_and_grants_is_routine(self):
        changed_body = self.FN.replace("'kind', p_kind", "'kind', upper(p_kind)")
        self.assertEqual(self.classify([("20260101000000", self.FN), ("20260201000000", changed_body)]), [])

    def test_a_narrowing_revoke_alone_is_routine(self):
        self.assertEqual(self.classify([("20260201000000",
            "revoke execute on function api.inv(text,text) from anon, authenticated;\n"
            "revoke select on table core.thing from anon;")]), [])

    def assert_every_risk(self, migrations):
        self.assertEqual(self.classify(migrations), self.EVERY_RISK)

    def test_a_new_function_with_no_earlier_migration_reports_every_risk(self):
        self.assert_every_risk([("20260201000000", self.FN)])

    def test_security_definer_added_reports_every_risk(self):
        before = self.FN.replace("security definer ", "")
        self.assert_every_risk([("20260101000000", before), ("20260201000000", self.FN)])

    def test_a_return_type_change_reports_every_risk(self):
        self.assert_every_risk([("20260101000000", self.FN),
                                ("20260201000000", self.FN.replace("returns jsonb", "returns text"))])

    def test_a_grant_widened_to_anon_reports_every_risk(self):
        self.assert_every_risk([("20260101000000", self.FN),
                                ("20260201000000", self.FN + "grant execute on function api.inv(text,text) to anon;\n")])

    def test_an_intervening_migration_that_changed_grants_breaks_the_match(self):
        narrowed = "revoke execute on function api.inv(text,text) from authenticated;\n"
        self.assert_every_risk([("20260101000000", self.FN), ("20260115000000", narrowed),
                                ("20260201000000", self.FN)])

    def test_a_changed_header_string_literal_reports_every_risk(self):
        before = self.FN.replace("search_path to ''", "search_path to 'app', 'public'")
        for after in (before.replace("'app', 'public'", "'evil', 'public'"),
                      before.replace("'app', 'public'", "'App', 'public'"),
                      before.replace("default null", "default 'a'")):
            with self.subTest(after=after[:120]):
                self.assert_every_risk([("20260101000000", before), ("20260201000000", after)])
        self.assertEqual(self.classify([("20260101000000", before), ("20260201000000", before)]), [])
        recommented = before.replace("is 'inventory'", "is 'inventory, reworded'")
        self.assertEqual(self.classify([("20260101000000", before), ("20260201000000", recommented)]), [])

    def test_an_intervening_schema_wide_privilege_change_breaks_the_match(self):
        for between in ("revoke execute on all functions in schema api from authenticated;\n",
                        "alter default privileges in schema api revoke execute on functions from authenticated;\n",
                        "alter function api.old(text,text) rename to inv;\n"):
            with self.subTest(between=between):
                self.assert_every_risk([("20260101000000", self.FN), ("20260115000000", between),
                                        ("20260201000000", self.FN)])
        self.assert_every_risk([("20260101000000", self.FN),
                                ("20260201000000", self.FN + "grant execute on all functions in schema api to anon;\n")])

    def test_an_unparseable_earlier_migration_excuses_nothing(self):
        self.assert_every_risk([("20260101000000", self.FN), ("20260115000000", "select 'unterminated;\n"),
                                ("20260201000000", self.FN)])

    def test_a_standalone_grant_reports_every_risk(self):
        self.assert_every_risk([("20260201000000", "grant execute on function api.inv(text,text) to authenticated;")])

    def test_a_replacement_bundled_with_a_data_change_still_reports_every_risk(self):
        self.assert_every_risk([("20260101000000", self.FN),
                                ("20260201000000", self.FN + "delete from core.thing;\n")])

from production_business_risk_gate import REPOSITORY  # noqa: E402


class MainLineCustodyOnlyProducerDriftTests(unittest.TestCase):
    """#3168: #2870 and #2866 previewed at main-line 426cca7c; main later changed
    custody-only producers (freshness check, lane manager, repository identity,
    workflow freshness flag). That drift must not refuse, while apply-shaping
    producers and non-main-line refs still refuse."""

    REF, MAIN = "1" * 40, "3" * 40
    BASE_WORKFLOW = (
        "jobs:\n  preview:\n    steps:\n"
        "      - run: |\n"
        "          MAIN_SHA=\"$REQUESTED_SHA\" node scripts/check-main-tip-freshness.mjs\n"
        f"          gh api 'repos/{REPOSITORY}/pulls?state=open' \\\n"
        "          python scripts/atomic_migration_apply.py --apply\n"
    )

    def api(self, *, changed=(), absent_at_ref=(), main_line=True, workflows=None, recovery=None):
        import base64
        ref, main = self.REF, self.MAIN
        workflows = workflows or {}

        def api(endpoint):
            if endpoint.endswith(f"/compare/{main}...{main}"):
                return {"status": "identical", "behind_by": 0}
            if "/compare/" in endpoint:
                self.assertEqual(endpoint, f"repos/{REPOSITORY}/compare/{ref}...{main}")
                return ({"status": "ahead", "behind_by": 0} if main_line
                        else {"status": "diverged", "behind_by": 2})
            if "/git/blobs/" in endpoint:
                if recovery and endpoint.rsplit("/", 1)[1] in recovery:
                    return {"encoding": "base64", "content": base64.b64encode(
                        recovery[endpoint.rsplit("/", 1)[1]].encode()).decode()}
                side = endpoint.rsplit("/", 1)[1]
                text = workflows[side]
                return {"encoding": "base64",
                        "content": base64.b64encode(text.encode()).decode()}
            r = tree_ref(endpoint)
            entries = []
            for path in PREVIEW_PRODUCER_PATHS:
                if r == ref and path in absent_at_ref:
                    continue
                if path == PREVIEW_WORKFLOW and workflows:
                    sha = "wf-ref" if r == ref else "wf-main"
                elif path == "scripts/historical_preview_recovery.py" and recovery:
                    sha = "rec-ref" if r == ref else "rec-main"
                else:
                    sha = f"changed-{r}" if path in changed else "same-blob"
                entries.append({"path": path, "type": "blob", "sha": sha})
            return {"truncated": False, "tree": entries}
        return api

    def prove(self, api, target=None, promoted_versions=None):
        prove_preview_producer_matches_main(
            self.REF, target or exact_main(self.MAIN), self.MAIN, api,
            promoted_versions=promoted_versions or [], repo_root=Path("."))

    def test_review_tooling_and_sidecar_registry_are_custody_only(self):
        # Owner-authorized 2026-10-14 ("i authorize loosening that rule").
        self.prove(self.api(changed=(
            "config/production-verification-sidecar-registry.json",
        )))

    def test_promoted_versions_own_sidecar_may_arrive_with_its_pr(self):
        # Owner-authorized 2026-10-14: a promoted version's own sidecar is
        # authored in the same PR, so a pre-merge preview cannot carry it.
        self.prove(
            self.api(absent_at_ref=("scripts/production-verification-sidecars/20261013130102.json",)),
            promoted_versions=["20261013130102"],
        )

    def test_custody_only_edits_and_additions_after_a_main_line_preview_pass(self):
        self.prove(self.api(
            changed=("scripts/check-main-tip-freshness.mjs",
                     "scripts/manage-migration-coordination.mjs"),
            absent_at_ref=("scripts/lib/repository-identity.mjs",
                           "scripts/repository_identity.py"),
        ))

    def test_requalified_pin_module_added_after_a_main_line_preview_passes(self):
        # #4486: run 39173012894 checked out fe39316, before the pin module
        # existed; its absence there must not refuse the main-line preview.
        self.prove(self.api(absent_at_ref=("scripts/db-flow/requalified-preview-runs.mjs",)))
        with self.assertRaisesRegex(RiskGateError, "requalified-preview-runs.mjs absent where"):
            self.prove(self.api(absent_at_ref=("scripts/db-flow/requalified-preview-runs.mjs",), main_line=False))

    def test_custody_only_drift_from_a_ref_main_does_not_contain_is_refused(self):
        with self.assertRaisesRegex(RiskGateError, "different scripts/check-main-tip-freshness.mjs"):
            self.prove(self.api(changed=("scripts/check-main-tip-freshness.mjs",), main_line=False))
        with self.assertRaisesRegex(RiskGateError, "repository_identity.py absent where"):
            self.prove(self.api(absent_at_ref=("scripts/repository_identity.py",), main_line=False))

    def test_apply_shaping_producers_still_refuse_on_a_main_line_ref(self):
        for path in ("scripts/production_migration_guard.py", "scripts/migration_derivation.py",
                     "scripts/atomic_migration_apply.py", "scripts/preview_instance_binding.py",
                     "config/atomic-migration-allowlist.json", "supabase/config.toml"):
            with self.subTest(path=path), self.assertRaisesRegex(RiskGateError, f"different {re.escape(path)}"):
                self.prove(self.api(changed=(path, "scripts/check-main-tip-freshness.mjs")))
        with self.assertRaisesRegex(RiskGateError, "atomic_migration_apply.py absent where"):
            self.prove(self.api(absent_at_ref=("scripts/atomic_migration_apply.py",)))

    def test_authored_merge_target_tolerates_custody_only_but_not_apply_shaping(self):
        # Owner-authorized 2026-10-14 ("i authorize loosening that rule"):
        # custody-only producers may drift on an authored-merge target too, so a
        # preview taken before tooling-only merges can still promote.
        self.prove(self.api(changed=("scripts/check-main-tip-freshness.mjs",)),
                   target=authored_merge(self.MAIN))
        # Apply-shaping producers still refuse on an authored-merge target.
        with self.assertRaisesRegex(RiskGateError, "different scripts/production_migration_guard.py"):
            self.prove(self.api(changed=("scripts/production_migration_guard.py",)),
                       target=authored_merge(self.MAIN))

    def test_recovery_script_tolerates_only_the_repository_identity_move(self):
        before = f'import sys\nREPO = "{REPOSITORY}"\ndef main():\n    apply()\n'
        after = ("import sys\ntry:  # run as scripts/<name>.py or imported as scripts.<name>\n"
                 "    from repository_identity import current_repository\n"
                 "except ImportError:  # pragma: no cover\n"
                 "    from scripts.repository_identity import current_repository\n"
                 "REPO = current_repository()  # never hard-coded (#2530)\n"
                 "def main():\n    apply()\n")
        self.prove(self.api(recovery={"rec-ref": before, "rec-main": after}))
        with self.assertRaisesRegex(RiskGateError, "different scripts/historical_preview_recovery.py"):
            self.prove(self.api(recovery={"rec-ref": before,
                                          "rec-main": after.replace("apply()", "skip()")}))
        with self.assertRaisesRegex(RiskGateError, "different scripts/historical_preview_recovery.py"):
            self.prove(self.api(recovery={"rec-ref": before, "rec-main": after}, main_line=False))

    def test_workflow_differing_only_by_custody_rewrites_passes(self):
        main_wf = (self.BASE_WORKFLOW
                   .replace("freshness.mjs\n", "freshness.mjs --production\n")
                   .replace(f"'repos/{REPOSITORY}/pulls?state=open'",
                            '"repos/${GITHUB_REPOSITORY}/pulls?state=open"')
                   + "          # #3153: a comment\n")
        self.prove(self.api(workflows={"wf-ref": self.BASE_WORKFLOW, "wf-main": main_wf}))

    def test_workflow_group_only_drift_is_refused_at_gate_level(self):
        """#3943 residual (2026-10-05): a concurrency-group-only rename now
        REFUSES at gate level — only byte-identical queue literals normalise
        equal, because a rename can collide with the other queue's name."""
        base_wf = (
            "concurrency:\n"
            "  group: ${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group')"
            " && format('shared-supabase-migrations-{0}', github.ref)"
            " || (inputs.target == 'production' && 'shared-supabase-migrations-production'"
            " || 'shared-supabase-migrations-preview') }}\n"
            "  cancel-in-progress: false\n"
            "jobs:\n  preview:\n    steps:\n"
            "      - run: |\n"
            "          MAIN_SHA=\"$REQUESTED_SHA\" node scripts/check-main-tip-freshness.mjs\n"
            f"          gh api 'repos/{REPOSITORY}/pulls?state=open' \\\n"
            "          python scripts/atomic_migration_apply.py --apply\n"
        )
        renamed_wf = base_wf.replace(
            "shared-supabase-migrations-preview", "shared-supabase-migrations-staging")
        self.assertNotEqual(base_wf, renamed_wf)  # sanity: they really differ
        with self.assertRaisesRegex(
                RiskGateError, "different .github/workflows/shared-supabase-migrations.yml"):
            self.prove(self.api(workflows={"wf-ref": base_wf, "wf-main": renamed_wf}))

    def test_workflow_group_identical_on_both_sides_passes_at_gate_level(self):
        """Identical group text (no rename) still passes the gate."""
        base_wf = (
            "concurrency:\n"
            "  group: ${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group')"
            " && format('shared-supabase-migrations-{0}', github.ref)"
            " || (inputs.target == 'production' && 'shared-supabase-migrations-production'"
            " || 'shared-supabase-migrations-preview') }}\n"
            "  cancel-in-progress: false\n"
            "jobs:\n  preview:\n    steps:\n"
            "      - run: |\n"
            "          MAIN_SHA=\"$REQUESTED_SHA\" node scripts/check-main-tip-freshness.mjs\n"
            f"          gh api 'repos/{REPOSITORY}/pulls?state=open' \\\n"
            "          python scripts/atomic_migration_apply.py --apply\n"
        )
        self.prove(self.api(workflows={"wf-ref": base_wf, "wf-main": base_wf}))

    def test_workflow_step_change_is_refused_even_on_a_main_line_ref(self):
        for main_wf in (
            self.BASE_WORKFLOW.replace("--apply", "--apply --skip-verify"),
            self.BASE_WORKFLOW.replace(REPOSITORY, "someone/else"),
            self.BASE_WORKFLOW + "          echo forged > ledger.json\n",
        ):
            with self.subTest(main_wf=main_wf), self.assertRaisesRegex(
                    RiskGateError, "different .github/workflows/shared-supabase-migrations.yml"):
                self.prove(self.api(workflows={"wf-ref": self.BASE_WORKFLOW, "wf-main": main_wf}))


class WorkflowCustodyConcurrencyTests(unittest.TestCase):
    """#3941/#3943: concurrency-group queue literals are redacted to
    ordinal + literal digest tokens, so ONLY byte-identical literals normalise
    equal; every value change (rename, collision, placeholder, emptiness)
    refuses. The pre-2026-10-05 rename tolerance is retired: an in-place rename
    could collide with the other queue's name and merge the two queues."""

    # The real expression from .github/workflows/shared-supabase-migrations.yml:137.
    REAL_CONCURRENCY = (
        "concurrency:\n"
        "  group: ${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group')"
        " && format('shared-supabase-migrations-{0}', github.ref)"
        " || (inputs.target == 'production' && 'shared-supabase-migrations-production'"
        " || 'shared-supabase-migrations-preview') }}\n"
        "  cancel-in-progress: false\n"
    )

    def test_concurrency_group_rename_is_refused(self):
        """#3943 residual (2026-10-05): an in-place queue-literal rename no
        longer normalises equal — the token carries a digest of the literal."""
        from production_business_risk_gate import _workflow_custody_normal_form
        renamed = self.REAL_CONCURRENCY.replace(
            "shared-supabase-migrations-preview", "shared-supabase-migrations-staging")
        self.assertNotEqual(renamed, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(
            _workflow_custody_normal_form(self.REAL_CONCURRENCY),
            _workflow_custody_normal_form(renamed))

    def test_concurrency_group_identical_text_normalises_equal(self):
        """Identical concurrency-group text on both sides normalises equal."""
        from production_business_risk_gate import _workflow_custody_normal_form
        self.assertEqual(
            _workflow_custody_normal_form(self.REAL_CONCURRENCY),
            _workflow_custody_normal_form(self.REAL_CONCURRENCY))

    def test_concurrency_group_preview_rename_to_production_name_is_refused(self):
        """#3943 recorded residual: renaming the preview literal to the OTHER
        queue's name kept the ordinal/skeleton but used to normalise equal,
        silently merging the two queues. The digest makes it refuse."""
        from production_business_risk_gate import _workflow_custody_normal_form
        collided = self.REAL_CONCURRENCY.replace(
            "shared-supabase-migrations-preview", "shared-supabase-migrations-production")
        self.assertNotEqual(collided, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(
            _workflow_custody_normal_form(self.REAL_CONCURRENCY),
            _workflow_custody_normal_form(collided))

    def test_demonstrated_collision_no_longer_matches(self):
        """#3943 follow-up: the plan-review round 14 report (2026-10-06T011858,
        .ai/reviews/ in worktree coldlion-intake-rot) DEMONSTRATED that the
        retired 4-hex digest collided: 'collision-62654' hashed to the same
        d6b9 prefix as the production queue literal, so an attacker-supplied
        literal normalised equal under 16 bits. The 64-bit digest refuses it."""
        from production_business_risk_gate import _workflow_custody_normal_form
        production = "'shared-supabase-migrations-production'"
        collision = "'collision-62654'"
        # The demonstrated 16-bit collision, reproduced: same 4-hex prefix...
        self.assertEqual(
            hashlib.sha256(production.encode()).hexdigest()[:4],
            hashlib.sha256(collision.encode()).hexdigest()[:4])
        # ...and NOT the same 16-hex digest, so the widened token differs.
        self.assertNotEqual(
            hashlib.sha256(production.encode()).hexdigest()[:16],
            hashlib.sha256(collision.encode()).hexdigest()[:16])
        forged = self.REAL_CONCURRENCY.replace(
            "&& 'shared-supabase-migrations-production'", "&& 'collision-62654'")
        self.assertNotEqual(forged, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(
            _workflow_custody_normal_form(self.REAL_CONCURRENCY),
            _workflow_custody_normal_form(forged))

    def test_concurrency_group_normal_form_token(self):
        import re as _re
        from production_business_risk_gate import _workflow_custody_normal_form
        result = "\n".join(_workflow_custody_normal_form(self.REAL_CONCURRENCY))
        self.assertRegex(
            result, _re.escape("'<queue-name:1:") + r"[0-9a-f]{16}" + _re.escape(":{0}>'"),
            "the token carries ordinal : digest16 : placeholder skeleton — {0} is the granularity key")
        self.assertIn("github.ref", result,
                      "the structure around the queue names is compared verbatim")
        self.assertNotIn("shared-supabase-migrations-production", result)

    def test_condition_change_is_still_refused(self):
        from production_business_risk_gate import _workflow_custody_normal_form
        # Two DIFFERENT if: expressions, both present -- proves a condition edit
        # is refused even when line counts match (the contract's stop condition).
        cond_a = self.REAL_CONCURRENCY + "jobs:\n  preview:\n    if: ${{ inputs.target == 'production' }}\n"
        cond_b = self.REAL_CONCURRENCY + "jobs:\n  preview:\n    if: ${{ inputs.target == 'staging' }}\n"
        self.assertNotEqual(_workflow_custody_normal_form(cond_a),
                            _workflow_custody_normal_form(cond_b))

    def test_apply_change_with_group_change_is_still_refused(self):
        from production_business_risk_gate import _workflow_custody_normal_form
        base = self.REAL_CONCURRENCY + "jobs:\n  run: supabase db push\n"
        both = (self.REAL_CONCURRENCY.replace("shared-supabase-migrations-preview", "renamed-queue")
                + "jobs:\n  run: supabase db push --skip-verify\n")
        self.assertNotEqual(_workflow_custody_normal_form(base),
                            _workflow_custody_normal_form(both))

    def test_per_run_queue_is_refused(self):
        """#3943: a group that stops serializing is a structural change."""
        from production_business_risk_gate import _workflow_custody_normal_form
        per_run = self.REAL_CONCURRENCY.replace(
            "format('shared-supabase-migrations-{0}', github.ref)",
            "format('any-queue-{0}', github.run_id)")
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(per_run))

    def test_merging_the_two_target_queues_is_refused(self):
        """#3943: one shared queue for both targets is not a rename. Dropping a
        literal shifts every later ordinal, and the structure loses a branch."""
        from production_business_risk_gate import _workflow_custody_normal_form
        merged = self.REAL_CONCURRENCY.replace(
            "(inputs.target == 'production' && 'shared-supabase-migrations-production'"
            " || 'shared-supabase-migrations-preview')",
            "'shared-supabase-migrations-production'")
        self.assertNotEqual(merged, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(merged))

    def test_dropped_per_ref_branch_is_refused(self):
        """#3943: removing the per-ref branch changes queue topology."""
        from production_business_risk_gate import _workflow_custody_normal_form
        dropped = self.REAL_CONCURRENCY.replace(
            "(github.event_name == 'pull_request' || github.event_name == 'merge_group')"
            " && format('shared-supabase-migrations-{0}', github.ref)"
            " || ", "")
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(dropped))

    def test_target_discriminator_rename_is_refused(self):
        """#3943 round 2: retargeting the production discriminator is a
        serialization change (production runs would join the preview queue),
        reached without dropping any literal."""
        from production_business_risk_gate import _workflow_custody_normal_form
        retargeted = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "inputs.target == 'preview'")
        self.assertNotEqual(retargeted, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(retargeted))

    def test_event_name_discriminator_rename_is_refused(self):
        """#3943 round 2: retargeting the event discriminator moves merge-queue
        runs out of the per-ref branch (#2530); refused, not treated as a label."""
        from production_business_risk_gate import _workflow_custody_normal_form
        retargeted = self.REAL_CONCURRENCY.replace(
            "github.event_name == 'merge_group'", "github.event_name == 'pull_request'")
        self.assertNotEqual(retargeted, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(retargeted))

    def test_reversed_comparison_operand_is_refused(self):
        """Positive positions only: 'production' == inputs.target is not a
        queue position, so changing it refuses (round-4 sibling)."""
        from production_business_risk_gate import _workflow_custody_normal_form
        changed = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "'production' == inputs.target")
        self.assertNotEqual(changed, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(changed))

    def test_contains_argument_is_refused(self):
        """contains(inputs.target, 'pro') is not a queue position."""
        from production_business_risk_gate import _workflow_custody_normal_form
        changed = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "contains(inputs.target, 'production')")
        self.assertNotEqual(changed, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(changed))

    def test_escaped_apostrophe_second_segment_is_refused(self):
        """An escaped-apostrophe segment is never a positive queue position,
        so changing it refuses (round-5 sibling)."""
        from production_business_risk_gate import _workflow_custody_normal_form
        base = self.REAL_CONCURRENCY.replace(
            "&& 'shared-supabase-migrations-production'",
            "&& 'shared-supabase-migrations''-production'")
        changed = base.replace(
            "'shared-supabase-migrations''-production'",
            "'shared-supabase-migrations''-production2'")
        self.assertNotEqual(base, changed)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(base),
                            _workflow_custody_normal_form(changed))

    def test_emptied_queue_operand_is_refused(self):
        """F2: `&& ''` merges production into the preview queue; an empty
        literal is verbatim, so the change refuses (not the recorded rename
        residual)."""
        from production_business_risk_gate import _workflow_custody_normal_form
        emptied = self.REAL_CONCURRENCY.replace(
            "&& 'shared-supabase-migrations-production'", "&& ''")
        self.assertNotEqual(emptied, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(emptied))

    def test_format_placeholder_drop_is_refused(self):
        """F1: {0} is the queue's granularity key; the token preserves the
        placeholder skeleton, so dropping it refuses."""
        from production_business_risk_gate import _workflow_custody_normal_form
        dropped = self.REAL_CONCURRENCY.replace(
            "format('shared-supabase-migrations-{0}', github.ref)",
            "format('shared-supabase-migrations', github.ref)")
        self.assertNotEqual(dropped, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(dropped))

    def test_rename_to_empty_is_refused(self):
        """F5 boundary: the rename tolerance does not extend to emptiness."""
        from production_business_risk_gate import _workflow_custody_normal_form
        emptied = self.REAL_CONCURRENCY.replace(
            "|| 'shared-supabase-migrations-preview')", "|| '')")
        self.assertNotEqual(emptied, self.REAL_CONCURRENCY)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(emptied))

    def test_contains_argument_value_change_is_refused_and_was_tolerated_by_gen2(self):
        """F4: both sides in the SAME spelling, only the literal VALUE changes —
        the discriminator-retarget the spelling tests could not pin (a gen-2
        regressions redacts both sides to equality and this test fails)."""
        from production_business_risk_gate import _workflow_custody_normal_form
        base = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "contains(inputs.target, 'production')")
        changed = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "contains(inputs.target, 'preview')")
        self.assertNotEqual(base, changed)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(base),
                            _workflow_custody_normal_form(changed))

    def test_reversed_comparison_value_change_is_refused(self):
        """F4 companion: same spelling both sides, value-only change."""
        from production_business_risk_gate import _workflow_custody_normal_form
        base = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "'production' == inputs.target")
        changed = self.REAL_CONCURRENCY.replace(
            "inputs.target == 'production'", "'preview' == inputs.target")
        self.assertNotEqual(base, changed)  # sanity
        self.assertNotEqual(_workflow_custody_normal_form(base),
                            _workflow_custody_normal_form(changed))

    def test_queue_rename_is_refused_in_place(self):
        """#3940/#3941 rename tolerance RETIRED (#3943 residual, 2026-10-05):
        an in-place queue rename changes the literal, hence the digest, so the
        normal forms differ and the change refuses."""
        from production_business_risk_gate import _workflow_custody_normal_form
        renamed = self.REAL_CONCURRENCY.replace(
            "shared-supabase-migrations-production", "shared-supabase-migrations-prod2")
        renamed = renamed.replace(
            "shared-supabase-migrations-preview", "shared-supabase-migrations-staging")
        renamed = renamed.replace(
            "format('shared-supabase-migrations-{0}'",
            "format('shared-supabase-migrations2-{0}'")
        self.assertNotEqual(renamed, self.REAL_CONCURRENCY)  # sanity: they really differ
        self.assertNotEqual(_workflow_custody_normal_form(self.REAL_CONCURRENCY),
                            _workflow_custody_normal_form(renamed))

    def test_group_in_run_block_is_not_normalised(self):
        from production_business_risk_gate import _workflow_custody_normal_form
        # A `group:` line inside a run: | block must NOT be collapsed even if it
        # matches the expression shape -- only the concurrency block is rewritten.
        with_nested = (
            "concurrency:\n"
            "  group: ${{ 'a' }}\n"
            "  cancel-in-progress: false\n"
            "jobs:\n"
            "  preview:\n"
            "    steps:\n"
            "      - run: |\n"
            "          group: ${{ 'b' }}\n"
        )
        without_nested = (
            "concurrency:\n"
            "  group: ${{ 'a' }}\n"
            "  cancel-in-progress: false\n"
            "jobs:\n"
            "  preview:\n"
            "    steps:\n"
            "      - run: |\n"
            "          group: ${{ 'c' }}\n"
        )
        # The nested group: lines differ and must NOT be normalised to equality.
        self.assertNotEqual(_workflow_custody_normal_form(with_nested),
                            _workflow_custody_normal_form(without_nested))


class PreMergePreviewRefusalTests(unittest.TestCase):
    """#6574 Fix A: a pre-merge preview APPLY of a high-risk migration is refused."""

    def _repo(self, version, sql):
        import tempfile
        root = Path(tempfile.mkdtemp())
        (root / "supabase" / "migrations").mkdir(parents=True)
        (root / "supabase" / "migrations" / f"{version}_test.sql").write_text(sql, encoding="utf-8")
        return root

    def _run(self, root, allowlist):
        import contextlib
        import io
        from production_business_risk_gate import premerge_preview_check_main
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = premerge_preview_check_main(["--repo", str(root), "--allowlist", allowlist])
        return code, err.getvalue()

    def test_premerge_check_refuses_high_risk_allowlist(self):
        sql = "do $$ begin execute format('revoke execute on function %s from anon', 'x'); end $$;\n"
        root = self._repo("20990101000000", sql)
        code, err = self._run(root, "20990101000000")
        self.assertEqual(code, 1)
        self.assertIn("#6574", err)

    def test_premerge_check_allows_low_risk_allowlist(self):
        sql = "create schema if not exists scratch_six_seven_four;\ncreate table scratch_six_seven_four.t (id int);\n"
        root = self._repo("20990101000001", sql)
        code, _ = self._run(root, "20990101000001")
        self.assertEqual(code, 0)

    def test_premerge_check_refuses_unknown_version(self):
        root = self._repo("20990101000002", "select 1;\n")
        code, _ = self._run(root, "20990101000099")
        self.assertNotEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
