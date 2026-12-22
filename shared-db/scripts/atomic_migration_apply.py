#!/usr/bin/env python3
"""Apply explicitly pinned migrations, each with its ledger row atomically.

The normal migration lane remains Supabase CLI. This tool is fail-closed and only
accepts an exact version+SHA256 entry in config/atomic-migration-allowlist.json.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import parse_qsl, unquote, urlparse

from catalog_delta_extended_packet import (
    EXPECTED_EVIDENCE_COUNT, EXPECTED_TYPED_COUNT, apply_extended_release, read_extended_release,
)
from licensor_catalog_delta_packet import (
    CATALOG_DELTA_VERSION, EXPECTED_CAPTURES, EXPECTED_COUNT, PacketError,
    apply_observations, load_packet,
)

ROOT = Path(__file__).resolve().parents[1]
POLICY = ROOT / "config" / "atomic-migration-allowlist.json"
# One reviewed curated source packet. No caller-selected table, mode or budget.
CURATED_CHARACTER_LOCK_CONTRACT = "curated-character-admission-5683-v1"
CURATED_CHARACTER_LOCK_VERSION = "20261105142616"
CURATED_CHARACTER_LOCK_SHA256 = "faa341b2e472907f1e31275068b4c258272f6e0df782401cfaaec000faeb9059"
CURATED_CHARACTER_LOCK_SQL = (
    "SET LOCAL TIME ZONE 'UTC';\n"
    "SET LOCAL lock_timeout='500ms';\n"
    "SET LOCAL statement_timeout='2500ms';\n"
    "SET LOCAL transaction_timeout='3s';\n"
    "LOCK TABLE core.licensor, core.character, core.character_alias, core.taxonomy_source_ref IN SHARE ROW EXCLUSIVE MODE;\n"
)
VERSION_RE = re.compile(r"^(\d{14})_(.+)\.sql$")
VERSION_VALUE_RE = re.compile(r"^\d{14}$")
TX_RE = re.compile(
    r"(?is)^\s*(begin|start\s+transaction|end|abort|commit(?:\s+prepared)?|"
    r"rollback(?:\s+prepared)?|prepare\s+transaction|savepoint|release\s+savepoint)\b"
)
EXPECTED_COLUMNS = {
    "version": ({"text", "character varying"}, "NO", {"text", "varchar"}),
    "statements": ({"ARRAY"}, "YES", {"_text"}),
    "name": ({"text", "character varying"}, "YES", {"text", "varchar"}),
}
HTS_CREDENTIAL_VERSION = "20261105121341"
HTS_CREDENTIAL_ROLE = "designflow_hts_evaluation_reader"
HTS_CREDENTIAL_ENV = "DESIGNFLOW_HTS_EVALUATION_PASSWORD"
MONITOR_CREDENTIAL_VERSION = "20261225162112"
MONITOR_CREDENTIAL_CONTRACT = "monitor-provider-reporting-v1"
MONITOR_CREDENTIAL_SHA256 = "ffe5ab2a1a800dd56a215ad0e1ce3a9b7fbb0282ff6d5f23269fb025dcaf608b"
MONITOR_CA_SHA256 = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7"
MONITOR_CREDENTIAL_ENV = {
    "ai_devops_provider_reporter": "AI_DEVOPS_PROVIDER_REPORTER_PASSWORD",
    "monitor_ai_routing_runtime": "MONITOR_AI_ROUTING_PASSWORD",
}
LIBPQ_ENV_KEYS = frozenset({
    "PGHOST", "PGHOSTADDR", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD",
    "PGPASSFILE", "PGSERVICE", "PGSERVICEFILE", "PGSYSCONFDIR", "PGOPTIONS",
    "PGAPPNAME", "PGSSLMODE", "PGSSLCERT", "PGSSLKEY", "PGSSLROOTCERT",
    "PGSSLCRL", "PGSSLPASSWORD", "PGSSLCERTMODE", "PGSSLMINPROTOCOLVERSION",
    "PGSSLMAXPROTOCOLVERSION", "PGCONNECT_TIMEOUT", "PGTARGETSESSIONATTRS",
    "PGCHANNELBINDING", "PGLOADBALANCEHOSTS", "PGGSSENCMODE",
    "PGSSLNEGOTIATION", "PGREQUIREAUTH", "PGCLIENTENCODING", "PGKRBSRVNAME",
    "PGREALM", "PGGSSLIB",
})
PROTECTED_PARAMETER_LOGGING_SQL = (
    "SELECT (current_setting('log_parameter_max_length') = '0' OR ("
    "current_setting('log_statement') IN ('none','ddl') "
    "AND current_setting('log_min_duration_statement') = '-1' "
    "AND current_setting('log_min_duration_sample') = '-1' "
    "AND current_setting('log_transaction_sample_rate') = '0')) "
    "AND current_setting('log_parameter_max_length_on_error') = '0' "
    "AND coalesce(current_setting('pgaudit.log',true),'none') IN ('','none') "
    "AND coalesce(current_setting('pgaudit.log_parameter',true),'off') = 'off' "
    "AND coalesce(current_setting('pgaudit.role',true),'') = ''"
)


class Refusal(RuntimeError):
    pass


def canonical_migration_bytes(path: Path) -> bytes:
    """Return repository-canonical bytes regardless of checkout line endings."""
    raw = path.read_bytes()
    if b"\r" in raw.replace(b"\r\n", b""):
        raise Refusal(f"migration contains unsupported bare CR line endings: {path.name}")
    return raw.replace(b"\r\n", b"\n")


def validate_version(version: str) -> str:
    if not VERSION_VALUE_RE.fullmatch(version):
        raise Refusal("version must be an exact 14-digit migration version")
    return version


def read_policy() -> dict[str, dict[str, object]]:
    try:
        policy = json.loads(POLICY.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise Refusal("atomic migration policy is missing or invalid") from exc
    if policy.get("schema_version") != 1 or not isinstance(policy.get("migrations"), dict):
        raise Refusal("atomic migration policy has an unsupported shape")
    migrations = policy["migrations"]
    for version, entry in migrations.items():
        validate_version(version)
        if not isinstance(entry, dict):
            raise Refusal(f"atomic policy entry {version} is not an object")
        # Plan step 2.6 (#2367), the #5445 divergence class: an atomic-route
        # migration authorized for one environment only falls through to the
        # Supabase CLI lane in the other, which splits SQL-standard BEGIN
        # ATOMIC bodies (SQLSTATE 42601). Both environments must select the
        # atomic path together or the entry refuses.
        if set(entry.get("targets", [])) != {"preview", "production"}:
            raise Refusal(f"atomic policy entry {version} must target both preview and production")
        if version == CURATED_CHARACTER_LOCK_VERSION or "admission_lock_contract" in entry:
            if (set(entry) != {"sha256", "targets", "admission_lock_contract"}
                    or entry["admission_lock_contract"] != CURATED_CHARACTER_LOCK_CONTRACT
                    or version != CURATED_CHARACTER_LOCK_VERSION
                    or entry.get("sha256") != CURATED_CHARACTER_LOCK_SHA256):
                raise Refusal("curated admission lock contract must bind the one exact version/hash without custom tables, modes or budgets")
        if "batch_group" in entry and (not isinstance(entry["batch_group"], str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}", entry["batch_group"])):
            raise Refusal(f"atomic policy batch group is invalid for {version}")
        if "strip_outer_transaction" in entry and not isinstance(entry["strip_outer_transaction"], bool):
            raise Refusal(f"atomic policy transaction flag is invalid for {version}")
        if (version == HTS_CREDENTIAL_VERSION and entry.get("initial_credential_role") != HTS_CREDENTIAL_ROLE) or (
            "initial_credential_role" in entry and (version != HTS_CREDENTIAL_VERSION or entry["initial_credential_role"] != HTS_CREDENTIAL_ROLE)
        ):
            raise Refusal("initial credential policy is outside the fixed HTS identity allowlist")
        if version == MONITOR_CREDENTIAL_VERSION or "initial_credential_contract" in entry:
            if (version != MONITOR_CREDENTIAL_VERSION
                    or set(entry) != {"sha256", "targets", "initial_credential_contract"}
                    or entry["initial_credential_contract"] != MONITOR_CREDENTIAL_CONTRACT
                    or entry["sha256"] != MONITOR_CREDENTIAL_SHA256):
                raise Refusal("initial credential contract is outside the fixed Monitor version")
    return migrations


def classify_allowlist(raw: str, target: str | None = None) -> str:
    """Return sorted explicitly grouped versions, or empty for the normal CLI lane."""
    items = raw.split(",")
    if not items or any(not item.strip() for item in items):
        raise Refusal("allowlist contains an empty or malformed entry")
    versions = [validate_version(item.strip()) for item in items]
    if target not in (None, "preview", "production"):
        raise Refusal("atomic classification target is invalid")
    policy = read_policy()
    eligible = {version for version, entry in policy.items()
                if target is None or target in entry.get("targets", [])}
    if len(versions) != len(set(versions)):
        raise Refusal("allowlist contains duplicate versions")
    opted = set(versions) & set(policy)
    if not opted:
        return ""
    if opted != set(versions) or not opted <= eligible:
        raise Refusal("atomic allowlist mixes unpinned or unauthorized target versions")
    if len(versions) > 1:
        groups = {policy[v].get("batch_group") for v in versions}
        if len(groups) != 1 or None in groups or not next(iter(groups)):
            raise Refusal("an atomically authorized migration must be the only allowlisted version unless all share an explicit batch group")
    return ",".join(sorted(versions))


def validate_policy_bindings(migrations_dir: Path) -> None:
    """Prove every authorization is committed with exactly the bytes it names."""
    for version, entry in read_policy().items():
        matches = sorted(migrations_dir.glob(f"{version}_*.sql"))
        if len(matches) != 1:
            raise Refusal(
                f"atomic policy {version} must bind exactly one committed migration; "
                f"found {len(matches)}"
            )
        digest = hashlib.sha256(canonical_migration_bytes(matches[0])).hexdigest()
        if digest != entry.get("sha256"):
            raise Refusal(f"atomic policy SHA256 mismatch for {version}")
        targets = entry.get("targets")
        if not isinstance(targets, list) or not targets or not set(targets) <= {"preview", "production"}:
            raise Refusal(f"atomic policy targets are invalid for {version}")


def split_sql(raw: str) -> list[str]:
    """Split statements, keeping SQL-standard atomic function bodies intact."""
    out: list[str] = []
    start = 0
    i = 0
    state = "normal"
    dollar = ""
    block_comment_depth = 0
    single_escape = False
    prefix_words: list[str] = []
    create_routine = False
    previous_word = ""
    atomic_depth = 0
    case_depth = 0
    routine_body_closed = False

    def reset_statement() -> None:
        nonlocal prefix_words, create_routine, previous_word, atomic_depth, case_depth, routine_body_closed
        prefix_words = []
        create_routine = False
        previous_word = ""
        atomic_depth = 0
        case_depth = 0
        routine_body_closed = False

    while i < len(raw):
        c = raw[i]
        n = raw[i + 1] if i + 1 < len(raw) else ""
        if state == "normal":
            if routine_body_closed:
                if c.isspace():
                    i += 1
                    continue
                if c == "-" and n == "-":
                    state = "line"
                    i += 2
                    continue
                if c == "/" and n == "*":
                    state = "block"
                    block_comment_depth = 1
                    i += 2
                    continue
                if c != ";":
                    raise Refusal("unexpected tokens after SQL-standard atomic routine body")
            if c == "'":
                state = "single"
                single_escape = i > 0 and raw[i - 1] in "eE" and (
                    i == 1 or not (raw[i - 2].isalnum() or raw[i - 2] in "_$")
                )
                previous_word = ""
            elif c == '"':
                state = "double"
                previous_word = ""
            elif c == "-" and n == "-":
                state = "line"
                i += 1
            elif c == "/" and n == "*":
                state = "block"
                block_comment_depth = 1
                i += 1
            elif c == "$":
                m = re.match(r"\$[A-Za-z_][A-Za-z_0-9]*\$|\$\$", raw[i:])
                if m:
                    dollar = m.group(0)
                    state = "dollar"
                    previous_word = ""
                    i += len(dollar) - 1
                else:
                    previous_word = ""
            elif c.isalpha() or c == "_":
                end = i + 1
                while end < len(raw) and (raw[end].isalnum() or raw[end] in "_$"):
                    end += 1
                word = raw[i:end].upper()
                if len(prefix_words) < 4:
                    prefix_words.append(word)
                    if prefix_words[:2] in (["CREATE", "FUNCTION"], ["CREATE", "PROCEDURE"]):
                        create_routine = True
                    elif prefix_words[:4] in (
                        ["CREATE", "OR", "REPLACE", "FUNCTION"],
                        ["CREATE", "OR", "REPLACE", "PROCEDURE"],
                    ):
                        create_routine = True

                if create_routine:
                    if atomic_depth == 0 and previous_word == "BEGIN" and word == "ATOMIC":
                        atomic_depth = 1
                    elif atomic_depth > 0:
                        if previous_word == "BEGIN" and word == "ATOMIC":
                            atomic_depth += 1
                        elif word == "CASE":
                            case_depth += 1
                        elif word == "END":
                            if case_depth:
                                case_depth -= 1
                            else:
                                atomic_depth -= 1
                                if atomic_depth == 0:
                                    create_routine = False
                                    routine_body_closed = True
                previous_word = word
                i = end
                continue
            elif c == ";" and atomic_depth == 0:
                statement = raw[start:i].strip()
                if statement: out.append(statement)
                start = i + 1
                reset_statement()
            elif not c.isspace():
                previous_word = ""
        elif state == "single":
            if single_escape and c == "\\" and n:
                i += 1
            elif c == "'" and n == "'":
                i += 1
            elif c == "'":
                state = "normal"
        elif state == "double":
            if c == '"' and n == '"':
                i += 1
            elif c == '"':
                state = "normal"
        elif state == "line":
            if c == "\n": state = "normal"
        elif state == "block":
            if c == "/" and n == "*":
                block_comment_depth += 1
                i += 1
            elif c == "*" and n == "/":
                block_comment_depth -= 1
                i += 1
                if block_comment_depth == 0:
                    state = "normal"
        elif state == "dollar" and raw.startswith(dollar, i):
            state = "normal"
            i += len(dollar) - 1
        i += 1
    if state not in {"normal", "line"}:
        raise Refusal(f"unterminated SQL lexical state: {state}")
    if atomic_depth:
        raise Refusal("unterminated SQL-standard atomic routine body")
    tail = raw[start:].strip()
    if tail: out.append(tail)
    return out


def control_tokens(statement: str) -> list[str]:
    """Return significant tokens, treating quoted text as opaque non-keywords."""
    tokens: list[str] = []
    i = 0
    state = "normal"
    dollar = ""
    comment_depth = 0
    single_escape = False
    while i < len(statement):
        c = statement[i]
        n = statement[i + 1] if i + 1 < len(statement) else ""
        if state == "normal":
            if c.isspace():
                i += 1
                continue
            if c == "-" and n == "-":
                state = "line"
                i += 2
                continue
            if c == "/" and n == "*":
                state = "block"
                comment_depth = 1
                i += 2
                continue
            if c == "'":
                tokens.append("<literal>")
                state = "single"
                single_escape = i > 0 and statement[i - 1] in "eE" and (
                    i == 1 or not (statement[i - 2].isalnum() or statement[i - 2] in "_$")
                )
                i += 1
                continue
            if c == '"':
                tokens.append("<identifier>")
                state = "double"
                i += 1
                continue
            if c == "$":
                match = re.match(r"\$[A-Za-z_][A-Za-z_0-9]*\$|\$\$", statement[i:])
                if match:
                    tokens.append("<literal>")
                    dollar = match.group(0)
                    state = "dollar"
                    i += len(dollar)
                    continue
            if c.isalpha() or c == "_":
                end = i + 1
                while end < len(statement) and (statement[end].isalnum() or statement[end] in "_$"):
                    end += 1
                tokens.append(statement[i:end].upper())
                i = end
                continue
            tokens.append(c)
            i += 1
        elif state == "single":
            if single_escape and c == "\\" and n:
                i += 2
            elif c == "'" and n == "'":
                i += 2
            elif c == "'":
                state = "normal"
                i += 1
            else:
                i += 1
        elif state == "double":
            if c == '"' and n == '"':
                i += 2
            elif c == '"':
                state = "normal"
                i += 1
            else:
                i += 1
        elif state == "line":
            if c == "\n":
                state = "normal"
            i += 1
        elif state == "block":
            if c == "/" and n == "*":
                comment_depth += 1
                i += 2
            elif c == "*" and n == "/":
                comment_depth -= 1
                i += 2
                if comment_depth == 0:
                    state = "normal"
            else:
                i += 1
        elif state == "dollar":
            if statement.startswith(dollar, i):
                state = "normal"
                i += len(dollar)
            else:
                i += 1
    return tokens


def dollar_quote(value: str, seed: str) -> str:
    tag = f"$atomic_{seed}$"
    if tag in value:
        raise Refusal("generated dollar-quote tag collides with migration text")
    return f"{tag}{value}{tag}"


def load_candidate(migrations_dir: Path, version: str, target: str) -> tuple[Path, str, str, list[str]]:
    validate_version(version)
    entry = read_policy().get(version)
    if not entry or target not in entry.get("targets", []):
        raise Refusal(f"version {version} is not atomically authorized for {target}")
    matches = sorted(migrations_dir.glob(f"{version}_*.sql"))
    if len(matches) != 1:
        raise Refusal(f"expected exactly one migration for {version}; found {len(matches)}")
    path = matches[0]
    match = VERSION_RE.fullmatch(path.name)
    if not match or match.group(1) != version:
        raise Refusal("migration filename/version mismatch")
    raw_bytes = canonical_migration_bytes(path)
    digest = hashlib.sha256(raw_bytes).hexdigest()
    if digest != entry.get("sha256"):
        raise Refusal(f"SHA256 mismatch for {version}")
    raw = raw_bytes.decode("utf-8")
    statements = split_sql(raw)
    if not statements:
        raise Refusal("migration is empty")
    if entry.get("strip_outer_transaction", False):
        if len(statements) < 3 or control_tokens(statements[0]) != ["BEGIN"] or control_tokens(statements[-1]) != ["COMMIT"]:
            raise Refusal("opted-in migration must have one exact outer BEGIN and COMMIT")
        statements = statements[1:-1]
        if not statements:
            raise Refusal("opted-in migration has no body statements")
        raw = ";\n".join(statements) + ";\n"
    controls = [s for s in statements if TX_RE.match(" ".join(control_tokens(s)))]
    if controls:
        raise Refusal("migration contains forbidden transaction-control statements")
    return path, match.group(2), raw, statements


def linked_connection(linked_dir: Path, expected_ref: str) -> tuple[str, dict[str, str]]:
    if os.environ.get("EXPECTED_PROJECT_REF") != expected_ref:
        raise Refusal("EXPECTED_PROJECT_REF environment does not match requested ref")
    if not os.environ.get("SUPABASE_DB_PASSWORD"):
        raise Refusal("SUPABASE_DB_PASSWORD is missing")
    url_file = linked_dir / "supabase" / ".temp" / "pooler-url"
    if not url_file.is_file():
        raise Refusal("linked Supabase pooler-url is missing")
    url = url_file.read_text(encoding="utf-8").strip()
    parsed = urlparse(url)
    if parsed.scheme not in {"postgres", "postgresql"} or not parsed.hostname:
        raise Refusal("linked pooler-url is malformed")
    if "#" in url:
        raise Refusal("linked pooler-url contains an unsupported fragment")
    if parsed.password is not None:
        raise Refusal("linked pooler-url unexpectedly contains a password")
    if not parsed.username or not parsed.username.endswith("." + expected_ref):
        raise Refusal("linked pooler-url user does not prove the expected project ref")
    if expected_ref not in url:
        raise Refusal("linked pooler-url does not contain the expected project ref")
    try:
        host = unquote(parsed.hostname)
        user = unquote(parsed.username or "")
        database = unquote(parsed.path.removeprefix("/"))
        port = parsed.port
        params = parse_qsl(parsed.query, keep_blank_values=True, strict_parsing=True)
    except (ValueError, UnicodeDecodeError) as exc:
        raise Refusal("linked pooler-url has invalid connection fields") from exc
    if (not host or re.search(r"[\s@,]", host) or not user
            or not user.endswith("." + expected_ref) or not database):
        raise Refusal("linked pooler-url has invalid host, user, or database")
    if any(key != "sslmode" for key, _ in params) or len(params) > 1:
        raise Refusal("linked pooler-url has unsupported connection parameters")
    sslmode = params[0][1] if params else "require"
    if sslmode not in {"require", "verify-ca", "verify-full"}:
        raise Refusal("linked pooler-url has an unsafe sslmode")
    env = {key: value for key, value in os.environ.items() if key.upper() not in LIBPQ_ENV_KEYS}
    env.update(PGHOST=host, PGUSER=user, PGDATABASE=database, PGSSLMODE=sslmode)
    if port is not None:
        env["PGPORT"] = str(port)
    env["PGPASSWORD"] = env["SUPABASE_DB_PASSWORD"]
    return url, env


def redact_psql_error(stderr: str, url: str, env: dict[str, str]) -> str:
    text = stderr or ""
    secrets = [url, env.get("PGPASSWORD", ""), env.get("SUPABASE_DB_PASSWORD", "")]
    for secret in secrets:
        if secret:
            text = text.replace(secret, "[REDACTED]")
    text = re.sub(r"postgres(?:ql)?://\S+", "[REDACTED_DATABASE_URL]", text, flags=re.I)
    text = re.sub(
        r'\b(host|user|database|password)\s*[=:]\s*(?:"[^"]*"|\S+)',
        lambda match: f"{match.group(1)}=[REDACTED]",
        text,
        flags=re.I,
    )
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return "\n".join(lines[:8]) or "psql returned no diagnostic text"


def psql(url: str, env: dict[str, str], sql: str, *, capture: bool = True) -> str:
    if shutil.which("psql") is None:
        raise Refusal("psql is not installed on this runner")
    result = subprocess.run(
        ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At"],
        input=sql, text=True, env=env, capture_output=capture, check=False,
    )
    if result.returncode:
        raise Refusal("psql failed:\n" + redact_psql_error(result.stderr or "", url, env))
    return (result.stdout or "").strip()


def validate_remote(url: str, env: dict[str, str], version: str) -> None:
    validate_version(version)
    sql = """
