import hashlib
import io
import json
from pathlib import Path
from contextlib import redirect_stderr, redirect_stdout
from types import SimpleNamespace
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import atomic_migration_apply as atomic
import production_business_risk_gate as risk


class AtomicMigrationApplyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self): self.temp.cleanup()

    def authorize(self, sql="lock table x in exclusive mode;", version="29990101000000", strip_outer_transaction=False):
        path = self.root / f"{version}_test.sql"
        path.write_text(sql, encoding="utf-8")
        entry = {"sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "targets": ["preview", "production"]}
        if strip_outer_transaction:
            entry["strip_outer_transaction"] = True
        policy = {"schema_version": 1, "migrations": {version: entry}}
        policy_path = self.root / "policy.json"
        policy_path.write_text(json.dumps(policy), encoding="utf-8")
        return path, policy_path

    def test_curated_lock_policy_refuses_wrong_version_hash_contract_tables_mode_and_missing_contract(self):
        base = {"sha256": atomic.CURATED_CHARACTER_LOCK_SHA256, "targets": ["preview", "production"], "admission_lock_contract": atomic.CURATED_CHARACTER_LOCK_CONTRACT}
        cases = [
            ("29990101000000", dict(base)),
            (atomic.CURATED_CHARACTER_LOCK_VERSION, {**base, "sha256": "0"*64}),
            (atomic.CURATED_CHARACTER_LOCK_VERSION, {**base, "admission_lock_contract": "arbitrary"}),
            (atomic.CURATED_CHARACTER_LOCK_VERSION, {**base, "tables": ["public.assets"]}),
            (atomic.CURATED_CHARACTER_LOCK_VERSION, {**base, "mode": "ACCESS EXCLUSIVE"}),
            (atomic.CURATED_CHARACTER_LOCK_VERSION, {k:v for k,v in base.items() if k!="admission_lock_contract"}),
        ]
        for version, entry in cases:
            with self.subTest(version=version,entry=entry):
                path=self.root/'typed-policy.json';path.write_text(json.dumps({"schema_version":1,"migrations":{version:entry}}))
                with patch.object(atomic,"POLICY",path), self.assertRaises(atomic.Refusal): atomic.read_policy()

    def test_curated_wrapper_refuses_wrong_version_hash_contract_and_missing_contract(self):
        raw=(atomic.ROOT/'supabase/migrations/20261105142616_publisher_character_curation.sql').read_text()
        for version, body, contract in [
            ("29990101000000",raw,atomic.CURATED_CHARACTER_LOCK_CONTRACT),
            (atomic.CURATED_CHARACTER_LOCK_VERSION,raw+" ",atomic.CURATED_CHARACTER_LOCK_CONTRACT),
            (atomic.CURATED_CHARACTER_LOCK_VERSION,raw,"wrong"),
            (atomic.CURATED_CHARACTER_LOCK_VERSION,raw,None),
        ]:
            with self.subTest(version=version,contract=contract), self.assertRaises(atomic.Refusal):
                atomic.build_wrapper(version,"test",body,[body],admission_lock_contract=contract)
        wrapper=atomic.build_wrapper(atomic.CURATED_CHARACTER_LOCK_VERSION,"test",raw,[raw],admission_lock_contract=atomic.CURATED_CHARACTER_LOCK_CONTRACT)
        self.assertLess(wrapper.index(atomic.CURATED_CHARACTER_LOCK_SQL),wrapper.index('do $curation$'))
        self.assertIn("lock_timeout='500ms'",wrapper)
        self.assertIn("statement_timeout='2500ms'",wrapper)
        self.assertIn("transaction_timeout='3s'",wrapper)

    def test_every_existing_noncontract_wrapper_remains_byte_identical(self):
        for version,entry in atomic.read_policy().items():
            if version==atomic.CURATED_CHARACTER_LOCK_VERSION: continue
            raw="select 1;";statements=[raw];name="unchanged"
            expected=("\\set ON_ERROR_STOP on\nBEGIN;\n"+raw+"\nINSERT INTO supabase_migrations.schema_migrations(version, statements, name) VALUES (\n"+atomic.dollar_quote(version,"version")+", ARRAY[\n"+atomic.dollar_quote(raw,"s0")+"\n]::text[], "+atomic.dollar_quote(name,"name")+");\nCOMMIT;\n")
            self.assertEqual(atomic.build_wrapper(version,name,raw,statements),expected)

    def test_split_preserves_semicolons_in_quotes_comments_and_dollar_blocks(self):
        sql = "select ';'; -- ;\n do $$ begin perform ';'; end $$; select 2;"
        self.assertEqual(len(atomic.split_sql(sql)), 3)

    def test_split_keeps_sql_atomic_body_and_ignores_nested_lexical_traps(self):
        sql = r"""CREATE OR REPLACE FUNCTION f() RETURNS int LANGUAGE SQL BEGIN ATOMIC
          SELECT CASE WHEN true THEN CASE WHEN false THEN 1 ELSE 2 END ELSE 3 END;
          SELECT E'escaped \' END; BEGIN ATOMIC'::text;
          /* outer ; END; /* nested BEGIN ATOMIC; */ still-comment */
          BEGIN ATOMIC SELECT 4; END;
        END;
        SELECT 5;"""
        statements = atomic.split_sql(sql)
        self.assertEqual(len(statements), 2)
        self.assertTrue(statements[0].startswith("CREATE OR REPLACE FUNCTION"))
        self.assertIn("BEGIN ATOMIC SELECT 4; END", statements[0])
        self.assertEqual(statements[1], "SELECT 5")

    def test_unclosed_or_unbalanced_sql_atomic_body_is_refused(self):
        for sql in (
            "CREATE FUNCTION f() RETURNS int LANGUAGE SQL BEGIN ATOMIC SELECT 1;",
            "CREATE FUNCTION f() RETURNS int LANGUAGE SQL BEGIN ATOMIC SELECT 1; END END;",
        ):
            with self.subTest(sql=sql), self.assertRaises(atomic.Refusal):
                atomic.split_sql(sql)

    def test_top_level_transaction_control_after_atomic_body_is_refused(self):
        sql = "CREATE FUNCTION f() RETURNS int LANGUAGE SQL BEGIN ATOMIC SELECT 1; END; COMMIT;"
        _, policy = self.authorize(sql)
        with patch.object(atomic, "POLICY", policy), self.assertRaisesRegex(
            atomic.Refusal, "transaction-control"
        ):
            atomic.load_candidate(self.root, "29990101000000", "preview")

    def test_exact_hash_and_single_file_are_required(self):
        path, policy = self.authorize()
        with patch.object(atomic, "POLICY", policy):
            loaded = atomic.load_candidate(self.root, "29990101000000", "preview")
            self.assertEqual(loaded[0], path)
            path.write_text("select 2;", encoding="utf-8")
            with self.assertRaisesRegex(atomic.Refusal, "SHA256 mismatch"):
                atomic.load_candidate(self.root, "29990101000000", "preview")

    def test_policy_hash_is_stable_across_lf_and_windows_crlf_checkouts(self):
        path = self.root / "29990101000000_test.sql"
        canonical = b"lock table x in exclusive mode;\nselect 1;\n"
        path.write_bytes(canonical)
        digest = hashlib.sha256(canonical).hexdigest()
        policy = {
            "schema_version": 1,
            "migrations": {
                "29990101000000": {"sha256": digest, "targets": ["preview", "production"]}
            },
        }
        policy_path = self.root / "policy.json"
        policy_path.write_text(json.dumps(policy), encoding="utf-8")

        with patch.object(atomic, "POLICY", policy_path):
            atomic.validate_policy_bindings(self.root)
            path.write_bytes(canonical.replace(b"\n", b"\r\n"))
            atomic.validate_policy_bindings(self.root)
            loaded = atomic.load_candidate(self.root, "29990101000000", "preview")

        self.assertEqual(loaded[2].encode("utf-8"), canonical)
        self.assertEqual(
            hashlib.sha256(atomic.canonical_migration_bytes(path)).hexdigest(), digest
        )

    def test_statement_timeout_budget_is_bounded_and_scoped_to_the_transaction(self):
        sql, statements = "create index i on t(c);", ["create index i on t(c);"]
        wrapper = atomic.build_wrapper("29990101000000", "test", sql, statements, statement_timeout_ms=1_800_000)
        self.assertIn("BEGIN;" + chr(10) + "SET LOCAL statement_timeout='1800000 ms';" + chr(10), wrapper)
        self.assertIn("COMMIT;", wrapper)
        self.assertNotIn("statement_timeout", atomic.build_wrapper("29990101000000", "test", sql, statements))
        for bad in (59_999, 3_600_001):
            with self.subTest(bad=bad):
                argv = ["atomic_migration_apply.py", "--migrations-dir", str(self.root),
                        "--linked-dir", str(self.root), "--versions", "29990101000000",
                        "--target", "production", "--expected-project-ref", "x",
                        "--mode", "apply", "--statement-timeout-ms", str(bad)]
                with patch.object(sys, "argv", argv), redirect_stderr(io.StringIO()):
                    self.assertEqual(atomic.main(), 2)

    def test_curated_contract_refuses_caller_timeout_budget(self):
        raw = (atomic.ROOT / 'supabase/migrations/20261105142616_publisher_character_curation.sql').read_text()
        with self.assertRaisesRegex(atomic.Refusal, "pins its own statement timeouts"):
            atomic.build_wrapper(atomic.CURATED_CHARACTER_LOCK_VERSION, "test", raw, [raw],
                                 admission_lock_contract=atomic.CURATED_CHARACTER_LOCK_CONTRACT,
                                 statement_timeout_ms=900_000)

    def test_transaction_controls_are_refused(self):
        for control in (
            "begin", "start transaction", "end", "abort", "commit", "rollback",
            "prepare transaction 'x'", "commit prepared 'x'", "rollback prepared 'x'",
            "savepoint x", "release savepoint x",
        ):
            with self.subTest(control=control):
                _, policy = self.authorize(f"{control}; select 1;")
                with patch.object(atomic, "POLICY", policy):
                    with self.assertRaisesRegex(atomic.Refusal, "transaction-control"):
                        atomic.load_candidate(self.root, "29990101000000", "preview")

    def test_outer_transaction_stripping_requires_explicit_opt_in_and_exact_pair(self):
        sql = "-- migration note\nbegin;\ncreate table x(id int);\ncommit;"
        path, policy = self.authorize(sql)
        with patch.object(atomic, "POLICY", policy), self.assertRaisesRegex(
            atomic.Refusal, "transaction-control"
        ):
            atomic.load_candidate(self.root, "29990101000000", "preview")

        path, policy = self.authorize(sql, strip_outer_transaction=True)
        with patch.object(atomic, "POLICY", policy):
            _, _, executable_sql, statements = atomic.load_candidate(
                self.root, "29990101000000", "preview"
            )
        self.assertEqual(statements, ["create table x(id int)"])
        self.assertEqual(executable_sql, "create table x(id int);\n")

    def test_outer_transaction_opt_in_rejects_options_unpaired_and_internal_controls(self):
        cases = (
            "begin transaction; select 1; commit;",
            "begin; select 1;",
            "begin; select 1; commit; commit;",
            "begin; select 1; rollback; commit;",
            "begin; select 1; /* outer /* nested */ tail */ commit; commit;",
            "begin; commit;",
        )
        for sql in cases:
            with self.subTest(sql=sql):
                _, policy = self.authorize(sql, strip_outer_transaction=True)
                with patch.object(atomic, "POLICY", policy), self.assertRaises(atomic.Refusal):
                    atomic.load_candidate(self.root, "29990101000000", "preview")

    def test_nested_leading_comment_cannot_hide_transaction_control(self):
        for strip_outer in (False, True):
            with self.subTest(strip_outer=strip_outer):
                sql = "/* outer /* nested */ tail */ COMMIT;"
                if strip_outer:
                    sql = "BEGIN; SELECT 1; " + sql + " COMMIT;"
                _, policy = self.authorize(sql, strip_outer_transaction=strip_outer)
                with patch.object(atomic, "POLICY", policy), self.assertRaisesRegex(
                    atomic.Refusal, "transaction-control"
                ):
                    atomic.load_candidate(self.root, "29990101000000", "preview")

    def test_quoted_and_literal_transaction_keywords_are_not_controls(self):
        sql = "select 'BEGIN'; select \"COMMIT\";"
        _, policy = self.authorize(sql)
        with patch.object(atomic, "POLICY", policy):
            _, _, _, statements = atomic.load_candidate(self.root, "29990101000000", "preview")
        self.assertEqual(len(statements), 2)
        self.assertEqual(atomic.control_tokens("'BEGIN'"), ["<literal>"])
        self.assertEqual(atomic.control_tokens('"COMMIT"'), ["<identifier>"])

    def test_non_boolean_outer_transaction_policy_flag_is_refused(self):
        _, policy = self.authorize()
        value = json.loads(policy.read_text(encoding="utf-8"))
        value["migrations"]["29990101000000"]["strip_outer_transaction"] = "true"
        policy.write_text(json.dumps(value), encoding="utf-8")
        with patch.object(atomic, "POLICY", policy), self.assertRaisesRegex(
            atomic.Refusal, "transaction flag is invalid"
        ):
            atomic.read_policy()

    def test_classifier_never_falls_through_when_atomic_version_is_mixed(self):
        _, policy = self.authorize()
        with patch.object(atomic, "POLICY", policy):
            self.assertEqual(atomic.classify_allowlist(" 29990101000000 "), "29990101000000")
            self.assertEqual(atomic.classify_allowlist("29990101000001"), "")
            for raw in (
                "29990101000000,29990101000001",
                "29990101000001,29990101000000",
                "29990101000000,",
                ",29990101000000",
            ):
                with self.subTest(raw=raw), self.assertRaises(atomic.Refusal):
                    atomic.classify_allowlist(raw)

    def test_classifier_preserves_targetless_api_and_single_target_entries_refuse(self):
        # Plan step 2.6 (#2367), the #5445 divergence class: an entry that
        # routes one environment through the atomic path leaves the other on
        # the CLI lane, which splits SQL-standard BEGIN ATOMIC bodies. The
        # policy reader therefore refuses any entry that does not target both
        # environments; the classifier's target filter stays for callers and
        # for a future reviewed relaxation, proved here against a compliant
        # entry.
        _, policy = self.authorize()
        value = json.loads(policy.read_text(encoding="utf-8"))
        entry = value["migrations"]["29990101000000"]
        for targets in (["preview"], ["production"]):
            entry["targets"] = targets
            policy.write_text(json.dumps(value), encoding="utf-8")
            with patch.object(atomic, "POLICY", policy):
                with self.subTest(targets=targets):
                    with self.assertRaisesRegex(atomic.Refusal, "must target both preview and production"):
                        atomic.classify_allowlist("29990101000000")
        entry["targets"] = ["preview", "production"]
        policy.write_text(json.dumps(value), encoding="utf-8")
        with patch.object(atomic, "POLICY", policy):
            self.assertEqual(atomic.classify_allowlist("29990101000000"), "29990101000000")
            for target in ("preview", "production"):
                with self.subTest(target=target):
                    self.assertEqual(atomic.classify_allowlist("29990101000000", target), "29990101000000")
                    for raw in ("29990101000000,29990101000001", "29990101000000,29990101000000"):
                        with self.assertRaises(atomic.Refusal):
                            atomic.classify_allowlist(raw, target)
                    for raw in ("", "29990101000000,", ",29990101000000", "invalid"):
                        with self.assertRaises(atomic.Refusal):
                            atomic.classify_allowlist(raw, target)
                with self.assertRaises(atomic.Refusal):
                    atomic.classify_allowlist("29990101000000", "other")

    def test_explicit_batch_is_sorted_and_mixed_unpinned_target_duplicate_refused(self):
        _, policy = self.authorize()
        value = json.loads(policy.read_text())
        first = value["migrations"]["29990101000000"]
        first["batch_group"] = "health"
        value["migrations"]["29990101000001"] = dict(first)
        policy.write_text(json.dumps(value))
        with patch.object(atomic, "POLICY", policy):
            self.assertEqual(atomic.classify_allowlist("29990101000001,29990101000000", "preview"),
                             "29990101000000,29990101000001")
            for raw in ("29990101000000,29990101000000", "29990101000000,29990101000002"):
                with self.assertRaises(atomic.Refusal):
                    atomic.classify_allowlist(raw, "preview")
            # (Plan step 2.6 parity: a production-only refusal of this batch
            # is no longer constructible -- every entry now targets both
            # environments, proved by the classifier test above.)
            value["migrations"]["29990101000001"]["batch_group"] = "other"
            policy.write_text(json.dumps(value))
            with self.assertRaises(atomic.Refusal):
                atomic.classify_allowlist("29990101000000,29990101000001", "preview")

    def test_classifier_cli_passes_target(self):
        for target in (None, "preview", "production"):
            argv = ["atomic_migration_apply.py", "--migrations-dir", str(self.root),
                    "--classify-allowlist", "29990101000000"]
            if target:
                argv.extend(["--target", target])
            with patch.object(sys, "argv", argv), patch.object(
                atomic, "classify_allowlist", return_value="29990101000000"
            ) as classifier, redirect_stdout(io.StringIO()) as output:
                self.assertEqual(atomic.main(), 0)
                classifier.assert_called_once_with("29990101000000", target)
                self.assertEqual(output.getvalue(), "29990101000000\n")

    def test_policy_entries_bind_exactly_one_matching_committed_file(self):
        path, policy = self.authorize()
        with patch.object(atomic, "POLICY", policy):
            atomic.validate_policy_bindings(self.root)
            path.unlink()
            with self.assertRaisesRegex(atomic.Refusal, "exactly one committed migration"):
                atomic.validate_policy_bindings(self.root)

    def test_repository_policy_entries_are_bound_to_committed_migrations(self):
        atomic.validate_policy_bindings(atomic.ROOT / "supabase" / "migrations")

    def test_popdam_format_and_batch_singletons_bind_hash_budgets_and_one_ledger_transaction(self):
        expected={"20261105144622":"a0785c344594a50d1233caa70735f59e904dffe5c9e116aa48a86b64ad79ca5f",
                  "20261105150450":"6a42d62919fa0ddc5069a017dc4aeaf66143f468f3d0fcffaabf769ec9e0cb76"}
        migration_dir=atomic.ROOT/'supabase/migrations'
        for version,digest in expected.items():
            self.assertEqual(atomic.read_policy()[version],{'sha256':digest,'targets':['preview','production'],'strip_outer_transaction':True})
            for target in ['preview','production']:
                self.assertEqual(atomic.classify_allowlist(version,target),version)
                path,name,raw,statements=atomic.load_candidate(migration_dir,version,target)
                self.assertEqual(hashlib.sha256(atomic.canonical_migration_bytes(path)).hexdigest(),digest)
                controls=[atomic.control_tokens(x) for x in statements]
                self.assertNotIn(['BEGIN'],controls);self.assertNotIn(['COMMIT'],controls)
                self.assertIn("set local lock_timeout = '500ms'",raw.lower())
                self.assertIn("set local statement_timeout = '2500ms'",raw.lower())
                self.assertIn("set local transaction_timeout = '3s'",raw.lower())
                wrapper=atomic.build_wrapper(version,name,raw,statements)
                top=[atomic.control_tokens(x) for x in atomic.split_sql(wrapper.replace('\\set ON_ERROR_STOP on\n',''))]
                self.assertEqual([x for x in top if x and x[0] in ['BEGIN','COMMIT']],[['BEGIN'],['COMMIT']])
                self.assertLess(wrapper.lower().index("set local transaction_timeout"),wrapper.index('INSERT INTO supabase_migrations'))
                self.assertLess(wrapper.index('INSERT INTO supabase_migrations'),wrapper.rindex('COMMIT;'))
        with self.assertRaises(atomic.Refusal):atomic.classify_allowlist(','.join(expected),'preview')
        with self.assertRaises(atomic.Refusal):atomic.classify_allowlist(','.join(expected),'production')

    def test_popdam_atomic_policy_refuses_wrong_hash_or_unstripped_outer_control(self):
        original=atomic.read_policy()
        for version in ['20261105144622','20261105150450']:
            for mutation in ['hash','outer']:
                changed=json.loads(json.dumps(original))
                if mutation=='hash':changed[version]['sha256']='0'*64
                else:changed[version]['strip_outer_transaction']=False
                with patch.object(atomic,'read_policy',return_value=changed):
                    with self.assertRaises(atomic.Refusal):atomic.load_candidate(atomic.ROOT/'supabase/migrations',version,'preview')

    def test_orderlist_migration_is_exactly_allowlisted_for_both_targets(self):
        version = "20261009073649"
        expected_digest = "bbe83b7db3ac4eb67a1468da83f32d1d9a5a75695decdf09a2957bcf6b31e590"
        policy = atomic.read_policy()

        self.assertEqual(policy[version], {
            "sha256": expected_digest,
            "targets": ["preview", "production"],
            "strip_outer_transaction": True,
        })
        migration_dir = atomic.ROOT / "supabase" / "migrations"
        path = migration_dir / f"{version}_popdam_orderlist_sheets_integration.sql"
        self.assertEqual(hashlib.sha256(atomic.canonical_migration_bytes(path)).hexdigest(), expected_digest)
        atomic.validate_policy_bindings(migration_dir)
        self.assertEqual(atomic.classify_allowlist(version), version)

    def test_orderlist_allowlist_check_mode_is_offline_and_target_scoped(self):
        version = "20261009073649"
        migration_dir = atomic.ROOT / "supabase" / "migrations"

        for target in ("preview", "production"):
            with self.subTest(target=target):
                argv = [
                    "atomic_migration_apply.py", "--migrations-dir", str(migration_dir),
                    "--linked-dir", str(self.root), "--version", version,
                    "--target", target, "--expected-project-ref", f"{target}-ref",
                    "--mode", "check",
                ]
                output = io.StringIO()
                with patch.object(sys, "argv", argv), patch.object(
                    atomic, "linked_connection",
                    return_value=("postgresql://safe.invalid/db", {"PGSSLMODE": "require"}),
                ) as linked, patch.object(atomic, "validate_remote") as remote, patch.object(
                    atomic.subprocess, "run", side_effect=AssertionError("check mode must not apply SQL")
                ), redirect_stdout(output):
                    self.assertEqual(atomic.main(), 0)

                linked.assert_called_once_with(self.root, f"{target}-ref")
                remote.assert_called_once_with(
                    "postgresql://safe.invalid/db", {"PGSSLMODE": "require"}, version
                )
                self.assertIn(f"ATOMIC PREFLIGHT OK: target={target} version={version}", output.getvalue())

    def test_version_is_validated_before_sql_construction(self):
        with self.assertRaisesRegex(atomic.Refusal, "14-digit"):
            atomic.build_wrapper("x' OR true --", "test", "select 1;", ["select 1"])

    def test_psql_error_redacts_connection_metadata(self):
        secret = "postgresql://user:secret@example.invalid/db"
        failure = SimpleNamespace(returncode=1, stderr=secret, stdout="")
        with patch.object(atomic.shutil, "which", return_value="psql"), patch.object(
            atomic.subprocess, "run", return_value=failure
        ):
            with self.assertRaises(atomic.Refusal) as caught:
                atomic.psql("postgresql://safe.invalid/db", {}, "select 1;")
        self.assertNotIn("secret", str(caught.exception))
        self.assertNotIn("example.invalid", str(caught.exception))
        self.assertIn("REDACTED", str(caught.exception))

    def test_linked_connection_moves_target_to_pg_env_and_sweeps_ambient_target(self):
        linked = self.root / "supabase" / ".temp"
        linked.mkdir(parents=True)
        (linked / "pooler-url").write_text(
            "postgresql://postgres.preview-ref" + "@" + "pooler.example:6543/postgres?sslmode=verify-full",
            encoding="utf-8",
        )
        with patch.dict(atomic.os.environ, {
            "EXPECTED_PROJECT_REF": "preview-ref", "SUPABASE_DB_PASSWORD": "private-value",
            "PGHOST": "wrong-host", "PGHOSTADDR": "wrong-address", "PGSSLMODE": "disable",
            "PAGER": "cat",
        }):
            url, env = atomic.linked_connection(self.root, "preview-ref")
        self.assertIn("pooler.example", url)
        self.assertEqual(env["PGHOST"], "pooler.example")
        self.assertEqual(env["PGPORT"], "6543")
        self.assertEqual(env["PGUSER"], "postgres.preview-ref")
        self.assertEqual(env["PGDATABASE"], "postgres")
        self.assertEqual(env["PGSSLMODE"], "verify-full")
        self.assertEqual(env["PGPASSWORD"], "private-value")
        self.assertNotIn("PGHOSTADDR", env)
        self.assertEqual(env["PAGER"], "cat")

    def test_psql_argv_contains_no_connection_url(self):
        url = "postgresql://postgres.preview-ref" + "@" + "pooler.example:6543/postgres"
        completed = SimpleNamespace(returncode=0, stderr="", stdout="1\n")
        with patch.object(atomic.shutil, "which", return_value="psql"), patch.object(
            atomic.subprocess, "run", return_value=completed
        ) as run:
            self.assertEqual(atomic.psql(url, {"PGHOST": "pooler.example"}, "select 1;"), "1")
        self.assertNotIn(url, run.call_args.args[0])
        self.assertEqual(run.call_args.kwargs["env"]["PGHOST"], "pooler.example")

    def test_remote_validation_accepts_compatible_varchar_and_ignores_extra_columns(self):
        columns = {
            "version": {"data_type": "character varying", "udt_name": "varchar", "is_nullable": "NO"},
            "statements": {"data_type": "ARRAY", "udt_name": "_text", "is_nullable": "YES"},
            "name": {"data_type": "text", "udt_name": "text", "is_nullable": "YES"},
        }
        with patch.object(atomic, "psql", return_value=json.dumps(columns) + "\n0"):
            atomic.validate_remote("postgresql://safe.invalid/db", {}, "29990101000000")

    def test_main_apply_uses_file_path_and_removes_the_temporary_wrapper(self):
        _, policy = self.authorize("create table atomic_test_main(id int);")
        argv = [
            "atomic_migration_apply.py", "--migrations-dir", str(self.root),
            "--linked-dir", str(self.root), "--version", "29990101000000",
            "--target", "preview", "--expected-project-ref", "preview-ref", "--mode", "apply",
        ]
        completed = SimpleNamespace(returncode=0, stderr="", stdout="")
        with patch.object(atomic, "POLICY", policy), patch.object(sys, "argv", argv), patch.object(
            atomic, "linked_connection", return_value=("postgresql://safe.invalid/db", {})
        ), patch.object(atomic, "validate_remote"), patch.object(
            atomic, "psql", return_value="1|1|test"
        ), patch.object(atomic.subprocess, "run", return_value=completed) as run:
            self.assertEqual(atomic.main(), 0)
        command = run.call_args.args[0]
        self.assertNotIn("postgresql://safe.invalid/db", command)
        self.assertIn("-f", command)
        wrapper_path = Path(command[command.index("-f") + 1])
        self.assertFalse(wrapper_path.exists())

    def test_main_apply_failure_redacts_psql_stderr(self):
        _, policy = self.authorize("create table atomic_test_main_fail(id int);")
        argv = [
            "atomic_migration_apply.py", "--migrations-dir", str(self.root),
            "--linked-dir", str(self.root), "--version", "29990101000000",
            "--target", "preview", "--expected-project-ref", "preview-ref", "--mode", "apply",
        ]
        completed = SimpleNamespace(returncode=1, stderr="postgresql://user:secret@host/db", stdout="")
        stderr = io.StringIO()
        with patch.object(atomic, "POLICY", policy), patch.object(sys, "argv", argv), patch.object(
            atomic, "linked_connection", return_value=("postgresql://safe.invalid/db", {})
        ), patch.object(atomic, "validate_remote"), patch.object(
            atomic.subprocess, "run", return_value=completed
        ), redirect_stderr(stderr):
            self.assertEqual(atomic.main(), 2)
        self.assertNotIn("secret", stderr.getvalue())
        self.assertNotIn("host", stderr.getvalue())
        self.assertIn("REDACTED", stderr.getvalue())

    def test_policy_upgrade_requires_fresh_current_main_producer_not_original_source_producer(self):
        original, current = "1" * 40, "3" * 40
        policy_path = "config/atomic-migration-allowlist.json"
        self.assertIn(policy_path, risk.PREVIEW_PRODUCER_PATHS)

        def api(endpoint):
            ref, _, query = endpoint.partition("?")
            self.assertIn("recursive=1", query)
            ref = ref.split("/git/trees/", 1)[1]
            return {"truncated": False, "tree": [
                {"path": path, "type": "blob", "sha":
                 ("original-policy" if ref == original else "upgraded-policy")
                 if path == policy_path else "unchanged"}
                for path in risk.PREVIEW_PRODUCER_PATHS
            ]}

        risk.prove_preview_producer_matches_main(current, risk.exact_main(current), current, api)
        with self.assertRaisesRegex(risk.RiskGateError, "different config/atomic-migration-allowlist.json"):
            risk.prove_preview_producer_matches_main(original, risk.exact_main(current), current, api)

    def test_wrapper_places_sql_and_exact_ledger_row_in_one_transaction(self):
        wrapper = atomic.build_wrapper("29990101000000", "test", "create table x(id int);", ["create table x(id int)"])
        self.assertLess(wrapper.index("BEGIN;"), wrapper.index("create table"))
        self.assertLess(wrapper.index("create table"), wrapper.index("INSERT INTO supabase_migrations.schema_migrations"))
        self.assertLess(wrapper.index("INSERT INTO"), wrapper.index("COMMIT;"))

    def test_monitor_verifiers_are_never_sent_when_logging_could_keep_them(self):
        connection = MagicMock()
        connection.__enter__.return_value = connection
        connection.pgconn.encrypt_password.return_value = b"SCRAM-SHA-256$fixture"
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.fetchone.return_value = (False,)
        env = {
            "MONITOR_AI_ROUTING_PASSWORD": "fixture_only_Monitor00000000000000000000",
            "AI_DEVOPS_PROVIDER_REPORTER_PASSWORD": "fixture_only_Toolkit11111111111111111111",
        }
        policy = {atomic.MONITOR_CREDENTIAL_VERSION: {
            "initial_credential_contract": atomic.MONITOR_CREDENTIAL_CONTRACT}}
        with patch.object(atomic, "read_policy", return_value=policy), \
                patch.object(atomic, "credential_connection", return_value=connection), \
                self.assertRaisesRegex(atomic.Refusal, "logging does not satisfy protected"):
            atomic.initial_monitor_credentials_apply(
                env, atomic.MONITOR_CREDENTIAL_VERSION, "name", "select 1;", ["select 1"])
        statements = [call.args for call in cursor.execute.call_args_list]
        self.assertEqual(statements[-1], (atomic.PROTECTED_PARAMETER_LOGGING_SQL,))
        self.assertNotIn("SCRAM-SHA-256", str(statements))

if __name__ == "__main__": unittest.main()