select coalesce(jsonb_object_agg(
  column_name,
  jsonb_build_object('data_type', data_type, 'udt_name', udt_name, 'is_nullable', is_nullable)
), '{}'::jsonb)::text
from information_schema.columns
where table_schema='supabase_migrations' and table_name='schema_migrations'
  and column_name in ('version', 'statements', 'name');
select count(*) from supabase_migrations.schema_migrations where version = '""" + version + "';\n"
    lines = psql(url, env, sql).splitlines()
    if len(lines) != 2:
        raise Refusal("unexpected migration-ledger catalog result")
    try:
        actual = json.loads(lines[0])
    except json.JSONDecodeError as exc:
        raise Refusal("unexpected migration-ledger catalog result") from exc
    if not isinstance(actual, dict) or set(actual) != set(EXPECTED_COLUMNS):
        raise Refusal("required migration-ledger columns are missing")
    for column, (data_types, nullable, udt_names) in EXPECTED_COLUMNS.items():
        metadata = actual[column]
        if not isinstance(metadata, dict) or (
            metadata.get("data_type") not in data_types
            or metadata.get("is_nullable") != nullable
            or metadata.get("udt_name") not in udt_names
        ):
            raise Refusal(f"migration-ledger column {column} has an incompatible type")
    if lines[1] != "0":
        raise Refusal(f"version {version} is already applied")


def build_wrapper(version: str, name: str, raw: str, statements: list[str], *, admission_lock_contract: str | None = None, statement_timeout_ms: int | None = None) -> str:
    validate_version(version)
    prelude = ""
    if version == CURATED_CHARACTER_LOCK_VERSION and admission_lock_contract is None:
        raise Refusal("curated admission wrapper requires its named lock contract")
    if admission_lock_contract is not None:
        if (admission_lock_contract != CURATED_CHARACTER_LOCK_CONTRACT
                or version != CURATED_CHARACTER_LOCK_VERSION
                or hashlib.sha256(raw.encode("utf-8")).hexdigest() != CURATED_CHARACTER_LOCK_SHA256):
            raise Refusal("curated admission wrapper contract/version/hash mismatch")
        if statement_timeout_ms is not None:
            # The curated contract pins its own SET LOCAL timeouts exactly; a
            # caller-supplied budget would rewrite reviewed bytes.
            raise Refusal("curated admission wrapper pins its own statement timeouts")
        prelude = CURATED_CHARACTER_LOCK_SQL
    elif statement_timeout_ms is not None:
        # Plan step 2.6 (#2367): the large-table preflight flags batches whose
        # statements scale with production table size (#1427, #5165); the
        # caller may then bound this transaction's statement time explicitly
        # instead of inheriting the server default. SET LOCAL scopes the
        # override to this one transaction and vanishes at COMMIT.
        prelude = f"SET LOCAL statement_timeout='{int(statement_timeout_ms)} ms';\n"
    values = ",\n".join(dollar_quote(s, f"s{i}") for i, s in enumerate(statements))
    return (
        "\\set ON_ERROR_STOP on\nBEGIN;\n" + prelude + raw.rstrip() + "\n"
        "INSERT INTO supabase_migrations.schema_migrations(version, statements, name) VALUES (\n"
        + dollar_quote(version, "version") + ", ARRAY[\n" + values + "\n]::text[], "
        + dollar_quote(name, "name") + ");\nCOMMIT;\n"
    )


def credential_connection(env: dict[str, str], *, reader: bool = False, monitor_role: str | None = None):
    """Use exactly the already-proved libpq target, with no ambient overrides."""
    import psycopg
    saved = {key: os.environ[key] for key in LIBPQ_ENV_KEYS if key in os.environ}
    try:
        for key in LIBPQ_ENV_KEYS:
            os.environ.pop(key, None)
        os.environ.update({key: value for key, value in env.items() if key in LIBPQ_ENV_KEYS})
        if reader or monitor_role:
            # Pooler usernames retain the project suffix of the proved operator.
            suffix = "." + env["PGUSER"].split(".", 1)[1] if "." in env["PGUSER"] else ""
            role = HTS_CREDENTIAL_ROLE if reader else monitor_role
            password_variable = HTS_CREDENTIAL_ENV if reader else MONITOR_CREDENTIAL_ENV[role]
            os.environ["PGUSER"] = role + suffix
            os.environ["PGPASSWORD"] = env[password_variable]
        return psycopg.connect(connect_timeout=15)
    finally:
        for key in LIBPQ_ENV_KEYS:
            os.environ.pop(key, None)
        os.environ.update(saved)


def licensor_catalog_apply(env: dict[str, str], version: str, name: str, raw: str,
                           statements: list[str]) -> None:
    """Commit the pinned packet, catalog change, and ledger row together."""
    if version != CATALOG_DELTA_VERSION:
        raise Refusal("private catalog packet is outside its fixed migration version")
    try:
        token = env.get("LICENSOR_CATALOG_SOURCE_TOKEN", "")
        observations = load_packet(token)
        extended = read_extended_release(token)
        with credential_connection(env) as connection:
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL lock_timeout = '5s'")
                cursor.execute("SET LOCAL statement_timeout = '30s'")
                cursor.execute("SET LOCAL transaction_timeout = '90s'")
                # A licensed value must never appear in query text or parameter logs.
                cursor.execute(PROTECTED_PARAMETER_LOGGING_SQL)
                if cursor.fetchone() != (True,):
                    raise Refusal("database logging does not satisfy protected catalog transport")
                cursor.execute("""
                    SELECT NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations
                                       WHERE version = '20261225163001')
                      AND to_regclass('plm.licensor_catalog_delta_capture') IS NULL
                      AND to_regclass('plm.licensor_catalog_delta_record') IS NULL
                """)
                if cursor.fetchone() != (True,):
                    raise Refusal("unexpected predecessor catalog state, no catalog changes applied")
                cursor.execute(raw, prepare=False)
                apply_observations(cursor, observations)
                apply_extended_release(cursor, extended)
                cursor.execute(
                    "INSERT INTO supabase_migrations.schema_migrations(version,statements,name) VALUES (%s,%s,%s)",
                    (version, statements, name),
                )
    except PacketError as exc:
        raise Refusal(str(exc)) from None
    except Refusal:
        raise
    except Exception:
        # Driver diagnostics may contain protected parameters and must stay out of CI.
        raise Refusal("private catalog apply failed; data, DDL, and ledger rolled back together") from None


def initial_credential_apply(env: dict[str, str], version: str, name: str, raw: str,
                             statements: list[str]) -> None:
    """Initial password, approved DDL and ledger commit together; never rotate."""
    if version != HTS_CREDENTIAL_VERSION or read_policy()[version].get("initial_credential_role") != HTS_CREDENTIAL_ROLE:
        raise Refusal("initial credential request is outside the fixed HTS identity allowlist")
    secret = env.get(HTS_CREDENTIAL_ENV, "")
    if len(secret) < 32 or "\x00" in secret or "\n" in secret or "\r" in secret:
        raise Refusal("protected initial HTS evaluation credential is missing or invalid")
    try:
        with credential_connection(env) as connection:
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_advisory_xact_lock(hashtextextended('designflow_hts_evaluation_reader',0))")
                # Do not weaken logging. Refuse configurations that could log bind
                # values, and never send a password in SQL text, files or argv.
                cursor.execute(PROTECTED_PARAMETER_LOGGING_SQL)
                if cursor.fetchone() != (True,):
                    raise Refusal("database logging does not satisfy protected credential transport")
                cursor.execute("SELECT rolpassword IS NOT NULL FROM pg_authid WHERE rolname=%s", (HTS_CREDENTIAL_ROLE,))
                prior = cursor.fetchone()
                provision = prior is None or prior == (False,)
                if not provision:
                    # Existing credentials are never overwritten. Only successful
                    # authentication with this exact protected value permits reuse.
                    with credential_connection(env, reader=True) as reader:
                        with reader.cursor() as check:
                            check.execute("SELECT current_user")
                            if check.fetchone() != (HTS_CREDENTIAL_ROLE,):
                                raise Refusal("existing evaluation credential identity is unverified")
                cursor.execute(raw, prepare=False)
                if provision:
                    cursor.execute("SELECT set_config('app.hts_evaluation_initial_password', %s, true)", (secret,))
                    # SQL text contains no value. The exception boundary prevents
                    # nested dynamic SQL from returning a password-bearing context.
                    cursor.execute("""DO $credential$
                    BEGIN
                      EXECUTE format('ALTER ROLE designflow_hts_evaluation_reader PASSWORD %L',
                        current_setting('app.hts_evaluation_initial_password'));
                    EXCEPTION WHEN OTHERS THEN
                      RAISE EXCEPTION 'initial evaluation credential issuance failed';
                    END $credential$;""")
                    cursor.execute("SELECT set_config('app.hts_evaluation_initial_password', '', true)")
                cursor.execute("SELECT rolpassword IS NOT NULL FROM pg_authid WHERE rolname=%s", (HTS_CREDENTIAL_ROLE,))
                if cursor.fetchone() != (True,):
                    raise Refusal("initial evaluation credential verification failed")
                cursor.execute("INSERT INTO supabase_migrations.schema_migrations(version,statements,name) VALUES (%s,%s,%s)",
                    (version, statements, name))
    except Refusal:
        raise
    except Exception:
        # Driver errors may contain parameters, DSNs or provider diagnostics.
        # The transaction context has rolled everything back before this result.
        raise Refusal("initial evaluation access apply failed; DDL, credential and ledger rolled back together") from None


def monitor_credential_values(env: dict[str, str]) -> dict[str, str]:
    passwords = {role: env.get(variable, "") for role, variable in MONITOR_CREDENTIAL_ENV.items()}
    if (any(not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", password) for password in passwords.values())
            or len(set(passwords.values())) != len(passwords)):
        raise Refusal("both protected Monitor passwords must be distinct, URL-safe and at least 32 characters")
    return passwords


def initial_monitor_credentials_apply(env: dict[str, str], version: str, name: str, raw: str,
                                      statements: list[str]) -> None:
    """Activate the two pre-existing app roles and ledger row in one transaction."""
    if (version != MONITOR_CREDENTIAL_VERSION
            or read_policy()[version].get("initial_credential_contract") != MONITOR_CREDENTIAL_CONTRACT):
        raise Refusal("initial Monitor credentials are outside the fixed version")
    passwords = monitor_credential_values(env)
    try:
        with credential_connection(env) as connection:
            # libpq builds SCRAM verifiers locally. Plaintext never becomes SQL
            # text, a bind value, a temporary file, or a subprocess argument.
            verifiers = {
                role: connection.pgconn.encrypt_password(password.encode("ascii"), role.encode("ascii"),
                                                        b"scram-sha-256").decode("ascii")
                for role, password in passwords.items()
            }
            if any(not verifier.startswith("SCRAM-SHA-256$") for verifier in verifiers.values()):
                raise Refusal("libpq did not return both SCRAM verifiers")
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL lock_timeout = '5s'")
                cursor.execute("SET LOCAL statement_timeout = '30s'")
                cursor.execute("SELECT pg_advisory_xact_lock(hashtextextended('monitor-provider-reporting-v1',0))")
                # Same rule as the other protected transports: the SCRAM verifiers
                # below are bind values, so refuse logging that would keep them.
                cursor.execute(PROTECTED_PARAMETER_LOGGING_SQL)
                if cursor.fetchone() != (True,):
                    raise Refusal("database logging does not satisfy protected credential transport")
                cursor.execute(
                    "SELECT rolname, rolcanlogin, rolpassword IS NOT NULL, "
                    "rolsuper OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls, "
                    "EXISTS (SELECT FROM pg_auth_members WHERE member = roles.oid) "
                    "FROM pg_authid AS roles WHERE rolname = ANY(%s) ORDER BY rolname", (list(passwords),),
                )
                if cursor.fetchall() != [(role, False, False, False, False) for role in passwords]:
                    raise Refusal("both pre-existing Monitor roles must be dormant and passwordless with no role memberships")
                cursor.execute(raw, prepare=False)
                cursor.execute("SELECT set_config('app.monitor_routing_verifier', %s, true), "
                               "set_config('app.monitor_reporter_verifier', %s, true)",
                               (verifiers["monitor_ai_routing_runtime"], verifiers["ai_devops_provider_reporter"]))
                cursor.execute("""DO $credential$
                    BEGIN
                      EXECUTE format('ALTER ROLE monitor_ai_routing_runtime PASSWORD %L',
                        current_setting('app.monitor_routing_verifier'));
                      EXECUTE format('ALTER ROLE ai_devops_provider_reporter PASSWORD %L',
                        current_setting('app.monitor_reporter_verifier'));
                    EXCEPTION WHEN OTHERS THEN
                      RAISE EXCEPTION 'initial Monitor credential issuance failed';
                    END $credential$;""")
                cursor.execute("SELECT set_config('app.monitor_routing_verifier', '', true), "
                               "set_config('app.monitor_reporter_verifier', '', true)")
                cursor.execute(
                    "SELECT rolname, rolcanlogin, coalesce(rolpassword = CASE rolname "
                    "WHEN 'ai_devops_provider_reporter' THEN %s "
                    "WHEN 'monitor_ai_routing_runtime' THEN %s END,false) "
                    "FROM pg_authid WHERE rolname = ANY(%s) ORDER BY rolname",
                    (verifiers["ai_devops_provider_reporter"], verifiers["monitor_ai_routing_runtime"], list(passwords)),
                )
                if cursor.fetchall() != [(role, True, True) for role in passwords]:
                    raise Refusal("both initial Monitor logins and SCRAM credentials must exist before commit")
                cursor.execute("INSERT INTO supabase_migrations.schema_migrations(version,statements,name) VALUES (%s,%s,%s)",
                               (version, statements, name))
    except Refusal:
        raise
    except Exception:
        raise Refusal("initial Monitor access apply failed; both roles and ledger rolled back together") from None


def verify_monitor_credential_logins(env: dict[str, str]) -> None:
    try:
        for role in MONITOR_CREDENTIAL_ENV:
            with credential_connection(env, monitor_role=role) as runtime:
                with runtime.cursor() as cursor:
                    cursor.execute("SELECT current_user")
                    if cursor.fetchone() != (role,):
                        raise Refusal("Monitor runtime identity differs")
    except Exception:
        raise Refusal("Monitor access committed but login verification failed; preserve ledger and recover without rerun or rotation") from None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--migrations-dir", type=Path, required=True)
    parser.add_argument("--classify-allowlist")
    parser.add_argument("--linked-dir", type=Path)
    parser.add_argument("--version")
    parser.add_argument("--versions")
    parser.add_argument("--target", choices=["preview", "production"])
    parser.add_argument("--expected-project-ref")
    parser.add_argument("--mode", choices=["check", "apply"])
    parser.add_argument("--statement-timeout-ms", type=int,
                        help="bounded per-transaction statement timeout for a large-table batch (plan step 2.6); 60000..3600000")
    args = parser.parse_args()
    if args.statement_timeout_ms is not None and not 60_000 <= args.statement_timeout_ms <= 3_600_000:
        print("REFUSED: --statement-timeout-ms must be between 60000 and 3600000", file=sys.stderr)
        return 2
    try:
        if args.classify_allowlist is not None:
            print(classify_allowlist(args.classify_allowlist, args.target))
            return 0
        missing = [
            flag
            for flag, value in (
                ("--linked-dir", args.linked_dir),
                ("--version or --versions", args.version or args.versions),
                ("--target", args.target),
                ("--expected-project-ref", args.expected_project_ref),
                ("--mode", args.mode),
            )
            if value is None
        ]
        if missing:
            raise Refusal("missing required apply arguments: " + ", ".join(missing))
        if args.version and args.versions:
            raise Refusal("name --version OR --versions")
        requested = args.versions or args.version
        classified = classify_allowlist(requested, args.target)
        if not classified:
            raise Refusal("requested versions are not atomically authorized")
        versions = classified.split(",")
        # Validate every byte, target and ledger before the first mutation.
        candidates = [(version, *load_candidate(args.migrations_dir, version, args.target)) for version in versions]
        url, env = linked_connection(args.linked_dir, args.expected_project_ref)
        if MONITOR_CREDENTIAL_VERSION in versions:
            ca = ROOT / "scripts/certs/supabase-root-2021.crt"
            if not ca.is_file() or hashlib.sha256(canonical_migration_bytes(ca)).hexdigest() != MONITOR_CA_SHA256:
                raise Refusal("the pinned Supabase root certificate is missing or changed")
            env.update(PGSSLMODE="verify-full", PGSSLROOTCERT=str(ca))
            if args.mode == "apply":
                monitor_credential_values(env)
        for version, path, name, raw, statements in candidates:
            credential = read_policy()[version].get("initial_credential_role")
            if credential and args.mode == "apply" and len(env.get(HTS_CREDENTIAL_ENV, "")) < 32:
                raise Refusal("protected initial HTS evaluation credential is missing or invalid")
            validate_remote(url, env, version)
            print(f"ATOMIC PREFLIGHT OK: target={args.target} version={version} sha256={hashlib.sha256(canonical_migration_bytes(path)).hexdigest()} statements={len(statements)}")
        if args.mode == "check":
            return 0
        for version, path, name, raw, statements in candidates:
            if version == CATALOG_DELTA_VERSION:
                licensor_catalog_apply(env, version, name, raw, statements)
                verify = psql(url, env, "select count(*)||'|'||coalesce(max(cardinality(statements)),-1)||'|'||"
                    "coalesce(max(name),'') from supabase_migrations.schema_migrations where version='" + version + "';\n")
                if verify != f"1|{len(statements)}|{name}":
                    raise Refusal("private catalog committed but ledger verification failed")
                print(f"ATOMIC APPLY OK: target={args.target} version={version} ledger_row=1 statements={len(statements)}"
                      f" captures={EXPECTED_CAPTURES} supplemental={EXPECTED_COUNT}"
                      f" typed={EXPECTED_TYPED_COUNT} scoped_evidence={EXPECTED_EVIDENCE_COUNT}")
                continue
            if version == MONITOR_CREDENTIAL_VERSION:
                initial_monitor_credentials_apply(env, version, name, raw, statements)
                verify = psql(url, env, "select count(*)||'|'||coalesce(max(cardinality(statements)),-1)||'|'||"
                    "coalesce(max(name),'') from supabase_migrations.schema_migrations where version='" + version + "';\n")
                if verify != f"1|{len(statements)}|{name}":
                    raise Refusal("Monitor access committed but ledger verification failed; do not rerun or rotate")
                verify_monitor_credential_logins(env)
                print(f"ATOMIC APPLY OK: target={args.target} version={version} ledger_row=1 statements={len(statements)}")
                continue
            if read_policy()[version].get("initial_credential_role"):
                initial_credential_apply(env, version, name, raw, statements)
                verify = psql(url, env, "select count(*)||'|'||coalesce(max(cardinality(statements)),-1)||'|'||"
                    "coalesce(max(name),'') from supabase_migrations.schema_migrations where version='" + version + "';\n")
                if verify != f"1|{len(statements)}|{name}":
                    raise Refusal("evaluation access committed but post-commit ledger verification failed; do not rerun or rotate")
                try:
                    with credential_connection(env, reader=True) as reader:
                        with reader.cursor() as check:
                            check.execute("SELECT current_user")
                            if check.fetchone() != (HTS_CREDENTIAL_ROLE,):
                                raise Refusal("evaluation identity differs")
                except Exception:
                    raise Refusal("evaluation access committed but login verification failed; preserve ledger and recover without rerun or rotation") from None
                print(f"ATOMIC APPLY OK: target={args.target} version={version} ledger_row=1 statements={len(statements)} initial_credential=login_verified")
                continue
            wrapper = build_wrapper(version, name, raw, statements, admission_lock_contract=read_policy()[version].get("admission_lock_contract"), statement_timeout_ms=args.statement_timeout_ms)
            with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".sql", delete=False) as handle:
                handle.write(wrapper)
                temp_name = handle.name
            try:
                result = subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-f", temp_name], env=env, text=True, capture_output=True)
                if result.returncode:
                    raise Refusal(
                        "atomic apply failed; PostgreSQL rolled back DDL and ledger together:\n"
                        + redact_psql_error(result.stderr or "", url, env)
                    )
            finally:
                Path(temp_name).unlink(missing_ok=True)
            verify = psql(
                url,
                env,
                "select count(*)||'|'||coalesce(max(cardinality(statements)),-1)||'|'||"
                "coalesce(max(name),'') from supabase_migrations.schema_migrations where version='"
                + version
                + "';\n",
            )
            expected = f"1|{len(statements)}|{name}"
            if verify != expected:
                raise Refusal("post-commit ledger verification failed")
            print(f"ATOMIC APPLY OK: target={args.target} version={version} ledger_row=1 statements={len(statements)}")
        return 0
    except Refusal as exc:
        print(f"REFUSED: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
