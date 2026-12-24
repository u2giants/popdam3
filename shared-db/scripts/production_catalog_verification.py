#!/usr/bin/env python3
"""Post-apply CATALOG verification for the bounded production migration lane.

WHY THIS EXISTS (issue #697, found by verifying the canary apply, issue #677)
----------------------------------------------------------------------------
`supabase db push` DISCARDS `RAISE NOTICE` and every other DO-block output, and
the only post-apply step the lane ever had was `supabase migration list
--linked` -- a LEDGER read. So the lane could prove that it WROTE. It could not
prove WHAT it wrote.

After the fully green canary apply only 2 of 5 basic checks were provable from
the artifacts. "The table exists", "it holds exactly one row" and "RLS is on
with zero policies" were all INFERENCE FROM READING THE SQL, not observation of
production. For a throwaway canary that is tolerable. For the Disney, Paramount,
NBCU and Warner batches -- which are largely ABOUT grants and RLS -- it is not:
whether a revoke actually took is a CATALOG FACT, and a self-asserting migration
whose assertion is wrong, or simply absent, looks IDENTICAL to one that is right.

This repo already carries that scar. A migration installed cleanly whose BEFORE
trigger read a `GENERATED ... STORED` column that Postgres populates AFTER
before-triggers, so the value was always NULL, the guard never fired, and no
error was ever raised. The rule written down afterwards -- assert the BEHAVIOUR,
and verify the OBJECT exists (`to_regclass`, `pg_trigger`, `pg_get_viewdef`),
never just the ledger row -- is the rule this module finally applies to the
production lane itself.


WHAT IT DOES
------------
1. DERIVES a target list from the allowlisted migration FILES (so it is general,
   not canary-specific): tables, views, RLS-bearing relations, functions,
   grant/revoke grantees, and tables that got an INSERT.
2. Runs a small number of STRICTLY READ-ONLY queries against production through
   the Supabase Management API `database/query` endpoint, with `read_only: true`.
3. Writes both a JSON payload and a human-readable Markdown report to disk, so
   the workflow can upload them into the 90-day run ARTIFACT. The job log gets
   scrolled past; the artifact is the evidence.


THE FAIL-vs-RECORD DECISION, AND WHY
------------------------------------
It is SPLIT, deliberately, and the split line is: FAIL only where the lane
KNOWS the expected answer; RECORD where it does not.

  * HARD FAIL -- a REQUIRED table or view whose `to_regclass` is NULL after a
    successful apply. There is exactly one correct answer here and the lane
    knows it. A migration that reported success and did not leave its table
    behind is a catastrophe, not a matter of taste. A relation named only by an
    `alter ... if exists` is NOT required: the SQL itself says absence is
    tolerated, and failing on it would be a false positive.
  * HARD FAIL -- a derived function or procedure with NO overload in `pg_proc`.
    The lane knows this expected answer identically to `to_regclass`; an applied
    `create or replace function` whose routine is not there is the same
    catastrophe as a missing table. (Warner derives 21 functions, Paramount 11.)
  * HARD FAIL -- the verification could not run at all (API error, empty result,
    unparseable payload) while there WAS something to verify. "No evidence" must
    never render as "evidence passed"; that is the precise failure mode #697 was
    opened about, and reproducing it inside the fix would be absurd.
  * HARD FAIL -- the derivation found NOTHING to check. A run in which this step
    proved nothing must not report itself green, for the same reason.
  * HARD FAIL -- a PRIVILEGE ASSERTION that did not hold (issue #790). A
    `grant`, a `revoke` or an `alter default privileges` states an expected end
    state, and that state is a catalog fact: `relacl`, `proacl`,
    `pg_default_acl`. Before this the lane printed the ACL and left a human to
    read it; 20260810180000 asserts its own outcome internally, and the lane can
    now make the same assertion externally. Where the catalog cannot answer --
    an owner, who holds everything regardless of ACL; a grant that cannot be
    attributed to one of several overloads -- the row is RECORDed WITH ITS
    REASON, never silently dropped.
  * HARD FAIL -- a routine whose `proacl` IS NULL where a revoke was expected.
    NULL is the DEFAULT acl, and for a function the default is EXECUTE TO
    PUBLIC. It is the state a MISSING revoke leaves behind; reading it as "no
    grants, therefore safe" is the inversion #790 point 4 names. The same trap
    applies to an ABSENT `pg_default_acl` row for object type `f`.
  * RECORD ONLY -- privileges nobody named, RLS flags, policy counts,
    function definitions, reloptions, row counts. The lane has no expected value for these. A grant may be
    intended; a policy count of 3 may be exactly right. Inventing an expectation
    here would manufacture FALSE POSITIVES that block correct promotions, and a
    gate that cries wolf is how approvers are trained to click through. These are
    published as EVIDENCE FOR A HUMAN, which is what the licensor batches
    actually need: a reviewable statement of what production now grants.

Failing cannot roll anything back -- by the time this runs, the write has
happened. That is not an argument for staying quiet. A red run is what makes a
human open the artifact, and the artifact is retained for 90 days.


SUPERSEDED CONTRACTS, AND ABSENCE ASSERTIONS (issues #2029 and #2043)
--------------------------------------------------------------------
Behavioral sidecar checks run AFTER the whole ordered batch has applied, so
every one of them is asserted against the FINAL database state. That is
usually the right shape -- but a batch may legitimately replace a routine body
several times over (the 1703/2054 PopDAM forwards rewrote
`public.search_dam_documents` three times in one allowlist), and an earlier
version's contract then describes a body that a LATER version of the SAME
batch deliberately destroyed. Asserting it against the end state fails a
correct promotion, which is exactly the false-positive class this module
refuses to manufacture elsewhere (see the privilege "last statement wins"
rule, issue #790).

  * SUPERSEDED, never FAIL -- when two or more versions in ONE ordered
    allowlist assert against the same database object, only the LAST
    version's assertion for that object runs. The earlier one is recorded in
    the report and the JSON payload as superseded, naming the version and the
    objects that superseded it. Supersession is scoped to the allowlist: a
    contract is never superseded by a version outside the batch being
    verified, and the last assertion itself is never superseded by anything,
    so a failing FINAL contract still fails the job.
  * HARD FAIL (through an absence assertion) -- a sidecar may assert that a
    named object is genuinely ABSENT (`kind: catalog_absence`). This is the
    missing inverse of every present-assertion above: an index that survives
    a legitimate `DROP INDEX` used to pass silently, because the drop removed
    it from the expected-object set and nothing ever looked at it again. The
    object is probed with `to_regclass` / `to_regprocedure`; if it is still
    there, the check fails like any other.


WHAT THIS CANNOT PROVE -- read this before trusting it
------------------------------------------------------
  * The derivation is a LEXER over SQL text, and lexer bugs have twice been the
    cause of guard failures in this repo. It therefore UNDER-CLAIMS on purpose:
    only plainly-written `schema.object` identifiers are picked up. Anything
    reached through `execute format(...)`, a quoted or mixed-case identifier or
    a search_path-relative name is NOT in the target list and is NOT checked.
    A short target list is not a clean bill of health, and the report says so in
    its own text. `alter default privileges` and plain `grant`/`revoke` ARE read
    (issue #790); a privilege statement the lexer cannot read is listed under
    `unassertable_statements` with its reason rather than dropped.
  * It observes the state AFTER the apply. It does not attribute that state to
    the apply, and it cannot distinguish an object this batch created from one
    that already existed.
  * The privilege matrix is effective privilege plus the raw ACL, for relations
    AND for functions. It says what production grants; it does not say what
    production SHOULD grant. For functions, `acl_is_default` (a NULL `proacl`)
    means EXECUTE TO PUBLIC -- the state a missing revoke leaves behind -- and
    is reported explicitly so it cannot be misread as "no grants". Argument
    defaults, `security definer` status and the function BODY are not compared
    against anything.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))

from production_migration_guard import (  # noqa: E402
    GuardError,
    local_migrations,
    parse_allowlist,
    LEDGER_NAMES,
    migration_target_for_ledger,
    parse_remote_versions,
    strip_sql,
)

MANAGEMENT_API = "https://api.supabase.com"

# Cloudflare sits in front of api.supabase.com and BANS the default
# `Python-urllib/3.x` signature at the edge with HTTP 403 / error 1010, before
# Supabase ever sees the token (issue #709). An explicit, descriptive
# User-Agent is therefore load-bearing, not cosmetic. Do not remove it.
USER_AGENT = "shared-db-catalog-verification/1.0"

# Postgres's seven table privilege bits. MAINTAIN is PG 17 and is the exact trap
# the canary was written to catch (#664: 39 `plm` tables carrying an unintended
# MAINTAIN grant). It is added CONDITIONALLY in SQL rather than unconditionally,
# because `has_table_privilege(..., 'MAINTAIN')` raises on PG < 17 and would take
# the whole report down with it on any older target.
BASE_PRIVILEGES = (
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
)
MAINTAIN_PRIVILEGE = "MAINTAIN"

# Always probed, whether or not the migrations mention them. These four are the
# ones that matter for the browser-facing surface, and their ABSENCE from a
# migration's text is not evidence they hold nothing -- `alter default privileges
# in schema plm grant all on tables to service_role` (20260710135975) fires at
# CREATE TABLE with nothing in the creating migration to hint at it.
ALWAYS_PROBED_ROLES = ("public", "anon", "authenticated", "service_role")

IDENT = r"[a-z_][a-z0-9_]*"
# #6716: a relation may be a quoted mixed-case identifier. `_case_folded_sql`
# keeps exactly those tokens (quotes and case intact) and turns every other
# quoted token into its bare lowercase form, so a match is directly usable in
# `to_regclass`/`has_table_privilege` and plain names read as before.
# Quoted names are limited to letters, digits, `_` and `$`: no dot, quote or
# apostrophe can reach the interpolated SQL (`_sql_array` re-asserts this).
QUOTED_IDENT = r'"[A-Za-z_][A-Za-z0-9_$]*"'
QUOTED_IDENT_RE = re.compile(rf"^{QUOTED_IDENT}$")
QIDENT = rf"(?:{IDENT}|{QUOTED_IDENT})"
QUALIFIED = rf"({QIDENT})\.({QIDENT})"
ROLE_RE = re.compile(rf"^{IDENT}$")

# Every pattern below is anchored at the START of an already-split statement, so
# a keyword appearing mid-statement cannot be mistaken for a statement head.
CREATE_TABLE_RE = re.compile(
    rf"^\s*create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?{QUALIFIED}"
)
CREATE_VIEW_RE = re.compile(
    r"^\s*create\s+(?:or\s+replace\s+)?(?:materialized\s+|recursive\s+)?view\s+"
    rf"(?:if\s+not\s+exists\s+)?{QUALIFIED}"
)
# One nesting level covers type modifiers (`numeric(10,2)`); deeper shapes are
# left to the "not safely parseable" note rather than over-matched.
ROUTINE_ARGLIST = r"(\((?:[^()]|\([^()]*\))*\))?"
CREATE_ROUTINE_RE = re.compile(
    rf"^\s*create\s+(?:or\s+replace\s+)?(?:function|procedure)\s+{QUALIFIED}\s*{ROUTINE_ARGLIST}"
)
# `alter view` matters as much as `alter table` here: `alter view
# api.dam_order_list set (security_invoker = true)` (20260810110000) is a real
# security fix and the ONLY statement in that file outside a `do $$` block, so a
# table-only pattern derived nothing at all from it.
#
# `if exists` is CAPTURED SEPARATELY and the relation is NOT required to exist.
# `alter table if exists` says in the SQL itself that the author accepts its
# absence; hard-failing the job on a relation the migration explicitly tolerated
# missing is a false positive, and a gate that cries wolf trains approvers to
# click through.
ALTER_RELATION_RE = re.compile(
    r"^\s*alter\s+(table|view|materialized\s+view|foreign\s+table)\s+"
    rf"(if\s+exists\s+)?(?:only\s+)?{QUALIFIED}"
)
ALTER_TABLE_LOCATION_RE = re.compile(
    rf"^\s*alter\s+table\s+(if\s+exists\s+)?(?:only\s+)?{QUALIFIED}\s+"
    rf"(rename\s+to|set\s+schema)\s+({QIDENT})\s*$"
)
# Issue #6603: `alter table <schema>.<table> alter column <col> [set data] type
# <type>` changes `pg_attribute.atttypid`/`atttypmod` only. The relation may be a
# quoted mixed-case name (`dflow_prod."itemHeader"`), which `QUALIFIED` cannot
# read, so it has its own pattern. strip_sql lowercases, so the case-preserving
# names are re-read from the comment-stripped raw text with the same shape.
# Only a plain type spelling is accepted (no USING, COLLATE, or second action);
# anything else falls through to the generic ALTER handling unchanged.
_COL_IDENT = r'(?:"[A-Za-z_][A-Za-z0-9_$ ]*"|[A-Za-z_][A-Za-z0-9_$]*)'
_COL_TYPE = r"[a-z][a-z0-9_ ]*?(?:\(\s*\d+\s*(?:,\s*\d+\s*)?\))?(?:\s*\[\s*\])?"
ALTER_COLUMN_TYPE_RE = re.compile(
    rf"^\s*alter\s+table\s+(?:only\s+)?({_COL_IDENT})\.({_COL_IDENT})\s+"
    rf"alter\s+(?:column\s+)?({_COL_IDENT})\s+(?:set\s+data\s+)?type\s+({_COL_TYPE})\s*$",
    re.IGNORECASE,
)
ALTER_COLUMN_TYPE_RAW_RE = re.compile(
    rf"\balter\s+table\s+(?:only\s+)?({_COL_IDENT})\.({_COL_IDENT})\s+"
    rf"alter\s+(?:column\s+)?({_COL_IDENT})\s+(?:set\s+data\s+)?type\s+({_COL_TYPE})\s*;",
    re.IGNORECASE,
)
_TYPE_ALIASES = {
    "varchar": "character varying", "char": "character", "bpchar": "character",
    "int": "integer", "int4": "integer", "int8": "bigint", "int2": "smallint",
    "bool": "boolean", "float8": "double precision", "float4": "real",
    "decimal": "numeric", "timestamptz": "timestamp with time zone",
    "timestamp": "timestamp without time zone", "timetz": "time with time zone",
    "time": "time without time zone",
}


def _ident_name(token: str) -> str:
    """Catalog name of one identifier token: quoted keeps case, bare folds."""
    return token[1:-1] if token.startswith('"') else token.lower()


def normalize_column_type(spelling: str) -> str:
    """The `format_type()` spelling of a plain SQL type name (#6603)."""
    text = re.sub(r"\s+", " ", spelling.strip().lower())
    text = re.sub(r"\s*\(\s*", "(", text)
    text = re.sub(r"\s*,\s*", ",", text)
    text = re.sub(r"\s*\)", ")", text)
    text = re.sub(r"\s*\[\s*\]", "[]", text)
    match = re.fullmatch(r"([a-z0-9_ ]+?)(\([0-9,]+\))?(\[\])?", text)
    if not match:
        return text
    base, mod, arr = match.group(1), match.group(2) or "", match.group(3) or ""
    base = _TYPE_ALIASES.get(base, base)
    for zone in (" with time zone", " without time zone"):
        if mod and base.endswith(zone):
            return base[: -len(zone)] + mod + zone + arr
    return base + mod + arr


# Issue #4761: `alter function <name>(<args>) set|reset <setting>` changes only
# `pg_proc.proconfig`. It names a routine that must still exist and a setting
# whose presence is a catalog fact, so it is derived and checked rather than
# leaving the batch with "nothing to verify" (production run 40209290700).
# The trailing group captures the rest of the clause so `SET x TO|{=} DEFAULT`
# and `SET SCHEMA y` can be told apart from a proconfig write (#4776).
ALTER_ROUTINE_SETTING_RE = re.compile(
    rf"^\s*alter\s+(?:function|procedure|routine)\s+{QUALIFIED}\s*{ROUTINE_ARGLIST}\s+"
    rf"(set|reset)\s+({IDENT}|all)\b(.*)$"
)
ALTER_ROUTINE_HEAD_RE = re.compile(r"^\s*alter\s+(?:function|procedure|routine)\b")
ALTER_SCHEMA_RENAME_RE = re.compile(
    rf"^\s*alter\s+schema\s+({IDENT})\s+rename\s+to\s+({IDENT})\s*$"
)
# `is null` (comment removal) is as much a comment statement as a literal, and
# a final statement needs no trailing semicolon -- both spellings name a schema
# and must be read, or a comment-only migration of that shape still lands in the
# "proved nothing" refusal (#5349 follow-up). Group 2 is None for the `null`
# form, which the schema-comment assertion then compares against an absent
# catalog comment.
COMMENT_SCHEMA_RE = re.compile(
    rf"^\s*comment\s+on\s+schema\s+({IDENT})\s+is\s+(?:'((?:''|[^'])*)'|null)\s*;?",
    re.IGNORECASE | re.MULTILINE | re.DOTALL,
)
COMMENT_ON_RE = re.compile(r"^\s*comment\s+on\b")
# Issue #5874: `create extension [if not exists] <name> [with ...]` names a
# pg_extension row that must exist afterwards. Only a plain or double-quoted
# lowercase identifier is read (it is interpolated into the catalog query);
# anything else stays unparsed and is noted.
CREATE_EXTENSION_RE = re.compile(
    r'^\s*create\s+extension\s+(?:if\s+not\s+exists\s+)?(?:"([a-z_][a-z0-9_]*)"|([a-z_][a-z0-9_]*))(?:\s+.*)?$',
    re.IGNORECASE | re.DOTALL,
)
CREATE_EXTENSION_HEAD_RE = re.compile(r"^\s*create\s+extension\b", re.IGNORECASE)
# Issue #6747: `drop schema [if exists] <name>[, ...] [cascade|restrict]` names
# pg_namespace rows that must be ABSENT afterwards (PR #6303 dropped
# dflow_prod_old and the verifier refused it for naming no catalog object).
# Only plain or double-quoted lowercase identifiers are read (they are
# interpolated into the catalog query); anything else is noted, never guessed.
_SCHEMA_IDENT = r'(?:"[a-z_][a-z0-9_$]*"|[a-z_][a-z0-9_$]*)'
DROP_SCHEMA_RE = re.compile(
    rf'^\s*drop\s+schema\s+(?:if\s+exists\s+)?'
    rf'({_SCHEMA_IDENT}(?:\s*,\s*{_SCHEMA_IDENT})*)'
    rf'(?:\s+(?:cascade|restrict))?\s*$',
    re.DOTALL,
)
DROP_SCHEMA_HEAD_RE = re.compile(r"^\s*drop\s+schema\b", re.IGNORECASE)
COMMENT_RELATION_RE = re.compile(
    rf"^\s*comment\s+on\s+(?:table|view|materialized\s+view|foreign\s+table)\s+{QUALIFIED}\s+is\b"
)
COMMENT_COLUMN_RE = re.compile(
    rf"^\s*comment\s+on\s+column\s+{QUALIFIED}\s*\.\s*{IDENT}\s+is\b"
)
# The argument list is optional in Postgres: `comment on function f is '...'`
# names `f` every bit as much as `comment on function f(int) is '...'` does, so
# the paren-less spelling must derive the routine too instead of falling into
# "proved nothing" (#5349 follow-up).
COMMENT_ROUTINE_RE = re.compile(
    rf"^\s*comment\s+on\s+(?:function|procedure|routine)\s+{QUALIFIED}(?:\s*\(|\s+is\b)"
)
ROW_SECURITY_RE = re.compile(r"\brow\s+level\s+security\b")
CREATE_POLICY_RE = re.compile(rf"^\s*create\s+policy\b[\s\S]*?\bon\s+{QUALIFIED}")
INSERT_INTO_RE = re.compile(rf"^\s*insert\s+into\s+{QUALIFIED}")
CREATE_INDEX_HEAD_RE = re.compile(r"^\s*create\s+(?:unique\s+)?index\b")
CREATE_INDEX_RE = re.compile(
    rf"^\s*create\s+(unique\s+)?index\s+(concurrently\s+)?"
    rf"(?:if\s+not\s+exists\s+)?({QIDENT})\s+on\s+(?:only\s+)?{QUALIFIED}(?![a-z0-9_$])"
)
# A later migration in the SAME ordered batch may drop an index an earlier one
# created (issue #2035: the review fix removed
# `hts_rag_product_family_allowlist_enabled_idx`). Without this, the batch's
# expected-object set still demands the index and enforcing verification fails on
# a database that is exactly right. Only a SCHEMA-QUALIFIED drop is acted on; a
# bare name is recorded as unassertable rather than guessed at, which is the same
# refusal `CREATE_INDEX_HEAD_RE` makes.
DROP_INDEX_HEAD_RE = re.compile(r"^\s*drop\s+index\b")
DROP_INDEX_RE = re.compile(
    rf"^\s*drop\s+index\s+(?:concurrently\s+)?"
    rf"(?:if\s+exists\s+)?{QUALIFIED}(?![a-z0-9_$])"
)
GRANT_RE = re.compile(r"^\s*(grant|revoke)\b")
# The object of a GRANT/REVOKE. `all tables in schema` is DELIBERATELY NOT
# matched: it names a schema, not a relation, and guessing its membership is
# exactly the mis-parse this module refuses to make.
GRANT_OBJECT_RE = re.compile(
    rf"\bon\s+(?:table\s+|sequence\s+|view\s+)?{QUALIFIED}"
)
GRANT_ROLES_RE = re.compile(r"\b(?:to|from)\s+([a-z0-9_,\s]+?)(?:\bwith\b|$)")

# ---------------------------------------------------------------------------
# PRIVILEGE-SHAPED MIGRATIONS (issue #790)
#
# `20260810180000` is `alter default privileges` plus conditional revokes, so
# the lexer above derived NOTHING from it and the step correctly refused to
# report green on zero evidence -- failing a CORRECT apply. The remedy is not to
# soften the gate; it is to make the derivation able to read this shape. Every
# batch from B3 to B10 carries grant/revoke-only files that hit the same wall.
#
# The catalog already holds the evidence: `pg_default_acl.defaclacl` for default
# privileges, `pg_class.relacl` for relations, `pg_proc.proacl` for routines. So
# these statements now produce ASSERTIONS -- an expected end state with a
# pass/fail -- rather than an ACL string for a human to squint at.
# ---------------------------------------------------------------------------

# `alter default privileges [for role r] [in schema s] {grant|revoke} <privs>
#  on {tables|sequences|functions|routines|types|schemas} {to|from} <roles>`
ALTER_DEFAULT_PRIVILEGES_RE = re.compile(r"^\s*alter\s+default\s+privileges\b")
ADP_FOR_ROLE_RE = re.compile(r"\bfor\s+(?:role|user)\s+([a-z0-9_,\s]+?)\s+(?=in\s+schema\b|grant\b|revoke\b)")
ADP_IN_SCHEMA_RE = re.compile(r"\bin\s+schema\s+([a-z0-9_,\s]+?)\s+(?=grant\b|revoke\b)")
# Issue #5514: statements are already `;`-split with comments, string literals
# and dollar-quoted bodies stripped (see strip_sql/split_statements), so a
# newline inside one statement is ordinary whitespace -- a grant whose routine
# list spans lines is the canonical migration shape (20261102202014). `re.DOTALL`
# lets the lazy groups cross those newlines; it changes nothing for single-line
# statements, and anything still unmatched keeps refusing loudly as before.
ADP_ACTION_RE = re.compile(
    r"\b(grant|revoke)\s+(?:grant\s+option\s+for\s+)?(.*?)\s+on\s+"
    r"(tables|sequences|functions|routines|types|schemas)\b\s+(to|from)\s+(.*)$",
    re.DOTALL,
)
# A whole GRANT/REVOKE statement, split into privileges / object list / roles.
GRANT_STATEMENT_RE = re.compile(
    r"^\s*(grant|revoke)\s+(?:grant\s+option\s+for\s+)?(.*?)\s+on\s+(.*?)\s+(to|from)\s+(.*)$",
    re.DOTALL,
)
ROUTINE_OBJECT_RE = re.compile(
    r"^\s*(?:function|procedure|routine)\s+(.*)$", re.DOTALL
)
PLAIN_OBJECT_RE = re.compile(rf"^\s*(?:table\s+|view\s+)?{QUALIFIED}\s*$")

# `alter default privileges ... on <what>` -> the pg_default_acl `defaclobjtype`
# code, and the privileges `all` expands to for that object type.
DEFACL_OBJTYPES = {
    "tables": "r",
    "sequences": "S",
    "functions": "f",
    "routines": "f",
    "types": "T",
    "schemas": "n",
}
SEQUENCE_PRIVILEGES = ("USAGE", "SELECT", "UPDATE")
ALL_PRIVILEGES_BY_OBJTYPE = {
    "r": BASE_PRIVILEGES,          # MAINTAIN added at assert time, PG >= 17 only
    "S": SEQUENCE_PRIVILEGES,
    "f": ("EXECUTE",),
    "T": ("USAGE",),
    "n": ("USAGE", "CREATE"),
}
# What a NEW object gets when pg_default_acl holds NO row for it -- i.e. the
# built-in Postgres default. For a FUNCTION that is `EXECUTE to PUBLIC`, which is
# the exact trap issue #790 point 4 names: the absence of a row reads as "no
# grants" and is nothing of the sort.
BUILTIN_DEFAULT_ACL = {
    "r": {},
    "S": {},
    "f": {"PUBLIC": {"EXECUTE"}},
    "T": {"PUBLIC": {"USAGE"}},
    "n": {},
}

# A migration that genuinely names no catalog object must SAY SO, in itself, and
# the claim is then CHECKED -- it is not taken on trust and it is not a bypass
# flag on this script. See `noop_declaration` below.
NOOP_DECLARATION_RE = re.compile(
    r"^\s*--\s*catalog-verification:\s*no-op\s*[-—:]*\s*(?P<reason>.+?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
# Statement heads a pure-DATA migration is allowed to contain. Anything else --
# any DDL, any grant -- means the file is NOT a no-op and the declaration is
# rejected. A `do` block is NOT judged here: strip_sql blanks its body, so it is
# judged by `pure_data_offenders` below, which reads the body's own text and
# still refuses any catalog DDL or dynamic SQL hidden inside it.
DATA_STATEMENT_RE = re.compile(
    r"^\s*(insert|update|delete|merge|with|select|values|set|reset|analyze|copy)\b"
)

# ---------------------------------------------------------------------------
# NARROWING THE DATA-STATEMENT ALLOWANCE (issue #805)
#
# `DATA_STATEMENT_RE` matches on the HEAD KEYWORD ONLY and never looks at the
# target, so three shapes passed the no-op claim check while doing exactly what
# the check exists to forbid:
#
#   update pg_class set relacl = null where relname='t';   <- a privilege change
#   select dblink_exec('revoke all on t from public');     <- a revoke, via a call
#   set role service_role;                                 <- changes the principal
#
# THESE WERE LATENT, NOT EXPLOITABLE, AND THAT IS THE ARGUMENT FOR FIXING THEM
# RATHER THAN AGAINST IT. Checked read-only against production on 2026-08-11:
# the migration role is not superuser and cannot UPDATE pg_catalog.pg_class, and
# dblink is available but NOT INSTALLED (and a migration cannot install it --
# `create extension` is rejected by this same check). So all three died at apply
# time. But EVERY ONE of those mitigations is ENVIRONMENTAL: none lives in this
# repository, none is asserted by a test, and none would announce itself if it
# changed. Someone installing dblink for an unrelated feature, or a platform
# change to what the migration role may write, converts a theoretical gap into a
# real one with no diff and no failing check anywhere here.
#
# NOTHING IS WIDENED. Every statement these patterns name was ACCEPTED before
# and is REJECTED now; no statement that was rejected becomes accepted. The
# no-op accept path stays fail-closed, which #805 is explicit about.
# ---------------------------------------------------------------------------

# A statement that changes the EXECUTING PRINCIPAL. `set role` alone creates no
# catalog object, so declaring it a no-op is not strictly a false claim -- but a
# file that switches principal is not a "pure data" file in any sense a reviewer
# would recognise, and the claim is a REVIEWER-FACING promise.
#
# `reset role` IS HANDLED WITH IT, which is the half #805 calls out. `reset role`
# restores the session's ORIGINAL (higher) principal, so treating it differently
# from `set role` would leave the more privileged direction as the allowed one.
# `reset all` is included because it resets `role` among everything else.
PRINCIPAL_CHANGE_RE = re.compile(
    r"^\s*(?:set|reset)\s+(?:local\s+|session\s+)*"
    r"(?:role\b|session\s+authorization\b|authorization\b|all\b)"
)

# Write targets, found ANYWHERE in the statement rather than only at its head --
# `with x as (...) update pg_class ...` leads with `with`, and a head-only check
# would wave it through.
_NOOP_TARGET = r"(?:\"?([a-z_][a-z0-9_$]*)\"?\s*\.\s*)?\"?([a-z_][a-z0-9_$]*)\"?"
WRITE_TARGET_RE = re.compile(
    r"\b(?:insert\s+into|update|delete\s+from|merge\s+into)\s+(?:only\s+)?"
    + _NOOP_TARGET
)
# Every system catalog relation is named `pg_*`, and every system catalog schema
# is `pg_catalog` / `pg_toast` / `pg_temp*`. An UNQUALIFIED `pg_class` resolves
# through search_path to `pg_catalog.pg_class`, which is exactly the shape #805
# reproduced, so the unqualified form must be caught too.
CATALOG_SCHEMAS = {"pg_catalog", "information_schema"}

# A function call that executes arbitrary SQL over a connection is not a data
# statement, whatever keyword the statement leads with. Matched by name prefix so
# `dblink_exec`, `dblink_send_query` and `dblink_open` are all covered.
REMOTE_EXEC_RE = re.compile(r"\bdblink\w*\s*\(")


def data_statement_rejection(statement: str) -> str | None:
    """Why this statement is NOT a pure-data statement, or None if it is.

    Returns a REASON rather than a bool so the refusal names what it found. A
    rejection that says only "non-data statement" sends the author looking at
    the wrong keyword.
    """
    if not DATA_STATEMENT_RE.match(statement):
        return "not a data statement"
    if PRINCIPAL_CHANGE_RE.match(statement):
        return (
            "changes the executing principal (set/reset role or session "
            "authorization), so the file is not pure data"
        )
    if REMOTE_EXEC_RE.search(statement):
        return (
            "calls a dblink function, which executes arbitrary SQL over a "
            "connection -- a grant, revoke or DDL can hide inside it"
        )
    for match in WRITE_TARGET_RE.finditer(statement):
        schema, relation = match.group(1), match.group(2)
        target = f"{schema}.{relation}" if schema else relation
        if schema:
            if schema in CATALOG_SCHEMAS or schema.startswith("pg_"):
                return f"writes to the system catalog ({target})"
        elif relation.startswith("pg_"):
            # Unqualified, so it resolves through search_path to pg_catalog.
            return f"writes to the system catalog ({target})"
    return None


# A `do` block at statement head. Its body is blanked by strip_sql, so the
# statement-level checks above cannot see it; `pure_data_offenders` reads the
# body through `blank_comments_and_strings` instead.
DO_BLOCK_HEAD_RE = re.compile(r"^\s*do\b")

# Issue #5932: a genuinely pure-data migration (only DML -- INSERT/UPDATE/
# DELETE/COPY and the statements around them) creates no catalog object, so the
# catalog lexer correctly derives nothing from it and must RECORD A NOTE, not
# refuse the run. "Pure data" is a claim about the file's whole text, including
# `do`-block bodies, because a DO block is how data migrations wrap their
# statements (20261113160920, the Disney characters restore). The predicate is
# fail-closed the other way: any catalog DDL, privilege change, dynamic SQL,
# principal change or system-catalog write anywhere in the file means the file
# is NOT pure data and the "proved nothing" refusal still applies.
PURE_DATA_HIDDEN_RE = re.compile(
    r"\b(?:create|alter|drop|comment|grant|revoke|truncate|execute|prepare|"
    r"deallocate|discard|call|lock|vacuum|cluster|reindex|refresh)\b"
)
# Unanchored variants of the #805 narrowing patterns, for scanning whole files
# (statement boundaries are not visible inside a `do` body).
PRINCIPAL_CHANGE_ANYWHERE_RE = re.compile(
    r"\b(?:set|reset)\s+(?:local\s+|session\s+)*"
    r"(?:role\b|session\s+authorization\b|authorization\b|all\b)"
)


def blank_comments_and_strings(sql: str) -> str:
    """Blank `--`/`/* */` comments and `'...'` string literals, keep the code.

    Dollar-quoted bodies are NOT special-cased: their PL code stays visible and
    their own string literals are blanked with every other literal, which is
    exactly what the pure-data scan needs (DDL hidden in a body is seen; prose
    in a PL string is not). Single left-to-right pass, the Postgres token order
    -- see the strip_sql lexer for why independent passes are wrong.
    """
    chars = list(sql)
    i = 0
    state = "code"
    escape_string = False
    block_depth = 0
    while i < len(chars):
        if state == "code" and sql.startswith("--", i):
            state = "line_comment"; chars[i] = chars[i + 1] = " "; i += 2; continue
        if state == "line_comment":
            if chars[i] == "\n": state = "code"
            else: chars[i] = " "
            i += 1; continue
        if state == "code" and sql.startswith("/*", i):
            state = "block_comment"; block_depth = 1; chars[i] = chars[i + 1] = " "; i += 2; continue
        if state == "block_comment":
            if sql.startswith("/*", i): chars[i] = chars[i + 1] = " "; block_depth += 1; i += 2
            elif sql.startswith("*/", i):
                chars[i] = chars[i + 1] = " "; block_depth -= 1; i += 2
                if block_depth == 0: state = "code"
            else:
                if chars[i] != "\n": chars[i] = " "
                i += 1
            continue
        if state == "code" and chars[i] == "'":
            escape_string = i > 0 and sql[i - 1] in "eE" and (i < 2 or not (sql[i - 2].isalnum() or sql[i - 2] in "_$"))
            state = "string"; i += 1; continue
        if state == "string":
            if escape_string and chars[i] == "\\" and i + 1 < len(chars):
                chars[i] = " "
                if chars[i + 1] != "\n": chars[i + 1] = " "
                i += 2; continue
            if chars[i] == "'" and i + 1 < len(chars) and chars[i + 1] == "'":
                chars[i] = chars[i + 1] = " "; i += 2; continue
            if chars[i] == "'": state = "code"
            elif chars[i] != "\n": chars[i] = " "
            i += 1; continue
        i += 1
    return "".join(chars)


def pure_data_offenders(raw: str) -> list[str]:
    """Why this migration is NOT genuinely pure-data; empty when it is.

    Two passes. Every statement the statement lexer can read must be data-shaped
    (`data_statement_rejection`, which also refuses catalog writes, dblink and
    principal changes). A `do` block is then judged by scanning the file's whole
    code text -- comments and string literals blanked -- for catalog DDL,
    privilege statements, dynamic SQL and the same #805 narrowing patterns.
    Offenders name what they found: a refusal reading only "non-data statement"
    sends the author looking at the wrong keyword.
    """
    offenders: list[str] = []
    for statement in split_statements(strip_sql(raw)):
        if DO_BLOCK_HEAD_RE.match(statement):
            continue
        rejection = data_statement_rejection(statement)
        if rejection:
            offenders.append(f"{' '.join(statement.split())[:120]} [{rejection}]")
    if offenders:
        return offenders
    scan = blank_comments_and_strings(raw)
    match = PURE_DATA_HIDDEN_RE.search(scan)
    if match:
        line = scan.count("\n", 0, match.start()) + 1
        offenders.append(
            f"`{match.group(0).lower()}` (line {line}) [catalog DDL, privilege "
            "change or dynamic SQL is not pure data]"
        )
        return offenders
    match = PRINCIPAL_CHANGE_ANYWHERE_RE.search(scan)
    if match:
        offenders.append(
            f"{' '.join(match.group(0).split())} [changes the executing "
            "principal (set/reset role or session authorization), so the file "
            "is not pure data]"
        )
        return offenders
    if REMOTE_EXEC_RE.search(scan):
        offenders.append(
            "dblink call [executes arbitrary SQL over a connection -- a grant, "
            "revoke or DDL can hide inside it]"
        )
        return offenders
    for match in WRITE_TARGET_RE.finditer(scan):
        schema, relation = match.group(1), match.group(2)
        target = f"{schema}.{relation}" if schema else relation
        if schema:
            if schema in CATALOG_SCHEMAS or schema.startswith("pg_"):
                offenders.append(f"{target} [writes to the system catalog ({target})]")
        elif relation.startswith("pg_"):
            offenders.append(f"{target} [writes to the system catalog ({target})]")
    return offenders

BEHAVIOR_SIDECAR_DIR = Path("scripts/production-verification-sidecars")
BEHAVIOR_SIDECAR_KEYS = {
    "schema_version", "migration_version", "migration_sha256", "checks"
}
BEHAVIOR_SIDECAR_MARKER_KEYS = BEHAVIOR_SIDECAR_KEYS | {
    "marker_schema_version", "marker_reviews"
}
MARKER_SCHEMA_VERSION = 1
MARKER_REVIEW_CHECK_KEYS = {"line_start", "line_end", "disposition", "check_ids", "reason"}
MARKER_REVIEW_EMPTY_KEYS = {"line_start", "line_end", "disposition", "reason"}
BEHAVIOR_ROW_COUNT_KEYS = {"id", "kind", "relation", "filters", "expected_count"}
BEHAVIOR_CATALOG_CONTRACT_KEYS = {"id", "kind", "contract", "expected_count"}
# Issue #2043 item 2. The inverse of every present-assertion: a named object
# that must NOT be there. Same shape as a catalog_contract check -- one id, one
# verifier-owned target, expected_count pinned to 1 -- so the whole result-row
# pipeline (actual vs expected, MISSING, ERROR) is reused unchanged.
BEHAVIOR_CATALOG_ABSENCE_KEYS = {"id", "kind", "object", "expected_count"}
# `object` is either a schema-qualified relation (table, view, sequence or
# INDEX -- `to_regclass` resolves all four) or a routine WITH its full argument
# signature, which is what names a routine (`to_regprocedure`), exactly the
# convention Postgres itself uses. The charsets are closed on purpose: the
# value is interpolated into the probe SQL, so anything that could carry a
# quote, a dash or a semicolon is rejected here and re-rejected at build time.
ABSENCE_RELATION_RE = re.compile(rf"{QUALIFIED}\Z")
ABSENCE_ROUTINE_RE = re.compile(
    rf"{QUALIFIED}\([a-z0-9_,. \[\]]*\)\Z"
)
BEHAVIOR_FILTER_KEYS = {"column", "type", "equals"}
BEHAVIOR_ENUM_VALUES = {
    "app.entity_status": {"active", "inactive", "archived", "deleted", "potential"},
}
BEHAVIOR_TYPES = {"uuid", "text", "integer", "boolean", *BEHAVIOR_ENUM_VALUES}
DFLOW_BASELINE_RELATIONS = (
    'dflow."AdditionalUserEmail"','dflow."AuditLog"','dflow."ContainerHeader"','dflow."DesignTeamTime"','dflow."DesignTeamTime_id_seq"','dflow."DesignTeamTimes"','dflow."FOBCountry"','dflow."Factory"','dflow."FactoryTime"','dflow."FactoryTime_id_seq"','dflow."FactoryTimes"','dflow."GridAccessLevel"','dflow."GridChildrenLayout"','dflow."GridChildrenLayoutOrder"','dflow."GridLayout"','dflow."GridViewState"','dflow."LicenseFeedBacks"','dflow."LicensingTime"','dflow."LicensingTime_id_seq"','dflow."LicensingTimes"','dflow."OrderLeadTime"','dflow."ProdOrderDetail"','dflow."ProdOrderHeader"','dflow."ProdPaymentTerms"','dflow."ProdShipmentTransitTime"','dflow."ProductNickname"','dflow."RFQContainer"','dflow."RFQGroup"','dflow."RFQItem"','dflow."RFQItemDivision"','dflow."RFQItemStatus"','dflow."RFQStep"','dflow."RFQVendor"','dflow."RFQWhse"','dflow."RolePermissions"','dflow."Roles"','dflow."SeasonCode"','dflow."ShippingPort"','dflow."StandardizedDetail"','dflow."StandardizedGroup"','dflow."StandardizedProductElement"','dflow."StandardizedProductElementValue"','dflow."StandardizedProductType"','dflow."StandardizedSize"','dflow."StandardizedVendor"','dflow."StandardizedVersion"','dflow."StandardizedVersionDetail_id_seq"','dflow."StandardizedVersion_id_seq"','dflow."UDFComponent"','dflow."UDFElement"','dflow."UDFElementType"','dflow."UDFGroup"','dflow."UDFQuery"','dflow."UDFTable"','dflow."UIElements"','dflow."companyCode"','dflow."deliveryLocation"','dflow."divisionCode"','dflow."externalApi"','dflow."externalCustomer"','dflow."externalVendor"','dflow."itemAttachment"','dflow."itemDepth"','dflow."itemDetail"','dflow."itemHeader"','dflow."itemLicenseImage"','dflow."itemSize"','dflow."itemType"','dflow."licenseList"','dflow."licensingFeedbackReply"','dflow."licensingFeedbackReply_id_seq"','dflow."licensingMilestone"','dflow."licensingMilestone_id_seq"','dflow."licensingStatus"','dflow."merchGroup"','dflow."merchGroupHeaders"','dflow."merchGroupMaster"','dflow."merchGroupRelations"','dflow."productUserAssignment"','dflow."vendorGroup"','dflow."vendorGroup_id_seq"','dflow.age_group','dflow.age_group_id_seq','dflow.ai_cache_events','dflow.app_settings','dflow.art_piece','dflow.art_piece_attachment','dflow.art_piece_attachment_id_seq','dflow.art_piece_id_seq','dflow.art_types','dflow.art_types_id_seq','dflow.artist_types','dflow.artist_types_id_seq','dflow.artists','dflow.artists_id_seq','dflow.auth_token','dflow.comments','dflow.customers','dflow.email_logs','dflow.grid_cell_notes','dflow.groups','dflow.groups_id_seq','dflow.item_character_associations','dflow.item_character_associations_id_seq','dflow.item_prod_order_detail_associations','dflow.product_category','dflow.product_category_id_seq','dflow.properties_and_characters','dflow.properties_and_characters_id_seq','dflow.property_character_associations','dflow.quote_auth_token','dflow.user_notification','dflow.users','dflow.vendor'
)
DFLOW_BASELINE_INDEXES = (
    'GridLayout_pkey','GridViewState_user_grid_view','ProdOrderDetail_pkey','RolePermissions_ElementId_fkey','RolePermissions_RoleId_fkey','RolePermissions_UserId_fkey','RolePermissions_unique_role_user_element','StandardizedVersionDetail_pkey','UIElements_ParentId_fkey','age_group_created_by_fkey','age_group_updated_by_fkey','ai_cache_events_created_at_idx','ai_cache_events_feature_created_at_idx','art_piece_attachment_art_piece_id_fkey','art_piece_attachment_company_code_fkey','art_piece_attachment_created_by_fkey','art_piece_attachment_divisioncode_id_fkey','art_piece_attachment_updated_by_fkey','art_piece_created_by_fkey','art_piece_divisioncode_id_fkey','art_piece_updated_by_fkey','art_types_created_by_fkey','art_types_divisioncode_id_fkey','art_types_updated_by_fkey','artist_types_created_by_fkey','artist_types_updated_by_fkey','artists_art_source_id_fkey','artists_artist_type_id_fkey','artists_created_by_fkey','artists_divisioncode_id_fkey','artists_updated_by_fkey','fki_art_piece_artist_id_fkey','grid_cell_notes_grid_row_col_uq','grid_cell_notes_grid_type_idx','idx_itemLicenseImage_item','idx_item_character_associations_character_id','idx_itemlicenseimage_item','idx_licensing_feedback_reply_status','idx_properties_licensor_id','idx_properties_name','idx_property_character_associations_character_id','idx_property_character_associations_licensor_id','idx_property_character_associations_property_id','idx_relations_child','idx_relations_grand_parent','idx_relations_parent','idx_rfqItem_copied_from_id','idx_rfqitem_choosen_vendor','idx_rfqitem_container','idx_rfqitem_customer','idx_rfqitem_delivery_loc','idx_rfqitem_divcode','idx_rfqitem_home_list','idx_rfqitem_rfq_group','idx_rfqitem_step','idx_rfqvendor_item_fk','idx_rfqvendor_vendor_archived','itemType_name_key','itemType_status_idx','item_prod_order_detail_associations_item_header_idx','item_prod_order_detail_associations_matched_item_number_idx','item_prod_order_detail_associations_prod_detail_idx','item_prod_order_detail_associations_unique_pair','productUserAssignment_user_idx','product_category_created_by_fkey','product_category_updated_by_fkey','quote_auth_token_pkey','uniq_grand_parent_parent_child','uniq_parent_child_no_grand','unique_character_entity','unique_item_stage','unique_property_entity'
)
DFLOW_BASELINE_CONTRACT = "not exists (select 1 from unnest(array[" + ",".join(
    "'" + value.replace("'", "''") + "'" for value in DFLOW_BASELINE_RELATIONS
) + "]::text[]) as expected(name) where to_regclass(expected.name) is null) and not exists (select 1 from unnest(array[" + ",".join(
    "'" + value.replace("'", "''") + "'" for value in DFLOW_BASELINE_INDEXES
) + "]::text[]) as expected(name) where to_regclass(format('dflow.%I', expected.name)) is null) and to_regprocedure('dflow.get_parent_id(character varying,character varying,integer)') is not null and to_regprocedure('dflow.get_child_id(character varying,character varying,character varying,character varying,character varying,integer)') is not null"
DFLOW_BASELINE_FOREIGN_KEYS = (
('dflow."RolePermissions"','RolePermissions_ElementId_fkey'),('dflow."RolePermissions"','RolePermissions_RoleId_fkey'),('dflow."RolePermissions"','RolePermissions_UserId_fkey'),('dflow."UIElements"','UIElements_ParentId_fkey'),
('dflow.age_group','age_group_created_by_fkey'),('dflow.age_group','age_group_updated_by_fkey'),('dflow.art_piece','art_piece_age_group_id_fkey'),('dflow.art_piece','art_piece_art_source_id_fkey'),('dflow.art_piece','art_piece_art_type_id_fkey'),('dflow.art_piece','art_piece_artist_id_fkey'),
('dflow.art_piece_attachment','art_piece_attachment_art_piece_id_fkey'),('dflow.art_piece_attachment','art_piece_attachment_company_code_fkey'),('dflow.art_piece_attachment','art_piece_attachment_created_by_fkey'),('dflow.art_piece_attachment','art_piece_attachment_divisioncode_id_fkey'),('dflow.art_piece_attachment','art_piece_attachment_updated_by_fkey'),
('dflow.art_piece','art_piece_big_theme_id_fkey'),('dflow.art_piece','art_piece_created_by_fkey'),('dflow.art_piece','art_piece_divisioncode_id_fkey'),('dflow.art_piece','art_piece_licensor_id_fkey'),('dflow.art_piece','art_piece_little_theme_id_fkey'),('dflow.art_piece','art_piece_property_id_fkey'),('dflow.art_piece','art_piece_season_code_id_fkey'),('dflow.art_piece','art_piece_style_guide_id_fkey'),('dflow.art_piece','art_piece_updated_by_fkey'),
('dflow.art_types','art_types_created_by_fkey'),('dflow.art_types','art_types_divisioncode_id_fkey'),('dflow.art_types','art_types_updated_by_fkey'),('dflow.artist_types','artist_types_created_by_fkey'),('dflow.artist_types','artist_types_updated_by_fkey'),('dflow.artists','artists_art_source_id_fkey'),('dflow.artists','artists_artist_type_id_fkey'),('dflow.artists','artists_created_by_fkey'),('dflow.artists','artists_divisioncode_id_fkey'),('dflow.artists','artists_updated_by_fkey'),
('dflow."RFQItem"','fk_rfqItem_copied_from'),('dflow."itemLicenseImage"','itemLicenseImage_itemheader_id_fk_fkey'),('dflow.item_character_associations','item_character_associations_character_id_fkey'),('dflow.item_character_associations','item_character_associations_item_header_id_fkey'),('dflow.item_prod_order_detail_associations','item_prod_order_detail_associations_item_header_id_fkey'),('dflow.item_prod_order_detail_associations','item_prod_order_detail_associations_prod_order_detail_pkey_fkey'),
('dflow."licensingFeedbackReply"','licensingFeedbackReply_licensing_status_id_fk_fkey'),('dflow."licensingStatus"','licensingStatus_tagged_group_id_fkey'),('dflow."merchGroupRelations"','merchGroupRelations_child_mg_id_fkey'),('dflow."merchGroupRelations"','merchGroupRelations_grand_parent_mg_id_fkey'),('dflow."merchGroupRelations"','merchGroupRelations_parent_mg_id_fkey'),('dflow."productUserAssignment"','productUserAssignment_item_id_fk_fkey'),('dflow."productUserAssignment"','productUserAssignment_user_id_fk_fkey'),('dflow.properties_and_characters','properties_and_characters_licensor_id_fkey'),('dflow.property_character_associations','property_character_associations_character_id_fkey'),('dflow.property_character_associations','property_character_associations_licensor_id_fkey'),('dflow.property_character_associations','property_character_associations_property_id_fkey'),
)
DFLOW_BASELINE_CONTRACT += " and not exists (select 1 from (values " + ",".join("('%s','%s')" % row for row in DFLOW_BASELINE_FOREIGN_KEYS) + ") expected(relation,conname) where not exists (select 1 from pg_constraint c where c.conrelid=to_regclass(expected.relation) and c.conname=expected.conname and c.contype='f' and c.convalidated))"
API_RLS_RELATIONS = tuple("""app.profile app.user_role app.app_access app.file_object app.comment app.activity app.notification core.company core.company_source_ref core.contact core.contact_source_ref core.contact_company core.licensor core.property core.character core.taxonomy_source_ref core.product_category core.product_type core.product_subtype core.merch_group core.factory core.factory_source_ref core.vendor_contact core.sku_ref dam.style_group dam.asset dam.asset_character dam.asset_tag dam.asset_path_history dam.asset_checkout dam.agent_registration dam.helper_device dam.processing_queue dam.style_guide_file dam.sku_style_guide_source dam.erp_item_snapshot dam.production_order_snapshot pim.design_collection pim.project pim.design pim.product pim.stage pim.stage_history pim.product_submission pim.product_sample pim.revision_request pim.customer_order pim.checklist_item pim.product_assignee pim.product_file pim.product_update pim.product_tag pim.product_field pim.product_link pim.product_time_entry pim.saved_view pim.view_pref pim.design_asset pim.product_style_group crm.department crm.opportunity crm.opportunity_product crm.email_message crm.meeting_note crm.note crm.task crm.ignore_rule crm.ai_model_config crm.licensor_approval_thread plm.item plm.item_detail plm.item_attachment plm.art_piece plm.production_order plm.production_order_line plm.licensing_status plm.licensing_feedback plm.rfq_group plm.rfq_item plm.rfq_vendor plm.reference_value ingest.sync_run ingest.raw_record ingest.dedupe_candidate""".split())
API_POLICY_GROUPS = (
    (tuple("""app.file_object app.comment app.activity core.company core.contact core.contact_company core.licensor core.property core.character core.product_category core.product_type core.product_subtype core.merch_group core.factory core.vendor_contact core.sku_ref""".split()), (("shared_read", "SELECT"), ("admin_write", "ALL"))),
    (tuple("""pim.design_collection pim.project pim.design pim.product pim.stage pim.stage_history pim.product_submission pim.product_sample pim.revision_request pim.customer_order pim.checklist_item pim.product_assignee pim.product_file pim.product_update pim.product_tag pim.product_field pim.product_link pim.product_time_entry pim.saved_view pim.view_pref pim.design_asset pim.product_style_group""".split()), (("pm_read", "SELECT"), ("pm_write", "ALL"))),
    (tuple("""crm.department crm.opportunity crm.opportunity_product crm.email_message crm.meeting_note crm.note crm.task crm.ignore_rule crm.ai_model_config crm.licensor_approval_thread""".split()), (("crm_read", "SELECT"), ("crm_write", "ALL"))),
    (tuple("""dam.style_group dam.asset dam.asset_character dam.asset_tag dam.asset_path_history dam.style_guide_file dam.sku_style_guide_source""".split()), (("dam_read", "SELECT"), ("dam_write", "ALL"))),
    (tuple("""dam.asset_checkout dam.agent_registration dam.helper_device dam.processing_queue dam.erp_item_snapshot dam.production_order_snapshot app.user_role app.app_access core.company_source_ref core.contact_source_ref core.taxonomy_source_ref core.factory_source_ref ingest.sync_run ingest.raw_record ingest.dedupe_candidate""".split()), (("admin_only", "ALL"),)),
    (tuple("""plm.item plm.item_detail plm.item_attachment plm.art_piece plm.production_order plm.production_order_line plm.licensing_status plm.licensing_feedback plm.rfq_group plm.rfq_item plm.rfq_vendor plm.reference_value""".split()), (("plm_read", "SELECT"), ("plm_admin_write", "ALL"))),
)
API_EXPLICIT_POLICIES = (("app.profile","profile_select_self_or_admin","SELECT"),("app.profile","profile_admin_write","ALL"),("app.notification","notification_select_own","SELECT"),("app.notification","notification_update_own_read_state","UPDATE"))
API_POLICY_EXPRESSIONS = {
    "shared_read": ("app.has_any_role(array['administrator','sales','licensing','designer','viewer','vendor']::app.app_role[])", None),
    "admin_write": ("app.has_role('administrator')", "app.has_role('administrator')"),
    "pm_read": ("app.has_app_access('pm') or app.has_role('administrator')", None),
    "pm_write": ("app.has_role('administrator') or app.has_any_role(array['licensing','designer','sales']::app.app_role[])", "app.has_role('administrator') or app.has_any_role(array['licensing','designer','sales']::app.app_role[])"),
    "crm_read": ("app.has_app_access('crm') or app.has_role('administrator')", None),
    "crm_write": ("app.has_role('administrator') or app.has_any_role(array['sales','licensing']::app.app_role[])", "app.has_role('administrator') or app.has_any_role(array['sales','licensing']::app.app_role[])"),
    "dam_read": ("app.has_app_access('dam') or app.has_role('administrator')", None),
    "dam_write": ("app.has_role('administrator') or app.has_any_role(array['designer','licensing']::app.app_role[])", "app.has_role('administrator') or app.has_any_role(array['designer','licensing']::app.app_role[])"),
    "admin_only": ("app.has_role('administrator')", "app.has_role('administrator')"),
    "plm_read": ("app.has_app_access('plm') or app.has_role('administrator') or app.has_any_role(array['sales','licensing']::app.app_role[])", None),
    "plm_admin_write": ("app.has_role('administrator')", "app.has_role('administrator')"),
    "profile_select_self_or_admin": ("id = app.current_profile_id() or app.has_role('administrator')", None),
    "profile_admin_write": ("app.has_role('administrator')", "app.has_role('administrator')"),
    "notification_select_own": ("profile_id = app.current_profile_id() or app.has_role('administrator')", None),
    "notification_update_own_read_state": ("profile_id = app.current_profile_id() or app.has_role('administrator')", "profile_id = app.current_profile_id() or app.has_role('administrator')"),
}
API_REALTIME_RELATIONS = tuple("""app.comment app.notification app.activity pim.product pim.stage_history pim.product_submission pim.product_sample pim.revision_request pim.customer_order pim.product_assignee crm.opportunity crm.task crm.note crm.email_message dam.asset dam.style_group""".split())
# Migration 20261111170334 (u2giants/popdam3#804) later removed the members of
# that set that no application subscribes to. Contracts assert the FINAL state,
# so the publication assertion covers only the members still published.
API_REALTIME_TRIMMED_20261111170334 = frozenset("""app.comment app.notification app.activity pim.product pim.stage_history pim.product_submission pim.product_sample pim.revision_request pim.customer_order pim.product_assignee dam.asset dam.style_group""".split())
API_REALTIME_PUBLISHED_RELATIONS = tuple(name for name in API_REALTIME_RELATIONS if name not in API_REALTIME_TRIMMED_20261111170334)
def _quoted(values: tuple[str, ...]) -> str:
    return ",".join("'" + value.replace("'", "''") + "'" for value in values)
def _policy_group_contract(tables: tuple[str, ...], policies: tuple[tuple[str,str], ...]) -> str:
    def norm(value: str | None) -> str:
        without_casts=re.sub(r"::[a-z0-9_.\[\]]+", "", (value or "").lower())
        return re.sub(r"[\s()]", "", without_casts).replace("'", "''")
    expected=",".join("('%s','%s','%s','%s')" % (name,cmd,norm(API_POLICY_EXPRESSIONS[name][0]),norm(API_POLICY_EXPRESSIONS[name][1])) for name,cmd in policies)
    normalize="regexp_replace(regexp_replace(lower(coalesce(%s,'')),'::[a-z0-9_.\\[\\]]+','','g'),'[[:space:]()]','','g')"
    exact_count="not exists (select 1 from unnest(array[%s]::text[]) expected_table(name) where (select count(*) from pg_policies p where p.schemaname=split_part(expected_table.name,'.',1) and p.tablename=split_part(expected_table.name,'.',2)) <> %d)" % (_quoted(tables),len(policies))
    expected_rows="not exists (select 1 from unnest(array[%s]::text[]) expected_table(name) cross join (values %s) expected_policy(policyname,cmd,qual,with_check) where not exists (select 1 from pg_policies p where p.schemaname=split_part(expected_table.name,'.',1) and p.tablename=split_part(expected_table.name,'.',2) and p.policyname=expected_policy.policyname and upper(p.cmd)=expected_policy.cmd and p.roles=array['authenticated']::name[] and %s=expected_policy.qual and %s=expected_policy.with_check))" % (_quoted(tables),expected,normalize % 'p.qual',normalize % 'p.with_check')
    return f"({exact_count} and {expected_rows})"
def _explicit_policy_contract() -> str:
    def norm(value: str | None) -> str:
        without_casts=re.sub(r"::[a-z0-9_.\[\]]+", "", (value or "").lower())
        return re.sub(r"[\s()]", "", without_casts).replace("'", "''")
    rows=",".join("('%s','%s','%s','%s','%s')" % (relation,name,cmd,norm(API_POLICY_EXPRESSIONS[name][0]),norm(API_POLICY_EXPRESSIONS[name][1])) for relation,name,cmd in API_EXPLICIT_POLICIES)
    normalize="regexp_replace(regexp_replace(lower(coalesce(%s,'')),'::[a-z0-9_.\\[\\]]+','','g'),'[[:space:]()]','','g')"
    exact_counts="(select count(*) from pg_policies where schemaname='app' and tablename='profile')=2 and (select count(*) from pg_policies where schemaname='app' and tablename='notification')=2"
    expected_rows="not exists (select 1 from (values %s) expected(relation,policyname,cmd,qual,with_check) where not exists (select 1 from pg_policies p where p.schemaname=split_part(expected.relation,'.',1) and p.tablename=split_part(expected.relation,'.',2) and p.policyname=expected.policyname and upper(p.cmd)=expected.cmd and p.roles=array['authenticated']::name[] and %s=expected.qual and %s=expected.with_check))" % (rows,normalize % 'p.qual',normalize % 'p.with_check')
    return f"({exact_counts} and {expected_rows})"
API_RLS_REALTIME_CONTRACT = " and ".join([
    "not exists (select 1 from unnest(array[%s]::text[]) expected(name) left join pg_class c on c.oid=to_regclass(expected.name) where c.oid is null or not c.relrowsecurity)" % _quoted(API_RLS_RELATIONS),
    *(_policy_group_contract(tables, policies) for tables, policies in API_POLICY_GROUPS),
    _explicit_policy_contract(),
    "exists (select 1 from pg_publication where pubname='supabase_realtime') and not exists (select 1 from unnest(array[%s]::text[]) expected(name) where not exists (select 1 from pg_publication_tables p where p.pubname='supabase_realtime' and p.schemaname=split_part(expected.name,'.',1) and p.tablename=split_part(expected.name,'.',2)))" % _quoted(API_REALTIME_PUBLISHED_RELATIONS),
])
DFLOW_SEQUENCE_TARGETS = (
    ('dflow."AuditLog_id_seq"','dflow."AuditLog"','id',1000000,610745),('dflow."Factory_id_seq"','dflow."Factory"','id',1000,201),
    ('dflow."MerchGroup_mg_id_seq"','dflow."merchGroup"','mg_id',10000,4867),('dflow."ProdOrderHeader_id_seq"','dflow."ProdOrderHeader"','id',100000,15298),
    ('dflow."RFQContainer_RFQContainer_id_seq"','dflow."RFQContainer"','RFQContainer_id',100,26),('dflow."RFQGroup_RFQGroup_id_seq"','dflow."RFQGroup"','RFQGroup_id',1000,424),
    ('dflow."RFQItem_rfqItem_id_seq"','dflow."RFQItem"','rfqItem_id',100000,18128),('dflow."RFQVendor_RFQVendor_id_seq"','dflow."RFQVendor"','RFQVendor_id',100000,36912),
    ('dflow."StandardizedGroup_id_seq"','dflow."StandardizedGroup"','id',1000,94),('dflow."StandardizedSize_id_seq"','dflow."StandardizedSize"','id',1000,644),
    ('dflow.customers_customers_id_seq','dflow.customers','customers_id',1000,57),('dflow."externalCustomer_id_seq"','dflow."externalCustomer"','id',30000000,19142539),
    ('dflow."externalVendor_id_seq"','dflow."externalVendor"','id',20000000,12258025),('dflow."licensingStatus_id_seq"','dflow."licensingStatus"','id',100000,16468),
    ('dflow.user_notification_id_seq','dflow.user_notification','id',1000000,108207),('dflow.users_id_seq','dflow.users','id',1000,72),
    ('dflow.vendor_vendor_id_seq','dflow.vendor','vendor_id',1000,299),('dflow."itemHeader_item_num_id_pk _seq"','dflow."itemHeader"','item_id_pk',100000,19877),
)
def _sequence_contract(row: tuple[str,str,str,int,int]) -> str:
    sequence, table, column, floor, external = row
    def scalar(query: str, alias: str) -> str:
        quoted=query.replace("'", "''")
        return "((xpath('/table/row/%s/text()',query_to_xml('%s',false,true,'')))[1]::text::bigint)" % (alias,quoted)
    next_value=scalar("select case when is_called then last_value + 1 else last_value end as next_value from %s" % sequence,"next_value")
    max_value=scalar('select coalesce(max("%s"),0) as max_id from %s' % (column.replace('"','""'),table),"max_id")
    threshold=max(floor,external)
    return "case when to_regclass('%s') is null then true when to_regclass('%s') is null then %s > %d else %s > greatest(%d,%s) end" % (sequence,table,next_value,threshold,next_value,threshold,max_value)
DFLOW_SEQUENCE_CEILINGS_CONTRACT = " and ".join(_sequence_contract(row) for row in DFLOW_SEQUENCE_TARGETS)
def _shape_contract(*, relations=(), indexes=(), constraints=(), routines=(), policies=(), triggers=()) -> str:
    checks=[]
    checks += ["to_regclass('%s') is not null" % value for value in relations]
    checks += ["to_regclass('%s') is not null" % value for value in indexes]
    checks += ["exists (select 1 from pg_constraint where conrelid=to_regclass('%s') and conname='%s' and convalidated)" % value for value in constraints]
    checks += [("to_regprocedure('%s') is not null" % value if '(' in value else "(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='%s' and p.proname='%s')=1" % tuple(value.split('.',1))) for value in routines]
    policy_tables=sorted(set(table for table,_ in policies))
    checks += ["(select relrowsecurity from pg_class where oid=to_regclass('%s'))" % table for table in policy_tables]
    checks += ["exists (select 1 from pg_policies where schemaname='%s' and tablename='%s' and policyname='%s')" % (*table.split('.',1),name) for table,name in policies]
    checks += ["(select count(*) from pg_policies where schemaname='%s' and tablename='%s')=%d" % (*table.split('.',1),sum(1 for owner,_ in policies if owner==table)) for table in policy_tables]
    checks += ["exists (select 1 from pg_trigger where tgrelid=to_regclass('%s') and tgname='%s' and not tgisinternal and tgenabled<>'D')" % row for row in triggers]
    return " and ".join(checks)
# Issue #2794: the retired DesignFlow PLM import is dropped; the licensing write
# guard it sat beside must survive, with its triggers on their own relations.
PLM_IMPORT_RETIREMENT_GUARD_CONTRACT = _shape_contract(
    relations=('plm.licensing_write_authorization','plm.licensing_write_guard_audit'),
    routines=('app.enforce_licensing_write_authority()',),
    triggers=(('core.licensor','licensor_licensing_write_guard'),('core.property','property_licensing_write_guard')),
) + " and not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='plm' and p.proname='import_master_data')"
STYLE_TRACKER_TABLES_CONTRACT = _shape_contract(
    relations=('public.style_tracker_rows','plm.style_tracker_value_resolution','plm.style_tracker_item_bridge','public.style_tracker_audit_log','public.style_tracker_user_views','public.style_tracker_audit_log_with_user','public.style_tracker_rows_with_bridge'),
    indexes=tuple('public.'+name for name in ('idx_style_tracker_audit_log_changed_at','idx_style_tracker_audit_log_row','idx_style_tracker_audit_log_sheet','idx_style_tracker_rows_group_id','idx_style_tracker_rows_row_data_gin','idx_style_tracker_rows_sku','idx_style_tracker_rows_source_sheet'))+tuple('plm.'+name for name in ('idx_style_tracker_item_bridge_company','idx_style_tracker_item_bridge_creative_designer','idx_style_tracker_item_bridge_erp_item','idx_style_tracker_item_bridge_match_status','idx_style_tracker_item_bridge_row','idx_style_tracker_item_bridge_sku','idx_style_tracker_item_bridge_style_group','idx_style_tracker_value_resolution_field_value')),
    constraints=tuple((('public.style_tracker_audit_log' if name.startswith('style_tracker_audit_log_') else 'plm.style_tracker_item_bridge' if name.startswith('style_tracker_item_bridge_') else 'public.style_tracker_rows' if name.startswith('style_tracker_rows_') else 'public.style_tracker_user_views' if name.startswith('style_tracker_user_views_') else 'plm.style_tracker_value_resolution'),name) for name in """style_tracker_audit_log_pkey style_tracker_audit_log_style_tracker_row_id_fkey style_tracker_item_bridge_company_id_fkey style_tracker_item_bridge_core_licensor_id_fkey style_tracker_item_bridge_creative_designer_id_fkey style_tracker_item_bridge_erp_item_id_fkey style_tracker_item_bridge_factory_id_fkey style_tracker_item_bridge_pkey style_tracker_item_bridge_plm_item_id_fkey style_tracker_item_bridge_public_licensor_id_fkey style_tracker_item_bridge_row_unique style_tracker_item_bridge_style_group_id_fkey style_tracker_item_bridge_style_tracker_row_id_fkey style_tracker_item_bridge_updated_by_fkey style_tracker_rows_pkey style_tracker_rows_source_row_unique style_tracker_rows_updated_by_fkey style_tracker_user_views_pkey style_tracker_user_views_unique style_tracker_user_views_user_id_fkey style_tracker_value_resolution_pkey style_tracker_value_resolution_unique style_tracker_value_resolution_updated_by_fkey""".split()),
    policies=(('plm.style_tracker_item_bridge','Authenticated users insert style tracker bridge'),('plm.style_tracker_value_resolution','Authenticated users insert style tracker value resolutions'),('plm.style_tracker_item_bridge','Authenticated users read style tracker bridge'),('plm.style_tracker_value_resolution','Authenticated users read style tracker value resolutions'),('plm.style_tracker_item_bridge','Authenticated users update style tracker bridge'),('plm.style_tracker_value_resolution','Authenticated users update style tracker value resolutions'),('public.style_tracker_rows','Admins delete style tracker rows'),('public.style_tracker_rows','Authenticated users insert style tracker rows'),('public.style_tracker_rows','Authenticated users read style tracker rows'),('public.style_tracker_rows','Authenticated users update style tracker rows'),('public.style_tracker_user_views','Users insert their own style tracker views'),('public.style_tracker_user_views','Users read their own style tracker views'),('public.style_tracker_user_views','Users update their own style tracker views'),('public.style_tracker_audit_log','style tracker audit readable by authenticated users')),
)
STYLE_TRACKER_COLUMNS = {
    'public.style_tracker_rows': 'id source_workbook_id source_sheet source_row_number tracker_type sku group_id description customer designer commissioned upc customer_sku licensor license_status royalty concept_status pre_production_status production_status default_vendor discontinued notes row_data imported_at created_at updated_at updated_by'.split(),
    'plm.style_tracker_value_resolution': 'id field_key raw_value normalized_value resolution_type target_schema target_table target_id target_label local_value confidence notes created_at updated_at updated_by'.split(),
    'plm.style_tracker_item_bridge': 'id style_tracker_row_id bridge_source source_workbook_id source_sheet source_row_number tracker_type sku description customer_name designer_name commissioned upc customer_sku licensor_name license_status royalty concept_status pre_production_status production_status default_vendor_name discontinued notes erp_item_id style_group_id company_id public_licensor_id core_licensor_id factory_id plm_item_id match_status match_confidence match_notes raw_row_data last_matched_at created_at updated_at updated_by creative_designer_id'.split(),
    'public.style_tracker_audit_log': 'id event_type style_tracker_row_id source_sheet source_row_number field_key column_letter old_value new_value metadata changed_by changed_at'.split(),
    'public.style_tracker_user_views': 'id user_id source_sheet view_name column_state filter_model created_at updated_at'.split(),
}
STYLE_TRACKER_UUID_COLUMNS={
    'public.style_tracker_rows': 'id updated_by'.split(),
    'plm.style_tracker_value_resolution': 'id target_id updated_by'.split(),
    'plm.style_tracker_item_bridge': 'id style_tracker_row_id erp_item_id style_group_id company_id public_licensor_id core_licensor_id factory_id plm_item_id updated_by creative_designer_id'.split(),
    'public.style_tracker_audit_log': 'id style_tracker_row_id changed_by'.split(),
    'public.style_tracker_user_views': 'id user_id'.split(),
}
STYLE_TRACKER_INTEGER_COLUMNS={'public.style_tracker_rows':['source_row_number'],'plm.style_tracker_item_bridge':['source_row_number'],'public.style_tracker_audit_log':['source_row_number']}
STYLE_TRACKER_BOOLEAN_COLUMNS={'public.style_tracker_rows':['discontinued'],'plm.style_tracker_item_bridge':['discontinued']}
STYLE_TRACKER_JSONB_COLUMNS={'public.style_tracker_rows':['row_data'],'plm.style_tracker_value_resolution':['notes'],'plm.style_tracker_item_bridge':['match_notes','raw_row_data'],'public.style_tracker_audit_log':['old_value','new_value','metadata'],'public.style_tracker_user_views':['column_state','filter_model']}
STYLE_TRACKER_TIMESTAMP_COLUMNS={'public.style_tracker_rows':'imported_at created_at updated_at'.split(),'plm.style_tracker_value_resolution':'created_at updated_at'.split(),'plm.style_tracker_item_bridge':'last_matched_at created_at updated_at'.split(),'public.style_tracker_audit_log':['changed_at'],'public.style_tracker_user_views':'created_at updated_at'.split()}
STYLE_TRACKER_NOT_NULL={
    'public.style_tracker_rows':'id source_workbook_id source_sheet tracker_type row_data imported_at created_at updated_at'.split(),
    'plm.style_tracker_value_resolution':'id field_key raw_value normalized_value resolution_type confidence notes created_at updated_at'.split(),
    'plm.style_tracker_item_bridge':'id style_tracker_row_id bridge_source source_workbook_id source_sheet tracker_type match_status match_confidence match_notes raw_row_data created_at updated_at'.split(),
    'public.style_tracker_audit_log':'id event_type metadata changed_at'.split(),
    'public.style_tracker_user_views':'id user_id source_sheet view_name column_state filter_model created_at updated_at'.split(),
}
STYLE_TRACKER_DEFAULTS={
    'public.style_tracker_rows':{'id':'gen_random_uuid()','source_workbook_id':"'1ZL6cEwydC0cWSGP2I92uILn1ixILr_qAeDfDfD6F214'::text",'row_data':"'{}'::jsonb",'imported_at':'now()','created_at':'now()','updated_at':'now()'},
    'plm.style_tracker_value_resolution':{'id':'gen_random_uuid()','confidence':"'verified'::text",'notes':"'{}'::jsonb",'created_at':'now()','updated_at':'now()'},
    'plm.style_tracker_item_bridge':{'id':'gen_random_uuid()','bridge_source':"'google_style_tracker'::text",'match_status':"'unmatched'::text",'match_confidence':"'possible'::text",'match_notes':"'{}'::jsonb",'raw_row_data':"'{}'::jsonb",'created_at':'now()','updated_at':'now()'},
    'public.style_tracker_audit_log':{'id':'gen_random_uuid()','metadata':"'{}'::jsonb",'changed_by':'auth.uid()','changed_at':'now()'},
    'public.style_tracker_user_views':{'id':'gen_random_uuid()','view_name':"'default'::text",'column_state':"'[]'::jsonb",'filter_model':"'{}'::jsonb",'created_at':'now()','updated_at':'now()'},
}
STYLE_TRACKER_INDEXES = (
    ('plm.idx_style_tracker_item_bridge_company','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_company ON plm.style_tracker_item_bridge USING btree (company_id) WHERE (company_id IS NOT NULL)'),
    ('plm.idx_style_tracker_item_bridge_creative_designer','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_creative_designer ON plm.style_tracker_item_bridge USING btree (creative_designer_id) WHERE (creative_designer_id IS NOT NULL)'),
    ('plm.idx_style_tracker_item_bridge_erp_item','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_erp_item ON plm.style_tracker_item_bridge USING btree (erp_item_id) WHERE (erp_item_id IS NOT NULL)'),
    ('plm.idx_style_tracker_item_bridge_match_status','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_match_status ON plm.style_tracker_item_bridge USING btree (match_status)'),
    ('plm.idx_style_tracker_item_bridge_row','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_row ON plm.style_tracker_item_bridge USING btree (style_tracker_row_id)'),
    ('plm.idx_style_tracker_item_bridge_sku','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_sku ON plm.style_tracker_item_bridge USING btree (upper(sku)) WHERE (sku IS NOT NULL)'),
    ('plm.idx_style_tracker_item_bridge_style_group','plm.style_tracker_item_bridge','CREATE INDEX idx_style_tracker_item_bridge_style_group ON plm.style_tracker_item_bridge USING btree (style_group_id) WHERE (style_group_id IS NOT NULL)'),
    ('plm.idx_style_tracker_value_resolution_field_value','plm.style_tracker_value_resolution','CREATE INDEX idx_style_tracker_value_resolution_field_value ON plm.style_tracker_value_resolution USING btree (field_key, normalized_value)'),
    ('public.idx_style_tracker_audit_log_changed_at','public.style_tracker_audit_log','CREATE INDEX idx_style_tracker_audit_log_changed_at ON public.style_tracker_audit_log USING btree (changed_at DESC)'),
    ('public.idx_style_tracker_audit_log_row','public.style_tracker_audit_log','CREATE INDEX idx_style_tracker_audit_log_row ON public.style_tracker_audit_log USING btree (style_tracker_row_id, changed_at DESC) WHERE (style_tracker_row_id IS NOT NULL)'),
    ('public.idx_style_tracker_audit_log_sheet','public.style_tracker_audit_log','CREATE INDEX idx_style_tracker_audit_log_sheet ON public.style_tracker_audit_log USING btree (source_sheet, changed_at DESC)'),
    ('public.idx_style_tracker_rows_group_id','public.style_tracker_rows','CREATE INDEX idx_style_tracker_rows_group_id ON public.style_tracker_rows USING btree (upper(group_id)) WHERE (group_id IS NOT NULL)'),
    ('public.idx_style_tracker_rows_row_data_gin','public.style_tracker_rows','CREATE INDEX idx_style_tracker_rows_row_data_gin ON public.style_tracker_rows USING gin (row_data)'),
    ('public.idx_style_tracker_rows_sku','public.style_tracker_rows','CREATE INDEX idx_style_tracker_rows_sku ON public.style_tracker_rows USING btree (upper(sku)) WHERE (sku IS NOT NULL)'),
    ('public.idx_style_tracker_rows_source_sheet','public.style_tracker_rows','CREATE INDEX idx_style_tracker_rows_source_sheet ON public.style_tracker_rows USING btree (source_sheet, source_row_number)'),
)
STYLE_TRACKER_POLICIES = (
    ('plm.style_tracker_item_bridge','Authenticated users insert style tracker bridge','INSERT',None,'true'),('plm.style_tracker_value_resolution','Authenticated users insert style tracker value resolutions','INSERT',None,'true'),
    ('plm.style_tracker_item_bridge','Authenticated users read style tracker bridge','SELECT','true',None),('plm.style_tracker_value_resolution','Authenticated users read style tracker value resolutions','SELECT','true',None),
    ('plm.style_tracker_item_bridge','Authenticated users update style tracker bridge','UPDATE','true','true'),('plm.style_tracker_value_resolution','Authenticated users update style tracker value resolutions','UPDATE','true','true'),
    ('public.style_tracker_rows','Admins delete style tracker rows','DELETE',"has_role(auth.uid(), 'admin'::app_role)",None),('public.style_tracker_rows','Authenticated users insert style tracker rows','INSERT',None,'true'),
    ('public.style_tracker_rows','Authenticated users read style tracker rows','SELECT','true',None),('public.style_tracker_rows','Authenticated users update style tracker rows','UPDATE','true','true'),
    ('public.style_tracker_user_views','Users insert their own style tracker views','INSERT',None,'user_id = auth.uid()'),('public.style_tracker_user_views','Users read their own style tracker views','SELECT','user_id = auth.uid()',None),
    ('public.style_tracker_user_views','Users update their own style tracker views','UPDATE','user_id = auth.uid()','user_id = auth.uid()'),('public.style_tracker_audit_log','style tracker audit readable by authenticated users','SELECT','true',None),
)
STYLE_TRACKER_CHECKS=(
    ('public.style_tracker_rows','style_tracker_rows_tracker_type_check',"CHECK ((tracker_type = ANY (ARRAY['licensed'::text, 'generic'::text, 'vendor'::text, 'project'::text, 'order'::text, 'other'::text])))"),
    ('plm.style_tracker_value_resolution','style_tracker_value_resolution_confidence_check',"CHECK ((confidence = ANY (ARRAY['verified'::text, 'probable'::text, 'possible'::text, 'conflict'::text])))"),
    ('plm.style_tracker_value_resolution','style_tracker_value_resolution_field_key_check',"CHECK ((field_key = ANY (ARRAY['sku'::text, 'customer'::text, 'licensor'::text, 'designer'::text, 'factory'::text])))"),
    ('plm.style_tracker_value_resolution','style_tracker_value_resolution_resolution_type_check',"CHECK ((resolution_type = ANY (ARRAY['canonical'::text, 'master_data'::text])))"),
    ('plm.style_tracker_value_resolution','style_tracker_value_resolution_target_check',"CHECK ((((resolution_type = 'canonical'::text) AND (target_schema IS NOT NULL) AND (target_table IS NOT NULL) AND (target_id IS NOT NULL) AND (target_label IS NOT NULL) AND (local_value IS NULL)) OR ((resolution_type = 'master_data'::text) AND (local_value IS NOT NULL) AND (target_schema IS NULL) AND (target_table IS NULL) AND (target_id IS NULL))))"),
    ('plm.style_tracker_item_bridge','style_tracker_item_bridge_match_confidence_check',"CHECK ((match_confidence = ANY (ARRAY['verified'::text, 'probable'::text, 'possible'::text, 'conflict'::text])))"),
    ('plm.style_tracker_item_bridge','style_tracker_item_bridge_match_status_check',"CHECK ((match_status = ANY (ARRAY['unmatched'::text, 'matched'::text, 'partial'::text, 'needs_review'::text])))"),
    ('plm.style_tracker_item_bridge','style_tracker_item_bridge_tracker_type_check',"CHECK ((tracker_type = ANY (ARRAY['licensed'::text, 'generic'::text, 'vendor'::text, 'project'::text, 'order'::text, 'other'::text])))"),
    ('public.style_tracker_audit_log','style_tracker_audit_log_event_type_check',"CHECK ((event_type = ANY (ARRAY['row_added'::text, 'cell_update'::text, 'value_resolution'::text])))"),
    ('public.style_tracker_user_views','style_tracker_user_views_source_sheet_check',"CHECK ((source_sheet = ANY (ARRAY['License.Style'::text, 'Generic.Style'::text])))"),
)
# The one normalizer for comparing a catalog-reconstructed definition against a
# hand-authored expected definition. `pg_get_indexdef` and `pg_get_constraintdef`
# REBUILD their output from the catalog rather than echoing what was typed, so
# spacing, identifier quoting, and clause rendering are the server's choices. A
# byte-exact literal comparison is a guess at another program's formatter, and a
# guess that is wrong produces a contract that can never pass -- which surfaces at
# production promotion, the single-lane gated step, rather than in review.
# Every such comparison must use THIS constant, not a fresh equivalent, so there is
# one place to be wrong instead of several.
#
# LIMIT OF THIS NORMALIZER, and it is a real trap for the next contract added here.
# Lowercasing and stripping ALL whitespace is safe only while the compared definition
# carries no case-sensitive or space-sensitive string literal. A partial index
# (`where status = 'in progress'`) or an expression index over a literal would have
# that literal folded too, so `'in progress'`, `'InProgress'` and `'inprogress'` all
# collapse to the same text and the contract stops being able to tell them apart --
# a check that cannot return dirty. Every contract that exists today pins
# `indpred is null and indexprs is null`, which excludes literals entirely and is why
# this is currently unreachable. If you add a contract for a partial or expression
# index, do NOT reuse this constant unexamined: narrow the normalization instead.
INDEXDEF_NORMALIZE = "regexp_replace(lower(replace(%s,'\"','')),'[[:space:]]+','','g')"


def _style_tracker_exact_contract() -> str:
    checks=[]
    def expected_norm(value: str | None) -> str:
        without_casts=re.sub(r"::[a-z0-9_.\[\]]+", "", (value or "").lower())
        return re.sub(r"[\s()]", "", without_casts).replace("'", "''")
    for relation, columns in STYLE_TRACKER_COLUMNS.items():
        schema, table=relation.split('.',1); expected=_quoted(columns)
        checks.append("(select count(*) from information_schema.columns where table_schema='%s' and table_name='%s')=%d" % (schema,table,len(columns)))
        def kind(name: str) -> str:
            if name in STYLE_TRACKER_UUID_COLUMNS.get(relation,[]): return 'uuid'
            if name in STYLE_TRACKER_INTEGER_COLUMNS.get(relation,[]): return 'integer'
            if name in STYLE_TRACKER_BOOLEAN_COLUMNS.get(relation,[]): return 'boolean'
            if name in STYLE_TRACKER_JSONB_COLUMNS.get(relation,[]): return 'jsonb'
            if name in STYLE_TRACKER_TIMESTAMP_COLUMNS.get(relation,[]): return 'timestamp with time zone'
            return 'text'
        rows=','.join("('%s','%s','%s','%s')" % (name,kind(name),'NO' if name in STYLE_TRACKER_NOT_NULL[relation] else 'YES',STYLE_TRACKER_DEFAULTS.get(relation,{}).get(name,'').replace("'","''")) for name in columns)
        checks.append("not exists (select 1 from (values %s) expected(name,data_type,is_nullable,column_default) where not exists (select 1 from information_schema.columns c where c.table_schema='%s' and c.table_name='%s' and c.column_name=expected.name and c.data_type=expected.data_type and c.is_nullable=expected.is_nullable and coalesce(c.column_default,'')=expected.column_default))" % (rows,schema,table))
    normalize=INDEXDEF_NORMALIZE
    for index, owner, definition in STYLE_TRACKER_INDEXES:
        checks.append("(select i.indrelid=to_regclass('%s') and %s=%s from pg_index i where i.indexrelid=to_regclass('%s'))" % (owner,normalize % "pg_get_indexdef(i.indexrelid)",normalize % ("'%s'" % definition.replace("'","''")),index))
    for owner,name,definition in STYLE_TRACKER_CHECKS:
        checks.append("exists (select 1 from pg_constraint c where c.conrelid=to_regclass('%s') and c.conname='%s' and c.contype='c' and c.convalidated and %s=%s)" % (owner,name,normalize % 'pg_get_constraintdef(c.oid)',normalize % ("'%s'" % definition.replace("'","''"))))
    policy_norm="regexp_replace(regexp_replace(lower(coalesce(%s,'')),'::[a-z0-9_.\\[\\]]+','','g'),'[[:space:]()]','','g')"
    for relation,name,command,qual,with_check in STYLE_TRACKER_POLICIES:
        schema,table=relation.split('.',1)
        checks.append("exists (select 1 from pg_policies p where p.schemaname='%s' and p.tablename='%s' and p.policyname='%s' and upper(p.cmd)='%s' and p.roles=array['authenticated']::name[] and %s='%s' and %s='%s')" % (schema,table,name.replace("'","''"),command,policy_norm % 'p.qual',expected_norm(qual),policy_norm % 'p.with_check',expected_norm(with_check)))
    return ' and '.join(checks)
STYLE_TRACKER_TABLES_CONTRACT += ' and ' + _style_tracker_exact_contract()
STYLE_TRACKER_FUNCTIONS_CONTRACT = _shape_contract(routines=(
    'plm.apply_style_tracker_designer_resolutions()','plm.normalize_style_tracker_value(text,text)','plm.refresh_style_tracker_item_bridge()',
    'plm.set_style_tracker_bridge_audit_fields()','plm.set_style_tracker_value_resolution_audit_fields()',
    'public.add_style_tracker_rows(text,text,integer)','public.log_style_tracker_row_audit()','public.refresh_style_tracker_item_bridge()',
    'public.rls_auto_enable()','public.search_style_tracker_link_candidates(text,text,integer,text)',
    'public.set_style_tracker_row_audit_fields()','public.upsert_style_tracker_value_resolution(text,text,text,text,text,uuid,text,text)',
)) + " and md5((select prosrc from pg_proc where oid=to_regprocedure('public.rls_auto_enable()')))='99be20677b456ea8d3be47bdd44fb369'"
AI_TAG_BAKEOFF_CONTRACT = _shape_contract(
    relations=tuple("public."+value for value in "ai_tag_bakeoff_results ai_tag_bakeoff_reviews ai_tag_bakeoff_runs".split()),
    indexes=tuple("public."+value for value in "idx_ai_tag_bakeoff_results_run_asset idx_ai_tag_bakeoff_results_status idx_ai_tag_bakeoff_reviews_run".split()),
    constraints=tuple((('public.ai_tag_bakeoff_results' if name.startswith('ai_tag_bakeoff_results_') else 'public.ai_tag_bakeoff_reviews' if name.startswith('ai_tag_bakeoff_reviews_') else 'public.ai_tag_bakeoff_runs'),name) for name in """ai_tag_bakeoff_results_asset_id_fkey ai_tag_bakeoff_results_pkey ai_tag_bakeoff_results_property_id_fkey ai_tag_bakeoff_results_run_id_asset_id_model_slot_key ai_tag_bakeoff_results_run_id_fkey ai_tag_bakeoff_reviews_asset_id_fkey ai_tag_bakeoff_reviews_pkey ai_tag_bakeoff_reviews_reviewed_by_fkey ai_tag_bakeoff_reviews_run_id_asset_id_field_key ai_tag_bakeoff_reviews_run_id_fkey ai_tag_bakeoff_runs_created_by_fkey ai_tag_bakeoff_runs_pkey""".split()),
    policies=tuple((table,policy) for table in ('public.ai_tag_bakeoff_results','public.ai_tag_bakeoff_reviews','public.ai_tag_bakeoff_runs') for policy in (f"Admin manage {table.split('.')[-1].replace('_',' ')}",f"Admin read {table.split('.')[-1].replace('_',' ')}")),
)
DB_DATA_ADMIN_FORWARD_CONTRACT = _shape_contract(relations=('app.db_data_admin_feature_gate',),routines=tuple("""api.db_data_admin_audit_list api.db_data_admin_licensor_property_tree api.db_data_admin_merge_customer api.db_data_admin_merge_vendor api.db_data_admin_preview_customer_merge api.db_data_admin_preview_vendor_merge api.db_data_admin_update_customer api.db_data_admin_update_vendor app.db_data_admin_customer_row app.db_data_admin_extension_conflicts app.db_data_admin_merge_execute app.db_data_admin_merge_fk_counts app.db_data_admin_merge_preview app.db_data_admin_reconcile_extension app.db_data_admin_single_record_writes_enabled app.db_data_admin_vendor_row""".split()),triggers=(('app.db_data_admin_feature_gate','set_updated_at'),))
SOURCE_RESOLUTION_SUPPORTED_HOME_CONTRACT = _shape_contract(
    relations=(
        'plm.source_resolution', 'api.source_resolution', 'api.pmt_properties',
        'api.pmt_characters', 'api.opa_property_reconciliation',
    ),
    constraints=tuple(('plm.source_resolution', name) for name in """
        source_resolution_source_system_nonblank_chk
        source_resolution_source_system_supported_chk
        source_resolution_source_id_nonblank_chk
        source_resolution_entity_kind_chk
        source_resolution_status_chk
        source_resolution_target_kind_chk
        source_resolution_matched_target_chk
        source_resolution_audit_pair_chk
        source_resolution_reason_nonblank_chk
        source_resolution_actor_nonblank_chk
    """.split()),
    routines=(
        'plm.set_source_resolution(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamp with time zone)',
        'plm.source_resolution_target_missing(text,uuid,uuid,uuid,uuid)',
        'plm.reject_legacy_landing_resolution_write()',
    ),
    policies=(('plm.source_resolution', 'source_resolution_authenticated_read'),),
    triggers=tuple((f'plm.{table}', trigger) for table, trigger in (
        ('pmt_property','pmt_property_resolution_immutable'),
        ('pmt_character','pmt_character_resolution_immutable'),
        ('nbcu_property','nbcu_property_resolution_immutable'),
        ('nbcu_character','nbcu_character_resolution_immutable'),
        ('nbcu_style_guide','nbcu_style_guide_resolution_immutable'),
        ('nbcu_asset','nbcu_asset_resolution_immutable'),
        ('opa_property_character','opa_property_character_resolution_immutable'),
        ('opa_property','opa_property_resolution_immutable'),
        ('opa_character','opa_character_resolution_immutable'),
        ('dcp_portal_tile','dcp_portal_tile_resolution_immutable'),
        ('dcp_style_guide','dcp_style_guide_resolution_immutable'),
        ('dcp_property','dcp_property_resolution_immutable'),
        ('dcp_character','dcp_character_resolution_immutable'),
        ('lucasfilm_dcp_portal_tile','lucasfilm_dcp_portal_tile_resolution_immutable'),
        ('lucasfilm_dcp_style_guide','lucasfilm_dcp_style_guide_resolution_immutable'),
        ('lucasfilm_dcp_property','lucasfilm_dcp_property_resolution_immutable'),
        ('lucasfilm_dcp_character','lucasfilm_dcp_character_resolution_immutable'),
        ('marvel_dcp_portal_tile','marvel_dcp_portal_tile_resolution_immutable'),
        ('marvel_dcp_style_guide','marvel_dcp_style_guide_resolution_immutable'),
        ('marvel_dcp_property','marvel_dcp_property_resolution_immutable'),
        ('marvel_dcp_character','marvel_dcp_character_resolution_immutable'),
        ('twentieth_century_dcp_portal_tile','twentieth_century_dcp_portal_tile_resolution_immutable'),
        ('twentieth_century_dcp_style_guide','twentieth_century_dcp_style_guide_resolution_immutable'),
        ('twentieth_century_dcp_property','twentieth_century_dcp_property_resolution_immutable'),
        ('twentieth_century_dcp_character','twentieth_century_dcp_character_resolution_immutable'),
        ('wb_property_character_normalized','wb_property_character_normalized_resolution_immutable'),
    )),
)
SOURCE_RESOLUTION_SUPPORTED_HOME_CONTRACT += """
  and not exists (select 1 from pg_constraint
    where conrelid=to_regclass('plm.source_resolution') and contype='f')
  and (select count(*) from pg_constraint
    where conrelid=to_regclass('plm.source_resolution') and contype='c' and convalidated)=10
  and position('paramount' in lower(pg_get_constraintdef((select oid from pg_constraint
    where conrelid=to_regclass('plm.source_resolution')
      and conname='source_resolution_source_system_supported_chk'))))>0
  and position('warner:' in lower(pg_get_constraintdef((select oid from pg_constraint
    where conrelid=to_regclass('plm.source_resolution')
      and conname='source_resolution_source_system_supported_chk'))))>0
  and exists (select 1 from pg_policies
    where schemaname='plm' and tablename='source_resolution'
      and policyname='source_resolution_authenticated_read'
      and cmd='SELECT' and roles=array['authenticated']::name[]
      and regexp_replace(lower(coalesce(qual,'')),'[[:space:]()]','','g')='true'
      and with_check is null)
  and has_table_privilege('authenticated',to_regclass('plm.source_resolution'),'SELECT')
  and has_table_privilege('service_role',to_regclass('plm.source_resolution'),'SELECT')
  and not exists (select 1 from information_schema.role_table_grants
    where table_schema='plm' and table_name='source_resolution'
      and grantee in ('public','anon','authenticated','service_role')
      and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'))
  and not exists (select 1 from pg_trigger
    where tgfoid<>to_regprocedure('plm.reject_legacy_landing_resolution_write()')
      and not tgisinternal and tgname in (
        'pmt_property_resolution_immutable','pmt_character_resolution_immutable',
        'nbcu_property_resolution_immutable','nbcu_character_resolution_immutable',
        'nbcu_style_guide_resolution_immutable','nbcu_asset_resolution_immutable',
        'opa_property_character_resolution_immutable','opa_property_resolution_immutable',
        'opa_character_resolution_immutable','dcp_portal_tile_resolution_immutable',
        'dcp_style_guide_resolution_immutable','dcp_property_resolution_immutable',
        'dcp_character_resolution_immutable','lucasfilm_dcp_portal_tile_resolution_immutable',
        'lucasfilm_dcp_style_guide_resolution_immutable','lucasfilm_dcp_property_resolution_immutable',
        'lucasfilm_dcp_character_resolution_immutable','marvel_dcp_portal_tile_resolution_immutable',
        'marvel_dcp_style_guide_resolution_immutable','marvel_dcp_property_resolution_immutable',
        'marvel_dcp_character_resolution_immutable','twentieth_century_dcp_portal_tile_resolution_immutable',
        'twentieth_century_dcp_style_guide_resolution_immutable','twentieth_century_dcp_property_resolution_immutable',
        'twentieth_century_dcp_character_resolution_immutable','wb_property_character_normalized_resolution_immutable'))
  and (select count(*) from pg_trigger
    where tgfoid=to_regprocedure('plm.reject_legacy_landing_resolution_write()')
      and not tgisinternal and tgenabled<>'D')=26
  and position('opa_property_character' in pg_get_functiondef(to_regprocedure(
    'plm.reject_legacy_landing_resolution_write()')))>0
  and position('property_id' in pg_get_functiondef(to_regprocedure(
    'plm.reject_legacy_landing_resolution_write()')))>0
  and position('target_missing' in pg_get_viewdef(to_regclass('api.source_resolution'),true))>0
  and position('plm.source_resolution' in pg_get_viewdef(to_regclass('api.pmt_properties'),true))>0
  and position('plm.source_resolution' in pg_get_viewdef(to_regclass('api.pmt_characters'),true))>0
  and position('plm.source_resolution' in pg_get_viewdef(to_regclass('api.opa_property_reconciliation'),true))>0
  and (select reloptions @> array['security_invoker=true'] from pg_class
    where oid=to_regclass('api.source_resolution'))
  and (select reloptions @> array['security_invoker=true'] from pg_class
    where oid=to_regclass('api.pmt_properties'))
  and (select reloptions @> array['security_invoker=true'] from pg_class
    where oid=to_regclass('api.pmt_characters'))
  and (select reloptions @> array['security_invoker=true'] from pg_class
    where oid=to_regclass('api.opa_property_reconciliation'))
  and position('for key share' in lower(pg_get_functiondef(to_regprocedure(
    'plm.set_source_resolution(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamp with time zone)'))))>0
  and position('to_regclass' in lower(pg_get_functiondef(to_regprocedure(
    'plm.source_resolution_target_missing(text,uuid,uuid,uuid,uuid)'))))>0
"""
DCP_OPA_PROPERTY_AUTHORITY_CONTRACT = _shape_contract(
    relations=('plm.dcp_opa_property_resolution','plm.dcp_opa_property_resolution_member'),
    routines=('api.db_data_admin_scraped_properties(text,text,integer)','plm.reject_dcp_opa_resolution_mutation()'),
    policies=(('plm.dcp_opa_property_resolution','dcp_opa_property_resolution_read'),('plm.dcp_opa_property_resolution_member','dcp_opa_property_resolution_member_read')),
    triggers=(('plm.dcp_opa_property_resolution','dcp_opa_property_resolution_append_only'),('plm.dcp_opa_property_resolution_member','dcp_opa_property_resolution_member_append_only'),('plm.dcp_opa_property_resolution','dcp_opa_property_resolution_no_truncate'),('plm.dcp_opa_property_resolution_member','dcp_opa_property_resolution_member_no_truncate')),
)
# The dynamic `execute v_definition;` REWRITES THE BODY of a routine that already
# exists, so an existence-only contract would still pass if that execute became a
# no-op. These predicates witness the rewrite itself: the OPA-authority body must
# be installed and the superseded licensor-resolution join must be gone. Ownership
# barriers are asserted too, because a REVOKE alone does not bind the table owner.
_DCP_OPA_DEF = "pg_get_functiondef(to_regprocedure('api.db_data_admin_scraped_properties(text,text,integer)'))"
DCP_OPA_PROPERTY_AUTHORITY_CONTRACT += (
    " and position('explicit_dcp_to_opa_property_id' in %s)>0" % _DCP_OPA_DEF +
    " and position('style_guide_names' in %s)>0" % _DCP_OPA_DEF +
    " and position('contract_opa_conflict' in %s)>0" % _DCP_OPA_DEF +
    " and position('r.contract_asserted_studio_code = ''marvel''' in %s)>0" % _DCP_OPA_DEF +
    " and position('o.opa_studio_code = ''disney''' in %s)>0" % _DCP_OPA_DEF +
    " and position('plm.dcp_property_licensor_resolution' in %s)=0" % _DCP_OPA_DEF +
    "".join(
        " and (select relforcerowsecurity from pg_class where oid=to_regclass('%s'))" % table
        for table in ('plm.dcp_opa_property_resolution','plm.dcp_opa_property_resolution_member')
    ) +
    "".join(
        " and exists (select 1 from pg_trigger where tgrelid=to_regclass('%s') and tgname='%s' and not tgisinternal and tgenabled='A')" % row
        for row in (
            ('plm.dcp_opa_property_resolution','dcp_opa_property_resolution_append_only'),
            ('plm.dcp_opa_property_resolution_member','dcp_opa_property_resolution_member_append_only'),
            ('plm.dcp_opa_property_resolution','dcp_opa_property_resolution_no_truncate'),
            ('plm.dcp_opa_property_resolution_member','dcp_opa_property_resolution_member_no_truncate'),
        )
    )
)
SCRAPED_PROPERTIES_SOURCE_PURPOSE_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
)
_SCRAPED_PROPERTIES_DEF = "pg_get_functiondef(to_regprocedure('api.db_data_admin_scraped_properties(text,text,integer)'))"
SCRAPED_PROPERTIES_SOURCE_PURPOSE_CONTRACT += (
    " and position('plm.wildbrain_era' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('plm.wildbrain_capture' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('plm.sega_submission_property' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('plm.sega_submission_capture' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('Strawberry Shortcake - Creative' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('Sega - Submissions' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('Sega - Creative' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('Marvel - Creative (ASGARD)' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('DCP Vault - Creative (authoritative Marvel scope)' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('plm.sega_property_licensor' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('normalized_licensor_label' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('Marvel - Creative (DCP Vault)' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('Source Property vocabulary' in %s)=0" % _SCRAPED_PROPERTIES_DEF
)
CREATIVE_SUBMISSION_CONTRACT_STATUS_CONTRACT = _shape_contract(
    relations=('plm.creative_submission_contract_resolution',),
    routines=(
        'api.db_data_admin_scraped_properties(text,text,integer)',
        'plm.enforce_creative_submission_contract_resolution()',
    ),
    triggers=(
        ('plm.creative_submission_contract_resolution','creative_submission_contract_resolution_immutable'),
        ('plm.creative_submission_contract_resolution','creative_submission_contract_resolution_no_truncate'),
        ('plm.creative_submission_contract_resolution','creative_submission_contract_resolution_identity_check'),
    ),
)
CREATIVE_SUBMISSION_CONTRACT_STATUS_CONTRACT += (
    # Issue #2449 retired plm.creative_submission_property_resolution. The
    # reader now takes its property mapping from the one surviving ledger,
    # so this clause names that ledger instead. It still asserts what it
    # always asserted: the function reads a property-mapping ledger
    # alongside the contract ledger.
    " and position('plm.dcp_opa_property_resolution' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('creative_submission_contract_resolution' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('submission_source.source_property_name' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('mapping_state' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('submissions' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('contract_status' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('document_sha256' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_schedule_locator' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('exact_property_text' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('evidence_identity' in %s)=0" % _SCRAPED_PROPERTIES_DEF
)
SCRAPED_PROPERTIES_BOUNDED_ENRICHMENT_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
)
SCRAPED_PROPERTIES_BOUNDED_ENRICHMENT_CONTRACT += (
    " and position('ordered as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('enriched as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('from ordered o' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('from enriched e' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position(E'from source_rows s\\n    left join lateral' in %s)=0" % _SCRAPED_PROPERTIES_DEF
)
SCRAPED_PROPERTIES_SET_BASED_AUTHORITY_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
)
SCRAPED_PROPERTIES_SET_BASED_AUTHORITY_CONTRACT += (
    " and position('opa_scope_latest as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('opa_scope_summary as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('opa_studio_summary as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('dcp_current_resolution as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('dcp_scope_latest as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('dcp_scope_summary as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('where current_r.source_system = p.source_system' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('where r.licensed_property_id = p.licensed_property_id' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('ordered as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('enriched as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
)
SCRAPED_PROPERTIES_BOUNDED_SOURCE_CONTEXT_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
)
SCRAPED_PROPERTIES_BOUNDED_SOURCE_CONTEXT_CONTRACT += (
    " and position('source_rows as not materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_dcp_context_rows as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_dcp_context as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('context_asset_count' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('context_style_guide_count' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('context_style_guide_names' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('select count(distinct o.dcp_asset_id)' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('select count(distinct o.lucasfilm_dcp_asset_id)' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('select count(distinct a.style_guide_id)' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('select distinct g.folder_name' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('ordered as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('enriched as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
)
SCRAPED_PROPERTIES_SET_BASED_RETAINED_CONTEXT_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
    indexes=(
        'plm.idx_dcp_asset_property_obs_property_asset',
        'plm.idx_lucasfilm_dcp_asset_property_obs_property_asset',
    ),
)
SCRAPED_PROPERTIES_SET_BASED_RETAINED_CONTEXT_CONTRACT += (
    " and position('page_dcp_properties as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_lucasfilm_dcp_properties as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_dcp_retained_assets as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_lucasfilm_dcp_retained_assets as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('dcp_asset_context as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('lucasfilm_dcp_asset_context as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('l.row_key collate \"C\" > v_cursor_key collate \"C\"' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('app.require_licensing_manager_access()' in %s)>0" % _SCRAPED_PROPERTIES_DEF
)
SCRAPED_PROPERTIES_SET_BASED_PAGE_SUBMISSION_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
)
SCRAPED_PROPERTIES_SET_BASED_PAGE_SUBMISSION_CONTRACT += (
    " and position('page_creative_decision as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_submission_identity as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_submission_source as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('left join page_creative_decision creative_decision' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('left join page_submission_source submission_source' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('left join source_rows submission_source' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('l.row_key collate \"C\" > v_cursor_key collate \"C\"' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('source_rows as not materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_dcp_context_rows as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
)
SCRAPED_PROPERTIES_TARGETED_SUBMISSION_LABEL_CONTRACT = _shape_contract(
    routines=('api.db_data_admin_scraped_properties(text,text,integer)',),
)
SCRAPED_PROPERTIES_TARGETED_SUBMISSION_LABEL_CONTRACT += (
    " and position('page_submission_source_candidates as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('left join page_submission_source_candidates' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('left join source_rows s' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('page_submission_identity as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('l.row_key collate \"C\" > v_cursor_key collate \"C\"' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('source_rows as not materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
)
POPDAM_FORWARD_RECOVERY_CONTRACT = _shape_contract(
    relations=('public.style_group_tags',),
    indexes=tuple('public.'+value for value in "asset_tags_active_asset_idx dam_search_embedding_claim_idx style_group_tags_active_group_idx".split()),
    constraints=tuple((('public.asset_tags' if name.startswith('asset_tags_') else 'public.dam_search_embeddings'),name) for name in """asset_tags_category_check asset_tags_confidence_check asset_tags_rejection_check asset_tags_source_normalized_check asset_tags_status_check asset_tags_tag_normalized_check dam_search_embedding_attempts_check dam_search_embedding_error_category_check""".split()),
    routines=tuple('public.'+value for value in "claim_dam_search_embedding_documents get_dam_search_embedding_status get_effective_asset_metadata mark_dam_search_embedding_error refresh_dam_search_asset_document refresh_dam_search_documents_batch refresh_dam_search_style_group_document replace_asset_ai_tag_result replace_style_group_ai_profile reset_dam_search_embedding_errors sync_asset_tags_to_array trg_refresh_dam_tag_or_character upsert_dam_search_embedding".split()),
    policies=(('public.style_group_tags','Authenticated read style_group_tags'),('public.style_group_tags','Admin manage style_group_tags')),
    triggers=(('public.asset_tags','asset_tags_sync_assets_tags_ins'),('public.asset_tags','asset_tags_sync_assets_tags_upd'),('public.asset_tags','asset_tags_sync_assets_tags_del'),('public.asset_tags','asset_tags_dam_search_refresh_ins'),('public.asset_tags','asset_tags_dam_search_refresh_upd'),('public.asset_tags','asset_tags_dam_search_refresh_del'),('public.style_group_tags','style_group_tags_dam_search_refresh_ins'),('public.style_group_tags','style_group_tags_dam_search_refresh_upd'),('public.style_group_tags','style_group_tags_dam_search_refresh_del'),('public.asset_characters','asset_characters_dam_search_refresh_ins'),('public.asset_characters','asset_characters_dam_search_refresh_upd'),('public.asset_characters','asset_characters_dam_search_refresh_del')),
)
def designflow_fk_contract(expected: tuple[tuple[str, str, str, str, str], ...]) -> str:
    """Closed, verifier-owned exact foreign-key inventory; no external inputs."""
    values = ",".join("(" + ",".join("'" + value.replace("'", "''") + "'" for value in row) + ")" for row in expected)
    return """
      not exists (select 1 from (values """ + values + """) expected(child_relation, constraint_name, child_column, parent_relation, parent_column)
      where not exists (select 1 from pg_constraint c
        join pg_attribute child on child.attrelid=c.conrelid and child.attname=expected.child_column
        join pg_attribute parent on parent.attrelid=c.confrelid and parent.attname=expected.parent_column
        where c.conrelid=to_regclass(expected.child_relation)
          and c.conname=expected.constraint_name and c.contype='f'
          and c.confrelid=to_regclass(expected.parent_relation)
          and c.conkey=array[child.attnum] and c.confkey=array[parent.attnum]
          and not child.attisdropped and not parent.attisdropped
          and child.atttypid=parent.atttypid and child.atttypmod=parent.atttypmod
          and c.convalidated and not c.condeferrable and not c.condeferred
          and c.confmatchtype='s' and c.confupdtype='a' and c.confdeltype='a'
          and exists (select 1 from pg_constraint parent_key
            where parent_key.conrelid=c.confrelid and parent_key.contype in ('p','u')
              and parent_key.convalidated and not parent_key.condeferrable
              and parent_key.conkey=array[parent.attnum])))
    """


# Issue4867: exact installed4427 snapshot, composed only with the three
# overlapping USING changes from merged4674 when its ledger version is present.
# Retain the historical live-proof file unchanged. This fixed verifier-owned SQL
# is a catalog-only assertion, never live consumer acceptance or apply authority.
RLS_PUBLIC_ADMIN_INSTALL_CONTRACT = r"""
WITH original_expected_policies AS (
 select * from jsonb_to_recordset('[{"cmd":"ALL","qual":"has_role(auth.uid(), ''admin''::app_role)","roles":["authenticated"],"tablename":"erp_items_current","permissive":"PERMISSIVE","policyname":"Admin manage erp_items_current","schemaname":"archive","with_check":null,"oid":18366},{"cmd":"ALL","qual":"has_role(auth.uid(), ''admin''::app_role)","roles":["authenticated"],"tablename":"erp_items_raw","permissive":"PERMISSIVE","policyname":"Admin manage erp_items_raw","schemaname":"archive","with_check":null,"oid":18342},{"cmd":"SELECT","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"legacy_erp_item_identity","permissive":"PERMISSIVE","policyname":"legacy_erp_item_identity_admin_read","schemaname":"plm","with_check":null,"oid":12880564},{"cmd":"DELETE","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"admin_config","permissive":"PERMISSIVE","policyname":"Admin delete admin_config","schemaname":"public","with_check":null,"oid":18014},{"cmd":"SELECT","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"admin_config","permissive":"PERMISSIVE","policyname":"Admin read all admin_config","schemaname":"public","with_check":null,"oid":3112162},{"cmd":"UPDATE","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"admin_config","permissive":"PERMISSIVE","policyname":"Admin update admin_config","schemaname":"public","with_check":null,"oid":18013},{"cmd":"INSERT","qual":null,"roles":["authenticated"],"tablename":"admin_config","permissive":"PERMISSIVE","policyname":"Admin write admin_config","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":18012},{"cmd":"SELECT","qual":"(key !~* ''(pass|secret|token|key|cred|pwd)''::text)","roles":["authenticated"],"tablename":"admin_config","permissive":"PERMISSIVE","policyname":"Authenticated read non-secret admin_config","schemaname":"public","with_check":null,"oid":3112161},{"cmd":"SELECT","qual":"(key = ''SCAN_REQUEST''::text)","roles":["anon"],"tablename":"admin_config","permissive":"PERMISSIVE","policyname":"anon can read SCAN_REQUEST for Realtime watcher","schemaname":"public","with_check":null,"oid":18486},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"agent_pairings","permissive":"PERMISSIVE","policyname":"Admin manage agent_pairings","schemaname":"public","with_check":null,"oid":18181},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"agent_registrations","permissive":"PERMISSIVE","policyname":"Admin manage agent_registrations","schemaname":"public","with_check":null,"oid":18005},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"agent_registrations","permissive":"PERMISSIVE","policyname":"authenticated users can read agent_registrations","schemaname":"public","with_check":null,"oid":18524},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"ai_tag_bakeoff_results","permissive":"PERMISSIVE","policyname":"Admin manage ai tag bakeoff results","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":314605},{"cmd":"SELECT","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"ai_tag_bakeoff_results","permissive":"PERMISSIVE","policyname":"Admin read ai tag bakeoff results","schemaname":"public","with_check":null,"oid":314604},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"ai_tag_bakeoff_reviews","permissive":"PERMISSIVE","policyname":"Admin manage ai tag bakeoff reviews","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":314607},{"cmd":"SELECT","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"ai_tag_bakeoff_reviews","permissive":"PERMISSIVE","policyname":"Admin read ai tag bakeoff reviews","schemaname":"public","with_check":null,"oid":314606},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"ai_tag_bakeoff_runs","permissive":"PERMISSIVE","policyname":"Admin manage ai tag bakeoff runs","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":314603},{"cmd":"SELECT","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"ai_tag_bakeoff_runs","permissive":"PERMISSIVE","policyname":"Admin read ai tag bakeoff runs","schemaname":"public","with_check":null,"oid":314602},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"app_access","permissive":"PERMISSIVE","policyname":"Admins manage app_access","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":18626},{"cmd":"SELECT","qual":"(user_id = auth.uid())","roles":["authenticated"],"tablename":"app_access","permissive":"PERMISSIVE","policyname":"Users read own app_access","schemaname":"public","with_check":null,"oid":18625},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"asset_characters","permissive":"PERMISSIVE","policyname":"Admin write asset_characters","schemaname":"public","with_check":null,"oid":18001},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"asset_characters","permissive":"PERMISSIVE","policyname":"Authenticated read asset_characters","schemaname":"public","with_check":null,"oid":18000},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"asset_tags","permissive":"PERMISSIVE","policyname":"Admin manage asset_tags","schemaname":"public","with_check":null,"oid":18425},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"asset_tags","permissive":"PERMISSIVE","policyname":"Authenticated read asset_tags","schemaname":"public","with_check":null,"oid":18424},{"cmd":"INSERT","qual":null,"roles":["authenticated"],"tablename":"assets","permissive":"PERMISSIVE","policyname":"Admins can insert assets","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":17986},{"cmd":"UPDATE","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"assets","permissive":"PERMISSIVE","policyname":"Admins can update assets","schemaname":"public","with_check":null,"oid":17987},{"cmd":"SELECT","qual":"(is_deleted = false)","roles":["authenticated"],"tablename":"assets","permissive":"PERMISSIVE","policyname":"Authenticated users can read visible assets","schemaname":"public","with_check":null,"oid":17985},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"characters","permissive":"PERMISSIVE","policyname":"Admin write characters","schemaname":"public","with_check":null,"oid":17993},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"characters","permissive":"PERMISSIVE","policyname":"Authenticated read characters","schemaname":"public","with_check":null,"oid":17992},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"erp_enrichment_log","permissive":"PERMISSIVE","policyname":"Admin manage erp_enrichment_log","schemaname":"public","with_check":null,"oid":18397},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"erp_sync_runs","permissive":"PERMISSIVE","policyname":"Admin manage erp_sync_runs","schemaname":"public","with_check":null,"oid":18325},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"hygiene_findings","permissive":"PERMISSIVE","policyname":"Admin manage hygiene_findings","schemaname":"public","with_check":null,"oid":18460},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"invitations","permissive":"PERMISSIVE","policyname":"Admin manage invitations","schemaname":"public","with_check":null,"oid":18010},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"licensors","permissive":"PERMISSIVE","policyname":"Admin write licensors","schemaname":"public","with_check":null,"oid":17989},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"licensors","permissive":"PERMISSIVE","policyname":"Authenticated read licensors","schemaname":"public","with_check":null,"oid":17988},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"pdf_text_samples","permissive":"PERMISSIVE","policyname":"admin full access pdf_text_samples","schemaname":"public","with_check":null,"oid":18545},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"processing_queue","permissive":"PERMISSIVE","policyname":"Admin manage processing_queue","schemaname":"public","with_check":null,"oid":18003},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"prod_order_headers_current","permissive":"PERMISSIVE","policyname":"Admins manage prod_order_headers_current","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":18917},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"prod_order_headers_current","permissive":"PERMISSIVE","policyname":"Authenticated users can read prod_order_headers_current","schemaname":"public","with_check":null,"oid":18916},{"cmd":"ALL","qual":"true","roles":["service_role"],"tablename":"prod_order_headers_current","permissive":"PERMISSIVE","policyname":"Service role manages prod_order_headers_current","schemaname":"public","with_check":"true","oid":18918},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"prod_order_headers_raw","permissive":"PERMISSIVE","policyname":"Admins manage prod_order_headers_raw","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":18892},{"cmd":"ALL","qual":"true","roles":["service_role"],"tablename":"prod_order_headers_raw","permissive":"PERMISSIVE","policyname":"Service role manages prod_order_headers_raw","schemaname":"public","with_check":"true","oid":18893},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"prod_order_sync_runs","permissive":"PERMISSIVE","policyname":"Admins manage prod_order_sync_runs","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":18874},{"cmd":"ALL","qual":"true","roles":["service_role"],"tablename":"prod_order_sync_runs","permissive":"PERMISSIVE","policyname":"Service role manages prod_order_sync_runs","schemaname":"public","with_check":"true","oid":18875},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"product_categories","permissive":"PERMISSIVE","policyname":"Admin write product_categories","schemaname":"public","with_check":null,"oid":17995},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"product_categories","permissive":"PERMISSIVE","policyname":"Authenticated read product_categories","schemaname":"public","with_check":null,"oid":17994},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"product_category_predictions","permissive":"PERMISSIVE","policyname":"Admin manage product_category_predictions","schemaname":"public","with_check":null,"oid":18385},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"product_subtypes","permissive":"PERMISSIVE","policyname":"Admin write product_subtypes","schemaname":"public","with_check":null,"oid":17999},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"product_subtypes","permissive":"PERMISSIVE","policyname":"Authenticated read product_subtypes","schemaname":"public","with_check":null,"oid":17998},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"product_types","permissive":"PERMISSIVE","policyname":"Admin write product_types","schemaname":"public","with_check":null,"oid":17997},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"product_types","permissive":"PERMISSIVE","policyname":"Authenticated read product_types","schemaname":"public","with_check":null,"oid":17996},{"cmd":"SELECT","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"profiles","permissive":"PERMISSIVE","policyname":"Admins read all profiles","schemaname":"public","with_check":null,"oid":18008},{"cmd":"SELECT","qual":"(user_id = auth.uid())","roles":["authenticated"],"tablename":"profiles","permissive":"PERMISSIVE","policyname":"Users read own profile","schemaname":"public","with_check":null,"oid":18006},{"cmd":"UPDATE","qual":"(user_id = auth.uid())","roles":["authenticated"],"tablename":"profiles","permissive":"PERMISSIVE","policyname":"Users update own profile","schemaname":"public","with_check":null,"oid":18007},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"properties","permissive":"PERMISSIVE","policyname":"Admin write properties","schemaname":"public","with_check":null,"oid":17991},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"properties","permissive":"PERMISSIVE","policyname":"Authenticated read properties","schemaname":"public","with_check":null,"oid":17990},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"render_queue","permissive":"PERMISSIVE","policyname":"Admin manage render_queue","schemaname":"public","with_check":null,"oid":18004},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"style_group_tags","permissive":"PERMISSIVE","policyname":"Admin manage style_group_tags","schemaname":"public","with_check":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","oid":9154718},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"style_group_tags","permissive":"PERMISSIVE","policyname":"Authenticated read style_group_tags","schemaname":"public","with_check":null,"oid":9154717},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"style_groups","permissive":"PERMISSIVE","policyname":"Admins can manage style_groups","schemaname":"public","with_check":null,"oid":18134},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"style_groups","permissive":"PERMISSIVE","policyname":"Authenticated users can read style_groups","schemaname":"public","with_check":null,"oid":4516031},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"style_guide_crawl_runs","permissive":"PERMISSIVE","policyname":"admin full access style_guide_crawl_runs","schemaname":"public","with_check":null,"oid":18520},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"style_guide_crawl_runs","permissive":"PERMISSIVE","policyname":"authenticated read style_guide_crawl_runs","schemaname":"public","with_check":null,"oid":18523},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"style_guide_files","permissive":"PERMISSIVE","policyname":"admin full access style_guide_files","schemaname":"public","with_check":null,"oid":18521},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"style_guide_files","permissive":"PERMISSIVE","policyname":"authenticated read style_guide_files","schemaname":"public","with_check":null,"oid":18522},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"style_guide_render_queue","permissive":"PERMISSIVE","policyname":"Admin manage style_guide_render_queue","schemaname":"public","with_check":null,"oid":18647},{"cmd":"DELETE","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"style_tracker_rows","permissive":"PERMISSIVE","policyname":"Admins delete style tracker rows","schemaname":"public","with_check":null,"oid":136194},{"cmd":"INSERT","qual":null,"roles":["authenticated"],"tablename":"style_tracker_rows","permissive":"PERMISSIVE","policyname":"Authenticated users insert style tracker rows","schemaname":"public","with_check":"true","oid":3856430},{"cmd":"SELECT","qual":"true","roles":["authenticated"],"tablename":"style_tracker_rows","permissive":"PERMISSIVE","policyname":"Authenticated users read style tracker rows","schemaname":"public","with_check":null,"oid":136191},{"cmd":"UPDATE","qual":"true","roles":["authenticated"],"tablename":"style_tracker_rows","permissive":"PERMISSIVE","policyname":"Authenticated users update style tracker rows","schemaname":"public","with_check":"true","oid":3856431},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["public"],"tablename":"tiff_optimization_queue","permissive":"PERMISSIVE","policyname":"Admin manage tiff_optimization_queue","schemaname":"public","with_check":null,"oid":18204},{"cmd":"ALL","qual":"( SELECT has_role(auth.uid(), ''admin''::app_role) AS has_role)","roles":["authenticated"],"tablename":"user_roles","permissive":"PERMISSIVE","policyname":"Admins manage user_roles","schemaname":"public","with_check":null,"oid":18009}]'::jsonb) as e(
 schemaname text,tablename text,policyname text,permissive text,roles jsonb,
 cmd text,qual text,with_check text,oid bigint)
), expected_policies AS (
 select e.schemaname,e.tablename,e.policyname,e.permissive,e.roles,e.cmd,
 case when exists(select 1 from supabase_migrations.schema_migrations where version='20261023122936')
 and (e.schemaname,e.tablename,e.policyname) in (
 ('public','app_access','Users read own app_access'),
 ('public','profiles','Users read own profile'),
 ('public','profiles','Users update own profile'))
 then '(user_id = ( SELECT auth.uid() AS uid))' else e.qual end as qual,
 e.with_check,e.oid from original_expected_policies e
), expected_tables AS (
 select * from jsonb_to_recordset('[{"schema_name":"archive","table_name":"erp_items_current","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"archive","table_name":"erp_items_raw","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"plm","table_name":"legacy_erp_item_identity","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,service_role=arwd/postgres,authenticated=r/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"admin_config","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=rxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"agent_pairings","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"agent_registrations","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"ai_tag_bakeoff_results","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"ai_tag_bakeoff_reviews","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"ai_tag_bakeoff_runs","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"app_access","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"asset_characters","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"asset_tags","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"assets","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"characters","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"erp_enrichment_log","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"erp_sync_runs","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"hygiene_findings","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"invitations","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"licensors","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"pdf_text_samples","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"processing_queue","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"prod_order_headers_current","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"prod_order_headers_raw","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"prod_order_sync_runs","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"product_categories","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"product_category_predictions","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"product_subtypes","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"product_types","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"profiles","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"properties","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"render_queue","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"style_group_tags","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"style_groups","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"style_guide_crawl_runs","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"style_guide_files","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"style_guide_render_queue","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"style_tracker_rows","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"tiff_optimization_queue","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]},{"schema_name":"public","table_name":"user_roles","owner":"postgres","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}","rls":true,"force_rls":false,"column_acl":[]}]'::jsonb) as e(
 schema_name text,table_name text,owner text,acl text,rls boolean,
 force_rls boolean,column_acl jsonb)
), expected_helpers AS (
 select * from jsonb_to_recordset('[{"oid":16542,"signature":"auth.uid()","definition_md5":"ea3b41bf29e2ad573067939329aa088e","provolatile":"s","prosecdef":false,"proconfig":null,"owner":"supabase_auth_admin","acl":"{=X/supabase_auth_admin,supabase_auth_admin=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}"},{"oid":17973,"signature":"public.has_role(uuid,public.app_role)","definition_md5":"187a79a40c4f51499677e49b6aa4e456","provolatile":"s","prosecdef":true,"proconfig":["search_path=public"],"owner":"postgres","acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}"}]'::jsonb) as e(
 oid bigint,signature text,definition_md5 text,provolatile text,prosecdef boolean,
 proconfig text[],owner text,acl text)
), live_policies AS (
 select p.*,c.oid::bigint as oid
 from pg_policies p join pg_namespace n on n.nspname=p.schemaname
 join pg_class t on t.relnamespace=n.oid and t.relname=p.tablename
 join pg_policy c on c.polrelid=t.oid and c.polname=p.policyname
 join expected_tables e on e.schema_name=p.schemaname and e.table_name=p.tablename
), policy_proof AS (
 select (select count(*) from live_policies)=72 and
 (select count(*) from expected_policies)=72 and not exists(
 select 1 from expected_policies e full join live_policies a
 using(schemaname,tablename,policyname)
 where a.oid is distinct from e.oid or a.permissive is distinct from e.permissive
 or to_jsonb(a.roles) is distinct from e.roles or a.cmd is distinct from e.cmd
 or regexp_replace(a.qual,'[[:space:]]+',' ','g') is distinct from regexp_replace(e.qual,'[[:space:]]+',' ','g')
 or regexp_replace(a.with_check,'[[:space:]]+',' ','g') is distinct from regexp_replace(e.with_check,'[[:space:]]+',' ','g')
 ) as passed
), table_proof AS (
 select (select count(*) from expected_tables)=39 and not exists(
 select 1 from expected_tables e left join pg_namespace n on n.nspname=e.schema_name
 left join pg_class c on c.relnamespace=n.oid and c.relname=e.table_name
 where c.oid is null or pg_get_userbyid(c.relowner) is distinct from e.owner
 or c.relacl::text is distinct from e.acl or c.relrowsecurity is distinct from e.rls
 or c.relforcerowsecurity is distinct from e.force_rls
 or coalesce((select jsonb_agg(jsonb_build_object('column',a.attname,'acl',a.attacl::text)
 order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0
 and not a.attisdropped and a.attacl is not null),'[]'::jsonb) is distinct from e.column_acl
 ) as passed
), helper_proof AS (
 select (select count(*) from expected_helpers)=2 and not exists(
 select 1 from expected_helpers e left join pg_proc p on p.oid=e.oid
 where p.oid is null or p.oid is distinct from to_regprocedure(e.signature)
 or md5(pg_get_functiondef(p.oid)) is distinct from e.definition_md5
 or p.provolatile::text is distinct from e.provolatile or p.prosecdef is distinct from e.prosecdef
 or p.proconfig is distinct from e.proconfig or pg_get_userbyid(p.proowner) is distinct from e.owner
 or p.proacl::text is distinct from e.acl
 ) as passed
), archive_proof AS (
 select count(*)=2 and bool_and(
 not has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
 and not has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
 and not exists(select 1 from pg_roles r where not r.rolsuper and not r.rolbypassrls
 and (r.oid<>c.relowner or c.relforcerowsecurity)
 and pg_has_role(r.oid,'authenticated','MEMBER')
 and has_schema_privilege(r.oid,n.oid,'USAGE')
 and has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE'))
 ) as passed
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='archive' and c.relname in('erp_items_current','erp_items_raw')
)
SELECT coalesce(
 exists(select 1 from supabase_migrations.schema_migrations where version='20261021190604')
 and (select passed from policy_proof) and (select passed from table_proof)
 and (select passed from helper_proof) and (select passed from archive_proof),false) AS passed
"""

# Production character-load74028: prove this actor's concrete active rows and
# one-to-one source identity, not the size of the global curated character set.
CHARACTER_LOAD_20261105074028_ACTIVE_ROWS = r"""
with actor_characters as (
 select id,status,metadata from core.character
 where metadata->>'loaded_by'='shared-db migration 20261105074028'
   and metadata->>'issue'='popdam3#680'
), actor_refs as (
 select entity_id,source_system,source_table,source_id
 from core.taxonomy_source_ref
 where entity_schema='core' and entity_table='character'
   and raw->>'loaded_by'='shared-db migration 20261105074028'
   and raw->>'issue'='popdam3#680'
)
select (select count(*) from actor_characters)=98
 and (select count(*) from actor_characters where status='active')=98
 and (select count(*) from actor_refs)=98
 and (select count(distinct entity_id) from actor_refs)=98
 and (select count(*) from actor_refs where source_system='pop_style_guides' and source_table='public.style_guide_files')=94
 and (select count(*) from actor_refs where source_system='pop_style_guides' and source_table='public.style_guide_pdf_text')=1
 and (select count(*) from actor_refs where source_system='coke' and source_table='plm.coke_tag')=3
 and not exists (
   select 1 from actor_refs r left join actor_characters c on c.id=r.entity_id
   where c.id is null or c.status<>'active'
     or c.metadata->>'source_system' is distinct from r.source_system
     or c.metadata->>'source_table' is distinct from r.source_table
     or c.metadata->>'source_id' is distinct from r.source_id
 )
"""

CATALOG_CONTRACTS = {
    "oracle_designflow_live_licensing_read_v1": r"""
(select array_agg(attname::text order by attname::text collate "C") from pg_catalog.pg_attribute
     where attrelid = to_regclass('dflow_prod."licensingStatus"') and attnum > 0 and not attisdropped
       and has_column_privilege('oracle_directory_reader', attrelid, attnum, 'SELECT')) =
    array['date', 'from', 'id', 'itemheader_id_fk', 'package', 'status']
and not has_table_privilege('oracle_directory_reader', 'dflow_prod."licensingStatus"', 'INSERT,UPDATE,DELETE,TRUNCATE')
and (select array_agg(attname::text order by attname::text collate "C") from pg_catalog.pg_attribute
     where attrelid = to_regclass('dflow_prod."licensingMilestone"') and attnum > 0 and not attisdropped
       and has_column_privilege('oracle_directory_reader', attrelid, attnum, 'SELECT')) =
    array['id', 'itemheader_id_fk', 'milestone_date', 'stage']
and not has_table_privilege('oracle_directory_reader', 'dflow_prod."licensingMilestone"', 'INSERT,UPDATE,DELETE,TRUNCATE')
and (select array_agg(attname::text order by attname::text collate "C") from pg_catalog.pg_attribute
     where attrelid = to_regclass('dflow_prod."licensingFeedbackReply"') and attnum > 0 and not attisdropped
       and has_column_privilege('oracle_directory_reader', attrelid, attnum, 'SELECT')) =
    array['id', 'licensing_status_id_fk']
and not has_table_privilege('oracle_directory_reader', 'dflow_prod."licensingFeedbackReply"', 'INSERT,UPDATE,DELETE,TRUNCATE')
and (select array_agg(attname::text order by attname::text collate "C") from pg_catalog.pg_attribute
     where attrelid = to_regclass('dflow_prod."itemHeader"') and attnum > 0 and not attisdropped
       and has_column_privilege('oracle_directory_reader', attrelid, attnum, 'SELECT')) =
    array['created_time_date', 'item_descr_name', 'item_id_pk', 'item_num_id', 'lic_licensorcode', 'ref_num']
and not has_table_privilege('oracle_directory_reader', 'dflow_prod."itemHeader"', 'INSERT,UPDATE,DELETE,TRUNCATE')
and (select count(*) from pg_catalog.pg_policies
     where schemaname = 'dflow_prod' and tablename in ('licensingStatus', 'licensingMilestone', 'licensingFeedbackReply', 'itemHeader')
       and policyname = 'oracle_directory_reader_read' and cmd = 'SELECT' and qual = 'true') = 4
""",
    "monitor_provider_reporting_signins_v1": r"""
(select count(*) from pg_catalog.pg_roles
 where rolname in ('monitor_ai_routing_runtime', 'ai_devops_provider_reporter')
   and rolcanlogin and rolconnlimit = 5
   and not (rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)) = 2
and not exists (
 select from pg_catalog.pg_auth_members membership
 join pg_catalog.pg_roles role on role.oid = membership.member
 where role.rolname in ('monitor_ai_routing_runtime', 'ai_devops_provider_reporter')
)
and to_regprocedure('core.report_monitor_ai_provider_observation(text,text,text,text)') is not null
and to_regprocedure('core.report_ai_devops_provider_observation(text,text,text,text)') is not null
and has_function_privilege('monitor_ai_routing_runtime', 'core.report_monitor_ai_provider_observation(text,text,text,text)', 'EXECUTE')
and not has_function_privilege('monitor_ai_routing_runtime', 'core.report_ai_devops_provider_observation(text,text,text,text)', 'EXECUTE')
and has_function_privilege('ai_devops_provider_reporter', 'core.report_ai_devops_provider_observation(text,text,text,text)', 'EXECUTE')
and not has_function_privilege('ai_devops_provider_reporter', 'core.report_monitor_ai_provider_observation(text,text,text,text)', 'EXECUTE')
and (select array_agg(attname::text order by attname) from pg_catalog.pg_attribute
     where attrelid = to_regclass('core.ai_provider_registry') and attnum > 0 and not attisdropped
       and has_column_privilege('monitor_ai_routing_runtime', attrelid, attnum, 'SELECT')) =
    array['model_id', 'provider_slug', 'request_tips', 'status', 'task_scope']
and not has_any_column_privilege('ai_devops_provider_reporter', 'core.ai_provider_registry', 'SELECT')
and not has_table_privilege('monitor_ai_routing_runtime', 'core.ai_provider_observation', 'INSERT')
and not has_table_privilege('ai_devops_provider_reporter', 'core.ai_provider_observation', 'INSERT')
""",
    # Issue #7294: sandbox rehearsal roles have no usable role memberships.
    "dflow_sandbox_provider_registry_roles_v1": r"""
(select count(*) from pg_catalog.pg_roles
 where rolname in ('ai_readonly_reader', 'designflow_prod_backend_runtime')
   and not (rolcanlogin or rolinherit or rolsuper or rolcreatedb
            or rolcreaterole or rolreplication or rolbypassrls)) = 2
and not exists (
 select 1 from pg_catalog.pg_auth_members membership
 join pg_catalog.pg_roles role
   on role.oid in (membership.member, membership.roleid)
 where role.rolname in ('ai_readonly_reader', 'designflow_prod_backend_runtime')
   and not (
     membership.roleid = role.oid
     and membership.member = 'postgres'::regrole::oid
     and membership.admin_option
     and not membership.inherit_option
     and not membership.set_option
   )
)
""",
    # Issue #6781: curated alias Pooh -> Winnie The Pooh (Disney); exactly one row.
    "curated_alias_pooh_v2": r"""
(select count(*) from core.character_alias a
  where a.character_id='c80171c3-cd42-4d61-9a98-177e83ce0917'::uuid
    and a.alias='Pooh' and a.source_system='popdam3#1037'
    and a.normalized_alias='pooh'
    and a.evidence_notes='Common short name used in PopDAM search (shared-db #6781)')=1
and (select count(*) from core.character_alias a
  where a.normalized_alias='pooh')=1
""",
    # Issue #6735: admin role editor create; exact column INSERT, no DELETE.
    "dflow_prod_role_create_insert_v1": r"""
to_regclass('dflow_prod."Roles"') is not null
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','Name','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','kind','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','parent_id','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','is_active','INSERT')
and not has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','app_role_id','INSERT')
and not has_table_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','DELETE')
""",
    "dflow_prod_role_create_insert_id_v1": r"""
to_regclass('dflow_prod."Roles"') is not null
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','Id','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','Name','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','kind','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','parent_id','INSERT')
and has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','is_active','INSERT')
and not has_column_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','app_role_id','INSERT')
and not has_table_privilege('designflow_prod_backend_grants','dflow_prod."Roles"','DELETE')
""",
 "character_load_20261105074028_active_rows_v1": CHARACTER_LOAD_20261105074028_ACTIVE_ROWS,
    "rls_public_admin_install_v1": RLS_PUBLIC_ADMIN_INSTALL_CONTRACT,
    # Issue2336: selected current/history lifecycle and private physical engine.
    "licensing_support_forward_v2": r"""
select exists (
with pairs(pair_table,edge_table,left_col,right_col,auth_read,service_read,check_name,check_def) as (values
('core.property_character_associations','core.property_character_source_edge','property_id','character_id',true,true,'property_character_associations_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('core.property_style_guide','core.property_style_guide_source_edge','property_id','style_guide_id',true,true,'property_style_guide_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('core.property_franchise','core.property_franchise_source_edge','property_id','franchise_id',true,true,'property_franchise_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('core.style_guide_character','core.style_guide_character_source_edge','style_guide_id','character_id',true,true,'style_guide_character_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('dam.asset_property','dam.asset_property_source_edge','asset_id','property_id',false,true,'asset_property_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('dam.asset_character','dam.asset_character_source_edge','asset_id','character_id',true,false,'asset_character_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('dam.asset_style_guide','dam.asset_style_guide_source_edge','asset_id','style_guide_id',false,true,'asset_style_guide_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))'),
('dam.asset_franchise','dam.asset_franchise_source_edge','asset_id','franchise_id',false,true,'asset_franchise_lifecycle_chk','CHECK (((is_current AND (retired_at IS NULL) AND (retired_reason IS NULL)) OR ((NOT is_current) AND (retired_at IS NOT NULL) AND (NULLIF(btrim(retired_reason), ''''::text) IS NOT NULL))))')), routines(signature,volatility,definer,service_execute) as (values
('plm.licensing_consolidation_capture_snapshot(text,uuid)','s',true,true),
('plm.licensing_consolidation_operation_state(jsonb)','s',true,false),
('plm.licensing_operation_identity_predicate(jsonb)','i',false,false),
('plm.apply_licensing_support_operation(uuid,text,jsonb)','v',true,false),
('plm.plan_licensing_consolidation(text,uuid,text)','v',true,true),
('plm.apply_licensing_consolidation(uuid,text)','v',true,true),
('plm.plan_licensing_consolidation_rollback(uuid,text)','v',true,true),
('plm.licensing_consolidation_plan_immutable()','v',true,false),
('core.lock_canonical_relationship_pair()','v',false,false)), identity_targets(target,keys) as(values
('core.taxonomy_source_ref',array['source_id','source_system','source_table']::text[]),
('core.property',array['id']::text[]),
('core.property_character_associations',array['character_id','property_id']::text[]),
('core.property_style_guide',array['property_id','style_guide_id']::text[]),
('core.property_franchise',array['franchise_id','property_id']::text[]),
('core.style_guide_character',array['character_id','style_guide_id']::text[]),
('dam.asset_property',array['asset_id','property_id']::text[]),
('dam.asset_character',array['asset_id','character_id']::text[]),
('dam.asset_style_guide',array['asset_id','style_guide_id']::text[]),
('dam.asset_franchise',array['asset_id','franchise_id']::text[]),
('core.property_character_source_edge',array['id']::text[]),
('core.property_style_guide_source_edge',array['id']::text[]),
('core.property_franchise_source_edge',array['id']::text[]),
('core.style_guide_character_source_edge',array['id']::text[]),
('dam.asset_property_source_edge',array['id']::text[]),
('dam.asset_character_source_edge',array['id']::text[]),
('dam.asset_style_guide_source_edge',array['id']::text[]),
('dam.asset_franchise_source_edge',array['id']::text[]))
select 1 where
to_regclass('core.property_character_associations') is not null and to_regclass('core.property_character_source_edge') is not null and to_regclass('core.property_character_associations_current') is not null and
to_regclass('core.property_style_guide') is not null and to_regclass('core.property_style_guide_source_edge') is not null and to_regclass('core.property_style_guide_current') is not null and
to_regclass('core.property_franchise') is not null and to_regclass('core.property_franchise_source_edge') is not null and to_regclass('core.property_franchise_current') is not null and
to_regclass('core.style_guide_character') is not null and to_regclass('core.style_guide_character_source_edge') is not null and to_regclass('core.style_guide_character_current') is not null and
to_regclass('dam.asset_property') is not null and to_regclass('dam.asset_property_source_edge') is not null and to_regclass('dam.asset_property_current') is not null and
to_regclass('dam.asset_character') is not null and to_regclass('dam.asset_character_source_edge') is not null and to_regclass('dam.asset_character_current') is not null and
to_regclass('dam.asset_style_guide') is not null and to_regclass('dam.asset_style_guide_source_edge') is not null and to_regclass('dam.asset_style_guide_current') is not null and
to_regclass('dam.asset_franchise') is not null and to_regclass('dam.asset_franchise_source_edge') is not null and to_regclass('dam.asset_franchise_current') is not null and
to_regprocedure('plm.licensing_consolidation_capture_snapshot(text,uuid)') is not null and
to_regprocedure('plm.licensing_consolidation_operation_state(jsonb)') is not null and
to_regprocedure('plm.licensing_operation_identity_predicate(jsonb)') is not null and
to_regprocedure('plm.apply_licensing_support_operation(uuid,text,jsonb)') is not null and
to_regprocedure('plm.plan_licensing_consolidation(text,uuid,text)') is not null and
to_regprocedure('plm.apply_licensing_consolidation(uuid,text)') is not null and
to_regprocedure('plm.plan_licensing_consolidation_rollback(uuid,text)') is not null and
to_regprocedure('plm.licensing_consolidation_plan_immutable()') is not null and
to_regprocedure('core.lock_canonical_relationship_pair()') is not null
and to_regclass('plm.licensing_consolidation_plan') is not null
and to_regprocedure('core.require_direct_support_for_canonical_edge()') is not null
and to_regprocedure('core.assert_canonical_edge_still_supported()') is not null
and to_regprocedure('api.db_data_admin_licensor_property_tree(text,boolean,text,integer)') is not null
and not exists(select 1 from pairs x where
 not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(x.pair_table) and a.attname='is_current' and a.atttypid='boolean'::regtype and a.attnotnull and not a.attisdropped and (select pg_get_expr(d.adbin,d.adrelid) from pg_attrdef d where d.adrelid=a.attrelid and d.adnum=a.attnum)='true')
 or not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(x.pair_table) and a.attname='retired_at' and a.atttypid='timestamptz'::regtype and not a.attnotnull and not a.attisdropped)
 or not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(x.pair_table) and a.attname='retired_reason' and a.atttypid='text'::regtype and not a.attnotnull and not a.attisdropped)
 or not exists(select 1 from pg_constraint k where k.conrelid=to_regclass(x.pair_table) and k.conname=x.check_name and k.contype='c' and k.convalidated and pg_get_constraintdef(k.oid)=x.check_def)
 or not exists(select 1 from pg_class c where c.oid=to_regclass(x.pair_table||'_current') and c.relkind='v' and c.reloptions @> array['security_invoker=true'] and pg_get_viewdef(c.oid)=format(E' SELECT %s\n   FROM %s\n  WHERE is_current' || chr(59),
   (select string_agg(quote_ident(a.attname),E',\n    ' order by a.attnum) from pg_attribute a where a.attrelid=to_regclass(x.pair_table) and a.attnum>0 and not a.attisdropped),x.pair_table)
   and not exists((select a.attname,a.atttypid,a.atttypmod,a.attcollation from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped except select a.attname,a.atttypid,a.atttypmod,a.attcollation from pg_attribute a where a.attrelid=to_regclass(x.pair_table) and a.attnum>0 and not a.attisdropped)
    union all (select a.attname,a.atttypid,a.atttypmod,a.attcollation from pg_attribute a where a.attrelid=to_regclass(x.pair_table) and a.attnum>0 and not a.attisdropped except select a.attname,a.atttypid,a.atttypmod,a.attcollation from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped)))
 or has_table_privilege('authenticated',to_regclass(x.pair_table||'_current'),'SELECT') is distinct from x.auth_read
 or has_table_privilege('service_role',to_regclass(x.pair_table||'_current'),'SELECT') is distinct from x.service_read
 or has_table_privilege('authenticated',to_regclass(x.pair_table),'SELECT') is distinct from x.auth_read
 or has_table_privilege('service_role',to_regclass(x.pair_table),'SELECT') is distinct from x.service_read
 or has_table_privilege('anon',to_regclass(x.pair_table||'_current'),'SELECT')
 or exists(select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl where c.oid=to_regclass(x.pair_table||'_current') and acl.grantee=0)
 or exists(select 1 from (values('anon'),('authenticated'),('service_role')) roles(name) where has_table_privilege(roles.name,to_regclass(x.pair_table||'_current'),'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
)
and not exists(select 1 from pairs x cross join lateral(values(x.pair_table),(x.edge_table)) targets(name) where not exists(
 select 1 from pg_trigger t where t.tgrelid=to_regclass(targets.name) and t.tgname='lock_relationship_pair' and t.tgfoid=to_regprocedure('core.lock_canonical_relationship_pair()') and t.tgtype=31 and t.tgenabled='O' and t.tgnargs=3 and t.tgargs=decode(encode(convert_to(x.pair_table,'UTF8'),'hex')||'00'||encode(convert_to(x.left_col,'UTF8'),'hex')||'00'||encode(convert_to(x.right_col,'UTF8'),'hex')||'00','hex')))
and not exists(select 1 from pairs x where not exists(select 1 from pg_trigger t where t.tgrelid=to_regclass(x.pair_table) and t.tgname='require_direct_support' and t.tgnargs=3 and not t.tgisinternal and t.tgargs=decode(encode(convert_to(x.edge_table,'UTF8'),'hex')||'00'||encode(convert_to(x.left_col,'UTF8'),'hex')||'00'||encode(convert_to(x.right_col,'UTF8'),'hex')||'00','hex') and  t.tgfoid=to_regprocedure('core.require_direct_support_for_canonical_edge()') and t.tgtype=23 and t.tgenabled='O') or not exists(select 1 from pg_trigger t where t.tgrelid=to_regclass(x.edge_table) and t.tgname='assert_canonical_edge_still_supported' and t.tgnargs=3 and not t.tgisinternal and t.tgargs=decode(encode(convert_to(x.pair_table,'UTF8'),'hex')||'00'||encode(convert_to(x.left_col,'UTF8'),'hex')||'00'||encode(convert_to(x.right_col,'UTF8'),'hex')||'00','hex') and  t.tgfoid=to_regprocedure('core.assert_canonical_edge_still_supported()') and t.tgtype=25 and t.tgdeferrable and t.tginitdeferred and t.tgenabled='O'))
and (select prosrc like ('%if not new.is_current then return new'||chr(59)||' end if'||chr(59)||'%') and prosecdef and proconfig @> array['search_path=pg_catalog, pg_temp'] from pg_proc where oid=to_regprocedure('core.require_direct_support_for_canonical_edge()'))
and (select prosrc like '%and b.is_current%' and prosecdef and proconfig @> array['search_path=pg_catalog, pg_temp'] from pg_proc where oid=to_regprocedure('core.assert_canonical_edge_still_supported()'))
and not exists(select 1 from routines r where not exists(select 1 from pg_proc p where p.oid=to_regprocedure(r.signature) and p.provolatile::text=r.volatility and p.prosecdef=r.definer and p.proconfig @> array[case r.signature when 'core.lock_canonical_relationship_pair()' then 'search_path=pg_catalog, pg_temp' else 'search_path=pg_catalog' end] and (r.signature in ('core.lock_canonical_relationship_pair()','plm.licensing_operation_identity_predicate(jsonb)') or p.proconfig @> array['TimeZone=UTC'])) or has_function_privilege('service_role',to_regprocedure(r.signature),'EXECUTE') is distinct from r.service_execute or has_function_privilege('authenticated',to_regprocedure(r.signature),'EXECUTE') or has_function_privilege('anon',to_regprocedure(r.signature),'EXECUTE') or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where p.oid=to_regprocedure(r.signature) and acl.grantee=0))
and exists(select 1 from pg_attribute a where a.attrelid=to_regclass('plm.licensing_consolidation_plan') and a.attname='plan_schema_version' and a.atttypid='integer'::regtype and a.attnotnull and (select pg_get_expr(d.adbin,d.adrelid) from pg_attrdef d where d.adrelid=a.attrelid and d.adnum=a.attnum)='2')
and exists(select 1 from pg_attribute a where a.attrelid=to_regclass('plm.licensing_consolidation_plan') and a.attname='capture_snapshot' and a.atttypid='jsonb'::regtype and a.attnotnull and (select pg_get_expr(d.adbin,d.adrelid) from pg_attrdef d where d.adrelid=a.attrelid and d.adnum=a.attnum)='''{}''::jsonb')
and exists(select 1 from pg_attribute a where a.attrelid=to_regclass('plm.licensing_consolidation_plan') and a.attname='applied_state' and a.atttypid='jsonb'::regtype and not a.attnotnull and not a.attisdropped)
and exists(select 1 from pg_constraint where conrelid=to_regclass('plm.licensing_consolidation_plan') and conname='licensing_consolidation_plan_schema_version_chk' and convalidated and pg_get_constraintdef(oid)='CHECK ((plan_schema_version = ANY (ARRAY[1, 2])))')
and exists(select 1 from pg_constraint where conrelid=to_regclass('plm.licensing_consolidation_plan') and conname='licensing_consolidation_plan_capture_snapshot_chk' and convalidated and pg_get_constraintdef(oid)='CHECK ((jsonb_typeof(capture_snapshot) = ''object''::text))')
and exists(select 1 from pg_constraint where conrelid=to_regclass('plm.licensing_consolidation_plan') and conname='licensing_consolidation_plan_applied_state_chk' and convalidated and pg_get_constraintdef(oid)='CHECK (((applied_state IS NULL) OR (jsonb_typeof(applied_state) = ''object''::text)))')
and exists(select 1 from pg_class c where c.oid=to_regclass('plm.licensing_consolidation_plan') and c.relrowsecurity)
and not has_table_privilege('anon','plm.licensing_consolidation_plan','SELECT,INSERT,UPDATE,DELETE')
and has_table_privilege('authenticated','plm.licensing_consolidation_plan','SELECT') and has_table_privilege('service_role','plm.licensing_consolidation_plan','SELECT')
and not has_table_privilege('authenticated','plm.licensing_consolidation_plan','INSERT,UPDATE,DELETE') and not has_table_privilege('service_role','plm.licensing_consolidation_plan','INSERT,UPDATE,DELETE')
and exists(select 1 from pg_trigger t where t.tgrelid=to_regclass('plm.licensing_consolidation_plan') and t.tgname='licensing_consolidation_plan_immutable_trg' and t.tgtype=27 and t.tgnargs=0 and not t.tgisinternal and t.tgfoid=to_regprocedure('plm.licensing_consolidation_plan_immutable()') and t.tgenabled='O')
and (select prosrc like '%immutable consolidation%' or prosrc like '%consolidation immutable content changed%' from pg_proc where oid=to_regprocedure('plm.licensing_consolidation_plan_immutable()'))
and (select prosrc like '%plan_schema_version%' and prosrc like '%capture_snapshot%' from pg_proc where oid=to_regprocedure('plm.apply_licensing_consolidation(uuid,text)'))
and (select (length(prosrc)-length(replace(prosrc,'from core.property_character_associations a where a.is_current group by a.property_id','')))/length('from core.property_character_associations a where a.is_current group by a.property_id')=2 and position('from core.property_character_associations a group by a.property_id' in prosrc)=0 from pg_proc where oid=to_regprocedure('api.db_data_admin_licensor_property_tree(text,boolean,text,integer)'))
and (select pg_get_function_result(to_regprocedure('plm.licensing_operation_identity_predicate(jsonb)')))='text'
and not exists(select 1 from (values
('core.assert_canonical_edge_still_supported()','37cc92749ad0d21aa51cdf03171dfba2'),
('core.lock_canonical_relationship_pair()','b60bf1a1136df21fa5b1e17d6f08a7bd'),
('core.require_direct_support_for_canonical_edge()','63dcc74814a239088c1a81d52ceff16f'),
('plm.apply_licensing_consolidation(uuid,text)','ee038a500b9b539f2564a4ecdfac5393'),
('plm.apply_licensing_support_operation(uuid,text,jsonb)','b46df036d388f8145826aba74dc0c830'),
('plm.licensing_consolidation_capture_snapshot(text,uuid)','3c60cbc197bc3919056e765d3e9dbc12'),
('plm.licensing_consolidation_operation_state(jsonb)','9436d56877f281b437345ae2967fe073'),
('plm.licensing_operation_identity_predicate(jsonb)','ea67528b1eb6b0b34b608e6c406c2baf'),
('plm.plan_licensing_consolidation(text,uuid,text)','210117bd0c0e30a2ae41abc89893b640'),
('plm.plan_licensing_consolidation_rollback(uuid,text)','0c92970d93133067f2c45552ba756b28')
) pins(signature,body_md5) where not exists(select 1 from pg_proc p where p.oid=to_regprocedure(pins.signature) and md5(p.prosrc)=pins.body_md5))
and ((not exists(select 1 from supabase_migrations.schema_migrations where version='20261018134615')
      and exists(select 1 from pg_proc p where p.oid=to_regprocedure('plm.licensing_consolidation_plan_immutable()') and md5(p.prosrc)='3097938f8dad64d35f35931967ef3b67'))
  or (exists(select 1 from supabase_migrations.schema_migrations where version='20261018134615')
      and exists(select 1 from pg_proc p where p.oid=to_regprocedure('plm.licensing_consolidation_plan_immutable()') and md5(p.prosrc)='a5354f0ae3337cf3636473be4711351a')))
and not exists(select 1 from (values
('core.property_character_source_edge_source_retirement_idx','CREATE INDEX property_character_source_edge_source_retirement_idx ON core.property_character_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('core.property_franchise_source_edge_source_retirement_idx','CREATE INDEX property_franchise_source_edge_source_retirement_idx ON core.property_franchise_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('core.property_style_guide_source_edge_source_retirement_idx','CREATE INDEX property_style_guide_source_edge_source_retirement_idx ON core.property_style_guide_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('core.style_guide_character_source_edge_source_retirement_idx','CREATE INDEX style_guide_character_source_edge_source_retirement_idx ON core.style_guide_character_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('dam.asset_character_source_edge_source_retirement_idx','CREATE INDEX asset_character_source_edge_source_retirement_idx ON dam.asset_character_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('dam.asset_franchise_source_edge_source_retirement_idx','CREATE INDEX asset_franchise_source_edge_source_retirement_idx ON dam.asset_franchise_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('dam.asset_property_source_edge_source_retirement_idx','CREATE INDEX asset_property_source_edge_source_retirement_idx ON dam.asset_property_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('dam.asset_style_guide_source_edge_source_retirement_idx','CREATE INDEX asset_style_guide_source_edge_source_retirement_idx ON dam.asset_style_guide_source_edge USING btree (source_system, id) WHERE (is_current AND (evidence_kind = ''direct_source_assertion''::core.relationship_evidence_kind))'),
('plm.licensing_relationship_resolution_source_lock_idx','CREATE INDEX licensing_relationship_resolution_source_lock_idx ON plm.licensing_relationship_resolution USING btree (source_system, licensor_id, relationship_kind, source_left_id, source_right_id)'),
('plm.licensing_source_scope_source_lock_idx','CREATE INDEX licensing_source_scope_source_lock_idx ON plm.licensing_source_scope USING btree (source_system, licensor_id, source_purpose, scope_axis, permitted_kind)')
) pins(index_name,definition) where not exists(select 1 from pg_index i where i.indexrelid=to_regclass(pins.index_name) and i.indisvalid and i.indisready and pg_get_indexdef(i.indexrelid)=pins.definition))
and not exists(select 1 from identity_targets t where not exists(select 1 from pg_index i where i.indrelid=to_regclass(t.target) and i.indisunique and i.indisvalid and i.indisready and i.indpred is null and i.indexprs is null and (select array_agg(a.attname::text order by a.attname) from unnest(i.indkey) with ordinality keys(attnum,n) join pg_attribute a on a.attrelid=i.indrelid and a.attnum=keys.attnum where keys.n<=i.indnkeyatts)=t.keys))

and exists(select 1 from pg_class c where c.oid=to_regclass('plm.licensing_consolidation_plan') and c.relkind='r')
and (select count(*) from pg_policy p where p.polrelid=to_regclass('plm.licensing_consolidation_plan')
 and p.polname='licensing_consolidation_plan_authenticated_read' and p.polcmd='r' and p.polpermissive
 and p.polroles=array[(select oid from pg_roles where rolname='authenticated')]::oid[]
 and pg_get_expr(p.polqual,p.polrelid)='true' and p.polwithcheck is null)=1
and (select count(*) from pg_constraint c where c.conrelid=to_regclass('plm.licensing_consolidation_plan')
 and c.conname='licensing_consolidation_plan_hash_chk' and c.contype='c' and c.convalidated
 and pg_get_constraintdef(c.oid)='CHECK ((plan_hash ~ ''^[0-9a-f]{64}$''::text))')=1
and (select count(*) from pg_constraint c where c.conrelid=to_regclass('plm.licensing_consolidation_plan')
 and c.conname='licensing_consolidation_plan_identity_uq' and c.contype='u' and c.convalidated and not c.condeferrable and not c.condeferred
 and pg_get_constraintdef(c.oid)='UNIQUE (source_system, capture_id, plan_hash)')=1

)
""",
    # #3907/#4010: guarded ALTER statements inside DO blocks are opaque to the
    # statement-head lexer. Hash-bound sidecars require these exact inventories.
    "designflow_remaining_user_fks_v1": designflow_fk_contract((
        ('app."RolePermissions"', 'RolePermissions_UserId_fkey', 'UserId', 'dflow.users', 'id'),
        ('plm.art_piece_attachment', 'art_piece_attachment_created_by_fkey', 'created_by', 'dflow.users', 'id'),
        ('plm.art_piece_attachment', 'art_piece_attachment_updated_by_fkey', 'updated_by', 'dflow.users', 'id'),
    )),
    "designflow_artist_parent_fks_v1": designflow_fk_contract((
        ('dflow.artists', 'artists_art_source_id_fkey', 'art_source_id', 'core."merchGroup"', 'mg_id'),
        ('dflow.artists', 'artists_artist_type_id_fkey', 'artist_type_id', 'core.artist_types', 'id'),
        ('dflow.artists', 'artists_divisioncode_id_fkey', 'divisioncode_id', 'plm."divisionCode"', 'divCode_id'),
    )),

    # Issue #2986 / #3400. 20260928182014 adds the same six nullable, no-default
    # phrase columns to plm."itemHeader"/plm."RFQItem" and to their dflow_prod
    # counterparts. The quoted mixed-case identifiers are invisible to the
    # statement lexer, so without this contract a phrase-only allowlist verifies
    # nothing. The dflow_prod half is schema-conditioned, mirroring the sandbox
    # conditioning lane exactly: on any database that carries the schema the six
    # columns must be there; on one that does not carry it (the DesignFlow
    # sandbox until the structural route creates it) the plm half is the whole
    # obligation.
    "hts_product_phrase_columns_v1": """
      (select count(*) from information_schema.columns
         where table_schema = 'plm' and is_nullable = 'YES' and column_default is null
           and (table_name, column_name, data_type) in (
             ('itemHeader', 'hts_product_phrase', 'text'),
             ('itemHeader', 'hts_product_phrase_source', 'text'),
             ('itemHeader', 'hts_product_phrase_at', 'timestamp with time zone'),
             ('RFQItem', 'hts_product_phrase', 'text'),
             ('RFQItem', 'hts_product_phrase_source', 'text'),
             ('RFQItem', 'hts_product_phrase_at', 'timestamp with time zone'))) = 6
      and (not exists (select 1 from pg_namespace where nspname = 'dflow_prod')
           or (select count(*) from information_schema.columns
                 where table_schema = 'dflow_prod' and is_nullable = 'YES' and column_default is null
                   and (table_name, column_name, data_type) in (
                     ('itemHeader', 'hts_product_phrase', 'text'),
                     ('itemHeader', 'hts_product_phrase_source', 'text'),
                     ('itemHeader', 'hts_product_phrase_at', 'timestamp with time zone'),
                     ('RFQItem', 'hts_product_phrase', 'text'),
                     ('RFQItem', 'hts_product_phrase_source', 'text'),
                     ('RFQItem', 'hts_product_phrase_at', 'timestamp with time zone'))) = 6)
    """,
    "popsg_search_v2_bounded_paging_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='1dfc9194a2288feb3a0feace89487f78' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_production_performance_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='1dfc9194a2288feb3a0feace89487f78' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_default_timeout_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='1dfc9194a2288feb3a0feace89487f78' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    # Issue #4784: migration 20261025121119 adds statement_timeout=30s. Compared
    # sorted, exactly as the migration's own guard does, so setting order is irrelevant.
    "popsg_search_v2_statement_timeout_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='1dfc9194a2288feb3a0feace89487f78' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_keyword_first_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='a1dbe67fc41616c5dc50712fee69dd3d' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_pdf_body_ties_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='99cb8f8bfa4037ee6f022672a1902bdc' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_fallback_query_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='a4387673de2ace2e455412894ccf93ce' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_optional_facets_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='2ad029bcd9441c547f09d4c6425acd9c' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_optional_facets_v2": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is null and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='1f46e5aea20131b84b615f1a68caed3a' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_live_files_inline_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is null and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='ede5a1c4e86bd406964fdc087f74abf3' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_inline_guide_summary_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is null and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='9cd54a3f33e71d96687776c949a0dd37' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_word_over_picture_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is null and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='4cdf74e501875ef99580afa421262f19' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "popsg_search_v2_word_rank_agg_v1": """exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is null and to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is null and p.prorettype='jsonb'::regtype and p.prosecdef and p.provolatile='s' and (select coalesce(array_agg(s order by s),'{}') from unnest(coalesce(p.proconfig,'{}'::text[])) s)=array['search_path=pg_catalog, auth','statement_timeout=30s','work_mem=64MB']::text[] and md5(p.prosrc)='4778313b48637d93841e4c0a9f48b21a' and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE') and has_function_privilege('service_role',p.oid,'EXECUTE'))""",
    "api_rls_realtime_v1": API_RLS_REALTIME_CONTRACT,
    "core_person_role_lookups_v1": """
      not exists (
        select 1
        from unnest(array['creative_designer','technical_designer','freelance_designer','artist']::text[]) as expected(table_name)
        left join pg_class c on c.oid=to_regclass(format('core.%I', expected.table_name))
        where c.oid is null or not c.relrowsecurity
          or (select count(*) from pg_policies p where p.schemaname='core' and p.tablename=expected.table_name
              and (p.policyname,p.cmd) in (('shared_read','SELECT'),('admin_write','ALL'),('service_role_write','ALL'))) <> 3
      )
    """,
    "style_tracker_tables_v1": STYLE_TRACKER_TABLES_CONTRACT,
    "style_tracker_functions_v1": STYLE_TRACKER_FUNCTIONS_CONTRACT,
    "ai_tag_bakeoff_v1": AI_TAG_BAKEOFF_CONTRACT,
    "dflow_baseline_v1": DFLOW_BASELINE_CONTRACT,
    "db_data_admin_forward_v1": DB_DATA_ADMIN_FORWARD_CONTRACT,
    "source_resolution_supported_home_v1": SOURCE_RESOLUTION_SUPPORTED_HOME_CONTRACT,
    "dcp_opa_property_authority_v1": DCP_OPA_PROPERTY_AUTHORITY_CONTRACT,
    "scraped_properties_source_purpose_v1": SCRAPED_PROPERTIES_SOURCE_PURPOSE_CONTRACT,
    "creative_submission_contract_status_v1": CREATIVE_SUBMISSION_CONTRACT_STATUS_CONTRACT,
    "scraped_properties_bounded_enrichment_v1": SCRAPED_PROPERTIES_BOUNDED_ENRICHMENT_CONTRACT,
    "scraped_properties_set_based_authority_v1": SCRAPED_PROPERTIES_SET_BASED_AUTHORITY_CONTRACT,
    "scraped_properties_bounded_source_context_v1": SCRAPED_PROPERTIES_BOUNDED_SOURCE_CONTEXT_CONTRACT,
    "scraped_properties_set_based_retained_context_v1": SCRAPED_PROPERTIES_SET_BASED_RETAINED_CONTEXT_CONTRACT,
    "scraped_properties_set_based_page_submission_v1": SCRAPED_PROPERTIES_SET_BASED_PAGE_SUBMISSION_CONTRACT,
    "scraped_properties_targeted_submission_label_v1": SCRAPED_PROPERTIES_TARGETED_SUBMISSION_LABEL_CONTRACT,
    "dflow_sequence_ceilings_v1": DFLOW_SEQUENCE_CEILINGS_CONTRACT,
    "popdam_forward_recovery_v1": POPDAM_FORWARD_RECOVERY_CONTRACT,
    "plm_import_retirement_guard_v1": PLM_IMPORT_RETIREMENT_GUARD_CONTRACT,
    "popdam_query_expansion_rows_v1": """
      (select p.prorows = 32
        from pg_proc p
        where p.oid = to_regprocedure('public.expand_dam_search_queries(text)'))
""",
    "popdam_query_expansion_rows_v2": """
      (select p.proretset and p.prorows = 4
        from pg_proc p
        where p.oid = to_regprocedure('public.expand_dam_search_queries(text)'))
""",
    "popdam_ranked_search_narrow_visibility_v1": """
      (select
        position('select f.id, f.style_group_id, f.file_type, f.status,' in pg_get_functiondef(p.oid)) > 0
        and position('f.workflow_status, f.stage, f.is_licensed' in pg_get_functiondef(p.oid)) > 0
        and position('select f.*' in pg_get_functiondef(p.oid)) = 0
        and position('select distinct a.*' in pg_get_functiondef(p.oid)) = 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p
        where p.oid = to_regprocedure('public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)'))
      and (select
        position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and (length(pg_get_functiondef(p.oid)) - length(replace(pg_get_functiondef(p.oid),
          'get_effective_filter_counts_unchecked_1703', '')))
          / length('get_effective_filter_counts_unchecked_1703') = 1
        and position('get_filter_counts_unchecked_1703' in pg_get_functiondef(p.oid)) = 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p
        where p.oid = to_regprocedure('public.get_filter_counts(jsonb)'))
      and not has_function_privilege('anon',
        'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)', 'EXECUTE')
      and has_function_privilege('authenticated',
        'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.get_filter_counts(jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.get_filter_counts(jsonb)', 'EXECUTE')
""",
    "popdam_ranked_search_private_keyed_visibility_v2": """
      (select
        position('select a.id, a.style_group_id, a.file_type, a.status,' in pg_get_functiondef(p.oid)) > 0
        and position('a.workflow_status, a.stage, a.is_licensed' in pg_get_functiondef(p.oid)) > 0
        and position('from candidate_asset_ids c' in pg_get_functiondef(p.oid)) > 0
        and position('join public.assets a on a.id = c.id' in pg_get_functiondef(p.oid)) > 0
        and position('filter_effective_assets' in substring(pg_get_functiondef(p.oid)
          from position('visible_assets as materialized' in pg_get_functiondef(p.oid)))) = 0
        and position('cross join lateral' in pg_get_functiondef(p.oid)) = 0
        and position('select distinct a.*' in pg_get_functiondef(p.oid)) = 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p
        where p.oid = to_regprocedure('public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)'))
      and (select
        position('authorized as materialized' in pg_get_functiondef(p.oid)) > 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and (length(pg_get_functiondef(p.oid)) - length(replace(pg_get_functiondef(p.oid),
          'require_dam_access', ''))) / length('require_dam_access') = 1
        and position('from authorized' in pg_get_functiondef(p.oid)) > 0
        and position('cross join public.assets a' in pg_get_functiondef(p.oid)) > 0
        and position('filter_effective_assets_unchecked_1703' in pg_get_functiondef(p.oid)) = 0
        and p.provolatile = 's' and not p.prosecdef
        and p.proconfig is null
        from pg_proc p
        where p.oid = to_regprocedure('public.filter_effective_assets(jsonb)'))
      and not has_function_privilege('authenticated',
        'public.filter_effective_assets_unchecked_1703(jsonb)', 'EXECUTE')
      and (select
        position('select a.file_type, a.status, a.workflow_status, a.stage, a.is_licensed'
          in pg_get_functiondef(p.oid)) > 0
        and position('from public.assets a' in pg_get_functiondef(p.oid)) > 0
        and position('select a.*' in pg_get_functiondef(p.oid)) = 0
        and position('filter_effective_assets' in pg_get_functiondef(p.oid)) = 0
        and position('bounds as materialized' in pg_get_functiondef(p.oid)) > 0
        from pg_proc p where p.oid = to_regprocedure(
          'public.get_effective_filter_counts_unchecked_1703(jsonb)'))
      and (select position('get_effective_filter_counts_unchecked_1703'
          in pg_get_functiondef(p.oid)) > 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p where p.oid = to_regprocedure(
          'public.get_effective_filter_counts(jsonb)'))
      and not has_function_privilege('anon', 'public.filter_effective_assets(jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.filter_effective_assets(jsonb)', 'EXECUTE')
      and not has_function_privilege('anon',
        'public.get_effective_filter_counts(jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated',
        'public.get_effective_filter_counts(jsonb)', 'EXECUTE')
""",
    "popdam_effective_count_indexed_union_v1": """
      (select
        position('identity_asset_ids as' in pg_get_functiondef(p.oid)) > 0
        and position('union all' in pg_get_functiondef(p.oid)) > 0
        and position('left join public.style_groups' in pg_get_functiondef(p.oid)) = 0
        and position('a.licensor_id = ' in pg_get_functiondef(p.oid)) > 0
        and position('sg.licensor_id = ' in pg_get_functiondef(p.oid)) > 0
        and position('a.property_id = ' in pg_get_functiondef(p.oid)) > 0
        and position('sg.property_id = ' in pg_get_functiondef(p.oid)) > 0
        and position('a.customer_id = ' in pg_get_functiondef(p.oid)) > 0
        and position('sg.customer_id = ' in pg_get_functiondef(p.oid)) > 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and p.provolatile = 's' and not p.prosecdef and p.proconfig is null
        from pg_proc p where p.oid = to_regprocedure('public.filter_effective_assets(jsonb)'))
      and (select
        position('identity_asset_ids as' in pg_get_functiondef(p.oid)) > 0
        and position('select a.file_type, a.status, a.workflow_status, a.stage, a.is_licensed'
          in pg_get_functiondef(p.oid)) > 0
        and position('__includeOwnFacets2054' in pg_get_functiondef(p.oid)) > 0
        and position('contentType' in pg_get_functiondef(p.oid)) > 0
        and position('productMaterial' in pg_get_functiondef(p.oid)) > 0
        and position('fileStatus' in pg_get_functiondef(p.oid)) > 0
        and position('productCategory' in pg_get_functiondef(p.oid)) > 0
        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
        and not has_function_privilege('service_role', p.oid, 'EXECUTE')
        from pg_proc p where p.oid = to_regprocedure(
          'public.get_effective_filter_counts_unchecked_1703(jsonb)'))
      and (select position('__includeOwnFacets2054' in pg_get_functiondef(p.oid)) > 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p where p.oid = to_regprocedure('public.get_effective_filter_counts(jsonb)'))
      and (select position('__includeOwnFacets2054' in pg_get_functiondef(p.oid)) > 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p where p.oid = to_regprocedure('public.get_filter_counts(jsonb)'))
      and not has_function_privilege('anon', 'public.filter_effective_assets(jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.filter_effective_assets(jsonb)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.get_effective_filter_counts(jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.get_effective_filter_counts(jsonb)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.get_filter_counts(jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.get_filter_counts(jsonb)', 'EXECUTE')
""",
    "popdam_ranked_search_single_heap_fetch_v3": """
      (select
        position('full_text_matches as materialized' in pg_get_functiondef(p.oid)) > 0
        and position('d.search_tsv @@ any(array(select q.tsq from queries q))'
          in pg_get_functiondef(p.oid)) > 0
        and position('select max(ts_rank_cd(d.search_tsv, q.tsq))'
          in pg_get_functiondef(p.oid)) > 0
        and position('from full_text_matches d' in pg_get_functiondef(p.oid)) > 0
        and position('join public.dam_search_documents d on d.search_tsv @@ q.tsq'
          in pg_get_functiondef(p.oid)) = 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p
        where p.oid = to_regprocedure(
          'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)'))
      and not has_function_privilege('anon',
        'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)', 'EXECUTE')
      and has_function_privilege('authenticated',
        'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)', 'EXECUTE')
""",
    "popdam_ranked_search_rank_keys_through_visibility_v4": """
      (select
        position('c.keyword_rank, c.semantic_rank, c.rank, c.asset_id id'
          in pg_get_functiondef(p.oid)) > 0
        and position('c.keyword_rank, c.semantic_rank, c.rank, a.id'
          in pg_get_functiondef(p.oid)) > 0
        and position('select distinct a.document_type, a.entity_id, a.asset_id'
          in pg_get_functiondef(p.oid)) > 0
        and position('join visible_assets a on a.id = c.asset_id'
          in pg_get_functiondef(p.oid)) = 0
        and position('join visible_style_groups g on g.style_group_id = c.style_group_id'
          in pg_get_functiondef(p.oid)) = 0
        and position('d.search_tsv @@ any(array(select q.tsq from queries q))'
          in pg_get_functiondef(p.oid)) > 0
        and position('require_dam_access' in pg_get_functiondef(p.oid)) > 0
        and 'statement_timeout=8s' = any(coalesce(p.proconfig, '{}'))
        from pg_proc p where p.oid = to_regprocedure(
          'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)'))
      and not has_function_privilege('anon',
        'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)', 'EXECUTE')
      and has_function_privilege('authenticated',
        'public.search_dam_documents(text,jsonb,integer,integer,text[],extensions.vector,real,real)', 'EXECUTE')
""",
    "coco_owner_ruling_v1": """
      case when to_regclass('core.taxonomy_owner_ruling') is null then true else
        cardinality(xpath('/table/row', query_to_xml(
          'select 1 from core.taxonomy_owner_ruling where entity_schema=''core'' and entity_table=''property'' and entity_id=''5c03fc46-5a02-4da1-bcac-8969e74bbd8f''::uuid and entity_code=''CC'' and entity_name=''COCO'' and ruled_by=''Albert Hazan (owner)'' and ruled_at=''2026-08-06 12:00:00+00''::timestamptz',
          false, true, ''))) = 1 end
    """,
    "core_licensor_code_key_nulls_distinct_v1": """
      (select count(*) = 1
        from pg_constraint c
        join pg_class r on r.oid = c.conrelid
        join pg_namespace n on n.oid = r.relnamespace
        join pg_index i on i.indexrelid = c.conindid
        where n.nspname = 'core'
          and r.relname = 'licensor'
          and c.conname = 'licensor_code_key'
          and c.contype = 'u'
          and c.convalidated
          and c.conkey = array[
            (select a.attnum
              from pg_attribute a
              where a.attrelid = r.oid
                and a.attname = 'code'
                and not a.attisdropped)
          ]::smallint[]
          and not i.indnullsnotdistinct)
    """,
    "popdam_1427_relations_columns_v1": """
      to_regclass('public.style_group_tags') is not null
      and to_regclass('public.dam_search_documents') is not null
      and (select count(*) = 4 from information_schema.columns
        where table_schema='public' and table_name='asset_tags'
          and column_name in ('category','status','evidence','updated_at')
          and is_nullable='NO')
      and (select count(*) = 5 from information_schema.columns
        where table_schema='public' and table_name='style_groups'
          and column_name in ('group_ai_description','group_ai_description_source',
            'group_ai_description_model','group_ai_tagged_at','group_ai_evidence_asset_ids'))
      and (select count(*) = 7 from information_schema.columns
        where table_schema='public' and table_name='dam_search_documents'
          and column_name in ('embedding_lease_token','embedding_lease_owner','embedding_lease_expires_at',
            'embedding_attempts','embedding_max_attempts','embedding_error_category','embedding_next_retry_at'))
      and (select count(*) = 6 from pg_constraint where conrelid=to_regclass('public.asset_tags')
        and convalidated and conname in ('asset_tags_tag_normalized_check','asset_tags_source_normalized_check',
          'asset_tags_category_check','asset_tags_status_check','asset_tags_confidence_check','asset_tags_rejection_check'))
    """,
    "popdam_1427_indexes_v1": """
      to_regclass('public.style_group_tags_active_group_idx') is not null
      and to_regclass('public.asset_tags_active_asset_idx') is not null
      and to_regclass('public.dam_search_embedding_claim_idx') is not null
      and to_regclass('public.asset_tags_forward_asset_id_idx') is not null
      -- The normalization accelerator was retired by issue #1467 (20260827183106)
      -- and is deliberately no longer part of this contract. It is removed rather
      -- than inverted because this contract is bound to sidecar 20260825082910,
      -- which is already promoted: the catalog-verification recovery lane re-runs
      -- that historical allowlist against current main, where an inverted clause
      -- would be a latent failure. supabase/tests assert the absence instead.
    """,
    "popdam_1427_functions_triggers_v1": """
      to_regprocedure('public.get_effective_asset_metadata(uuid)') is not null
      and to_regprocedure('public.replace_style_group_ai_profile(uuid,text,text,text,jsonb,uuid[])') is not null
      and to_regprocedure('public.replace_asset_ai_tag_result(uuid,text,text,jsonb)') is not null
      and to_regprocedure('public.refresh_dam_search_documents_batch(uuid[],uuid[],integer)') is not null
      and to_regprocedure('public.claim_dam_search_embedding_documents(integer,text,integer)') is not null
      and to_regprocedure('public.upsert_dam_search_embedding(text,uuid,text,uuid,extensions.vector,text)') is not null
      and to_regprocedure('public.mark_dam_search_embedding_error(text,uuid,text,uuid,text,text)') is not null
      and to_regprocedure('public.get_dam_search_embedding_status()') is not null
      and to_regprocedure('public.reset_dam_search_embedding_errors(text,uuid[])') is not null
      and (select count(*) = 12 from pg_trigger where not tgisinternal and tgenabled <> 'D' and (
        (tgrelid=to_regclass('public.asset_tags') and tgname in ('asset_tags_sync_assets_tags_ins','asset_tags_sync_assets_tags_upd','asset_tags_sync_assets_tags_del','asset_tags_dam_search_refresh_ins','asset_tags_dam_search_refresh_upd','asset_tags_dam_search_refresh_del'))
        or (tgrelid=to_regclass('public.style_group_tags') and tgname in ('style_group_tags_dam_search_refresh_ins','style_group_tags_dam_search_refresh_upd','style_group_tags_dam_search_refresh_del'))
        or (tgrelid=to_regclass('public.asset_characters') and tgname in ('asset_characters_dam_search_refresh_ins','asset_characters_dam_search_refresh_upd','asset_characters_dam_search_refresh_del'))))
    """,
    "popdam_1427_security_v1": """
      (select relrowsecurity from pg_class where oid=to_regclass('public.style_group_tags'))
      and (select count(*) = 2 from pg_policy where polrelid=to_regclass('public.style_group_tags')
        and polname in ('Authenticated read style_group_tags','Admin manage style_group_tags'))
      and has_table_privilege('authenticated',to_regclass('public.style_group_tags'),'SELECT')
      and has_table_privilege('service_role',to_regclass('public.style_group_tags'),'SELECT')
      and has_function_privilege('service_role',to_regprocedure('public.replace_style_group_ai_profile(uuid,text,text,text,jsonb,uuid[])'),'EXECUTE')
      and has_function_privilege('service_role',to_regprocedure('public.claim_dam_search_embedding_documents(integer,text,integer)'),'EXECUTE')
      and not has_function_privilege('authenticated',to_regprocedure('public.replace_style_group_ai_profile(uuid,text,text,text,jsonb,uuid[])'),'EXECUTE')
      and not has_function_privilege('authenticated',to_regprocedure('public.claim_dam_search_embedding_documents(integer,text,integer)'),'EXECUTE')
    """,
    "popdam_1427_active_marker_v1": """
      (select col_description(a.attrelid,a.attnum)
        from pg_attribute a where a.attrelid=to_regclass('public.asset_tags')
          and a.attname='category' and not a.attisdropped)
      = 'File-specific PopDAM tag category; final #1427 contract active.'
    """,
}

# DYNAMIC ACL EXTRACTION (issue #822 / production run 31558201593).
#
# A grant/revoke issued through `execute format(...)` inside a do-block is a
# real, assertable catalog change at apply time, but strip_sql removes the
# whole dollar-quoted body, so the plain-statement pass never sees it. When a
# batch grants ALL in one migration and revokes a subset in a later one that
# uses this pattern (B3: 20260729230000 grants ALL, 20260812020000 revokes four
# bits via execute format), the verifier sees only the GRANT ALL and demands
# every privilege -- failing a correct apply.
#
# The fix is GENERAL, not B3-specific. parse_dynamic_acl reads any
# execute-format grant/revoke inside a do-block, resolves the format argument
# to concrete values from the array literal feeding its foreach loop, and feeds
# the substituted statements into the same privilege pipeline. The "last
# statement wins" net-ACL logic in assert_privileges then reduces the earlier
# GRANT ALL by the later REVOKE. Unresolvable sources are recorded, not guessed.
DYNAMIC_DO_BODY_RE = re.compile(r"\bdo\s+\$(\w*)\$(.*?)\$\1\$", re.IGNORECASE | re.DOTALL)
DYNAMIC_EXEC_FMT_RE = re.compile(r"\bexecute\s+format\s*\(\s*", re.IGNORECASE)
DYNAMIC_GRANT_HEAD_RE = re.compile(r"^\s*(grant|revoke)\b", re.IGNORECASE)
DYNAMIC_PLACEHOLDER_RE = re.compile(r"%(?:s|I)")
DYNAMIC_ARRAY_TYPED_RE = re.compile(
    r"(\w+)\s+\w+\s*\[\s*\]\s*:=\s*array\s*\[", re.IGNORECASE
)
DYNAMIC_ARRAY_BARE_RE = re.compile(r"(\w+)\s*:=\s*array\s*\[", re.IGNORECASE)
DYNAMIC_FOREACH_RE = re.compile(
    r"foreach\s+(\w+)\s+in\s+array\s+(.+?)\s+loop", re.IGNORECASE | re.DOTALL
)


class PrivilegeExpectation:
    """One assertable statement about the end state of a privilege.

    `expect_held=False` is a REVOKE: the grantee must NOT hold the privilege
    afterwards. `expect_held=True` is a GRANT: it must. This is the difference
    between issue #790's "assert" and the old "print an ACL string and let a
    human read it".
    """

    KINDS = ("relation", "function", "default_acl")

    def __init__(
        self,
        kind: str,
        target: str,
        grantee: str,
        privileges: tuple[str, ...],
        expect_held: bool,
        source: str,
        objtype: str = "r",
        function_signature: str | None = None,
    ) -> None:
        if kind not in self.KINDS:
            raise GuardError(f"unknown privilege expectation kind: {kind}")
        self.kind = kind
        self.target = target
        # `public` is a pseudo-role; `aclexplode` renders it as the literal
        # PUBLIC, so it is normalised once here rather than at every comparison.
        self.grantee = "PUBLIC" if grantee.lower() == "public" else grantee
        self.privileges = tuple(sorted(set(privileges)))
        self.expect_held = expect_held
        self.source = source
        self.objtype = objtype
        self.function_signature = function_signature

    @property
    def key(self) -> tuple:
        return (
            self.kind,
            self.target,
            self.objtype,
            self.grantee,
            self.privileges,
            self.expect_held,
            self.function_signature,
        )

    def expand(self, maintain_probed: bool) -> tuple[str, ...]:
        """`ALL` -> the concrete privilege list for this object type.

        MAINTAIN is included only when the server actually has it (PG >= 17).
        Asserting a privilege the server does not know would fail every correct
        apply on an older target -- the same false-negative class as #790.
        """
        if "ALL" not in self.privileges:
            return self.privileges
        base = list(ALL_PRIVILEGES_BY_OBJTYPE.get(self.objtype, ()))
        if self.objtype == "r" and maintain_probed:
            base.append(MAINTAIN_PRIVILEGE)
        rest = [p for p in self.privileges if p != "ALL"]
        return tuple(sorted(set(base) | set(rest)))

    def as_dict(self) -> dict:
        return {
            "kind": self.kind,
            "target": self.target,
            "objtype": self.objtype,
            "grantee": self.grantee,
            "privileges": list(self.privileges),
            "expect_held": self.expect_held,
            "source": self.source,
            "function_signature": self.function_signature,
        }

    def describe(self) -> str:
        verb = "must HOLD" if self.expect_held else "must NOT hold"
        return (
            f"{self.grantee} {verb} {', '.join(self.privileges)} on "
            f"{self.kind} {self.function_signature or self.target}"
        )


def _split_privileges(raw: str) -> tuple[tuple[str, ...], str | None]:
    """Parse the privilege list of a GRANT/REVOKE. Returns (privs, note).

    A column-level grant (`select (col_a, col_b)`) is NOT modelled: column ACLs
    live in `pg_attribute.attacl`, which this module does not read, and guessing
    would be the mis-parse it refuses to make. It returns a NOTE instead, so the
    statement is recorded as unassertable rather than silently dropped.
    """
    text = raw.strip()
    if "(" in text:
        return (), f"column-level privileges are not modelled: `{text}`"
    privileges: list[str] = []
    for token in text.split(","):
        name = " ".join(token.split()).upper()
        if name in ("ALL", "ALL PRIVILEGES"):
            privileges.append("ALL")
        elif re.fullmatch(r"[A-Z ]+", name or "x"):
            privileges.append(name)
        else:
            return (), f"unparseable privilege list: `{text}`"
    if not privileges:
        return (), f"empty privilege list: `{text}`"
    return tuple(privileges), None


def _split_grantees(raw: str) -> set[str]:
    """Roles named after TO / FROM, with the trailing clauses removed."""
    text = raw
    for tail in (
        "with grant option",
        "with admin option",
        "granted by",
        "cascade",
        "restrict",
    ):
        index = text.find(tail)
        if index != -1:
            text = text[:index]
    return _roles_in(f"to {text}")


class Targets:
    """The objects a batch of migration files says it touches.

    Every field is a sorted list so the report, and therefore the artifact, is
    byte-stable between runs of the same allowlist.
    """

    def __init__(
        self,
        tables: set[str],
        views: set[str],
        rls_relations: set[str],
        functions: set[str],
        roles: set[str],
        seeded: set[str],
        optional: set[str] | None = None,
        privileges: list[PrivilegeExpectation] | None = None,
        notes: list[str] | None = None,
        noop_declaration: dict | None = None,
        pure_data: dict | None = None,
        indexes: set[tuple[str, str]] | None = None,
        schema_renames: set[tuple[str, str, str | None]] | None = None,
        function_settings: list[tuple[str, str | None, str, str]] | None = None,
        schema_comments: dict[str, str | None] | None = None,
        change_types: set[str] | None = None,
        extensions: set[str] | None = None,
        column_types: set[tuple[str, str, str, str]] | None = None,
        dropped_schemas: set[str] | None = None,
    ) -> None:
        # ORDER IS LOAD-BEARING and must be the order the statements appear in,
        # not sorted: a batch may `grant` a privilege and then `revoke` it, and
        # only the LAST statement describes the end state. Sorting these would
        # make one of the two contradict production and fail a correct apply --
        # the very false-negative class issue #790 is about. Exact duplicates are
        # collapsed, which keeps the artifact stable without reordering anything.
        deduped: dict[tuple, PrivilegeExpectation] = {}
        for expectation in privileges or []:
            deduped.pop(expectation.key, None)
            deduped[expectation.key] = expectation
        self.privileges = list(deduped.values())
        self.notes = sorted(set(notes or []))
        self.noop_declaration = noop_declaration
        # {"versions": [...pure-data versions...], "rejected": {version: [offenders]}}
        self.pure_data = pure_data or {"versions": [], "rejected": {}}
        self.change_types = sorted(change_types or set())
        self.tables = sorted(tables)
        self.views = sorted(views)
        self.rls_relations = sorted(rls_relations)
        self.functions = sorted(functions)
        self.roles = sorted(roles)
        self.seeded = sorted(seeded)
        self.indexes = sorted(indexes or set())
        self.extensions = sorted(extensions or set())
        # Schemas a `drop schema` removed: each must be ABSENT afterwards.
        self.dropped_schemas = sorted(dropped_schemas or set())
        # (schema, table, column, expected format_type) -- catalog names, case kept.
        self.column_types = sorted(column_types or set())
        self.schema_renames = sorted(schema_renames or set())
        # Filled only for a batch of nothing but `comment on` statements.
        self.schema_comments = sorted((schema_comments or {}).items())
        # (family, normalized signature or None, setting, "set"|"reset"), in
        # statement order with only the last word per routine+setting kept.
        self.function_settings = list(function_settings or [])
        # Relations an `... if exists` statement named. Read if present, NEVER
        # required: the migration said in its own SQL that it tolerates absence.
        self.optional = sorted(set(optional or set()) - set(tables) - set(views))

    @property
    def required_relations(self) -> list[str]:
        """Relations whose absence is a hard failure."""
        return sorted(set(self.tables) | set(self.views))

    @property
    def relations(self) -> list[str]:
        """Everything to run `to_regclass` over, required or not."""
        return sorted(set(self.required_relations) | set(self.optional))

    @property
    def default_acls(self) -> list[tuple[str, str, str]]:
        """The distinct (schema, defacl role, objtype) rows to read."""
        found = {
            tuple(e.target.split("|")) + (e.objtype,)
            for e in self.privileges
            if e.kind == "default_acl"
        }
        return sorted(found)  # type: ignore[arg-type]

    @property
    def pure_data_ok(self) -> bool:
        """Every allowlisted file is genuinely pure-data (issue #5932)."""
        return bool(self.pure_data.get("versions")) and not self.pure_data.get("rejected")

    def is_empty(self) -> bool:
        return not (
            self.relations
            or self.functions
            or self.seeded
            or self.rls_relations
            or self.privileges
            or self.indexes
            or self.schema_renames
            or self.schema_comments
            or self.function_settings
            or self.extensions
            or self.column_types
            or self.dropped_schemas
        )

    def as_dict(self) -> dict[str, list[str]]:
        return {
            "tables": self.tables,
            "views": self.views,
            "optional_relations": self.optional,
            "rls_relations": self.rls_relations,
            "functions": self.functions,
            "roles": self.roles,
            "seeded": self.seeded,
            "indexes": [f"{index}|{relation}" for index, relation in self.indexes],
            "schema_renames": [
                f"{source}|{destination}|{comment if comment is not None else ''}"
                for source, destination, comment in self.schema_renames
            ],
            "schema_comments": [name for name, _ in self.schema_comments],
            "function_settings": [
                f"{signature or family}|{action}|{setting}"
                for family, signature, setting, action in self.function_settings
            ],
            "extensions": self.extensions,
            "dropped_schemas": self.dropped_schemas,
            "column_types": [f"{s}.{t}.{c}|{ty}" for s, t, c, ty in self.column_types],
            "privilege_assertions": [e.describe() for e in self.privileges],
            "unassertable_statements": self.notes,
            "change_types": self.change_types,
        }


def _strict_keys(value: object, allowed: set[str], label: str) -> dict:
    if not isinstance(value, dict):
        raise GuardError(f"{label} must be a JSON object")
    unknown = set(value) - allowed
    missing = allowed - set(value)
    if unknown or missing:
        raise GuardError(
            f"{label} has invalid keys; missing={sorted(missing)}, "
            f"unknown={sorted(unknown)}"
        )
    return value


def dynamic_execution_marker_lines(sql: str) -> list[int]:
    """Return conservative dynamic-execution marker lines without inferring targets."""
    chars = list(sql)
    i = 0
    state = "code"
    escape_string = False
    block_depth = 0
    while i < len(chars):
        if state == "code" and sql.startswith("--", i):
            state = "line_comment"; chars[i] = chars[i + 1] = " "; i += 2; continue
        if state == "line_comment":
            if chars[i] == "\n": state = "code"
            else: chars[i] = " "
            i += 1; continue
        if state == "code" and sql.startswith("/*", i):
            state = "block_comment"; block_depth = 1; chars[i] = chars[i + 1] = " "; i += 2; continue
        if state == "block_comment":
            if sql.startswith("/*", i): chars[i] = chars[i + 1] = " "; block_depth += 1; i += 2
            elif sql.startswith("*/", i):
                chars[i] = chars[i + 1] = " "; block_depth -= 1; i += 2
                if block_depth == 0: state = "code"
            else:
                if chars[i] != "\n": chars[i] = " "
                i += 1
            continue
        if state == "code" and chars[i] == "'":
            escape_string = i > 0 and sql[i - 1] in "eE" and (i < 2 or not (sql[i - 2].isalnum() or sql[i - 2] in "_$"))
            state = "string"; i += 1; continue
        if state == "string":
            if escape_string and chars[i] == "\\" and i + 1 < len(chars):
                chars[i] = " "
                if chars[i + 1] != "\n": chars[i + 1] = " "
                i += 2; continue
            if chars[i] == "'" and i + 1 < len(chars) and chars[i + 1] == "'":
                chars[i] = chars[i + 1] = " "; i += 2; continue
            if chars[i] == "'": state = "code"
            elif chars[i] != "\n": chars[i] = " "
            i += 1; continue
        i += 1
    text = "".join(chars)
    # Proven-static uses: privilege token and CREATE TRIGGER execution clause.
    text = re.sub(r"(?is)\b(grant|revoke)\b[^;]*?\bexecute\b(?=[^;]*\bon\b)",
                  lambda m: re.sub(r"(?i)\bexecute\b", " " * 7, m.group(0)), text)
    text = re.sub(r"(?i)\bexecute\s+(?:function|procedure)\b",
                  lambda m: " " * len(m.group(0)), text)
    offsets = []
    for match in re.finditer(r'(?i)\bexecute\b|(?:\b[a-z0-9_]*apply[a-z0-9_]*ddl\b|"[a-z0-9_]*apply[a-z0-9_]*ddl")\s*\(', text):
        offsets.append(text.count("\n", 0, match.start()) + 1)
    return sorted(set(offsets))


def _validate_marker_reviews(item: dict, path: Path, migration_sql: str, check_ids: set[str]) -> None:
    markers = dynamic_execution_marker_lines(migration_sql)
    has_marker_fields = "marker_reviews" in item or "marker_schema_version" in item
    if not markers and not has_marker_fields:
        return
    if item.get("marker_schema_version") != MARKER_SCHEMA_VERSION:
        raise GuardError(f"{path}: marker_schema_version must be exactly {MARKER_SCHEMA_VERSION}")
    reviews = item.get("marker_reviews")
    if not isinstance(reviews, list) or not reviews:
        raise GuardError(f"{path}: marker_reviews must be a non-empty array")
    covered: list[int] = []
    empty_only = True
    previous_end = 0
    for index, value in enumerate(reviews):
        if not isinstance(value, dict):
            raise GuardError(f"{path} marker review {index} must be an object")
        disposition = value.get("disposition")
        allowed = MARKER_REVIEW_CHECK_KEYS if disposition == "checks" else MARKER_REVIEW_EMPTY_KEYS if disposition == "no_durable_target" else set()
        if not allowed:
            raise GuardError(f"{path}: invalid marker disposition {disposition!r}")
        review = _strict_keys(value, allowed, f"{path} marker review {index}")
        start, end = review["line_start"], review["line_end"]
        if not isinstance(start, int) or not isinstance(end, int) or start < 1 or end < start:
            raise GuardError(f"{path}: invalid marker review range {start!r}-{end!r}")
        if start <= previous_end:
            raise GuardError(f"{path}: marker review ranges overlap or are not strictly ordered")
        previous_end = end
        covered.extend(line for line in markers if start <= line <= end)
        if disposition == "checks":
            empty_only = False
            ids = review["check_ids"]
            if not isinstance(ids, list) or not ids or any(value not in check_ids for value in ids):
                raise GuardError(f"{path}: marker review cites an absent check")
            reason = review["reason"]
            if not isinstance(reason, str) or len(re.sub(r"\s", "", reason)) < 40:
                raise GuardError(f"{path}: checks disposition requires a substantive marker-to-contract rationale")
        else:
            reason = review["reason"]
            if not isinstance(reason, str) or len(re.sub(r"\s", "", reason)) < 40:
                raise GuardError(f"{path}: no_durable_target reason must contain 40 non-whitespace characters")
    if sorted(covered) != markers or len(covered) != len(set(covered)):
        raise GuardError(f"{path}: marker reviews must cover every marker line exactly once; markers={markers}")
    if not item["checks"] and not empty_only:
        raise GuardError(f"{path}: empty checks require only no_durable_target reviews")


# ---------------------------------------------------------------------------
# SUPERSESSION WITHIN ONE ORDERED BATCH (issue #2029)
#
# Every behavioral check is asserted against the FINAL state the whole batch
# left behind, so a contract bound to an intermediate version of a routine body
# fails on a correct promotion when a LATER version in the SAME allowlist
# replaced that body. Production hit exactly this with the batch
# 20260831184547, 20260831212757, 20260831221607: forward 6 installed
# `popdam_ranked_search_private_keyed_visibility_v2`, forwards 7 and 8 rewrote
# `public.search_dam_documents` under it, and the job went red on a database
# that was exactly right.
#
# The objects a contract asserts are read out of its SQL by the SAME
# conservative principle the migration lexer uses: only the three unambiguous,
# literal spellings are recognised (`to_regclass('x')`, `to_regprocedure('x')`
# and the quoted-routine argument of `has_function_privilege`). A contract that
# names its objects any other way -- through `format('%I', ...)`, array
# `unnest`, or `information_schema` string comparisons -- extracts NO objects
# and is therefore NEVER superseded, which is the fail-safe direction: it stays
# asserted exactly as it is today.
# ---------------------------------------------------------------------------
CONTRACT_TO_REGCLASS_RE = re.compile(r"\bto_regclass\(\s*'([^']+)'\s*\)")
CONTRACT_TO_REGPROCEDURE_RE = re.compile(r"\bto_regprocedure\(\s*'([^']+)'\s*\)")
CONTRACT_ROUTINE_PRIVILEGE_RE = re.compile(
    r"\bhas_function_privilege\(\s*'[^']+'\s*,\s*'([^']+)'\s*,"
)


def catalog_contract_objects(contract_sql: str | None) -> set[str]:
    """The database objects a catalog contract asserts, as comparison keys.

    A routine is keyed by its FULL identity including the argument signature,
    because a different overload is a different object: coarsening the key to
    the bare name would supersede a contract about one overload because a later
    version asserted a different one.
    """
    text = contract_sql or ""
    objects: set[str] = set()
    objects.update(f"relation:{name}" for name in CONTRACT_TO_REGCLASS_RE.findall(text))
    objects.update(
        f"routine:{name}"
        for name in CONTRACT_TO_REGPROCEDURE_RE.findall(text)
    )
    objects.update(
        f"routine:{name}"
        for name in CONTRACT_ROUTINE_PRIVILEGE_RE.findall(text)
    )
    return objects


def asserted_objects(check: dict) -> set[str]:
    """Comparison keys for one loaded behavioral check, whatever its kind.

    `exact_row_count` checks deliberately extract nothing: they assert row
    CONTENT, not an object's definition, and #2029 is about definitions an
    intermediate version left behind. Absence checks assert the same key space
    as contracts, in the negative: a later version re-asserting the object
    (either polarity) is the later statement about that object, and it wins.
    """
    kind = check.get("kind")
    if kind == "catalog_contract":
        return catalog_contract_objects(CATALOG_CONTRACTS.get(check.get("contract"), ""))
    if kind == "catalog_absence":
        object_name = str(check.get("object", ""))
        prefix = "routine:" if ABSENCE_ROUTINE_RE.fullmatch(object_name) else "relation:"
        return {prefix + object_name}
    return set()


def mark_superseded_contract_checks(checks: list[dict], allowlist: list[str]) -> None:
    """Mark checks whose objects a LATER version in this batch re-asserts.

    Scoped to one ordered batch by construction: only the allowlist's own
    checks are visible here, so a version outside the batch can never supersede
    anything. Only a STRICTLY LATER VERSION supersedes -- two checks in the same
    version are both "the last version" and both stay asserted. The last
    assertion for each object is never marked, so nothing can mask a failing
    FINAL contract.

    `checks` must be in allowlist order (the order `load_behavior_sidecars`
    builds them in); `allowlist` is the ordered batch.
    """
    order = {version: index for index, version in enumerate(allowlist)}
    objects_by_position = [asserted_objects(check) for check in checks]
    last_position_by_object: dict[str, int] = {}
    for position, objects in enumerate(objects_by_position):
        for object_key in objects:
            last_position_by_object[object_key] = position
    for position, check in enumerate(checks):
        if not objects_by_position[position]:
            continue
        version = str(check.get("migration_version", ""))
        rank = order.get(version, position)
        superseded_objects: list[str] = []
        superseder_position: int | None = None
        for object_key in objects_by_position[position]:
            last_position = last_position_by_object[object_key]
            last_check = checks[last_position]
            last_rank = order.get(
                str(last_check.get("migration_version", "")), last_position
            )
            if last_rank <= rank:
                continue
            superseded_objects.append(object_key)
            if superseder_position is None or last_position > superseder_position:
                superseder_position = last_position
        if superseded_objects:
            check["superseded_by"] = str(
                checks[superseder_position].get("migration_version", "")
            )
            check["superseded_objects"] = sorted(superseded_objects)
            # A check is ONE boolean over possibly several objects, so skipping
            # it also drops whatever it said about objects nobody re-asserted.
            # That loss is real and it must never be silent: these are the
            # objects this check was the LAST to assert, and after supersession
            # nothing in this batch asserts them at all. The report prints them
            # under their own heading so a reviewer can re-establish coverage
            # deliberately, instead of discovering the hole from an incident.
            check["unreasserted_objects"] = sorted(
                objects_by_position[position] - set(superseded_objects)
            )


def load_behavior_sidecars(
    repo: Path, migrations: dict[str, Path], allowlist: list[str]
) -> list[dict]:
    """Load exact-hash-bound, typed post-apply checks for allowlisted files.

    A sidecar is data, never SQL. It may select only a fixed verifier-owned
    catalog contract or typed row-count filters. Unknown fields and types fail closed. Its
    migration hash makes a reviewed assertion invalid as soon as the migration
    text changes, instead of silently applying an old claim to new behavior.
    """
    sidecars: list[dict] = []
    seen_ids: set[str] = set()
    for version in allowlist:
        path = repo / BEHAVIOR_SIDECAR_DIR / f"{version}.json"
        if not path.exists():
            continue
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise GuardError(f"invalid behavioral sidecar {path}: {exc}") from exc
        if not isinstance(raw, dict):
            raise GuardError(f"{path}: sidecar must be an object")
        allowed_top = BEHAVIOR_SIDECAR_MARKER_KEYS if (
            "marker_reviews" in raw or "marker_schema_version" in raw
        ) else BEHAVIOR_SIDECAR_KEYS
        item = _strict_keys(raw, allowed_top, str(path))
        if item["schema_version"] != 1:
            raise GuardError(f"{path}: schema_version must be exactly 1")
        if item["migration_version"] != version:
            raise GuardError(f"{path}: migration_version must equal {version}")
        migration = migrations.get(version)
        if migration is None:
            raise GuardError(f"{path}: migration {version} is missing from the repository")
        # Git stores text with LF, while a Windows checkout may materialise
        # CRLF. Bind to canonical text bytes so the same reviewed file has the
        # same hash on Windows and the Linux GitHub runner.
        canonical_bytes = migration.read_bytes().replace(b"\r\n", b"\n")
        actual_hash = hashlib.sha256(canonical_bytes).hexdigest()
        expected_hash = item["migration_sha256"]
        if not isinstance(expected_hash, str) or not re.fullmatch(
            r"[0-9a-f]{64}", expected_hash
        ):
            raise GuardError(f"{path}: migration_sha256 must be lowercase SHA-256")
        if actual_hash != expected_hash:
            raise GuardError(
                f"{path}: migration hash mismatch; expected {expected_hash}, "
                f"found {actual_hash}"
            )
        checks = item["checks"]
        if not isinstance(checks, list):
            raise GuardError(f"{path}: checks must be an array")
        checked: list[dict] = []
        for index, value in enumerate(checks):
            if not isinstance(value, dict):
                raise GuardError(f"{path} check {index} must be an object")
            kind = value.get("kind")
            allowed_keys = (
                BEHAVIOR_ROW_COUNT_KEYS
                if kind == "exact_row_count"
                else BEHAVIOR_CATALOG_CONTRACT_KEYS
                if kind == "catalog_contract"
                else BEHAVIOR_CATALOG_ABSENCE_KEYS
                if kind == "catalog_absence"
                else None
            )
            if allowed_keys is None:
                raise GuardError(f"{path}: unsupported check kind {kind!r}")
            check = _strict_keys(value, allowed_keys, f"{path} check {index}")
            check_id = check["id"]
            if not isinstance(check_id, str) or not re.fullmatch(
                r"[a-z][a-z0-9_]{2,63}", check_id
            ):
                raise GuardError(f"{path}: invalid check id {check_id!r}")
            if check_id in seen_ids:
                raise GuardError(f"duplicate behavioral check id: {check_id}")
            seen_ids.add(check_id)
            expected_count = check["expected_count"]
            if (
                isinstance(expected_count, bool)
                or not isinstance(expected_count, int)
                or expected_count < 0
            ):
                raise GuardError(f"{path}: expected_count must be a non-negative integer")
            if kind == "catalog_contract":
                contract = check["contract"]
                if contract not in CATALOG_CONTRACTS:
                    raise GuardError(f"{path}: unsupported catalog contract {contract!r}")
                if expected_count != 1:
                    raise GuardError(f"{path}: catalog contract expected_count must be 1")
                parsed = dict(check)
                parsed["relation"] = f"catalog:{contract}"
                parsed["migration_version"] = version
                parsed["migration_sha256"] = actual_hash
                checked.append(parsed)
                continue
            if kind == "catalog_absence":
                # Issue #2043 item 2. The object name is validated against the
                # same closed charsets the build step re-asserts, because it is
                # interpolated into the probe SQL. BARE name -> RELATION probe
                # (`to_regclass`: table, view, sequence or index); name WITH an
                # argument signature -> ROUTINE probe (`to_regprocedure`), the
                # same convention Postgres itself uses. A signature-less
                # routine name therefore probes the RELATION namespace and
                # passes while the routine exists -- a routine must carry its
                # full argument signature, which is why the report names the
                # probe it used.
                object_name = check["object"]
                if not isinstance(object_name, str) or not (
                    ABSENCE_ROUTINE_RE.fullmatch(object_name)
                    or ABSENCE_RELATION_RE.fullmatch(object_name)
                ):
                    raise GuardError(
                        f"{path}: invalid absence object {object_name!r}; expected "
                        "schema.relation or schema.routine(arg types)"
                    )
                if expected_count != 1:
                    raise GuardError(f"{path}: absence expected_count must be 1")
                parsed = dict(check)
                parsed["relation"] = f"absent:{object_name}"
                parsed["migration_version"] = version
                parsed["migration_sha256"] = actual_hash
                checked.append(parsed)
                continue
            relation = check["relation"]
            if not isinstance(relation, str) or not re.fullmatch(
                r"[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*", relation
            ):
                raise GuardError(f"{path}: invalid relation {relation!r}")
            filters = check["filters"]
            if not isinstance(filters, list) or not filters:
                raise GuardError(f"{path}: filters must be a non-empty array")
            parsed_filters: list[dict] = []
            seen_columns: set[str] = set()
            for filter_index, filter_value in enumerate(filters):
                filt = _strict_keys(
                    filter_value,
                    BEHAVIOR_FILTER_KEYS,
                    f"{path} check {index} filter {filter_index}",
                )
                column = filt["column"]
                if not isinstance(column, str) or not ROLE_RE.fullmatch(column):
                    raise GuardError(f"{path}: invalid column {column!r}")
                if column in seen_columns:
                    raise GuardError(f"{path}: duplicate filter column {column}")
                seen_columns.add(column)
                scalar_type = filt["type"]
                if scalar_type not in BEHAVIOR_TYPES:
                    raise GuardError(f"{path}: unsupported scalar type {scalar_type!r}")
                scalar = filt["equals"]
                if (
                    scalar_type in {"uuid", "text", *BEHAVIOR_ENUM_VALUES}
                    and not isinstance(scalar, str)
                ):
                    raise GuardError(f"{path}: {scalar_type} value must be a string")
                if scalar_type == "uuid":
                    try:
                        uuid.UUID(scalar)
                    except (ValueError, AttributeError) as exc:
                        raise GuardError(f"{path}: invalid UUID value") from exc
                if scalar_type == "integer" and (
                    isinstance(scalar, bool) or not isinstance(scalar, int)
                ):
                    raise GuardError(f"{path}: integer value must be an integer")
                if scalar_type == "boolean" and not isinstance(scalar, bool):
                    raise GuardError(f"{path}: boolean value must be true or false")
                if (
                    scalar_type in BEHAVIOR_ENUM_VALUES
                    and scalar not in BEHAVIOR_ENUM_VALUES[scalar_type]
                ):
                    raise GuardError(
                        f"{path}: invalid {scalar_type} enum value {scalar!r}"
                    )
                parsed_filters.append(dict(filt))
            parsed = dict(check)
            parsed["filters"] = parsed_filters
            parsed["migration_version"] = version
            parsed["migration_sha256"] = actual_hash
            checked.append(parsed)
        _validate_marker_reviews(
            item, path, canonical_bytes.decode("utf-8"),
            {check["id"] for check in checked},
        )
        if not checks and "marker_reviews" not in item:
            raise GuardError(f"{path}: empty checks require a reviewed marker declaration")
        sidecars.extend(checked)
    # Issue #2029: an intermediate version's contract must not fail a batch a
    # later version in the SAME allowlist deliberately rewrote. Marked here so
    # every caller (verify, the offline sidecar checker, tests) sees the same
    # verdict data; `build_behavior_sql` and `render_report` honour it below.
    mark_superseded_contract_checks(sidecars, allowlist)
    return sidecars


def _typed_sql_literal(value: object, scalar_type: str) -> str:
    if scalar_type == "uuid":
        return "'" + str(value) + "'::uuid"
    if scalar_type == "text":
        return "'" + str(value).replace("'", "''") + "'::text"
    if scalar_type == "integer":
        return str(value)
    if scalar_type == "boolean":
        return "true" if value else "false"
    if scalar_type in BEHAVIOR_ENUM_VALUES:
        return (
            "'" + str(value).replace("'", "''") + "'::" + scalar_type
        )
    raise GuardError(f"unsupported behavioral scalar type: {scalar_type!r}")


ROLE_TABLE_GRANTS_RELATION = "information_schema.role_table_grants"
ROLE_COLUMN_GRANTS_RELATION = "information_schema.role_column_grants"
# #7602: the two role_*_grants views list only grants whose grantor or grantee
# is a role the verifier itself belongs to, so a present grant read as 0 rows
# (and an expected 0 passed blindly). #7622: has_table_privilege() is not a
# substitute -- it counts PUBLIC and inherited privilege as the named role's own
# grant. So read the ACL entries themselves, by grantee: same columns, direct
# grants only, no visibility filter. PUBLIC has no pg_roles row (OID 0) and is
# named 'PUBLIC' as information_schema names it. A NULL relacl means the
# built-in owner default, which acldefault() supplies.
_ACL_GRANTEE_SQL = (
    "case when acl.grantee = 0 then 'PUBLIC' else r.rolname::text end as grantee, "
    "n.nspname::text as table_schema, c.relname::text as table_name"
)
_ACL_RELATIONS_SQL = (
    "from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace"
)
_RELATION_ACL_SQL = (
    "pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner)))"
)
ROLE_TABLE_GRANTS_ACL_SQL = (
    "(select distinct " + _ACL_GRANTEE_SQL + ", acl.privilege_type "
    + _ACL_RELATIONS_SQL + " cross join lateral " + _RELATION_ACL_SQL + " acl "
    "left join pg_catalog.pg_roles r on r.oid = acl.grantee "
    "where c.relkind in ('r','v','m','f','p')) role_table_grants"
)
# A column is granted either on the column itself (attacl) or through a
# table-wide grant of a privilege that applies to columns.
ROLE_COLUMN_GRANTS_ACL_SQL = (
    "(select distinct " + _ACL_GRANTEE_SQL + ", a.attname::text as column_name, "
    "acl.privilege_type "
    + _ACL_RELATIONS_SQL + " join pg_catalog.pg_attribute a "
    "on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped "
    "cross join lateral (select * from pg_catalog.aclexplode(a.attacl) "
    "union all select * from " + _RELATION_ACL_SQL + ") acl "
    "left join pg_catalog.pg_roles r on r.oid = acl.grantee "
    "where c.relkind in ('r','v','m','f','p') "
    "and acl.privilege_type in ('SELECT','INSERT','UPDATE','REFERENCES')) role_column_grants"
)
_ROLE_TABLE_GRANTS_COLUMNS = frozenset({"grantee", "table_schema", "table_name", "privilege_type"})
ACL_GRANT_SOURCES: dict[str, tuple[str, frozenset[str]]] = {
    ROLE_TABLE_GRANTS_RELATION: (ROLE_TABLE_GRANTS_ACL_SQL, _ROLE_TABLE_GRANTS_COLUMNS),
    ROLE_COLUMN_GRANTS_RELATION: (
        ROLE_COLUMN_GRANTS_ACL_SQL, _ROLE_TABLE_GRANTS_COLUMNS | {"column_name"}
    ),
}


def build_behavior_sql(checks: list[dict]) -> str:
    """Build one SELECT from typed assertions. Sidecars cannot supply SQL."""
    if not checks:
        raise GuardError("cannot build behavioral SQL without checks")
    rows: list[str] = []
    for check in checks:
        if check.get("superseded_by"):
            # Issue #2029: superseded by a later version in the same ordered
            # batch, so its intermediate expectation is deliberately not run
            # against the final state. It stays visible in the report.
            continue
        check_id = check["id"].replace("'", "''")
        expected = check["expected_count"]
        if check["kind"] == "catalog_contract":
            contract = check["contract"]
            expression = CATALOG_CONTRACTS.get(contract)
            if expression is None:
                raise GuardError(f"refusing unknown catalog contract: {contract!r}")
            rows.append(
                "select '" + check_id + "'::text as id, "
                + "case when (" + expression + ") then 1 else 0 end::bigint as actual_count, "
                + str(expected) + "::bigint as expected_count"
            )
            continue
        if check["kind"] == "catalog_absence":
            # Issue #2043 item 2: assert the object is genuinely NOT there. The
            # name is re-validated against the same closed charsets the loader
            # enforces, because it is interpolated into the probe -- the same
            # re-assertion `relation` and `column` get above the loop.
            object_name = check["object"]
            if not isinstance(object_name, str) or not (
                ABSENCE_ROUTINE_RE.fullmatch(object_name)
                or ABSENCE_RELATION_RE.fullmatch(object_name)
            ):
                raise GuardError(f"refusing unsafe absence object: {object_name!r}")
            probe = (
                f"to_regprocedure('{object_name}') is null"
                if ABSENCE_ROUTINE_RE.fullmatch(object_name)
                else f"to_regclass('{object_name}') is null"
            )
            rows.append(
                "select '" + check_id + "'::text as id, "
                + "case when (" + probe + ") then 1 else 0 end::bigint as actual_count, "
                + str(expected) + "::bigint as expected_count"
            )
            continue
        relation = check["relation"]
        if not re.fullmatch(r"[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*", relation):
            raise GuardError(f"refusing unsafe behavioral relation: {relation!r}")
        predicates: list[str] = []
        for filt in check["filters"]:
            column = filt["column"]
            if not ROLE_RE.fullmatch(column):
                raise GuardError(f"refusing unsafe behavioral column: {column!r}")
            predicates.append(
                f'{column} = {_typed_sql_literal(filt["equals"], filt["type"])}'
            )
        source = relation
        if relation in ACL_GRANT_SOURCES:
            source, supported = ACL_GRANT_SOURCES[relation]
            unsupported = sorted({f["column"] for f in check["filters"]} - supported)
            if unsupported:
                raise GuardError(
                    f"refusing {relation.split('.')[1]} filter column(s) {unsupported}; "
                    f"supported: {sorted(supported)}"
                )
        rows.append(
            "select '" + check_id + "'::text as id, count(*)::bigint as actual_count, "
            + str(expected) + "::bigint as expected_count from " + source
            + " where " + " and ".join(predicates)
        )
    if not rows:
        # Unreachable while the last assertion for an object is never marked
        # superseded (a non-empty check list always keeps at least one), but a
        # silent empty UNION is broken SQL that would surface as a confusing
        # query error -- refuse it by name instead.
        raise GuardError(
            "cannot build behavioral SQL: every check is superseded by a later "
            "version in this batch"
        )
    return (
        "select jsonb_build_object('behavior_checks', coalesce(jsonb_agg("
        "jsonb_build_object('id', q.id, 'actual_count', q.actual_count, "
        "'expected_count', q.expected_count) order by q.id), '[]'::jsonb)) as report "
        "from (" + " union all ".join(rows) + ") q;"
    )


def split_statements(text: str) -> list[str]:
    """Split already-stripped SQL on `;`.

    Safe ONLY because `strip_sql` has already removed comments, blanked string
    literals and removed dollar-quoted bodies -- so no semicolon inside any of
    those survives to split on. Do not call this on raw SQL.
    """
    return [part for part in text.split(";") if part.strip()]


def _roles_in(statement: str) -> set[str]:
    match = GRANT_ROLES_RE.search(statement)
    if not match:
        return set()
    found: set[str] = set()
    for token in match.group(1).split(","):
        name = token.strip()
        # `group x`, `current_user`, `session_user` and anything that is not a
        # plain lowercase identifier are dropped rather than guessed at.
        if name.startswith("group "):
            name = name[len("group ") :].strip()
        if name in {"current_user", "session_user", ""}:
            continue
        if ROLE_RE.fullmatch(name):
            found.add(name)
    return found


def parse_default_privileges(
    statement: str, source: str
) -> tuple[list[PrivilegeExpectation], list[str]]:
    """`alter default privileges` -> expectations against `pg_default_acl`.

    CONSERVATIVE IN TWO PLACES, both load-bearing:

      * No `for role` -> the rule is keyed on the EXECUTING role, which this
        script cannot know from the text. Recorded as unassertable, never
        guessed. (20260810180000 states `for role postgres` explicitly, for the
        same reason its own header gives.)
      * No `in schema` -> the rule is database-wide across every schema the role
        creates in. Also recorded, not guessed.
    """
    notes: list[str] = []
    match = ADP_ACTION_RE.search(statement)
    if not match:
        return [], [f"unparseable `alter default privileges`: `{statement.strip()}`"]
    action, raw_privs, what, _direction, raw_roles = match.groups()

    role_match = ADP_FOR_ROLE_RE.search(statement)
    schema_match = ADP_IN_SCHEMA_RE.search(statement)
    if not role_match:
        return [], [
            "`alter default privileges` without `for role` names the EXECUTING "
            "role, which cannot be read from the file: "
            f"`{statement.strip()}`"
        ]
    if not schema_match:
        return [], [
            "`alter default privileges` without `in schema` applies across every "
            f"schema and is not modelled: `{statement.strip()}`"
        ]

    privileges, priv_note = _split_privileges(raw_privs)
    if priv_note:
        return [], [priv_note]
    grantees = _split_grantees(raw_roles)
    if not grantees:
        return [], [f"no readable grantee in: `{statement.strip()}`"]

    objtype = DEFACL_OBJTYPES[what]
    expectations: list[PrivilegeExpectation] = []
    for defacl_role in sorted(_roles_in(f"to {role_match.group(1)}")):
        for schema in sorted(_roles_in(f"to {schema_match.group(1)}")):
            for grantee in sorted(grantees):
                expectations.append(
                    PrivilegeExpectation(
                        kind="default_acl",
                        target=f"{schema}|{defacl_role}",
                        grantee=grantee,
                        privileges=privileges,
                        expect_held=action == "grant",
                        source=source,
                        objtype=objtype,
                    )
                )
    if not expectations:
        notes.append(f"no readable role/schema in: `{statement.strip()}`")
    return expectations, notes


def split_routine_acl_targets(raw: str) -> list[str]:
    """Split only commas outside argument lists; qualified types are not routines."""
    out, start, depth = [], 0, 0
    for i, char in enumerate(raw):
        if char == "(": depth += 1
        elif char == ")": depth -= 1
        elif char == "," and depth == 0:
            out.append(raw[start:i].strip()); start = i + 1
        if depth < 0: return []
    if depth: return []
    out.append(raw[start:].strip())
    return out


def normalize_function_acl_signature(signature: str) -> tuple[str | None, str | None]:
    """Normalize supported GRANT input names/modes without guessing type search_path.

    Unknown unqualified custom types and complex type spellings are explicitly
    unassertable, never mapped to another overload or represented as a success.
    A supported exact signature that resolves to no routine remains a hard FAIL.
    """
    # `(?s)` (issue #5514): a routine signature wrapped across lines carries the
    # same meaning as the collapsed form, and the argument loop below already
    # whitespace-normalizes each type.
    match = re.fullmatch(rf"(?s)\s*{QUALIFIED}\s*\((.*)\)\s*", signature)
    if not match: return None, "routine signature syntax is outside the conservative type lexer"
    arguments = match.group(3)
    builtin = set("bigint int8 bigserial serial8 bit bool boolean bytea char character cidr date decimal float float4 float8 double inet int int2 int4 integer interval json jsonb macaddr macaddr8 money name numeric oid real record regclass regcollation regconfig regdictionary regnamespace regoper regoperator regproc regprocedure regrole regtype serial serial2 serial4 smallint smallserial text time timestamp timestamptz timetz tsquery tsvector uuid varchar varbit void xml anyelement anyarray anynonarray anyenum anyrange anymultirange anycompatible anycompatiblearray anycompatiblenonarray anycompatiblerange anycompatiblemultirange".split())
    multiword = {"double precision", "character varying", "bit varying", "time with time zone", "time without time zone", "timestamp with time zone", "timestamp without time zone"}
    normalized = []
    if not arguments.strip(): return f"{match.group(1)}.{match.group(2)}()", None
    for raw in split_routine_acl_targets(arguments):
        value = " ".join(raw.split())
        mode = re.match(r"^(inout|in|out|variadic)\s+", value)
        if mode:
            value = value[mode.end():]
            if mode.group(1) == "out": continue
        # Parenthesized type modifiers and quoted forms require a SQL parser;
        # the current lexer must not call to_regprocedure with invalid input.
        # (`numeric(10,2)` is unassertable here on purpose; the ALTER path still
        # derives family existence for it. #4776.)
        if any(c in value for c in '()"'):
            return None, "complex or quoted routine argument types need explicit catalog evidence"
        words = value.split()
        # GRANT argument names are ignored by PostgreSQL identity. A complete
        # builtin multiword type is not an argument name followed by a type.
        base = re.sub(r"(?:\[\])+$", "", value)
        if len(words) > 1 and base not in multiword:
            value = " ".join(words[1:])
            base = re.sub(r"(?:\[\])+$", "", value)
        if not (base in builtin or base in multiword or re.fullmatch(r"[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*", base)):
            return None, "unqualified custom routine type depends on an unproved migration search_path"
        normalized.append(value)
    return f"{match.group(1)}.{match.group(2)}(" + ",".join(normalized) + ")", None


def parse_grant_statement(
    statement: str, source: str
) -> tuple[list[PrivilegeExpectation], set[str], set[str], list[str]]:
    """`grant`/`revoke` -> expectations, plus the relations and functions named.

    Returns (expectations, relations, functions, notes). `all tables in schema`,
    `on schema`, `on database` and sequences are NOT modelled: each names
    something whose membership or ACL this module does not read, and inventing
    it is the mis-parse that costs a correct apply a red tick.
    """
    notes: list[str] = []
    match = GRANT_STATEMENT_RE.match(statement)
    if not match:
        return [], set(), set(), [f"unparseable grant/revoke: `{statement.strip()}`"]
    action, raw_privs, raw_objects, _direction, raw_roles = match.groups()

    privileges, priv_note = _split_privileges(raw_privs)
    if priv_note:
        notes.append(priv_note)
    grantees = _split_grantees(raw_roles)
    if not grantees:
        notes.append(f"no readable grantee in: `{statement.strip()}`")

    relations: set[str] = set()
    functions: set[str] = set()
    expectations: list[PrivilegeExpectation] = []
    objects = raw_objects.strip()

    routine_match = ROUTINE_OBJECT_RE.match(objects)
    if routine_match:
        routine_rows = [re.fullmatch(rf"(?s)\s*{QUALIFIED}\s*(\(.*\))?\s*", part) for part in split_routine_acl_targets(routine_match.group(1))]
        if not routine_rows or any(row is None for row in routine_rows):
            return [], set(), set(), notes + ["unreadable routine target list: `" + statement.strip() + "`"]
        # Preserve each literal argument list. PostgreSQL resolves type aliases
        # to OIDs; an overload's family name cannot identify a revoke target.
        names = [f"{m.group(1)}.{m.group(2)}" for m in routine_rows]
        routine_targets = [(f"{m.group(1)}.{m.group(2)}", m.group(3)) for m in routine_rows]
        if not names:
            notes.append(f"unreadable routine name in: `{statement.strip()}`")
        functions |= set(names)
        kind, objtype = "function", "f"
        targets = names
    elif re.match(r"^\s*all\s+", objects) or re.match(
        r"^\s*(schema|database|sequence|foreign|large|tablespace|domain|type|language)\b",
        objects,
    ):
        return (
            [],
            set(),
            set(),
            notes
            + [
                "object class not modelled by this lexer, so it is recorded and "
                f"NOT asserted: `{statement.strip()}`"
            ],
        )
    else:
        targets = []
        for part in objects.split(","):
            plain = PLAIN_OBJECT_RE.match(part)
            if not plain:
                notes.append(
                    f"unreadable object `{part.strip()}` in: `{statement.strip()}`"
                )
                continue
            targets.append(f"{plain.group(1)}.{plain.group(2)}")
        relations |= set(targets)
        kind, objtype = "relation", "r"

    if privileges and grantees:
        for target, signature_args in (routine_targets if routine_match else [(t, None) for t in targets]):
            for grantee in sorted(grantees):
                expectations.append(
                    PrivilegeExpectation(
                        kind=kind,
                        target=target,
                        grantee=grantee,
                        privileges=privileges,
                        expect_held=action == "grant",
                        source=source,
                        objtype=objtype,
                        function_signature=(target + signature_args if signature_args is not None else None),
                    )
                )
    return expectations, relations, functions, notes


def read_noop_declaration(raw: str, version: str) -> dict | None:
    """The one honest way a migration says "I name no catalog object".

    ISSUE #790 POINT 3. A pure-data migration really does touch nothing this
    module can read, and a silent pass there would rebuild the exact failure
    class the enforcing gate exists to remove. So the migration DECLARES it, in
    its own text, in the pull request where a human reviews it:

        -- catalog-verification: no-op <reason, at least 20 characters>

    THE DECLARATION IS NOT TAKEN ON TRUST. Every statement in the file must then
    be data-shaped (or a `do` block whose body carries no catalog DDL or dynamic
    SQL -- see `pure_data_offenders`); one `create`, one `grant`, one hidden
    `execute` and the claim is REJECTED and the run still fails. It is therefore
    not a bypass flag: it cannot excuse a privilege migration, and it cannot be
    aimed at a migration id from outside the file.
    """
    match = NOOP_DECLARATION_RE.search(raw)
    if not match:
        return None
    reason = match.group("reason").strip()
    # Issue #805: the head keyword is necessary but NOT sufficient. A statement
    # whose head is data-shaped can still write the system catalog, execute SQL
    # through dblink, or switch the executing principal; a `do` body can hide
    # any of that from the statement lexer. Each offender carries the reason it
    # was rejected, so the refusal names what it found.
    offenders = pure_data_offenders(raw)
    if len(reason) < 20:
        return {
            "version": version,
            "reason": reason,
            "accepted": False,
            "rejected_because": (
                "the declared reason is shorter than 20 characters, so it is not "
                "a reason a reviewer can act on"
            ),
        }
    if offenders:
        return {
            "version": version,
            "reason": reason,
            "accepted": False,
            "rejected_because": (
                "the file declares itself a pure-data no-op but contains "
                f"{len(offenders)} non-data statement(s): {offenders}"
            ),
        }
    return {
        "version": version,
        "reason": reason,
        "accepted": True,
        "statements_checked": len(split_statements(strip_sql(raw))),
    }


def _strip_sql_comments(raw: str) -> str:
    """Remove line (--) and block comment markers, preserving single-quoted
    string literals and dollar-quoted bodies.

    Used ONLY for dynamic-ACL extraction (which reads raw text that strip_sql
    would blank). It does NOT blank string literals (the format strings ARE
    string literals) and does NOT remove dollar-quoted bodies. Comment removal
    prevents a stray keyword inside a comment from masquerading as a do-block
    boundary -- the same trap that bit strip_sql.
    """
    result: list[str] = []
    i, n = 0, len(raw)
    in_str = False
    while i < n:
        c = raw[i]
        if in_str:
            result.append(c)
            if c == "'":
                if i + 1 < n and raw[i + 1] == "'":
                    result.append(c)
                    i += 2
                    continue
                in_str = False
            i += 1
        elif c == "'":
            in_str = True
            result.append(c)
            i += 1
        elif c == "-" and i + 1 < n and raw[i + 1] == "-":
            while i < n and raw[i] != "\n":
                i += 1
        elif c == "/" and i + 1 < n and raw[i + 1] == "*":
            i += 2
            while i + 1 < n and not (raw[i] == "*" and raw[i + 1] == "/"):
                i += 1
            i += 2
        else:
            result.append(c)
            i += 1
    return "".join(result)


def _read_single_quoted(text: str, pos: int) -> tuple[str, int] | None:
    """Read a single-quoted string literal starting at text[pos].

    Handles doubled quotes. Returns (content, pos_after) or None.
    """
    n = len(text)
    if pos >= n or text[pos] != "'":
        return None
    pos += 1
    chars: list[str] = []
    while pos < n:
        if text[pos] == "'":
            if pos + 1 < n and text[pos + 1] == "'":
                chars.append("'")
                pos += 2
                continue
            return "".join(chars), pos + 1
        chars.append(text[pos])
        pos += 1
    return None


def _collect_array_literals(text: str) -> list[str]:
    """Collect single-quoted string values from array-literal content.

    text starts immediately after 'array['. Reading stops at ']'.
    Non-string tokens are skipped; only string literals become values.
    """
    values: list[str] = []
    i, n = 0, len(text)
    while i < n:
        while i < n and text[i] in " \t\n\r,":
            i += 1
        if i >= n or text[i] == "]":
            break
        if text[i] == "'":
            parsed = _read_single_quoted(text, i)
            if parsed is None:
                break
            values.append(parsed[0])
            i = parsed[1]
        else:
            i += 1
    return values


def _resolve_foreach_arrays(body: str) -> dict[str, list[str]]:
    """Map PL/pgSQL variables in a do-block to concrete string values.

    Recognises array assignments (name := array[...]) and foreach loops
    (foreach var in array <source> loop). Sources may be named variables,
    inline array[...] literals, or concatenations (a || b) of resolved arrays.
    Query-driven or unrecognised sources are simply absent from the map.
    """
    known: dict[str, list[str]] = {}

    def resolve_source(source: str) -> list[str] | None:
        source = source.strip()
        inline = re.match(r"array\s*\[", source, re.IGNORECASE)
        if inline:
            return _collect_array_literals(source[inline.end():])
        if source.lower() in known:
            return known[source.lower()]
        concat = re.match(r"\(?\s*(\w+)\s*\|\|\s*(\w+)\s*\)?$", source)
        if concat:
            a = known.get(concat.group(1).lower())
            b = known.get(concat.group(2).lower())
            if a is not None and b is not None:
                return a + b
        return None

    for match in DYNAMIC_ARRAY_TYPED_RE.finditer(body):
        name = match.group(1).lower()
        vals = _collect_array_literals(body[match.end():])
        if vals:
            known[name] = vals
    for match in DYNAMIC_ARRAY_BARE_RE.finditer(body):
        name = match.group(1).lower()
        if name in known:
            continue
        vals = _collect_array_literals(body[match.end():])
        if vals:
            known[name] = vals
    for match in DYNAMIC_FOREACH_RE.finditer(body):
        var = match.group(1).lower()
        resolved = resolve_source(match.group(2))
        if resolved is not None:
            known[var] = resolved
    return known


def parse_dynamic_acl(
    raw: str, source: str
) -> tuple[list[PrivilegeExpectation], set[str], set[str], list[str]]:
    """Read grant/revoke issued dynamically via execute format(...) inside
    do-blocks.

    strip_sql removes dollar-quoted bodies, so a privilege change living inside
    a do-block is invisible to the plain-statement pass. This function reads the
    RAW text, finds execute-format grant/revoke calls, resolves the format
    argument to concrete values from the array literal feeding its foreach loop,
    and returns the same shape as parse_grant_statement for drop-in integration.

    CONSERVATIVE -- three refusal points:
      * The format string must be a grant/revoke with at most one placeholder.
      * The placeholder argument must trace to a static array literal.
      * The substituted statement is parsed by the SAME parse_grant_statement,
        inheriting every guard there.
    """
    expectations: list[PrivilegeExpectation] = []
    relations: set[str] = set()
    functions: set[str] = set()
    notes: list[str] = []

    cleaned = _strip_sql_comments(raw)
    for body_match in DYNAMIC_DO_BODY_RE.finditer(cleaned):
        body = body_match.group(2)
        var_values = _resolve_foreach_arrays(body)

        for fmt_head in DYNAMIC_EXEC_FMT_RE.finditer(body):
            pos = fmt_head.end()
            parsed = _read_single_quoted(body, pos)
            if parsed is None:
                continue
            fmt, pos = parsed
            fmt_text = fmt.strip()
            if not DYNAMIC_GRANT_HEAD_RE.match(fmt_text):
                continue

            while pos < len(body) and body[pos] in " \t\n\r":
                pos += 1
            if pos < len(body) and body[pos] == ",":
                pos += 1
            arg_start = pos
            depth = 0
            while pos < len(body):
                if body[pos] == "(":
                    depth += 1
                elif body[pos] == ")":
                    if depth == 0:
                        break
                    depth -= 1
                pos += 1
            args_text = body[arg_start:pos].strip()
            args = [a.strip() for a in args_text.split(",") if a.strip()]
            n_placeholders = len(DYNAMIC_PLACEHOLDER_RE.findall(fmt))

            if n_placeholders == 0:
                found, rels, fns, grant_notes = parse_grant_statement(
                    fmt_text, source
                )
                expectations.extend(found)
                relations |= rels
                functions |= fns
                notes.extend(grant_notes)
                continue

            if n_placeholders == 1 and len(args) == 1:
                values = var_values.get(args[0].lower())
                if values is None:
                    notes.append(
                        f"dynamic grant/revoke in a do-block: the format "
                        f"argument `{args[0]}` could not be resolved to "
                        f"concrete values, so it is recorded and NOT asserted: "
                        f"`execute format('{fmt_text}', {args_text})`"
                    )
                    continue
                for val in values:
                    substituted = fmt.replace("%s", val).replace("%I", val)
                    found, rels, fns, grant_notes = parse_grant_statement(
                        substituted.strip(), source
                    )
                    expectations.extend(found)
                    relations |= rels
                    functions |= fns
                    notes.extend(grant_notes)
            else:
                notes.append(
                    f"dynamic grant/revoke with {n_placeholders} format "
                    f"placeholder(s) and {len(args)} argument(s) is not "
                    f"modelled: `execute format('{fmt_text}', {args_text})`"
                )

    return expectations, relations, functions, notes


_DQ_TOKEN_RE = re.compile(r'"(?:[^"]|"")*"')


def _case_folded_sql(raw: str) -> str:
    """`strip_sql`, but a quoted identifier keeps its case (#6716).

    Postgres folds unquoted identifiers to lower case and keeps quoted ones
    verbatim. A fully lowercased text turns `core."merchGroupRepairJournal"`
    into a name that does not exist, so the post-apply check reported a
    successful apply as missing its table. Quoted tokens that are already
    plain lowercase identifiers are unquoted so existing patterns still match.
    """
    text = strip_sql(raw, keep_case=True)
    out: list[str] = []
    last = 0
    for match in _DQ_TOKEN_RE.finditer(text):
        out.append(text[last:match.start()].lower())
        token = match.group(0)
        inner = token[1:-1]
        out.append(inner if re.fullmatch(IDENT, inner) else token)
        last = match.end()
    out.append(text[last:].lower())
    return "".join(out)


def derive_targets(migrations: dict[str, Path], allowlist: list[str]) -> Targets:
    """Read the allowlisted migration files and list what to go and look at.

    CONSERVATIVE BY CONSTRUCTION. It recognises only plainly-written
    `schema.object` identifiers at the head of a statement. When it cannot tell,
    it stays silent -- a wrong object list that reads as verified is worse than
    a short one, and this repo has twice been bitten by a lexer that claimed too
    much (a `$$` inside a comment; prose inside a string literal).
    """
    tables: set[str] = set()
    views: set[str] = set()
    rls: set[str] = set()
    functions: set[str] = set()
    roles: set[str] = set(ALWAYS_PROBED_ROLES)
    seeded: set[str] = set()
    change_types: set[str] = set()
    optional: set[str] = set()
    privileges: list[PrivilegeExpectation] = []
    notes: list[str] = []
    noop: dict | None = None
    pure_versions: list[str] = []
    pure_rejections: dict[str, list[str]] = {}
    indexes: set[tuple[str, str]] = set()
    schema_rename_pairs: set[tuple[str, str]] = set()
    schema_comments: dict[str, str | None] = {}
    settings: dict[tuple[str, str | None, str], tuple[str, str | None, str, str]] = {}
    batch_statements: list[str] = []
    extensions: set[str] = set()
    dropped_schemas: set[str] = set()
    column_types: dict[tuple[str, str, str], str] = {}

    for version in allowlist:
        path = migrations.get(version)
        if path is None:
            raise GuardError(f"unknown migration version: {version}")
        raw = path.read_text(encoding="utf-8")
        # strip_sql deliberately blanks string literals, so schema comments
        # must be read from the comment-stripped raw text. This still avoids
        # matching prose in SQL comments while preserving the exact literal.
        for match in COMMENT_SCHEMA_RE.finditer(_strip_sql_comments(raw)):
            literal = match.group(2)
            schema_comments[match.group(1)] = (
                literal.replace("''", "'") if literal is not None else None
            )
        declaration = read_noop_declaration(raw, version)
        if declaration is not None and (noop is None or not declaration["accepted"]):
            noop = declaration
        # Issue #5932: is this file genuinely pure-data? Recorded per version so
        # the report can note a pure-data run instead of refusing it for
        # "proved nothing", and so a non-pure file keeps exactly that refusal.
        pure_offenders = pure_data_offenders(raw)
        if pure_offenders:
            pure_rejections[version] = pure_offenders
        else:
            pure_versions.append(version)
        text = _case_folded_sql(raw)
        batch_statements.extend(split_statements(text))
        # Case-preserving reading of every ALTER COLUMN TYPE, keyed by its
        # lowercased shape so the statement loop below can look it up.
        raw_column_types = {
            tuple(g.lower() for g in m.groups()): m.groups()
            for m in ALTER_COLUMN_TYPE_RAW_RE.finditer(_strip_sql_comments(raw))
        }
        for statement in split_statements(text):
            if match := DROP_SCHEMA_RE.match(statement):
                for name in match.group(1).split(","):
                    dropped_schemas.add(name.strip().strip('"'))
                change_types.add("drop schema")
                continue
            if DROP_SCHEMA_HEAD_RE.match(statement):
                change_types.add("drop schema")
                notes.append(
                    f"{version}: DROP SCHEMA was not safely parseable and was not "
                    f"silently accepted: `{statement.strip()[:240]}`"
                )
                continue
            if match := CREATE_EXTENSION_RE.match(statement):
                name = match.group(1) or match.group(2).lower()
                extensions.add(name)
                change_types.add("create extension")
                continue
            if CREATE_EXTENSION_HEAD_RE.match(statement):
                change_types.add("create extension")
                notes.append(
                    f"{version}: CREATE EXTENSION was not safely parseable and was not "
                    f"silently accepted: `{statement.strip()[:240]}`"
                )
                continue
            if match := ALTER_SCHEMA_RENAME_RE.match(statement):
                schema_rename_pairs.add((match.group(1), match.group(2)))
                change_types.add("alter schema rename")
                continue
            if ALTER_DEFAULT_PRIVILEGES_RE.match(statement):
                found, adp_notes = parse_default_privileges(statement, version)
                privileges.extend(found)
                notes.extend(adp_notes)
                change_types.add("alter default privileges")
                continue
            if match := CREATE_TABLE_RE.match(statement):
                name = f"{match.group(1)}.{match.group(2)}"
                if match.group(1) == "pg_temp":
                    notes.append(f"{version}: excluded session-temporary table `{name}` from durable catalog verification")
                else:
                    tables.add(name)
                change_types.add("create table")
                continue
            if match := CREATE_VIEW_RE.match(statement):
                views.add(f"{match.group(1)}.{match.group(2)}")
                change_types.add("create view")
                continue
            if match := CREATE_ROUTINE_RE.match(statement):
                name = f"{match.group(1)}.{match.group(2)}"
                if match.group(1) == "pg_temp":
                    notes.append(f"{version}: excluded session-temporary routine `{name}` from durable catalog verification")
                else:
                    functions.add(name)
                    # CREATE OR REPLACE rewrites proconfig from its own SET
                    # clauses; an earlier ALTER ... SET no longer describes it.
                    # Only this overload is rewritten (#4776).
                    arguments = match.group(3)
                    if arguments:
                        created_signature, _ = normalize_function_acl_signature(name + arguments)
                    else:
                        created_signature = None
                    if created_signature is not None:
                        settings = {
                            k: v for k, v in settings.items()
                            if k[:2] != (name, created_signature)
                        }
                    else:
                        settings = {k: v for k, v in settings.items() if k[0] != name}
                change_types.add("create routine")
                continue
            if match := ALTER_ROUTINE_SETTING_RE.match(statement):
                name = f"{match.group(1)}.{match.group(2)}"
                arguments, action, setting = match.group(3), match.group(4), match.group(5)
                rest = match.group(6) or ""
                functions.add(name)
                change_types.add("alter routine setting")
                # #4776: `SET SCHEMA x` moves the routine; it does not write
                # proconfig. (`SET schema TO|{=} ...` would be a GUC form.)
                if action == "set" and setting == "schema" and not re.match(r"\s*(?:to|=)\b", rest):
                    continue
                signature = None
                if arguments is not None:
                    signature, problem = normalize_function_acl_signature(name + arguments)
                    if signature is None:
                        notes.append(f"{version}: routine setting target `{name}{arguments}` is checked by family only: {problem}")
                # #4776: `SET x {TO|=} DEFAULT` removes the proconfig entry.
                if action == "set" and re.match(r"\s*(?:to|=)\s*default\b", rest):
                    action = "reset"
                if action == "reset" and signature is None:
                    # Bare or unnormalizable RESET cannot be pinned to one
                    # overload. Clear every expectation it may have wiped so a
                    # later assertion cannot demand a value already removed.
                    if setting == "all":
                        settings = {k: v for k, v in settings.items() if k[0] != name}
                    else:
                        settings = {
                            k: v for k, v in settings.items()
                            if not (k[0] == name and k[2] == setting)
                        }
                elif setting == "all":
                    settings = {k: v for k, v in settings.items() if k[:2] != (name, signature)}
                settings.pop((name, signature, setting), None)
                settings[(name, signature, setting)] = (name, signature, setting, action)
                continue
            if ALTER_ROUTINE_HEAD_RE.match(statement):
                change_types.add("alter routine")
                notes.append(
                    f"{version}: ALTER of a routine was not safely parseable and was not "
                    f"silently accepted: `{statement.strip()[:240]}`"
                )
                continue
            if match := CREATE_POLICY_RE.match(statement):
                rls.add(f"{match.group(1)}.{match.group(2)}")
                change_types.add("create policy")
                continue
            if match := INSERT_INTO_RE.match(statement):
                name = f"{match.group(1)}.{match.group(2)}"
                if match.group(1) == "pg_temp":
                    notes.append(f"{version}: excluded session-temporary seed target `{name}` from durable catalog verification")
                else:
                    seeded.add(name)
                change_types.add("insert into")
                continue
            if match := CREATE_INDEX_RE.match(statement):
                index_name = f"{match.group(4)}.{match.group(3)}"
                relation_name = f"{match.group(4)}.{match.group(5)}"
                indexes.add((index_name, relation_name))
                tables.add(relation_name)
                change_types.add("create index")
                continue
            if match := DROP_INDEX_RE.match(statement):
                dropped = f"{match.group(1)}.{match.group(2)}"
                before = len(indexes)
                indexes = {pair for pair in indexes if pair[0] != dropped}
                if len(indexes) != before:
                    notes.append(
                        f"{version}: dropped index `{dropped}` created earlier in this "
                        f"batch; it is no longer an expected object"
                    )
                change_types.add("drop index")
                continue
            if DROP_INDEX_HEAD_RE.match(statement):
                change_types.add("drop index")
                notes.append(
                    f"{version}: DROP INDEX was not safely parseable and was not "
                    f"silently accepted: `{statement.strip()[:240]}`"
                )
                continue
            if CREATE_INDEX_HEAD_RE.match(statement):
                change_types.add("create index")
                notes.append(
                    f"{version}: CREATE INDEX was not safely parseable and was not "
                    f"silently accepted: `{statement.strip()[:240]}`"
                )
                continue
            if match := ALTER_COLUMN_TYPE_RE.match(statement):
                key = tuple(g.lower() for g in match.groups())
                original = raw_column_types.get(key)
                if original is None:
                    notes.append(
                        f"{version}: ALTER COLUMN TYPE could not be re-read with its "
                        f"original case: `{statement.strip()[:240]}`"
                    )
                else:
                    schema, table, column, type_text = original
                    column_types[(_ident_name(schema), _ident_name(table), _ident_name(column))] = (
                        normalize_column_type(type_text)
                    )
                change_types.add("alter column type")
                continue
            if match := ALTER_TABLE_LOCATION_RE.match(statement):
                if_exists, source_schema, source_table, action, target = match.groups()
                source = f"{source_schema}.{source_table}"
                moving_schema = action.split()[0] == "set"
                target_schema, target_table = (
                    (target, source_table) if moving_schema else (source_schema, target)
                )
                destination = f"{target_schema}.{target_table}"
                # Each assertion follows the table's identity. A later
                # CREATE VIEW at the old name adds its own independent target.
                for names in (tables, views, rls, seeded, optional):
                    if source in names:
                        names.remove(source)
                        names.add(destination)
                (optional if if_exists else tables).add(destination)
                if not if_exists:
                    optional.discard(destination)
                for expectation in privileges:
                    if expectation.kind == "relation" and expectation.target == source:
                        expectation.target = destination
                for index, relation in tuple(indexes):
                    if relation == source:
                        indexes.remove((index, relation))
                        index_name = index.split(".", 1)[1]
                        indexes.add((f"{target_schema}.{index_name}", destination))
                for key in tuple(column_types):
                    if key[:2] == (_ident_name(source_schema), _ident_name(source_table)):
                        moved_key = (_ident_name(target_schema), _ident_name(target_table), key[2])
                        column_types[moved_key] = column_types.pop(key)
                change_types.add("alter table set schema" if moving_schema else "alter table rename")
                continue
            if match := ALTER_RELATION_RE.match(statement):
                kind, if_exists = match.group(1), match.group(2)
                name = f"{match.group(3)}.{match.group(4)}"
                change_types.add(f"alter {kind}")
                if if_exists:
                    # The migration itself tolerates the relation being absent,
                    # so requiring it here would be a false positive. Read it if
                    # it happens to be there; never fail on it.
                    optional.add(name)
                elif kind == "table":
                    # An ALTER names a relation that must exist afterwards,
                    # whether or not this batch created it.
                    tables.add(name)
                else:
                    # A view is not a table: keeping the distinction stops the
                    # blanket "every relation gets an RLS reading" rule from
                    # claiming row security on something that cannot have it.
                    views.add(name)
                if kind == "table" and ROW_SECURITY_RE.search(statement):
                    rls.add(name)
                continue
            if GRANT_RE.match(statement):
                change_types.add("grant/revoke")
                roles |= _roles_in(statement)
                if match := GRANT_OBJECT_RE.search(statement):
                    tables.add(f"{match.group(1)}.{match.group(2)}")
                found, rels, fns, grant_notes = parse_grant_statement(
                    statement, version
                )
                privileges.extend(found)
                tables |= rels
                functions |= fns
                notes.extend(grant_notes)
                for expectation in found:
                    if expectation.grantee != "PUBLIC":
                        roles.add(expectation.grantee)

        # DYNAMIC ACL (issue #822): grant/revoke issued through execute
        # format(...) inside do-blocks is invisible to strip_sql, which removes
        # dollar-quoted bodies. Read it from the raw text so a later REVOKE
        # (B3: 20260812020000) can reduce an earlier GRANT ALL
        # (B3: 20260729230000). The substituted statements go through the SAME
        # parse_grant_statement as the plain pass. Processed AFTER the plain
        # statements of this file because do-blocks conventionally follow the
        # plain SQL; across files the allowlist order is authoritative.
        dyn_found, dyn_rels, dyn_fns, dyn_notes = parse_dynamic_acl(raw, version)
        privileges.extend(dyn_found)
        tables |= dyn_rels
        functions |= dyn_fns
        notes.extend(dyn_notes)
        for expectation in dyn_found:
            if expectation.grantee != "PUBLIC":
                roles.add(expectation.grantee)

    # A view that also matched a table-shaped rule stays a view; `to_regclass`
    # covers both, and `relkind` in the report says which it really is.
    tables -= views
    # Every relation is worth an RLS reading -- RLS-on-with-zero-policies was the
    # single check the canary run could not confirm at all.
    rls |= tables
    schema_renames = {
        (source, destination, schema_comments.get(destination))
        for source, destination in schema_rename_pairs
    }
    # A batch of nothing but `comment on` still names real objects, so it can
    # prove something: the schema and its exact comment, or that the commented
    # relation or routine exists. Restricted to such a batch so that no other
    # migration gains a target; a comment on anything else stays unreadable and
    # the "proved nothing" refusal still applies.
    verified_schema_comments: dict[str, str | None] = {}
    if batch_statements and all(COMMENT_ON_RE.match(s) for s in batch_statements):
        verified_schema_comments = schema_comments
        for statement in batch_statements:
            if match := COMMENT_RELATION_RE.match(statement) or COMMENT_COLUMN_RE.match(statement):
                views.add(f"{match.group(1)}.{match.group(2)}")
            elif match := COMMENT_ROUTINE_RE.match(statement):
                functions.add(f"{match.group(1)}.{match.group(2)}")
    return Targets(
        tables,
        views,
        rls,
        functions,
        roles,
        seeded,
        optional,
        privileges=privileges,
        notes=notes,
        noop_declaration=noop,
        pure_data={"versions": sorted(pure_versions), "rejected": pure_rejections},
        indexes=indexes,
        column_types={k + (v,) for k, v in column_types.items()},
        schema_renames=schema_renames,
        function_settings=list(settings.values()),
        schema_comments=verified_schema_comments,
        change_types=change_types,
        extensions=extensions,
        dropped_schemas=dropped_schemas,
    )


def _render_function_settings(add, targets: Targets, data: dict) -> list[str]:
    """Check `alter routine ... set|reset` against `pg_proc.proconfig` (#4761).

    Only the setting NAME is asserted: strip_sql blanks literals, so the value is
    not compared. A SET whose name is absent, a RESET whose name is still present,
    or a literal signature that resolves to no routine is a HARD FAIL.
    """
    if not targets.function_settings:
        return []
    failures: list[str] = []
    families = {row.get("name"): row.get("overloads") or [] for row in data.get("functions") or []}
    oids = {row.get("signature"): row.get("oid") for row in data.get("function_setting_signatures") or []}
    add("## Routine settings (`pg_proc.proconfig`)")
    add("")
    add("| routine | statement | setting | proconfig | verdict |")
    add("| --- | --- | --- | --- | --- |")
    for family, signature, setting, action in targets.function_settings:
        overloads = families.get(family) or []
        label = signature or family
        if signature is not None:
            oid = oids.get(signature)
            overloads = [o for o in overloads if oid is not None and str(o.get("oid")) == str(oid)]
            if len(overloads) != 1:
                add(f"| `{label}` | {action} | `{setting}` | | **FAIL** |")
                failures.append(f"{label}: routine named by `alter ... {action} {setting}` does not resolve to exactly one overload")
                continue
        elif len(overloads) != 1:
            add(f"| `{label}` | {action} | `{setting}` | | RECORD |")
            continue
        config = [str(x) for x in overloads[0].get("config") or []]
        names = {entry.split("=", 1)[0] for entry in config}
        if action == "set":
            ok = setting in names
        elif setting == "all":
            ok = not config
        else:
            ok = setting not in names
        shown = ", ".join(f"`{x}`" for x in config) or "_none_"
        add(f"| `{label}` | {action} | `{setting}` | {shown} | {'PASS' if ok else '**FAIL**'} |")
        if not ok:
            failures.append(f"{label}: `alter ... {action} {setting}` applied but proconfig does not reflect it")
    add("")
    return failures


def diagnose_catalog_coverage(repo_root: Path, allowlist: list[str]) -> dict[str, Any]:
    """Read-only Phase 2 qualification entrypoint; verify() remains authoritative."""
    targets = derive_targets(local_migrations(repo_root), allowlist)
    payload = targets.as_dict()
    target_count = sum(len(value) for value in payload.values() if isinstance(value, list))
    covered = target_count > 0 or bool(targets.noop_declaration) or targets.pure_data_ok
    return {"status": "covered" if covered else "missing", "target_count": target_count, "noop_declaration": targets.noop_declaration, "pure_data": targets.pure_data}


def _sql_array(values: list[str]) -> str:
    for value in values:
        # Everything reaching here came out of the regexes above, which accept
        # only `[a-z_][a-z0-9_]*`. Re-asserted rather than assumed: this string
        # is interpolated into SQL, and a silent change to a regex upstream must
        # not turn into an injection downstream.
        for part in value.split("."):
            if not (ROLE_RE.fullmatch(part) or QUOTED_IDENT_RE.fullmatch(part)):
                raise GuardError(f"refusing to interpolate unsafe identifier: {value}")
    if not values:
        return "array[]::text[]"
    inner = ", ".join(f"'{value}'" for value in values)
    return f"array[{inner}]::text[]"


def _objtype_array(values: list[str]) -> str:
    """`pg_default_acl.defaclobjtype` codes. Uppercase `S` cannot use _sql_array.

    Checked against the closed set rather than a character class, for the same
    reason `_sql_array` re-asserts its identifiers: this string is interpolated
    into SQL.
    """
    allowed = set(DEFACL_OBJTYPES.values())
    for value in values:
        if value not in allowed:
            raise GuardError(f"refusing to interpolate unknown objtype: {value!r}")
    if not values:
        return "array[]::text[]"
    return "array[" + ", ".join(f"'{v}'" for v in values) + "]::text[]"


_SAFE_CATALOG_NAME_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_$ ]*")
_SAFE_TYPE_TEXT_RE = re.compile(r"[a-z][a-z0-9_ ]*(?:\([0-9,]+\))?[a-z ]*(?:\[\])?")


def _column_type_values(rows: list[tuple[str, str, str, str]]) -> str:
    """A VALUES list for the #6603 column-type reading, validated before use."""
    if not rows:
        return "(null::text, null::text, null::text, null::text)"
    out = []
    for schema, table, column, expected in rows:
        for part in (schema, table, column):
            if not _SAFE_CATALOG_NAME_RE.fullmatch(part):
                raise GuardError(f"refusing to interpolate unsafe identifier: {part!r}")
        if not _SAFE_TYPE_TEXT_RE.fullmatch(expected):
            raise GuardError(f"refusing to interpolate unsafe type: {expected!r}")
        out.append("(" + ", ".join(f"'{v}'" for v in (schema, table, column, expected)) + ")")
    return ", ".join(out)


def build_catalog_sql(targets: Targets) -> str:
    """One read-only statement returning the whole catalog reading as JSON.

    Uses the CATALOGS (`pg_class`, `pg_policy`, `pg_proc`) rather than the
    information_schema or the `pg_policies` view, because the catalogs are not
    filtered by the caller's privileges and this report must not silently shrink.
    """
    relations = _sql_array(targets.relations)
    rls_relations = _sql_array(targets.rls_relations)
    roles = _sql_array(targets.roles)
    functions = _sql_array(targets.functions)
    signatures = sorted({e.function_signature for e in targets.privileges if e.function_signature is not None})
    # Quoted SQL literals only; argument strings are never executed as SQL.
    signature_values = "array[" + ", ".join("'" + x.replace("'", "''") + "'" for x in signatures) + "]::text[]"
    normalized_signatures = [normalize_function_acl_signature(x)[0] for x in signatures]
    normalized_values = "array[" + ", ".join("NULL" if x is None else "'" + x.replace("'", "''") + "'" for x in normalized_signatures) + "]::text[]"
    setting_values = sorted({row[1] for row in targets.function_settings if row[1] is not None})
    setting_signatures = "array[" + ", ".join("'" + x.replace("'", "''") + "'" for x in setting_values) + "]::text[]"
    index_names = _sql_array([row[0] for row in targets.indexes])
    index_relations = _sql_array([row[1] for row in targets.indexes])
    schema_names = _sql_array(
        sorted(
            {name for source, destination, _ in targets.schema_renames for name in (source, destination)}
            | {name for name, _ in targets.schema_comments}
            | set(targets.dropped_schemas)
        )
    )
    extension_names = _sql_array(targets.extensions)
    column_type_rows = _column_type_values(targets.column_types)
    defacl = targets.default_acls
    defacl_schemas = _sql_array([row[0] for row in defacl])
    defacl_roles = _sql_array([row[1] for row in defacl])
    defacl_objtypes = _objtype_array([row[2] for row in defacl])
    return f"""
with defacl_target as (
  select * from unnest({defacl_schemas}, {defacl_roles}, {defacl_objtypes})
    as t(nspname, rolname, objtype)
),
index_target as (
  select * from unnest({index_names}, {index_relations})
    as t(index_name, relation_name)
),
rel as (
  select n as name, to_regclass(n) as oid from unnest({relations}) as n
),
rls as (
  select n as name, to_regclass(n) as oid from unnest({rls_relations}) as n
),
privs as (
  select unnest(
    array{list(BASE_PRIVILEGES)}::text[]
    || case when current_setting('server_version_num')::int >= 170000
            then array['{MAINTAIN_PRIVILEGE}']::text[]
            else array[]::text[] end
  ) as priv
),
probe_roles as (
  select r as role from unnest({roles}) as r
  where r = 'public' or exists (select 1 from pg_roles where rolname = r)
)
select jsonb_build_object(
  'server_version', current_setting('server_version'),
  'maintain_probed', current_setting('server_version_num')::int >= 170000,
  'checked_at', now(),
  -- Which probed roles actually EXIST. Without this, a grant expectation naming
  -- a role that is not there reads exactly like a role that holds nothing, and
  -- the two need different verdicts.
  'probe_roles', coalesce((
    select jsonb_agg(probe_roles.role order by probe_roles.role) from probe_roles
  ), '[]'::jsonb),
  'extensions', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', x.name,
      'exists', e.oid is not null,
      'version', e.extversion,
      'schema', en.nspname
    ) order by x.name)
    from unnest({extension_names}) as x(name)
    left join pg_extension e on e.extname = x.name
    left join pg_namespace en on en.oid = e.extnamespace
  ), '[]'::jsonb),
  'schemas', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', s.name,
      'exists', n.oid is not null,
      'comment', obj_description(n.oid, 'pg_namespace')
    ) order by s.name)
    from unnest({schema_names}) as s(name)
    left join pg_namespace n on n.nspname = s.name
  ), '[]'::jsonb),
  'column_types', coalesce((
    select jsonb_agg(jsonb_build_object(
      'schema', t.schema_name, 'table', t.table_name, 'column', t.column_name,
      'expected', t.expected,
      'schema_exists', n.oid is not null,
      'actual', case when a.attnum is null then null
        else format_type(a.atttypid, a.atttypmod) end
    ) order by t.schema_name, t.table_name, t.column_name)
    from (values {column_type_rows}) as t(schema_name, table_name, column_name, expected)
    left join pg_namespace n on n.nspname = t.schema_name
    left join pg_class c on c.relnamespace = n.oid and c.relname = t.table_name
    left join pg_attribute a on a.attrelid = c.oid and a.attname = t.column_name
      and a.attnum > 0 and not a.attisdropped
    where t.schema_name is not null
  ), '[]'::jsonb),
  'indexes', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', t.index_name,
      'relation', t.relation_name,
      'exists', c.oid is not null,
      'actual_relation', case when tc.oid is null then null
        -- Same spelling the migration reader uses: bare when plain lowercase,
        -- quoted otherwise (#6716).
        else case when tn.nspname ~ '^[a-z_][a-z0-9_]*$' then tn.nspname
                  else quote_ident(tn.nspname) end
          || '.' || case when tc.relname ~ '^[a-z_][a-z0-9_]*$' then tc.relname
                  else quote_ident(tc.relname) end end,
      'valid', i.indisvalid,
      'ready', i.indisready,
      'definition', case when c.oid is null then null else pg_get_indexdef(c.oid) end
    ) order by t.index_name)
    from index_target t
    -- to_regclass reads a quoted mixed-case name correctly (#6716).
    left join pg_class c on c.oid = to_regclass(t.index_name)
      and c.relkind = 'i'
    left join pg_index i on i.indexrelid = c.oid
    left join pg_class tc on tc.oid = i.indrelid
    left join pg_namespace tn on tn.oid = tc.relnamespace
  ), '[]'::jsonb),
  -- DEFAULT PRIVILEGES (issue #790). `alter default privileges` names no
  -- relation, so nothing above can see it. `pg_default_acl` is where its effect
  -- lands and is therefore where it is asserted.
  -- A MISSING ROW IS NOT "NO GRANTS": with no row, Postgres's built-in default
  -- applies, and for FUNCTIONS that is EXECUTE to PUBLIC. `row_exists` is
  -- reported so the assertion can tell those two states apart.
  'default_acl', coalesce((
    select jsonb_agg(jsonb_build_object(
      'schema', t.nspname,
      'defacl_role', t.rolname,
      'objtype', t.objtype,
      'role_exists', exists (select 1 from pg_roles r where r.rolname = t.rolname),
      'row_exists', d.defaclacl is not null,
      'acl_text', d.defaclacl::text,
      'acl', coalesce((
        select jsonb_agg(jsonb_build_object(
          'grantee', case when a.grantee = 0 then 'PUBLIC'
                          else a.grantee::regrole::text end,
          'privilege', a.privilege_type,
          'grantor', case when a.grantor = 0 then 'PUBLIC'
                          else a.grantor::regrole::text end
        ) order by a.grantee, a.privilege_type)
        from aclexplode(d.defaclacl) a), '[]'::jsonb)
    ) order by t.nspname, t.rolname, t.objtype)
    from defacl_target t
    left join pg_namespace n on n.nspname = t.nspname
    left join pg_default_acl d
      on d.defaclnamespace = n.oid
     and d.defaclobjtype::text = t.objtype
     and d.defaclrole = (select r.oid from pg_roles r where r.rolname = t.rolname)
  ), '[]'::jsonb),
  'relations', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', rel.name,
      'to_regclass', rel.oid::text,
      'relkind', (select c.relkind::text from pg_class c where c.oid = rel.oid),
      -- The OWNER always holds every privilege on its own relation, whatever the
      -- ACL says. A revoke aimed at the owner is a no-op in effect, so asserting
      -- it would fail every correct apply.
      'owner', (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = rel.oid),
      'reloptions', (select to_jsonb(c.reloptions) from pg_class c where c.oid = rel.oid)
    ) order by rel.name) from rel), '[]'::jsonb),
  'row_security', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', rls.name,
      'exists', rls.oid is not null,
      'relrowsecurity', (select c.relrowsecurity from pg_class c where c.oid = rls.oid),
      'relforcerowsecurity', (select c.relforcerowsecurity from pg_class c where c.oid = rls.oid),
      'policy_count', (select count(*) from pg_policy p where p.polrelid = rls.oid),
      'policies', (select coalesce(jsonb_agg(p.polname::text order by p.polname), '[]'::jsonb)
                     from pg_policy p where p.polrelid = rls.oid)
    ) order by rls.name) from rls), '[]'::jsonb),
  'effective_privileges', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', rel.name, 'role', probe_roles.role, 'privilege', privs.priv,
      'held', has_table_privilege(probe_roles.role, rel.oid, privs.priv)
    ) order by rel.name, probe_roles.role, privs.priv)
    from rel cross join probe_roles cross join privs
    where rel.oid is not null
      and has_table_privilege(probe_roles.role, rel.oid, privs.priv)), '[]'::jsonb),
  'acl', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', rel.name,
      -- aclexplode returns OID 0 for PUBLIC, never NULL, and `0::regrole::text`
      -- renders as a bare `-`. A grant to PUBLIC is exactly the drift class of
      -- #664/#649, so it must be searchable by name in the artifact.
      'grantee', case when a.grantee = 0 then 'PUBLIC'
                      else a.grantee::regrole::text end,
      'privilege', a.privilege_type,
      'grantor', case when a.grantor = 0 then 'PUBLIC'
                      else a.grantor::regrole::text end
    ) order by rel.name, a.grantee, a.privilege_type)
    from rel
    join pg_class c on c.oid = rel.oid
    cross join lateral aclexplode(c.relacl) a), '[]'::jsonb),
  'function_setting_signatures', coalesce((
    select jsonb_agg(jsonb_build_object('signature', signature,
      'oid', to_regprocedure(signature)::oid::text) order by signature)
    from unnest({setting_signatures}) as s(signature)
  ), '[]'::jsonb),
  'function_acl_signatures', coalesce((
    select jsonb_agg(jsonb_build_object('signature', signature,
      'oid', to_regprocedure(normalized_signature)::oid::text) order by signature)
    from unnest({signature_values}, {normalized_values}) as s(signature, normalized_signature)
  ), '[]'::jsonb),
  'functions', coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', f,
      'overloads', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'identity', p.oid::regprocedure::text,
          'oid', p.oid::text,
          'prokind', p.prokind::text,
          'owner', pg_get_userbyid(p.proowner),
          'has_definition', pg_get_functiondef(p.oid) is not null,
          'config', coalesce(to_jsonb(p.proconfig), '[]'::jsonb),
          -- FUNCTION PRIVILEGES (issue #697 review, H1). Without these the
          -- report showed a function existing with a readable definition and
          -- said NOTHING about whether its revoke took -- while a section
          -- headed "Functions" invites the reader to assume it was checked.
          -- 20260810090000's ENTIRE privilege payload is
          -- `revoke all on function plm.load_pmt_capture_chunk(...) from
          -- public, anon, authenticated`. 20260810020000 carries 14 more of
          -- the same shape, and 20260810030000 / 20260810130000 likewise.
          -- Whether a revoke took is a catalog fact -- that is the whole
          -- thesis of #697.
          --
          -- `proacl is null` means DEFAULT privileges, which for a function
          -- is `EXECUTE to PUBLIC`. That is the opposite of "no grants", and
          -- it is precisely the state a missing revoke leaves behind, so it
          -- is reported explicitly rather than rendered as an empty list.
          'acl_is_default', p.proacl is null,
          'acl', coalesce((
            select jsonb_agg(jsonb_build_object(
              'grantee', case when a.grantee = 0 then 'PUBLIC'
                              else a.grantee::regrole::text end,
              'privilege', a.privilege_type,
              'grantor', case when a.grantor = 0 then 'PUBLIC'
                              else a.grantor::regrole::text end
            ) order by a.grantee, a.privilege_type)
            from aclexplode(p.proacl) a), '[]'::jsonb),
          'execute_held_by', coalesce((
            select jsonb_agg(probe_roles.role order by probe_roles.role)
            from probe_roles
            where has_function_privilege(probe_roles.role, p.oid, 'EXECUTE')
          ), '[]'::jsonb)
        ) order by p.oid::regprocedure::text), '[]'::jsonb)
        from pg_proc p
        join pg_namespace ns on ns.oid = p.pronamespace
        where ns.nspname = split_part(f, '.', 1)
          and p.proname = split_part(f, '.', 2)
          and p.prokind in ('f', 'p')
      )
    ) order by f) from unnest({functions}) as f), '[]'::jsonb)
) as report
""".strip()


def build_row_count_sql(seeded: list[str]) -> str:
    """Row counts for seeded relations.

    A SEPARATE query on purpose. `select count(*) from sch.tab` cannot be driven
    off an array without dynamic SQL, so each name is emitted literally -- and a
    single missing relation would then take the WHOLE report down with a 42P01.
    Isolating it means a missing table costs the row counts, not the privileges
    and RLS readings, which are the evidence the licensor batches actually need.
    """
    if not seeded:
        return ""
    _sql_array(seeded)  # identifier safety re-assertion
    branches = " union all ".join(
        f"select '{name}'::text as name, (select count(*) from {name})::bigint as rows"
        for name in seeded
    )
    return f"select jsonb_agg(x order by x.name) as report from ({branches}) x"


def run_query(project_ref: str, token: str, sql: str, api: str = MANAGEMENT_API):
    """POST a single read-only statement to the Management API query endpoint.

    `read_only: true` is sent so the server, not this script's good intentions,
    is what forbids a write. If the endpoint rejects the field the caller is told
    LOUDLY -- it is never quietly dropped.
    """
    request = build_query_request(project_ref, token, sql, api)
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # str(exc) alone hid a Cloudflare edge ban (403 / error 1010) for a full
        # day on issue #709. The status AND the body are the evidence; a body
        # that cannot be read must never mask the original error.
        raise GuardError(
            f"HTTP {exc.code} from {request.full_url}: {read_error_body(exc)}"
        ) from exc


def build_query_request(
    project_ref: str, token: str, sql: str, api: str = MANAGEMENT_API
) -> urllib.request.Request:
    """Construct the Management API query request, headers included.

    Split out from `run_query` so the outgoing headers -- above all the
    User-Agent that keeps Cloudflare from banning us at the edge -- can be
    asserted in tests WITHOUT any network call.
    """
    url = f"{api.rstrip('/')}/v1/projects/{project_ref}/database/query"
    body = json.dumps({"query": sql, "read_only": True}).encode("utf-8")
    return urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
        },
        method="POST",
    )


def read_error_body(exc: urllib.error.HTTPError) -> str:
    """Best-effort decode of an HTTPError body; never raises."""
    try:
        raw = exc.read()
    except Exception as read_exc:  # noqa: BLE001 -- must not mask the real error
        return f"<response body unreadable: {read_exc!r}> ({exc})"
    if not raw:
        return f"<empty response body> ({exc})"
    try:
        text = raw.decode("utf-8", errors="replace")
    except Exception as decode_exc:  # noqa: BLE001
        return f"<response body undecodable: {decode_exc!r}> ({exc})"
    return text.strip()[:2000]


def extract_report(payload: object) -> object:
    """Pull the single `report` value out of whatever row shape comes back."""
    rows = payload
    if isinstance(rows, dict):
        for key in ("result", "data", "rows"):
            if isinstance(rows.get(key), list):
                rows = rows[key]
                break
    if not isinstance(rows, list) or not rows:
        raise GuardError("catalog query returned no rows")
    first = rows[0]
    if not isinstance(first, dict) or "report" not in first:
        raise GuardError(f"catalog query returned an unexpected shape: {first!r}")
    return first["report"]


def _acl_by_grantee(acl: list) -> dict[str, set[str]]:
    held: dict[str, set[str]] = {}
    for entry in acl or []:
        grantee = entry.get("grantee")
        if grantee is None:
            continue
        held.setdefault(str(grantee), set()).add(str(entry.get("privilege")).upper())
    return held


def _effective_for(held: dict[str, set[str]], grantee: str) -> set[str]:
    """What `grantee` ends up with, PUBLIC included.

    A privilege granted to PUBLIC is held by every role, so a revoke aimed at one
    role that leaves the PUBLIC grant standing has NOT achieved its end state.
    Folding PUBLIC in here is what makes that visible instead of passing.
    """
    return set(held.get(grantee, set())) | set(held.get("PUBLIC", set()))


def assert_privileges(
    targets: Targets, data: dict
) -> tuple[list[tuple[str, str, str]], list[str]]:
    """Turn each derived expectation into a PASS / FAIL / RECORD verdict.

    ISSUE #790 POINTS 1, 2 AND 4. Before this, privileges were EVIDENCE ONLY --
    the report printed an ACL string and left a human to decide. For a
    grant/revoke/default-privilege migration the expected end state is knowable
    (20260810180000 asserts it internally in its own D2 block), so the lane
    asserts it externally too.

    RECORD, never FAIL, in exactly the places where the catalog cannot answer the
    question asked: an owner (who holds everything regardless of ACL), an
    ambiguous grant across multiple overloads, and an object the lexer did not
    read. Those are recorded WITH THEIR REASON; none of them is silent.
    """
    rows: list[tuple[str, str, str]] = []
    failures: list[str] = []
    maintain = bool(data.get("maintain_probed"))
    probe_roles = {str(r) for r in (data.get("probe_roles") or [])} | {"PUBLIC"}

    relations = {row.get("name"): row for row in (data.get("relations") or [])}
    functions = {row.get("name"): row for row in (data.get("functions") or [])}
    signature_oids = {r.get("signature"): r.get("oid") for r in data.get("function_acl_signatures") or []}
    def privilege_target(expectation):
        if expectation.function_signature is not None:
            return ("oid", str(signature_oids.get(expectation.function_signature))) if signature_oids.get(expectation.function_signature) else ("unresolved", expectation.function_signature)
        overloads = (functions.get(expectation.target) or {}).get("overloads") or []
        if expectation.kind == "function" and len(overloads) == 1 and overloads[0].get("oid") is not None:
            return ("oid", str(overloads[0]["oid"]))
        return ("name", expectation.target)
    effective: dict[tuple[str, str], set[str]] = {}
    for row in data.get("effective_privileges") or []:
        # `probe_roles` probes the pseudo-role under its literal lowercase name
        # `public`, while `PrivilegeExpectation` normalises the grantee to
        # `PUBLIC`. Normalise here too, or the two keys never meet: a revoke
        # from PUBLIC that did NOT take reads PASS, and a grant to PUBLIC that
        # DID take reads FAIL.
        role = str(row.get("role"))
        key = (
            str(row.get("name")),
            "PUBLIC" if role.lower() == "public" else role,
        )
        effective.setdefault(key, set()).add(str(row.get("privilege")).upper())
    defacl = {
        (str(r.get("schema")), str(r.get("defacl_role")), str(r.get("objtype"))): r
        for r in (data.get("default_acl") or [])
    }

    def verdict(expectation, status: str, detail: str) -> None:
        rows.append((expectation.describe(), status, detail))
        if status == "FAIL":
            failures.append(f"{expectation.describe()} — {detail}")

    # LAST STATEMENT WINS, per single privilege. A batch may grant a privilege in
    # one file and revoke it in a later one; only the last statement describes
    # the end state, and asserting the earlier one would fail a correct apply.
    winner: dict[tuple[str, str, str, str, str], int] = {}
    for index, expectation in enumerate(targets.privileges):
        for privilege in expectation.expand(maintain):
            winner[
                (
                    expectation.kind,
                    privilege_target(expectation),
                    expectation.objtype,
                    expectation.grantee,
                    privilege,
                )
            ] = index

    for index, expectation in enumerate(targets.privileges):
        wanted = {
            privilege
            for privilege in expectation.expand(maintain)
            if winner[
                (
                    expectation.kind,
                    privilege_target(expectation),
                    expectation.objtype,
                    expectation.grantee,
                    privilege,
                )
            ]
            == index
        }
        if not wanted:
            rows.append(
                (
                    expectation.describe(),
                    "RECORD",
                    "every privilege here is restated by a LATER statement in the "
                    "same batch, which is the one that describes the end state",
                )
            )
            continue

        if expectation.kind == "relation":
            row = relations.get(expectation.target)
            if row is None or row.get("to_regclass") is None:
                verdict(
                    expectation,
                    "RECORD",
                    "the relation is not in the catalog; the missing-relation "
                    "check above owns that failure",
                )
                continue
            if row.get("owner") == expectation.grantee:
                verdict(
                    expectation,
                    "RECORD",
                    f"`{expectation.grantee}` OWNS this relation and therefore "
                    "holds every privilege on it regardless of the ACL",
                )
                continue
            if expectation.grantee not in probe_roles:
                if expectation.expect_held:
                    verdict(
                        expectation,
                        "FAIL",
                        f"role `{expectation.grantee}` does not exist, so it "
                        "cannot hold the granted privilege",
                    )
                else:
                    verdict(
                        expectation,
                        "PASS",
                        f"role `{expectation.grantee}` does not exist, so it "
                        "holds nothing",
                    )
                continue
            held = effective.get((expectation.target, expectation.grantee), set())
            if expectation.expect_held:
                missing = sorted(wanted - held)
                if missing:
                    verdict(
                        expectation,
                        "FAIL",
                        f"not held after the apply: {', '.join(missing)} "
                        "(has_table_privilege)",
                    )
                else:
                    verdict(expectation, "PASS", "held (has_table_privilege)")
            else:
                still = sorted(wanted & held)
                if still:
                    verdict(
                        expectation,
                        "FAIL",
                        f"STILL HELD after the revoke: {', '.join(still)} "
                        "(has_table_privilege) — the revoke did not take, or a "
                        "PUBLIC grant or role membership re-supplies it",
                    )
                else:
                    verdict(expectation, "PASS", "not held (has_table_privilege)")
            continue

        if expectation.kind == "function":
            row = functions.get(expectation.target)
            overloads = (row or {}).get("overloads") or []
            # A bare routine can have been unique when the statement ran,
            # before another overload was added. The final family does not
            # identify its earlier target, so attributing it to ALL is wrong.
            if expectation.function_signature is None and len(overloads) > 1:
                verdict(expectation, "RECORD", "bare routine target is ambiguous in the final catalog; no overload ACL is attributed to it")
                continue
            later_ambiguous = any(
                later.kind == "function" and later.target == expectation.target
                and later.grantee == expectation.grantee
                and later.function_signature is None and len(overloads) > 1
                and wanted.intersection(later.expand(maintain))
                for later in targets.privileges[index + 1:]
            )
            if later_ambiguous:
                verdict(expectation, "RECORD", "a later bare routine statement may restate this privilege, but its final-catalog target is ambiguous")
                continue
            if expectation.function_signature is not None:
                normalized, unassertable = normalize_function_acl_signature(expectation.function_signature)
                if unassertable:
                    verdict(expectation, "RECORD", unassertable + ": " + expectation.function_signature)
                    continue
                oid = signature_oids.get(expectation.function_signature)
                selected = [o for o in overloads if oid is not None and str(o.get("oid")) == str(oid)]
                if len(selected) != 1:
                    verdict(expectation, "FAIL", "literal routine signature is missing, unresolved or does not identify exactly one catalog overload: " + expectation.function_signature)
                    continue
                overloads = selected
            if not overloads:
                verdict(
                    expectation,
                    "RECORD",
                    "no overload of that routine exists; the missing-function "
                    "check above owns that failure",
                )
                continue
            if len(overloads) > 1 and expectation.expect_held:
                verdict(
                    expectation,
                    "RECORD",
                    f"{len(overloads)} overloads share this name and the grant "
                    "the statement has no literal argument list and cannot "
                    "be attributed to one overload",
                )
                continue
            for overload in overloads:
                identity = overload.get("identity")
                described = f"{expectation.describe()} [{identity}]"

                def overload_verdict(status: str, detail: str) -> None:
                    rows.append((described, status, detail))
                    if status == "FAIL":
                        failures.append(f"{described} — {detail}")

                if overload.get("owner") == expectation.grantee:
                    overload_verdict(
                        "RECORD",
                        f"`{expectation.grantee}` OWNS this routine and holds "
                        "EXECUTE on it regardless of the ACL",
                    )
                    continue
                holders = {str(r) for r in (overload.get("execute_held_by") or [])}
                if "EXECUTE" not in wanted:
                    overload_verdict(
                        "RECORD",
                        "only EXECUTE is assertable on a routine; "
                        f"{', '.join(sorted(wanted))} is not",
                    )
                    continue
                if not expectation.expect_held:
                    # ISSUE #790 POINT 4. `proacl IS NULL` is the DEFAULT ACL,
                    # and for a function the default is EXECUTE TO PUBLIC. It is
                    # precisely the state a MISSING revoke leaves behind, so it
                    # must never read as "no grants, therefore safe".
                    if overload.get("acl_is_default"):
                        overload_verdict(
                            "FAIL",
                            "proacl IS NULL, i.e. the DEFAULT ACL, which for a "
                            "routine is EXECUTE TO PUBLIC. That is the state a "
                            "MISSING revoke leaves behind, not an absence of "
                            "grants — the revoke did not take",
                        )
                        continue
                    if expectation.grantee == "PUBLIC":
                        still_public = "PUBLIC" in _acl_by_grantee(
                            overload.get("acl") or []
                        )
                        if still_public:
                            overload_verdict(
                                "FAIL",
                                "PUBLIC still holds an explicit ACL entry after "
                                "the revoke",
                            )
                        else:
                            overload_verdict("PASS", "PUBLIC holds no ACL entry")
                        continue
                    if expectation.grantee not in probe_roles:
                        overload_verdict(
                            "PASS",
                            f"role `{expectation.grantee}` does not exist, so it "
                            "holds nothing",
                        )
                        continue
                    if expectation.grantee in holders:
                        overload_verdict(
                            "FAIL",
                            "STILL holds EXECUTE after the revoke "
                            "(has_function_privilege) — the revoke did not take, "
                            "or a PUBLIC grant or role membership re-supplies it",
                        )
                    else:
                        overload_verdict(
                            "PASS", "does not hold EXECUTE (has_function_privilege)"
                        )
                    continue
                if expectation.grantee not in probe_roles:
                    overload_verdict(
                        "FAIL",
                        f"role `{expectation.grantee}` does not exist, so it "
                        "cannot hold the granted EXECUTE",
                    )
                elif expectation.grantee in holders or (
                    expectation.grantee == "PUBLIC" and overload.get("acl_is_default")
                ):
                    overload_verdict("PASS", "holds EXECUTE (has_function_privilege)")
                else:
                    overload_verdict(
                        "FAIL", "does NOT hold EXECUTE after the grant"
                    )
            continue

        # default_acl
        schema, defacl_role = expectation.target.split("|")
        row = defacl.get((schema, defacl_role, expectation.objtype))
        if row is None:
            verdict(
                expectation,
                "FAIL",
                "the default-privilege rule was not read back from "
                "pg_default_acl, so nothing was proved about it",
            )
            continue
        if not row.get("role_exists"):
            verdict(
                expectation,
                "FAIL",
                f"role `{defacl_role}` does not exist, so no default-privilege "
                "rule can be keyed on it",
            )
            continue
        if row.get("row_exists"):
            held_map = _acl_by_grantee(row.get("acl") or [])
            source = f"pg_default_acl = `{row.get('acl_text')}`"
        else:
            # NO ROW IS NOT "NO GRANTS". Postgres's built-in default applies, and
            # for functions and types that default hands PUBLIC a privilege.
            held_map = {
                k: set(v)
                for k, v in BUILTIN_DEFAULT_ACL.get(expectation.objtype, {}).items()
            }
            source = (
                "there is NO pg_default_acl row, so Postgres's BUILT-IN default "
                f"applies: {held_map or 'owner only'}"
            )
        held = _effective_for(held_map, expectation.grantee)
        if expectation.expect_held:
            missing = sorted(wanted - held)
            if missing:
                verdict(
                    expectation,
                    "FAIL",
                    f"not in the default privileges: {', '.join(missing)} — {source}",
                )
            else:
                verdict(expectation, "PASS", source)
        else:
            still = sorted(wanted & held)
            if still:
                verdict(
                    expectation,
                    "FAIL",
                    f"STILL in the default privileges: {', '.join(still)} — the "
                    f"revoke did not take. {source}",
                )
            else:
                verdict(expectation, "PASS", source)

    return rows, failures


def reviewed_no_durable_target_versions(
    repo: Path, migrations: dict[str, Path], allowlist: list[str]
) -> list[str]:
    """Allowlisted versions whose sidecar records that nothing durable exists.

    Issue #6571. A migration that names its objects only through
    `execute format(...)` gives the lexer nothing to read. When its sidecar is
    hash-bound, has NO checks, and every marker review carries disposition
    `no_durable_target`, the reviewed claim is that no durable catalog object
    results. Call only AFTER `load_behavior_sidecars` validated these files
    (hash, strict keys, marker coverage); anything else is excluded here, so
    the caller stays fail-closed.
    """
    reviewed: list[str] = []
    for version in allowlist:
        path = repo / BEHAVIOR_SIDECAR_DIR / f"{version}.json"
        migration = migrations.get(version)
        if not path.exists() or migration is None:
            continue
        item = json.loads(path.read_text(encoding="utf-8"))
        reviews = item.get("marker_reviews")
        if item.get("checks") or not isinstance(reviews, list) or not reviews:
            continue
        if any(r.get("disposition") != "no_durable_target" for r in reviews):
            continue
        sql = migration.read_bytes().replace(b"\r\n", b"\n").decode("utf-8")
        if not dynamic_execution_marker_lines(sql):
            continue
        reviewed.append(version)
    return reviewed


def render_report(
    allowlist: list[str],
    targets: Targets,
    catalog: object,
    row_counts: object,
    errors: list[str],
    enforcing: bool,
    behavior_checks: list[dict] | None = None,
    behavior_results: object = None,
    behavior_error: str | None = None,
    reviewed_no_durable: list[str] | None = None,
    tolerate_absent_schemas: bool = False,
) -> tuple[str, list[str]]:
    """Render the Markdown artifact and return the HARD FAILURES it found.

    Only two things go in the failure list -- see the module docstring. A missing
    relation, and an absence of evidence. Everything else is printed for a human
    and returned to nobody.
    """
    failures: list[str] = []
    lines: list[str] = []
    add = lines.append
    add("# Production catalog verification")
    add("")

    checks = behavior_checks or []
    add("## Behavioral assertions")
    add("")
    add(
        "These checks come from strict JSON sidecars bound to the SHA-256 of "
        "the migration file. The sidecars contain no SQL; this verifier builds "
        "one read-only SELECT from typed equality filters or fixed, named "
        "catalog contracts owned by the verifier."
    )
    add("")
    add(
        "**Every check is asserted against the FINAL state the whole ordered "
        "batch left behind.** When a later version in this same allowlist "
        "re-asserts an object an earlier version's contract also asserts, the "
        "earlier check is reported as **SUPERSEDED** and is not run -- the "
        "last version's assertion for that object is the one that describes "
        "the end state (issue #2029). Supersession never reaches outside this "
        "allowlist and never applies to the last assertion for an object, so "
        "a failing final contract still fails the job. A "
        "`catalog_absence` check (issue #2043) asserts the named object is "
        "genuinely NOT in the catalog; a surviving object there is a failure "
        "exactly like a missing expected one."
    )
    add("")
    add("| check | migration | relation | expected rows | actual rows | verdict |")
    add("| --- | --- | --- | --- | --- | --- |")
    result_rows = {}
    if isinstance(behavior_results, dict):
        raw_rows = behavior_results.get("behavior_checks")
        if isinstance(raw_rows, list):
            for row in raw_rows:
                if isinstance(row, dict) and isinstance(row.get("id"), str):
                    if row["id"] in result_rows:
                        failures.append(f"duplicate behavioral result id: {row['id']}")
                    result_rows[row["id"]] = row
    superseded_notes: list[str] = []
    for check in checks:
        superseded_by = check.get("superseded_by")
        if superseded_by:
            # Issue #2029: a DISTINCT, visible outcome, never silence. The row
            # names the superseding version, and the note below the table names
            # the objects it re-asserted. It contributes no failure and consumes
            # no result row, because the check was deliberately not run against
            # the final state.
            superseded_objects = ", ".join(
                f"`{object_key}`" for object_key in check.get("superseded_objects") or []
            )
            add(
                f"| `{check['id']}` | `{check['migration_version']}` | "
                f"`{check['relation']}` | {check['expected_count']} | "
                f"_superseded by `{superseded_by}`_ | **SUPERSEDED** |"
            )
            superseded_notes.append(
                f"- `{check['id']}` (migration `{check['migration_version']}`) was "
                f"SUPERSEDED by migration `{superseded_by}`, which re-asserted "
                f"{superseded_objects or '_unspecified objects_'}. Its expectation "
                "describes an intermediate state of this same ordered batch, so "
                "only the LAST version's assertion for those objects was run "
                "against the final database state."
            )
            # Issue #2279 review finding: the coverage this drops is stated,
            # not implied. A superseded check stops asserting EVERYTHING it
            # asserted, including objects the superseding version never
            # mentioned, and those objects then have no assertion left in this
            # batch.
            unreasserted = check.get("unreasserted_objects") or []
            if unreasserted:
                dropped = ", ".join(f"`{object_key}`" for object_key in unreasserted)
                superseded_notes.append(
                    f"  - COVERAGE DROPPED by that supersession: {dropped}. "
                    f"`{check['migration_version']}` was the last version in this "
                    "batch to assert them and its check no longer runs, so NOTHING "
                    "in this batch asserts them against the final state. Re-assert "
                    "them in the superseding version's sidecar if they still matter."
                )
            continue
        row = result_rows.pop(check["id"], None)
        actual = row.get("actual_count") if isinstance(row, dict) else None
        returned_expected = row.get("expected_count") if isinstance(row, dict) else None
        expected = check["expected_count"]
        passed = (
            isinstance(actual, int)
            and not isinstance(actual, bool)
            and returned_expected == expected
            and actual == expected
        )
        # A check whose query never reached the database has NOT been shown to
        # be absent. Reporting it as MISSING/FAIL is a false negative that reads
        # as a real absence -- and because every check is one branch of a single
        # UNION ALL, one malformed branch silently condemns all of them. When the
        # behavioral query itself errored, say ERROR and say why.
        did_not_run = actual is None and behavior_error is not None
        add(
            f"| `{check['id']}` | `{check['migration_version']}` | "
            f"`{check['relation']}` | {expected} | "
            f"{'ERROR' if did_not_run else (actual if actual is not None else 'MISSING')} | "
            f"**{'ERROR' if did_not_run else ('PASS' if passed else 'FAIL')}** |"
        )
        if did_not_run:
            failures.append(
                f"behavioral check {check['id']} DID NOT RUN: the behavioral "
                f"query failed ({behavior_error}). This is not evidence that "
                f"the contract is absent."
            )
        elif not passed:
            failures.append(
                f"behavioral check {check['id']} expected {expected} row(s) "
                f"but received {actual!r}"
            )
    for unexpected in sorted(result_rows):
        failures.append(f"unexpected behavioral result id: {unexpected}")
    if not checks:
        add("| _no behavioral sidecar for this allowlist_ | | | | | |")
    if superseded_notes:
        add("")
        add("Superseded intermediate assertions (issue #2029):")
        add("")
        superseded_notes.sort()
        lines.extend(superseded_notes)
    add("")
    add(f"Allowlist: `{', '.join(allowlist)}`")
    add("")
    add(
        "Mode: **"
        + ("ENFORCING" if enforcing else "RECORD ONLY")
        + "**. Enforcing fails the job on a missing relation or on missing "
        "evidence; record-only is used when the apply itself did not succeed, "
        "where a missing object is already explained."
    )
    add("")
    add("## What this can and cannot prove")
    add("")
    add(
        "- It reads the CATALOG after the apply. It does not attribute that "
        "state to the apply, and cannot tell an object this batch created from "
        "one that already existed."
    )
    add(
        "- The target list is derived by a conservative LEXER over the migration "
        "text. Objects named only through `execute format(...)`, quoted or "
        "mixed-case identifiers, or search_path-relative names are NOT listed "
        "and NOT checked. **A short list is not a clean bill of health.** "
        "`alter default privileges` and plain `grant`/`revoke` ARE now read "
        "(issue #790); every statement the lexer could not read is listed under "
        "**unassertable_statements** above rather than dropped."
    )
    add(
        "- Privileges named by a `grant`, a `revoke` or an `alter default "
        "privileges` are now ASSERTED — see _Privilege assertions_ below. "
        "Privileges nobody named, RLS flags, policy counts and row counts remain "
        "EVIDENCE ONLY: the lane has no expected value for them, and inventing "
        "one would block correct promotions."
    )
    add(
        "- **Function privileges are the raw `proacl` plus an `EXECUTE` probe of "
        "the derived roles.** `acl_is_default = true` means `proacl` is NULL, "
        "which for a function is **`EXECUTE` to `PUBLIC`** — the state a missing "
        "revoke leaves behind, NOT \"no grants\". Privileges on arguments, "
        "argument defaults, `security definer` status and the function BODY are "
        "not compared against anything."
    )
    add("")
    add("## Change types found")
    add("")
    if targets.change_types:
        for ct in targets.change_types:
            add(f"- {ct}")
    else:
        add("- _none recognized by the lexer_")
    add("")
    if targets.is_empty() and not errors:
        add("## Catalog verification")
        add("")
        add("The SQL lexer did not derive any catalog targets. The behavioral "
            "assertion results above record any separately checked effects. "
            "The migration ledger records delivery.")
        add("")
    add("## Derived targets")
    add("")
    for label, values in targets.as_dict().items():
        add(f"- **{label}** ({len(values)}): " + (", ".join(f"`{v}`" for v in values) or "_none_"))
    add("")

    if errors:
        add("## Errors")
        add("")
        for error in errors:
            add(f"- {error}")
        add("")

    declaration = targets.noop_declaration
    if declaration is not None:
        add("## Declared no-op")
        add("")
        add(
            f"- Migration `{declaration['version']}` declares itself a pure-data "
            "no-op via a `-- catalog-verification: no-op` line."
        )
        add(f"- Recorded reason: **{declaration['reason']}**")
        if declaration["accepted"]:
            add(
                "- The claim was CHECKED: all "
                f"{declaration.get('statements_checked')} statement(s) in the "
                "file are data statements. No catalog object is expected, so "
                "there is nothing to verify."
            )
        else:
            add(f"- **The claim was REJECTED**: {declaration['rejected_because']}")
        add("")

    if checks:
        # A hash-bound behavioral assertion is real evidence for a data-only
        # migration. Catalog targets from sibling migrations remain intact and
        # are still checked below.
        pass
    elif targets.is_empty() and declaration is not None and declaration["accepted"]:
        # ISSUE #790 POINT 3. A pure-data migration genuinely names no catalog
        # object. That is allowed to pass -- but only with the reason written
        # down in the file, reviewed in the pull request, and reproduced in this
        # artifact, and only after every statement in the file was checked to be
        # data. It is never a silent pass and never a flag on this script.
        pass
    elif (
        targets.is_empty()
        and reviewed_no_durable
        and set(allowlist)
        <= set(reviewed_no_durable)
        | ({declaration["version"]} if declaration and declaration["accepted"] else set())
    ):
        # ISSUE #6571. Every allowlisted file is either a checked no-op or has a
        # hash-bound sidecar whose reviewed markers all say no durable target.
        add("## Reviewed dynamic SQL with no durable target")
        add("")
        add(
            "- Migration(s) "
            + ", ".join(f"`{v}`" for v in reviewed_no_durable)
            + " name objects only through dynamic SQL, and each has a "
            "hash-bound sidecar whose every marker review records "
            "`no_durable_target`. No catalog object is expected; the ledger "
            "remains the record of what applied."
        )
        add("")
    elif targets.is_empty() and declaration is None and targets.pure_data_ok:
        # ISSUE #5932. A genuinely pure-data migration -- only DML (INSERT/
        # UPDATE/DELETE/COPY and the statements around them, including `do`
        # blocks that carry no catalog DDL) -- creates no catalog object, so
        # the lexer correctly derives nothing and there is nothing here to
        # verify. That is a NOTE, not a failure: refusing it flags every honest
        # data migration for the crime of having no catalog objects. The note
        # is the record and it is never silent. Anything the lexer merely could
        # NOT read still lands in the refusal below.
        add("## Pure-data migration (nothing to verify)")
        add("")
        add(
            "- Migration(s) "
            + ", ".join(f"`{v}`" for v in targets.pure_data["versions"])
            + " contain only data work (INSERT/UPDATE/DELETE/COPY and the "
            "statements around them) and create, alter or drop no catalog "
            "object, so the catalog lexer derives no target and this step has "
            "nothing to check. This note is the recorded reason; the ledger "
            "remains the record of what applied."
        )
        add("")
    elif targets.is_empty():
        # ISSUE #6658. A post-apply run whose lexer derived no catalog object
        # must report NOT VERIFIABLE, not FAILURE. The apply already succeeded
        # and the ledger is the delivery record; coloring the run red here
        # contradicted the ledger and burned refund-eligible attempts. Pre-merge
        # (#6588) refuses NEW migrations this lexer cannot read; this leg only
        # classifies what already landed. A false `-- catalog-verification:
        # no-op` claim remains a failure in its own right.
        if declaration is not None and not declaration["accepted"]:
            failures.append(
                f"{declaration['version']} declares itself a catalog-verification "
                f"no-op and that claim is REJECTED: {declaration['rejected_because']}"
            )
        else:
            detail = ""
            if targets.pure_data.get("rejected"):
                named = "; ".join(
                    f"{version}: {offenders}"
                    for version, offenders in sorted(targets.pure_data["rejected"].items())
                )
                detail = f" Content the pure-data scan could not classify as data-only: {named}."
            add("## Catalog verification")
            add("")
            add(
                "- **Applied, not verifiable by catalog.** The allowlisted "
                "migrations named no catalog object this lexer can read "
                "(dynamic SQL, `do` bodies, or statements outside the "
                "lexer). The migration ledger is the record of what applied."
                + detail
            )
            add("")

    if (
        declaration is not None
        and not declaration["accepted"]
        and not targets.is_empty()
    ):
        # A file that CLAIMS to be a no-op and is not is a defect in its own
        # right, whatever else the run proved.
        failures.append(
            f"{declaration['version']} declares itself a catalog-verification "
            f"no-op and that claim is REJECTED: {declaration['rejected_because']}"
        )

    if catalog is None:
        if not targets.is_empty():
            failures.append(
                "the catalog query produced NO evidence while there were "
                f"{len(targets.relations)} relation(s), "
                f"{len(targets.functions)} function(s) and "
                f"{len(targets.seeded)} seeded relation(s) to check. "
                "Absence of evidence is not evidence."
            )
        add("_No catalog evidence was produced._")
        return "\n".join(lines) + "\n", failures

    data = catalog if isinstance(catalog, dict) else {}
    add(
        f"Server: `{data.get('server_version')}` — MAINTAIN probed: "
        f"`{data.get('maintain_probed')}` — read at `{data.get('checked_at')}`"
    )
    add("")

    # ---- ISSUE #790: assertions, not just evidence -------------------------
    assertion_rows, assertion_failures = assert_privileges(targets, data)
    failures.extend(assertion_failures)
    add("## Privilege assertions")
    add("")
    add(
        "Derived from the `grant`, `revoke` and `alter default privileges` "
        "statements in the allowlisted files, and asserted against "
        "`relacl` / `proacl` / `pg_default_acl`. **FAIL fails the job in "
        "enforcing mode.** RECORD means the catalog cannot answer the question "
        "asked — the reason is stated in the row, never left blank."
    )
    add("")
    add("| expectation | verdict | detail |")
    add("| --- | --- | --- |")
    if assertion_rows:
        for expectation, status, detail in assertion_rows:
            add(f"| {expectation} | **{status}** | {detail} |")
    else:
        add("| _no grant/revoke/default-privilege statement was derived_ | | |")
    add("")

    add("## Default privileges (`pg_default_acl`)")
    add("")
    add(
        "**A missing row is NOT \"no grants\".** With no row, Postgres's built-in "
        "default applies, and for FUNCTIONS that default is `EXECUTE` to "
        "`PUBLIC` — exactly the state a missing revoke leaves behind."
    )
    add("")
    add("| schema | for role | objtype | row exists | acl |")
    add("| --- | --- | --- | --- | --- |")
    for row in data.get("default_acl") or []:
        add(
            f"| `{row.get('schema')}` | `{row.get('defacl_role')}` | "
            f"`{row.get('objtype')}` | {row.get('row_exists')} | "
            f"`{row.get('acl_text') or 'NULL'}` |"
        )
    add("")

    if targets.extensions:
        add("## Extensions (`pg_extension`)")
        add("")
        add("| extension | present | version | schema |")
        add("| --- | --- | --- | --- |")
        extension_rows = {
            str(row.get("name")): row for row in (data.get("extensions") or [])
            if isinstance(row, dict)
        }
        for name in targets.extensions:
            row = extension_rows.get(name) or {}
            present = row.get("exists") is True
            add(
                f"| `{name}` | {present} | `{row.get('version') or 'NULL'}` | "
                f"`{row.get('schema') or 'NULL'}` |"
            )
            if not present:
                failures.append(f"extension {name}: must be installed (pg_extension)")
        add("")

    if targets.dropped_schemas:
        add("## Dropped schemas (`pg_namespace`)")
        add("")
        add("| schema | absent |")
        add("| --- | --- |")
        dropped_rows = {
            str(row.get("name")): row for row in (data.get("schemas") or [])
            if isinstance(row, dict)
        }
        for name in targets.dropped_schemas:
            row = dropped_rows.get(name)
            # A missing probe row is NOT proof of absence: fail closed.
            absent = row is not None and row.get("exists") is False
            add(f"| `{name}` | {absent} |")
            if not absent:
                failures.append(
                    f"schema {name}: must be absent after DROP SCHEMA (pg_namespace)"
                )
        add("")

    add("## Schema rename assertions (`pg_namespace`)")
    add("")
    add("| source | destination | source absent | destination present | comment matches |")
    add("| --- | --- | --- | --- | --- |")
    schema_rows = {
        str(row.get("name")): row for row in (data.get("schemas") or [])
        if isinstance(row, dict)
    }
    for source, destination, expected_comment in targets.schema_renames:
        source_row = schema_rows.get(source)
        destination_row = schema_rows.get(destination)
        source_absent = source_row is not None and source_row.get("exists") is False
        destination_present = (
            destination_row is not None and destination_row.get("exists") is True
        )
        comment_matches = (
            expected_comment is None
            or (
                destination_row is not None
                and destination_row.get("comment") == expected_comment
            )
        )
        add(
            f"| `{source}` | `{destination}` | {source_absent} | "
            f"{destination_present} | {comment_matches} |"
        )
        if not source_absent:
            failures.append(
                f"schema rename {source} -> {destination}: source schema must be absent"
            )
        if not destination_present:
            failures.append(
                f"schema rename {source} -> {destination}: destination schema must be present"
            )
        if not comment_matches:
            failures.append(
                f"schema rename {source} -> {destination}: destination comment does not match the migration"
            )
    if not targets.schema_renames:
        add("| _no ALTER SCHEMA RENAME target was derived_ | | | | |")
    add("")

    if targets.schema_comments:
        add("## Schema comment assertions (`pg_namespace`)")
        add("")
        add("| schema | present | comment matches |")
        add("| --- | --- | --- |")
        for name, expected_comment in targets.schema_comments:
            row = schema_rows.get(name)
            present = row is not None and row.get("exists") is True
            matches = row is not None and row.get("comment") == expected_comment
            add(f"| `{name}` | {present} | {matches} |")
            if not present:
                failures.append(f"schema comment on {name}: schema must be present")
            if not matches:
                failures.append(f"schema comment on {name}: comment does not match the migration")
        add("")

    add("## Indexes (`pg_index` / `pg_get_indexdef`)")
    add("")
    add("| name | expected table | actual table | valid | ready | exact live definition |")
    add("| --- | --- | --- | --- | --- | --- |")
    expected_indexes = {name: relation for name, relation in targets.indexes}
    seen_indexes: set[str] = set()
    for row in data.get("indexes") or []:
        name = row.get("name")
        if isinstance(name, str):
            seen_indexes.add(name)
        expected_relation = expected_indexes.get(str(name))
        actual_relation = row.get("actual_relation")
        definition = row.get("definition")
        add(
            f"| `{name}` | `{expected_relation}` | `{actual_relation or 'NULL'}` | "
            f"{row.get('valid')} | {row.get('ready')} | `{definition or 'NULL'}` |"
        )
        if row.get("exists") is not True:
            failures.append(f"{name}: expected index is missing")
        elif actual_relation != expected_relation:
            failures.append(
                f"{name}: index belongs to {actual_relation!r}, expected {expected_relation!r}"
            )
        elif row.get("valid") is not True or row.get("ready") is not True:
            failures.append(f"{name}: index is not valid and ready")
        elif not isinstance(definition, str) or not definition.strip():
            failures.append(f"{name}: pg_get_indexdef returned no definition")
    for missing_index in sorted(set(expected_indexes) - seen_indexes):
        failures.append(f"{missing_index}: catalog returned no index evidence row")
    if not expected_indexes:
        add("| _no CREATE INDEX target was derived_ | | | | | |")
    add("")

    if targets.column_types:
        add("## Column types (`pg_attribute` / `format_type`)")
        add("")
        add("| column | expected type | live type |")
        add("| --- | --- | --- |")
        seen_columns: set[tuple[str, str, str]] = set()
        expected_columns = {(s_, t_, c_): ty for s_, t_, c_, ty in targets.column_types}
        for row in data.get("column_types") or []:
            key = (row.get("schema"), row.get("table"), row.get("column"))
            seen_columns.add(key)  # type: ignore[arg-type]
            label = ".".join(str(x) for x in key)
            add(f"| `{label}` | `{row.get('expected')}` | `{row.get('actual') or 'ABSENT'}` |")
            if row.get("actual") is None and row.get("schema_exists") is False and tolerate_absent_schemas:
                # Issue #6720: a non-production ledger (the DesignFlow sandbox)
                # need not carry every schema; the migration conditions those
                # statements out. Record it; production still fails.
                add(f"| `{label}` | schema `{key[0]}` absent on this target: recorded, not required | |")
            elif row.get("actual") is None:
                failures.append(f"{label}: column is absent")
            elif row.get("actual") != expected_columns.get(key):  # type: ignore[arg-type]
                failures.append(
                    f"{label}: live type {row.get('actual')!r}, expected {expected_columns.get(key)!r}"  # type: ignore[arg-type]
                )
        for unseen in sorted(set(expected_columns) - seen_columns):
            failures.append(f"{'.'.join(unseen)}: catalog returned no column evidence row")
        add("")

    add("## Relations (`to_regclass`)")
    add("")
    add("| name | required | to_regclass | relkind | reloptions |")
    add("| --- | --- | --- | --- | --- |")
    required = set(targets.required_relations)
    for row in data.get("relations") or []:
        resolved = row.get("to_regclass")
        name = row.get("name")
        options = ", ".join(f"`{o}`" for o in (row.get("reloptions") or [])) or "_none_"
        add(
            f"| `{name}` | {name in required} | `{resolved or 'NULL'}` | "
            f"`{row.get('relkind') or ''}` | {options} |"
        )
        if resolved is None and name in required:
            failures.append(
                f"{name}: to_regclass is NULL — the apply reported "
                "success and the object is not there"
            )
    add("")

    add("## Row-level security")
    add("")
    add("| name | exists | relrowsecurity | forced | policies | policy names |")
    add("| --- | --- | --- | --- | --- | --- |")
    for row in data.get("row_security") or []:
        names = ", ".join(f"`{p}`" for p in (row.get("policies") or [])) or "_none_"
        add(
            f"| `{row.get('name')}` | {row.get('exists')} | "
            f"{row.get('relrowsecurity')} | {row.get('relforcerowsecurity')} | "
            f"{row.get('policy_count')} | {names} |"
        )
    add("")

    add("## Effective privileges held (`has_table_privilege`)")
    add("")
    add(
        "Only privileges that ARE held are listed. An empty table means the "
        "probed roles hold nothing on the derived relations."
    )
    add("")
    add("| name | role | privilege |")
    add("| --- | --- | --- |")
    for row in data.get("effective_privileges") or []:
        add(f"| `{row.get('name')}` | `{row.get('role')}` | `{row.get('privilege')}` |")
    add("")

    add("## Raw ACL (`aclexplode`) — every grantee, including roles nobody named")
    add("")
    add(
        "This is the section that catches a grant to a role the migrations never "
        "mention, which the effective-privilege matrix above cannot see."
    )
    add("")
    add("| name | grantee | privilege | grantor |")
    add("| --- | --- | --- | --- |")
    for row in data.get("acl") or []:
        add(
            f"| `{row.get('name')}` | `{row.get('grantee')}` | "
            f"`{row.get('privilege')}` | `{row.get('grantor')}` |"
        )
    add("")

    add("## Functions (`pg_get_functiondef`)")
    add("")
    add("| name | overload | kind | definition readable |")
    add("| --- | --- | --- | --- |")
    for row in data.get("functions") or []:
        overloads = row.get("overloads") or []
        if not overloads:
            add(f"| `{row.get('name')}` | **NOT FOUND** | | |")
            # Same class of catastrophe as a missing table, and the lane knows
            # the expected answer identically: an applied `create or replace
            # function` with nothing in pg_proc. Warner derives 21 functions and
            # Paramount 11; any of them silently vanishing used to pass green.
            failures.append(
                f"{row.get('name')}: no function or procedure of that name "
                "exists in pg_proc — the apply reported success and the "
                "routine is not there"
            )
            continue
        for overload in overloads:
            add(
                f"| `{row.get('name')}` | `{overload.get('identity')}` | "
                f"`{overload.get('prokind')}` | {overload.get('has_definition')} |"
            )
    add("")
    failures.extend(_render_function_settings(add, targets, data))

    add("## Function privileges (`proacl` + `has_function_privilege`)")
    add("")
    add(
        "**`acl default` = true means `proacl` is NULL, which for a function is "
        "`EXECUTE` to `PUBLIC`** — the state a missing revoke leaves behind, not "
        "an absence of grants. Read that column first."
    )
    add("")
    add("| overload | acl default | grantee | privilege | grantor |")
    add("| --- | --- | --- | --- | --- |")
    for row in data.get("functions") or []:
        for overload in row.get("overloads") or []:
            identity = overload.get("identity")
            default = overload.get("acl_is_default")
            acl = overload.get("acl") or []
            if not acl:
                add(f"| `{identity}` | {default} | _no explicit ACL entry_ | | |")
                continue
            for entry in acl:
                add(
                    f"| `{identity}` | {default} | `{entry.get('grantee')}` | "
                    f"`{entry.get('privilege')}` | `{entry.get('grantor')}` |"
                )
    add("")
    add("| overload | roles effectively holding EXECUTE |")
    add("| --- | --- |")
    for row in data.get("functions") or []:
        for overload in row.get("overloads") or []:
            holders = ", ".join(f"`{r}`" for r in (overload.get("execute_held_by") or []))
            add(f"| `{overload.get('identity')}` | {holders or '_none_'} |")
    add("")

    add("## Row counts for seeded relations")
    add("")
    if row_counts:
        add("| name | rows |")
        add("| --- | --- |")
        for row in row_counts:
            add(f"| `{row.get('name')}` | {row.get('rows')} |")
    else:
        add("_Nothing seeded, or the row-count query did not run (see Errors)._")
    add("")
    return "\n".join(lines) + "\n", failures


def verify(
    repo: Path,
    raw_allowlist: str,
    output_dir: Path,
    project_ref: str,
    token: str,
    enforcing: bool,
    api: str = MANAGEMENT_API,
    remote_ledger: Path | None = None,
    ledger_name: str = "production",
) -> int:
    remote = (
        parse_remote_versions(remote_ledger)
        if remote_ledger is not None
        else frozenset()
    )
    allowlist = parse_allowlist(raw_allowlist, remote, migration_target_for_ledger(ledger_name))
    migrations = local_migrations(repo)
    targets = derive_targets(migrations, allowlist)
    behavior_checks = load_behavior_sidecars(repo, migrations, allowlist)
    reviewed_no_durable = reviewed_no_durable_target_versions(
        repo, migrations, allowlist
    )

    errors: list[str] = []
    catalog: object = None
    row_counts: object = None
    behavior_results: object = None
    behavior_error: str | None = None

    declaration = targets.noop_declaration
    # Issue #2029: superseded checks are deliberately not run against the final
    # state, so they must not reach the database and must not be reported as
    # ERROR/MISSING when the query either runs or is skipped. They stay in
    # `behavior_checks`, which is what the report and the JSON payload render.
    assertable_checks = [
        check for check in behavior_checks if not check.get("superseded_by")
    ]
    if assertable_checks:
        try:
            behavior_results = extract_report(
                run_query(
                    project_ref, token, build_behavior_sql(assertable_checks), api
                )
            )
        except (urllib.error.URLError, GuardError, ValueError, OSError) as exc:
            behavior_error = str(exc)
            errors.append(f"behavioral query failed: {exc}")

    has_catalog_contract = any(
        check.get("kind") == "catalog_contract" for check in behavior_checks
    )
    if targets.is_empty() and behavior_checks and not has_catalog_contract:
        errors.append(
            "the allowlisted migrations named no catalog object, but supplied "
            f"{len(behavior_checks)} hash-bound behavioral assertion(s)."
        )
    elif targets.is_empty() and has_catalog_contract:
        # The strict named contract is the durable verification surface. This
        # is expected for migrations whose permanent DDL is passed as typed
        # text to a guarded helper and whose only directly parsed objects are
        # session-temporary.
        pass
    elif targets.is_empty() and declaration is not None and declaration["accepted"]:
        # ISSUE #790 POINT 3. Not silence: the reason travels into the artifact,
        # the job log and the JSON payload, and it was CHECKED before it counted.
        errors.append(
            "the allowlisted migrations named no catalog object, and "
            f"{declaration['version']} DECLARES itself a pure-data no-op: "
            f"\"{declaration['reason']}\". Every statement in that file was "
            "checked to be a data statement, so there is nothing to verify."
        )
    elif targets.is_empty() and declaration is None and targets.pure_data_ok:
        # Issue #5932: genuinely pure-data, undeclared. A note in the artifact
        # and the job log -- never a failure, never silence.
        targets.notes.append(
            "pure-data migration: only data statements (no catalog DDL), so "
            "there is nothing for the catalog lexer to verify. The ledger is "
            "the record of what applied."
        )
    elif not targets.is_empty():
        try:
            catalog = extract_report(
                run_query(project_ref, token, build_catalog_sql(targets), api)
            )
        except (urllib.error.URLError, GuardError, ValueError, OSError) as exc:
            errors.append(f"catalog query failed: {exc}")

    if targets.seeded:
        try:
            row_counts = extract_report(
                run_query(project_ref, token, build_row_count_sql(targets.seeded), api)
            )
        except (urllib.error.URLError, GuardError, ValueError, OSError) as exc:
            errors.append(
                f"row-count query failed (recorded, not fatal on its own): {exc}"
            )

    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "production-catalog-verification.json").write_text(
        json.dumps(
            {
                "allowlist": allowlist,
                "targets": targets.as_dict(),
                "privilege_expectations": [e.as_dict() for e in targets.privileges],
                "noop_declaration": targets.noop_declaration,
                "pure_data": targets.pure_data,
                "catalog": catalog,
                "row_counts": row_counts,
                "behavior_checks": behavior_checks,
                "behavior_results": behavior_results,
                "errors": errors,
                "enforcing": enforcing,
            },
            indent=2,
            sort_keys=True,
            default=str,
        ),
        encoding="utf-8",
    )
    markdown, failures = render_report(
        allowlist,
        targets,
        catalog,
        row_counts,
        errors,
        enforcing,
        behavior_checks=behavior_checks,
        behavior_results=behavior_results,
        behavior_error=behavior_error,
        reviewed_no_durable=reviewed_no_durable,
        tolerate_absent_schemas=ledger_name != "production",
    )
    (output_dir / "production-catalog-verification.md").write_text(
        markdown, encoding="utf-8"
    )
    print(markdown)

    if not failures:
        print("CATALOG VERIFICATION: no hard failure found.")
        return 0
    for failure in failures:
        print(f"CATALOG VERIFICATION FAILURE: {failure}", file=sys.stderr)
    if not enforcing:
        print(
            "Record-only mode: the failures above are reported, not enforced, "
            "because the apply step did not succeed.",
            file=sys.stderr,
        )
        return 0
    return 1


# Durable catalog outcome of the guarded DO block in migration 20261022052540
# (issue #4578): the idempotent re-apply of 20260722221200 must leave the
# sample quantity-state column and its three named constraints in place.
CATEGORY_DFLOW_SAMPLE_QUANTITY_STATE = """
  (to_regclass('dflow.sample') is not null
   and to_regclass('dflow.sample_box') is not null
   and exists (select 1 from pg_attribute a
                where a.attrelid = to_regclass('dflow.sample')
                  and a.attname = 'quantity_migration_state' and not a.attisdropped)
   and (select count(*) from pg_constraint c
         where (c.conrelid, c.conname) in (
           (to_regclass('dflow.sample'), 'sample_quantity_migration_state_check'),
           (to_regclass('dflow.sample_box'), 'sample_box_ownership_state_check'),
           (to_regclass('dflow.sample_box'), 'sample_box_owner_factory_fkey'))) = 3)
"""
CATALOG_CONTRACTS["dflow_sample_quantity_state_v1"] = CATEGORY_DFLOW_SAMPLE_QUANTITY_STATE


# Durable catalog outcome of migration 20261105222623 (issue #5020,
# Core Product Type): exactly one arm's four
# product-description tables and four indexes exist. The configured sandbox
# carries only schema dflow; configured production carries dflow_prod plus a
# STALE dflow schema that the
# migration must not touch, so each arm also asserts the other schema's pair
# is absent.
CATEGORY_DFLOW_PRODUCT_DESCRIPTION_TABLES = """
  ((to_regclass('dflow.mg_combination_description') is not null
    and to_regclass('dflow.mg_combination_description_history') is not null
    and to_regclass('dflow.item_product_description') is not null
    and to_regclass('dflow.item_product_description_history') is not null
    and to_regclass('dflow.item_product_description_combination_idx') is not null
    and to_regclass('dflow.item_product_description_review_idx') is not null
    and to_regclass('dflow.item_product_description_run_idx') is not null
    and to_regclass('dflow.mg_combination_description_run_idx') is not null
    and to_regclass('dflow_prod.mg_combination_description') is null)
   or (to_regclass('dflow_prod.mg_combination_description') is not null
    and to_regclass('dflow_prod.mg_combination_description_history') is not null
    and to_regclass('dflow_prod.item_product_description') is not null
    and to_regclass('dflow_prod.item_product_description_history') is not null
    and to_regclass('dflow_prod.item_product_description_combination_idx') is not null
    and to_regclass('dflow_prod.item_product_description_review_idx') is not null
    and to_regclass('dflow_prod.item_product_description_run_idx') is not null
    and to_regclass('dflow_prod.mg_combination_description_run_idx') is not null
    and to_regclass('dflow.mg_combination_description') is null))
"""
CATALOG_CONTRACTS["dflow_product_description_tables_v1"] = CATEGORY_DFLOW_PRODUCT_DESCRIPTION_TABLES

# Same migration: both trigger functions exist and the three named triggers
# fire on exactly the arm's tables (two audit triggers, one write guard).
CATEGORY_DFLOW_PRODUCT_DESCRIPTION_TRIGGERS = """
  ((to_regprocedure('dflow.product_description_row_audit()') is not null
    and to_regprocedure('dflow.item_product_description_protect_human_override()') is not null
    and (select count(*) from pg_trigger t
          where t.tgname = 'product_description_audit'
            and t.tgrelid in (to_regclass('dflow.mg_combination_description'),
                              to_regclass('dflow.item_product_description'))) = 2
    and exists (select 1 from pg_trigger t
                 where t.tgname = 'item_product_description_write_guard'
                   and t.tgrelid = to_regclass('dflow.item_product_description')))
   or (to_regprocedure('dflow_prod.product_description_row_audit()') is not null
    and to_regprocedure('dflow_prod.item_product_description_protect_human_override()') is not null
    and (select count(*) from pg_trigger t
          where t.tgname = 'product_description_audit'
            and t.tgrelid in (to_regclass('dflow_prod.mg_combination_description'),
                              to_regclass('dflow_prod.item_product_description'))) = 2
    and exists (select 1 from pg_trigger t
                 where t.tgname = 'item_product_description_write_guard'
                   and t.tgrelid = to_regclass('dflow_prod.item_product_description'))))
"""
CATALOG_CONTRACTS["dflow_product_description_triggers_v1"] = CATEGORY_DFLOW_PRODUCT_DESCRIPTION_TRIGGERS

# Same migration, grants: the sandbox arm is owner-only (postgres admin, no
# grant roles exist there); the production arm — discriminated from the
# sandbox arm exactly like its sibling contracts — grants the item-master
# grants role all four verbs on both live tables and INSERT on both history
# tables. The role-existence guard keeps the probe from raising instead of
# failing cleanly if the role were missing.
CATEGORY_DFLOW_PRODUCT_DESCRIPTION_GRANTS = """
  ((to_regclass('dflow.mg_combination_description') is not null
     and to_regclass('dflow_prod.mg_combination_description') is null)
   or (to_regclass('dflow_prod.mg_combination_description') is not null
     and to_regclass('dflow.mg_combination_description') is null
     and exists (select 1 from pg_roles where rolname = 'designflow_prod_item_master_grants')
     and has_table_privilege('designflow_prod_item_master_grants', 'dflow_prod.item_product_description', 'SELECT, INSERT, UPDATE, DELETE')
     and has_table_privilege('designflow_prod_item_master_grants', 'dflow_prod.mg_combination_description', 'SELECT, INSERT, UPDATE, DELETE')
     and has_table_privilege('designflow_prod_item_master_grants', 'dflow_prod.item_product_description_history', 'INSERT')
     and has_table_privilege('designflow_prod_item_master_grants', 'dflow_prod.mg_combination_description_history', 'INSERT')))
"""
CATALOG_CONTRACTS["dflow_product_description_grants_v1"] = CATEGORY_DFLOW_PRODUCT_DESCRIPTION_GRANTS


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--allowlist", required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--project-ref", required=True)
    parser.add_argument("--ledger-name", choices=LEDGER_NAMES, default="production")
    parser.add_argument(
        "--remote-ledger",
        type=Path,
        required=True,
        help="production ledger captured before apply, for co-presence rules",
    )
    # The token comes from the ENVIRONMENT, never argv. Process arguments are
    # visible in OS process listings, and the rest of this lane already passes
    # SUPABASE_ACCESS_TOKEN by env.
    parser.add_argument(
        "--token-env",
        default="SUPABASE_ACCESS_TOKEN",
        help="name of the env var holding the Management API token",
    )
    parser.add_argument(
        "--mode",
        choices=("enforce", "record"),
        default="enforce",
        help="enforce fails the job on a missing relation or missing evidence",
    )
    args = parser.parse_args()
    token = os.environ.get(args.token_env, "")
    if not token:
        print(
            f"CATALOG VERIFICATION BLOCKED: {args.token_env} is empty. Failing "
            "rather than reporting a verification that could never have run.",
            file=sys.stderr,
        )
        return 1
    try:
        return verify(
            args.repo.resolve(),
            args.allowlist,
            args.output_dir,
            args.project_ref,
            token,
            enforcing=args.mode == "enforce",
            remote_ledger=args.remote_ledger,
            ledger_name=args.ledger_name,
        )
    except (GuardError, OSError) as exc:
        print(f"CATALOG VERIFICATION BLOCKED: {exc}", file=sys.stderr)
        return 1

CATEGORY_ORDERLIST_BRIDGE_COVERING_INDEX = """
  (select count(*) = 1
    from pg_index i
    join pg_class idx on idx.oid = i.indexrelid
    join pg_namespace ns on ns.oid = idx.relnamespace
    join pg_class rel on rel.oid = i.indrelid
    join pg_am am on am.oid = idx.relam
    where ns.nspname = 'plm'
      and idx.relname = 'style_tracker_item_bridge_plm_item_cover_idx'
      and rel.oid = to_regclass('plm.style_tracker_item_bridge')
      and am.amname = 'btree'
      and i.indisvalid
      and i.indisready
      and not i.indisunique
      and i.indnkeyatts = 1
      and i.indnatts = 4
      and i.indpred is null
      and i.indexprs is null
      and %s = %s)
  and to_regclass('plm.style_tracker_item_bridge_plm_item_idx') is null
""" % (
    INDEXDEF_NORMALIZE % "pg_get_indexdef(i.indexrelid)",
    INDEXDEF_NORMALIZE % (
        "'CREATE INDEX style_tracker_item_bridge_plm_item_cover_idx"
        " ON plm.style_tracker_item_bridge USING btree (plm_item_id)"
        " INCLUDE (id, style_tracker_row_id, tracker_type)'"
    ),
)
CATALOG_CONTRACTS["orderlist_bridge_covering_index_v1"] = CATEGORY_ORDERLIST_BRIDGE_COVERING_INDEX

# Durable catalog outcome of the single dynamic-execution marker in migration
# 20260830204711 (`execute format('comment on column ...')`, issue #505).
#
# WHY A COMMENT CONTRACT AND NOT A ROW COUNT. That marker's only effect is this
# column comment. The migration also updates two `public.licensors` rows, and it
# is tempting to cite those row counts as the marker's coverage -- but they are
# produced by different statements. Citing them would be a rationale claiming
# coverage it does not have: the row checks would pass with the comment never
# written. The sidecar's row-count checks cover the UPDATEs; this contract covers
# the marker. Each claim is answerable by the thing it names.
#
# The expected text is compared byte-exact against the literal the migration
# declares once as `c_comment`. Editing the migration changes its SHA-256, which
# invalidates the hash-bound sidecar before this contract is ever consulted, so
# the two cannot drift into silent disagreement.
LICENSORS_EXTERNAL_ID_COMMENT = (
    'Canonical licensor code, aligned to core.licensor.code since 2026-08-07 '
    '(owner ruling: change DS to DY at its source). Legacy values DS/WWE were '
    'normalised to DY/WW by issue #505. public.dam_character_catalog still '
    'carries a defensive DS/WWE remap; it is now a no-op and is deliberately '
    'retained as a safety net.'
)
CATEGORY_LICENSORS_EXTERNAL_ID_CANONICAL_COMMENT = """
  (select count(*) = 1
     from pg_description d
     join pg_class c on c.oid = d.objoid
     join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attnum = d.objsubid
    where n.nspname = 'public'
      and c.relname = 'licensors'
      and a.attname = 'external_id'
      and d.description = '""" + LICENSORS_EXTERNAL_ID_COMMENT.replace("'", "''") + """')
"""
CATALOG_CONTRACTS["licensors_external_id_canonical_comment_v1"] = (
    CATEGORY_LICENSORS_EXTERNAL_ID_CANONICAL_COMMENT
)

# Durable catalog outcome of the single dynamic-execution marker in migration
# 20260905063701 (`execute 'alter publication supabase_realtime add table
# public.style_tracker_rows'`, issue #2331).
#
# The marker's whole effect is one publication membership row, so the contract
# names exactly that. It also asserts the two preconditions the migration's
# guards test, because a membership assertion that silently passed on a database
# with no realtime publication -- or no table -- would prove nothing. On a target
# that genuinely has no realtime stack the migration is a deliberate no-op and
# this contract must not be cited for it.
#
# Replica identity is NOT asserted here: the migration deliberately leaves it at
# DEFAULT (the table's primary key is what postgres_changes needs), so pinning it
# would assert something the marker never wrote.
CATEGORY_STYLE_TRACKER_ROWS_REALTIME_PUBLICATION = """
  exists (select 1 from pg_publication where pubname = 'supabase_realtime')
  and to_regclass('public.style_tracker_rows') is not null
  and exists (
    select 1
      from pg_publication_tables p
     where p.pubname = 'supabase_realtime'
       and p.schemaname = 'public'
       and p.tablename = 'style_tracker_rows')
"""
CATALOG_CONTRACTS["style_tracker_rows_realtime_publication_v1"] = (
    CATEGORY_STYLE_TRACKER_ROWS_REALTIME_PUBLICATION
)


# Durable catalog outcome of migration 20261111170334 (u2giants/popdam3#804
# task 1): the supabase_realtime publication no longer carries the 13 tables no
# application subscribes to, and still carries the six crm tables PopCRM
# listens to. The migration's statements sit inside a guarded DO block, which
# the statement lexer cannot read, so this named contract is its positive,
# hash-bound assertion. The three public tables PopDAM listens to are not
# asserted: the migration never names them.
CATEGORY_REALTIME_PUBLICATION_TRIM_UNSUBSCRIBED = """
  exists (select 1 from pg_publication where pubname = 'supabase_realtime')
  and not exists (
    select 1
      from pg_publication_tables p
     where p.pubname = 'supabase_realtime'
       and (p.schemaname || '.' || p.tablename) = any (array[
         'app.activity','app.comment','app.notification',
         'crm.licensor_approval_thread','dam.asset','dam.style_group',
         'pim.customer_order','pim.product','pim.product_assignee',
         'pim.product_sample','pim.product_submission',
         'pim.revision_request','pim.stage_history']))
  and (select count(*)
         from pg_publication_tables p
        where p.pubname = 'supabase_realtime'
          and p.schemaname = 'crm'
          and p.tablename = any (array[
            'email_message','task','note','meeting_note',
            'opportunity','department'])) = 6
"""
CATALOG_CONTRACTS["realtime_publication_trim_unsubscribed_v1"] = (
    CATEGORY_REALTIME_PUBLICATION_TRIM_UNSUBSCRIBED
)


# Durable catalog outcome of migration 20261111233202 (u2giants/popdam3#804
# task 2): every table an application subscribes to with postgres_changes is
# in the supabase_realtime publication. The migration's statements sit inside
# a guarded DO block, which the statement lexer cannot read, so this named
# contract is its positive, hash-bound assertion.
CATEGORY_REALTIME_PUBLICATION_ADD_SUBSCRIBED = """
  exists (select 1 from pg_publication where pubname = 'supabase_realtime')
  and (select count(*)
         from pg_publication_tables p
        where p.pubname = 'supabase_realtime'
          and (p.schemaname || '.' || p.tablename) = any (array[
            'public.render_queue','crm.ingested_domain','core.contact',
            'core.contact_company','public.admin_config',
            'public.agent_registrations'])) = 6
"""
CATALOG_CONTRACTS["realtime_publication_add_subscribed_v1"] = (
    CATEGORY_REALTIME_PUBLICATION_ADD_SUBSCRIBED
)


# Issue #2449. One ledger records creative-to-submission property mapping.
#
# The migration's two dynamic executions re-derive api.db_data_admin_scraped_properties
# and api.db_data_admin_decide_property_match from the catalog and edit them in
# place, so the reviewed migration text does not restate either body. This
# contract reads the durable outcome of exactly those two statements: both
# routines exist, the reader names the surviving ledger and no longer names the
# retired one, the writer supplies the generic submission identity, the retired
# pair is gone, and the rebuilt member table carries the generic identity with
# its access posture and append-only guards intact.
_DECIDE_PROPERTY_MATCH_DEF = (
    "pg_get_functiondef(to_regprocedure("
    "'api.db_data_admin_decide_property_match(uuid,text,bigint[],text,uuid)'))"
)
SINGLE_CREATIVE_SUBMISSION_RESOLUTION_LEDGER_CONTRACT = _shape_contract(
    relations=(
        'plm.dcp_opa_property_resolution',
        'plm.dcp_opa_property_resolution_member',
        'plm.creative_submission_property_resolution_archive',
        'plm.creative_submission_property_resolution_member_archive',
    ),
    routines=(
        'api.db_data_admin_scraped_properties(text,text,integer)',
        'api.db_data_admin_decide_property_match(uuid,text,bigint[],text,uuid)',
    ),
    policies=(
        ('plm.dcp_opa_property_resolution_member',
         'dcp_opa_property_resolution_member_read'),
    ),
    triggers=(
        ('plm.dcp_opa_property_resolution_member',
         'dcp_opa_property_resolution_member_append_only'),
        ('plm.dcp_opa_property_resolution_member',
         'dcp_opa_property_resolution_member_no_truncate'),
        ('plm.dcp_opa_property_resolution_member',
         'dcp_opa_property_resolution_member_mapping_header_check'),
    ),
)
SINGLE_CREATIVE_SUBMISSION_RESOLUTION_LEDGER_CONTRACT += (
    " and to_regclass('plm.creative_submission_property_resolution') is null"
    " and to_regclass('plm.creative_submission_property_resolution_member') is null"
    " and (select count(*) from pg_attribute a"
    " where a.attrelid=to_regclass('plm.dcp_opa_property_resolution_member')"
    " and a.attname in ('submission_source_system','submission_source_table','submission_source_id')"
    " and a.attnotnull and not a.attisdropped)=3"
    " and not (select a.attnotnull from pg_attribute a"
    " where a.attrelid=to_regclass('plm.dcp_opa_property_resolution_member')"
    " and a.attname='licensed_property_id' and not a.attisdropped)"
    " and (select c.relforcerowsecurity from pg_class c"
    " where c.oid=to_regclass('plm.dcp_opa_property_resolution_member'))"
    " and position('plm.dcp_opa_property_resolution_member' in %s)>0" % _SCRAPED_PROPERTIES_DEF +
    " and position('creative_submission_property_resolution' in %s)=0" % _SCRAPED_PROPERTIES_DEF +
    " and position('submission_source_system, submission_source_table' in %s)>0" % _DECIDE_PROPERTY_MATCH_DEF +
    " and position('s.licensed_property_id::text, s.licensed_property_id' in %s)>0" % _DECIDE_PROPERTY_MATCH_DEF
)
SINGLE_CREATIVE_SUBMISSION_RESOLUTION_LEDGER_CONTRACT += (
    " and exists (select 1 from pg_attribute where attrelid='plm.dcp_opa_property_resolution'::regclass and attname='creative_decision_state' and not attisdropped)"
    " and to_regprocedure('plm.enforce_dcp_opa_crosswalk_members()') is not null"
    " and exists (select 1 from pg_trigger where tgrelid='plm.dcp_opa_property_resolution'::regclass and tgname='dcp_opa_property_resolution_mapping_members_check' and tgdeferrable and tginitdeferred)"
    " and exists (select 1 from pg_trigger where tgrelid='plm.dcp_opa_property_resolution_member'::regclass and tgname='dcp_opa_property_resolution_member_append_only' and not tgisinternal and tgenabled='A')"
    " and exists (select 1 from pg_trigger where tgrelid='plm.dcp_opa_property_resolution_member'::regclass and tgname='dcp_opa_property_resolution_member_no_truncate' and not tgisinternal and tgenabled='A')"
    " and exists (select 1 from pg_trigger where tgrelid='plm.dcp_opa_property_resolution_member'::regclass and tgname='dcp_opa_property_resolution_member_mapping_header_check' and not tgisinternal and tgenabled<>'D' and tgdeferrable and tginitdeferred)"
    " and has_table_privilege('service_role','plm.dcp_opa_property_resolution_member','SELECT')"
    " and has_table_privilege('service_role','plm.dcp_opa_property_resolution_member','INSERT')"
    " and not has_table_privilege('service_role','plm.dcp_opa_property_resolution_member','UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')"
    " and has_table_privilege('authenticated','plm.dcp_opa_property_resolution_member','SELECT')"
    " and not has_table_privilege('authenticated','plm.dcp_opa_property_resolution_member','INSERT,UPDATE,DELETE,TRUNCATE')"
    " and not has_table_privilege('service_role',to_regclass('plm.creative_submission_property_resolution_archive'),'INSERT,UPDATE,DELETE,TRUNCATE')"
    " and not has_table_privilege('service_role',to_regclass('plm.creative_submission_property_resolution_member_archive'),'INSERT,UPDATE,DELETE,TRUNCATE')"
    " and exists (select 1 from pg_trigger where tgrelid=to_regclass('plm.creative_submission_property_resolution_archive') and tgname='creative_submission_property_resolution_archive_no_insert' and tgenabled='A')"
    " and exists (select 1 from pg_trigger where tgrelid=to_regclass('plm.creative_submission_property_resolution_member_archive') and tgname='creative_submission_member_archive_no_insert' and tgenabled='A')"
    " and exists (select 1 from pg_policy where polrelid='plm.dcp_opa_property_resolution'::regclass and polname='dcp_opa_property_resolution_read' and position('creative_decision_state IS NULL' in pg_get_expr(polqual,polrelid))>0)"
    " and exists (select 1 from pg_policy where polrelid='plm.dcp_opa_property_resolution_member'::regclass and polname='dcp_opa_property_resolution_member_read' and position('creative_decision_state IS NULL' in pg_get_expr(polqual,polrelid))>0)"
)
CATALOG_CONTRACTS["single_creative_submission_resolution_ledger_v1"] = (
    SINGLE_CREATIVE_SUBMISSION_RESOLUTION_LEDGER_CONTRACT
)


# Issue #2576. One stable DCP source id is the business Creative identity.
#
# The migration edits api.db_data_admin_scraped_properties and
# api.db_data_admin_decide_property_match in place with pg_get_functiondef and
# replaces api.db_data_admin_property_match_queue outright, so the reviewed
# migration text does not restate the first two bodies. This contract reads the
# durable outcome of exactly those statements the same way #2449 does: the
# routine bodies themselves, after apply.
#
# It is a strict SUPERSET of single_creative_submission_resolution_ledger_v1,
# which it supersedes for the two shared routines: every #2449 assertion is
# carried forward unchanged, so nothing that contract proved stops being proved.
_PROPERTY_MATCH_QUEUE_DEF = (
    "pg_get_functiondef(to_regprocedure("
    "'api.db_data_admin_property_match_queue(text,text,integer)'))"
)
DCP_STABLE_IDENTITY_PROPERTY_MATCH_CONTRACT = (
    SINGLE_CREATIVE_SUBMISSION_RESOLUTION_LEDGER_CONTRACT
    + " and to_regprocedure('api.db_data_admin_property_match_queue(text,text,integer)') is not null"
    # The reader groups by the stable dcpvault: identity and fails closed on a
    # terminal disagreement instead of guessing a winner.
    + " and position('identity_key' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('mapped_fingerprints' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('dcpvault:' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    # The review queue carries identity state, conflict evidence and per-copy
    # provenance alongside each pending copy.
    + " and position('identity_decision_state' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
    + " and position('identity_conflict' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
    + " and position('identity_copies' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
    + " and position('member_fingerprint' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
    # The write side returns the identity it belongs to AND refuses an approval
    # that would un-serve the identity's working mapping from a single copy.
    + " and position('identity_decision_state' in %s)>0" % _DECIDE_PROPERTY_MATCH_DEF
    + " and position('identity_copies' in %s)>0" % _DECIDE_PROPERTY_MATCH_DEF
    + " and position('would give the stable identity' in %s)>0" % _DECIDE_PROPERTY_MATCH_DEF
    # Access posture on all three routines is unchanged: licensing-manager
    # gated, security definer, pinned search_path, authenticated-only execute.
    + " and has_function_privilege('authenticated',to_regprocedure('api.db_data_admin_property_match_queue(text,text,integer)'),'EXECUTE')"
    + " and not has_function_privilege('anon',to_regprocedure('api.db_data_admin_property_match_queue(text,text,integer)'),'EXECUTE')"
    + " and not has_function_privilege('service_role',to_regprocedure('api.db_data_admin_property_match_queue(text,text,integer)'),'EXECUTE')"
    + " and has_function_privilege('authenticated',to_regprocedure('api.db_data_admin_decide_property_match(uuid,text,bigint[],text,uuid)'),'EXECUTE')"
    + " and not has_function_privilege('anon',to_regprocedure('api.db_data_admin_decide_property_match(uuid,text,bigint[],text,uuid)'),'EXECUTE')"
    + " and has_function_privilege('authenticated',to_regprocedure('api.db_data_admin_scraped_properties(text,text,integer)'),'EXECUTE')"
    + " and not has_function_privilege('anon',to_regprocedure('api.db_data_admin_scraped_properties(text,text,integer)'),'EXECUTE')"
    + " and position('require_licensing_manager_access' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
    + " and position('SECURITY DEFINER' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
    + " and position('SET search_path' in %s)>0" % _PROPERTY_MATCH_QUEUE_DEF
)
CATALOG_CONTRACTS["dcp_stable_identity_property_match_v1"] = (
    DCP_STABLE_IDENTITY_PROPERTY_MATCH_CONTRACT
)


# Issue #2579. Complete all-licensor Property-source coverage in DB Data Admin.
#
# Migration 20260910155753 lands the Paramount TrackerPlus submission landing
# schema and edits api.db_data_admin_scraped_properties and
# api.source_capture_inventory_exact in place with pg_get_functiondef, so the
# reviewed migration text does not restate those bodies. This contract reads the
# durable post-apply outcome of exactly those statements out of the catalog.
#
# It is a strict SUPERSET of dcp_stable_identity_property_match_v1, so every
# assertion #2576 and #2449 made about the shared routine is carried forward and
# nothing they proved stops being proved.
_INVENTORY_EXACT_DEF = (
    "pg_get_functiondef(to_regprocedure("
    "'api.source_capture_inventory_exact(text)'))"
)
ALL_LICENSOR_PROPERTY_SOURCE_COVERAGE_CONTRACT = (
    DCP_STABLE_IDENTITY_PROPERTY_MATCH_CONTRACT
    # The TrackerPlus submission landing schema exists, is append-only for the
    # loader role and is never readable or writable by public or anon.
    + " and to_regclass('plm.pmt_trackerplus_submission_capture') is not null"
    + " and to_regclass('plm.pmt_trackerplus_submission_property') is not null"
    + " and exists (select 1 from pg_class where oid='plm.pmt_trackerplus_submission_capture'::regclass and relrowsecurity)"
    + " and exists (select 1 from pg_class where oid='plm.pmt_trackerplus_submission_property'::regclass and relrowsecurity)"
    + " and has_table_privilege('service_role','plm.pmt_trackerplus_submission_capture','INSERT')"
    + " and has_table_privilege('service_role','plm.pmt_trackerplus_submission_property','INSERT')"
    + " and not has_table_privilege('service_role','plm.pmt_trackerplus_submission_property','DELETE,TRUNCATE')"
    + " and not has_table_privilege('authenticated','plm.pmt_trackerplus_submission_property','INSERT,UPDATE,DELETE,TRUNCATE')"
    + " and not has_table_privilege('anon','plm.pmt_trackerplus_submission_property','SELECT')"
    + " and to_regprocedure('plm.begin_pmt_trackerplus_submission_capture(text,text,text,text,timestamptz,integer,text,text)') is not null"
    + " and to_regprocedure('plm.load_pmt_trackerplus_submission_capture_chunk(uuid,integer,jsonb)') is not null"
    + " and to_regprocedure('plm.finalize_pmt_trackerplus_submission_capture(uuid)') is not null"
    + " and not has_function_privilege('anon',to_regprocedure('plm.load_pmt_trackerplus_submission_capture_chunk(uuid,integer,jsonb)'),'EXECUTE')"
    + " and not has_function_privilege('authenticated',to_regprocedure('plm.load_pmt_trackerplus_submission_capture_chunk(uuid,integer,jsonb)'),'EXECUTE')"
    # The reader gained exactly three new source groups, each pinned to its own
    # latest complete capture clock.
    + " and position('plm.pmt_trackerplus_submission_property' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('plm.coke_asset_property_option' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('plm.wwe_property' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('pmt_trackerplus_latest' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('coke_property_latest' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('wwe_submission_latest' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    # Paramount Creative stays a separate group from Paramount Submissions.
    + " and position('Submissions (TrackerPlus)' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('Creative (Asset Library Property choices)' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('plm.pmt_property' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    # No Property vocabulary is manufactured from inferred or secondary evidence.
    + " and position('coke_approval_vocabulary_value' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    + " and position('wwe_asset_property_inferred' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    + " and position('wwe_character_property_inferred' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    + " and position('wwe_style_guide_property_inferred' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    # The inventory classifies the post-inventory families and gives TrackerPlus
    # its own clock; the browser-safe view stays count-free.
    + " and to_regclass('api.source_capture_inventory') is not null"
    + " and position('pmt_trackerplus_capture_id' in %s)>0" % _INVENTORY_EXACT_DEF
    + r" and not exists (select 1 from api.source_capture_inventory where source_system='other' and (table_name like 'marvel\_%' or table_name like 'wwe\_%' or table_name like 'pmt\_trackerplus\_%'))"
    + " and not exists (select 1 from api.source_capture_inventory where row_count is not null)"
    + " and has_table_privilege('authenticated','api.source_capture_inventory','SELECT')"
    + " and not has_table_privilege('anon','api.source_capture_inventory','SELECT')"
    + " and has_function_privilege('authenticated',to_regprocedure('api.source_capture_inventory_exact(text)'),'EXECUTE')"
    + " and not has_function_privilege('anon',to_regprocedure('api.source_capture_inventory_exact(text)'),'EXECUTE')"
)
CATALOG_CONTRACTS["all_licensor_property_source_coverage_v1"] = (
    ALL_LICENSOR_PROPERTY_SOURCE_COVERAGE_CONTRACT
)


# Issue #2879. Two DCP families predate the source-inventory classifier and
# must never fall through to `other` in either its exact or browser-safe form.
DCP_INVENTORY_FAMILY_CLASSIFICATION_CONTRACT = (
    ALL_LICENSOR_PROPERTY_SOURCE_COVERAGE_CONTRACT
    + r" and position('lucasfilm\_dcp\_%%' in %s)>0" % _INVENTORY_EXACT_DEF
    + r" and position('twentieth_century\_dcp\_%%' in %s)>0" % _INVENTORY_EXACT_DEF
    + r" and position('lucasfilm_dcpvault' in %s)>0" % _INVENTORY_EXACT_DEF
    + r" and position('twentieth_century_dcpvault' in %s)>0" % _INVENTORY_EXACT_DEF
    + r" and (select count(*) from api.source_capture_inventory where source_system='lucasfilm_dcpvault' and table_name like 'lucasfilm\_dcp\_%')=20"
    + r" and (select count(*) from api.source_capture_inventory where source_system='twentieth_century_dcpvault' and table_name like 'twentieth_century\_dcp\_%')=20"
    + r" and not exists (select 1 from api.source_capture_inventory where source_system='other' and (table_name like 'lucasfilm\_dcp\_%' or table_name like 'twentieth_century\_dcp\_%'))"
)
CATALOG_CONTRACTS["dcp_inventory_family_classification_v1"] = (
    DCP_INVENTORY_FAMILY_CLASSIFICATION_CONTRACT
)


# Issue #2744. The unfiltered DB Data Admin Scraped Properties listing.
#
# Migration 20260911222514 rewrites api.db_data_admin_scraped_properties in
# place with pg_get_functiondef, so the reviewed migration text does not restate
# the body and derive_targets() -- which reads only plainly written CREATE
# statements -- names no catalog object for it. This contract reads the durable
# post-apply outcome of that EXECUTE out of the catalog instead.
#
# The regression it guards: the style-guide join hashed the FULL plm.dcp_asset
# row, so a 61 MB build side spilled work_mem to temp and the default page ran
# over the 8 s authenticated statement_timeout. Projecting the asset to
# (id, style_guide_id) before the hash build is the whole fix, so the contract
# asserts the narrow maps are present AND the wide joins are gone -- a partial
# rewrite that left either wide join behind would otherwise still pass.
#
# It is a strict SUPERSET of all_licensor_property_source_coverage_v1, so every
# assertion #2579, #2576 and #2449 made about this routine is carried forward
# when this later version supersedes theirs within one ordered batch.
DCP_NARROW_ASSET_STYLE_MAP_CONTRACT = (
    ALL_LICENSOR_PROPERTY_SOURCE_COVERAGE_CONTRACT
    # Both narrow (id, style_guide_id) asset maps are installed and materialized.
    + " and position('dcp_asset_style as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('lucasfilm_dcp_asset_style as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('select a.id,a.style_guide_id from plm.dcp_asset a' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('select a.id,a.style_guide_id from plm.lucasfilm_dcp_asset a' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    # Both style joins read the narrow map, and neither wide asset join survives.
    + " and position('join dcp_asset_style a on a.id=r.asset_id' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('join lucasfilm_dcp_asset_style a on a.id=r.asset_id' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('join plm.dcp_asset a on a.id=r.asset_id' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    + " and position('join plm.lucasfilm_dcp_asset a on a.id=r.asset_id' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    # Each page's retained-asset set is evaluated once, not twice.
    + " and position('page_dcp_retained_assets as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + " and position('page_lucasfilm_dcp_retained_assets as materialized' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    # The superseded wide asset-context shape is gone entirely.
    + " and position('dcp_asset_context' in %s)=0" % _SCRAPED_PROPERTIES_DEF
    # Style-guide NAMES still resolve, so the narrow map did not cost the label.
    + " and position('left join plm.dcp_style_guide g on g.id=s.style_guide_id' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    # The authorization boundary and the keyset page ordering survived the rewrite.
    + " and position('app.require_licensing_manager_access()' in %s)>0" % _SCRAPED_PROPERTIES_DEF
    + ' and position(\'l.row_key collate "C" > v_cursor_key collate "C"\' in %s)>0' % _SCRAPED_PROPERTIES_DEF
)
CATALOG_CONTRACTS["dcp_narrow_asset_style_map_v1"] = (
    DCP_NARROW_ASSET_STYLE_MAP_CONTRACT
)



# Issue #2863. ColdLion landing unit 5b: the /prepackDetail and /proddetails
# detail tables.
#
# Structure only -- the migration loads no rows and creates no loader -- so what
# is verified post-apply is the grain. Both keys were proven over a live 2026-09-15
# sample with ZERO duplicate collapse (docs/coldlion-unit-5b-grain-proof-20260915.md),
# and /proddetails proved TWO independent identities: the vendor row id pkey and
# (prodOrderNo, prodLineSeq). Both are asserted here, because a production catalog
# that carried only the primary key would let a future change drop the second one
# silently and start collapsing two order lines into one.
#
# The landing layer is also unreachable by any application role, so the contract
# asserts row level security on both tables and the absence of any anon or
# authenticated grant -- the rule the whole coldlion schema depends on.
# Shared, unchanged lockdown/field-disposition half of the coldlion unit 5b contracts.
_COLDLION_UNIT_5B_LANDING_COMMON = (
    ""
    # Complete field disposition: 18 source + 5 provenance, and 21 source plus the
    # request-stamped company_code + 5 provenance. No field dropped, none invented.
    # information_schema views are role-filtered the same way role_table_grants is:
    # under supabase_read_only_user they return nothing for coldlion, so a column
    # census there would be unfalsifiable. pg_attribute is the unfiltered catalog.
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.prepack_detail') and a.attnum>0 and not a.attisdropped)=23"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.prod_detail') and a.attnum>0 and not a.attisdropped)=27"
    # ColdLion emits BOTH itemPrice and ItemPrice; folding them would lose a field.
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.prepack_detail') and a.attnum>0 and not a.attisdropped and a.attname in ('item_price','item_price_capitalized'))=2"
    # No application role may reach the landing layer, and RLS is on.
    #
    # The grant half deliberately does NOT read information_schema.role_table_grants.
    # That view is filtered to grants the CURRENT role granted or holds, and the
    # governed verification connects as supabase_read_only_user, for which it returns
    # no rows at all -- so a "no rows" test there would be unconditionally true and
    # could never fail. has_table_privilege() is a catalog function with no such
    # role-visibility filter and answers the real question on any connection.
    #
    # Checking anon and authenticated also covers PUBLIC: has_table_privilege() folds
    # a privilege held via PUBLIC into every role's answer, and PUBLIC is not a role
    # name the function accepts.
    + " and (select bool_and(relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='coldlion' and c.relname in ('prepack_detail','prod_detail'))"
    + " and (select count(*) from unnest(array['anon','authenticated']) g(r) cross join unnest(array['coldlion.prepack_detail','coldlion.prod_detail']) t(n) cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p(v) where has_table_privilege(g.r,t.n,p.v))=0"
    # RLS with no policy is the second half of the lockdown: a policy added later
    # would open a path the grant check alone does not describe.
    + " and (select count(*) from pg_policies where schemaname='coldlion' and tablename in ('prepack_detail','prod_detail'))=0"
    # D5: no per-row raw archive, and no FK out of the landing schema.
    + " and (select count(*) from pg_attribute a where a.attrelid in (to_regclass('coldlion.prepack_detail'),to_regclass('coldlion.prod_detail')) and a.attnum>0 and not a.attisdropped and a.attname='raw')=0"
    + " and (select count(*) from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace join pg_class rt on rt.oid=c.confrelid join pg_namespace rn on rn.oid=rt.relnamespace where c.contype='f' and n.nspname='coldlion' and t.relname in ('prepack_detail','prod_detail') and rn.nspname<>'coldlion')=0"
)

COLDLION_UNIT_5B_LANDING_CONTRACT = (
    _shape_contract(
        relations=('coldlion.prepack_detail','coldlion.prod_detail'),
        constraints=(
            ('coldlion.prepack_detail','prepack_detail_pkey'),
            ('coldlion.prod_detail','prod_detail_pkey'),
            ('coldlion.prod_detail','prod_detail_company_code_prod_order_no_prod_line_seq_key'),
            ('coldlion.prepack_detail','prepack_detail_run_id_fkey'),
            ('coldlion.prod_detail','prod_detail_run_id_fkey'),
        ),
    )
    # The proven grain, stated exactly, on both tables.
    + " and (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('coldlion.prepack_detail') and contype='p')='PRIMARY KEY (company_code, prepack_code, sequence_no)'"
    + " and (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('coldlion.prod_detail') and contype='p')='PRIMARY KEY (company_code, pkey)'"
    + " and (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('coldlion.prod_detail') and contype='u')='UNIQUE (company_code, prod_order_no, prod_line_seq)'"
    + _COLDLION_UNIT_5B_LANDING_COMMON
)
CATALOG_CONTRACTS["coldlion_unit_5b_landing_v1"] = (
    COLDLION_UNIT_5B_LANDING_CONTRACT
)

# Issue #3234, migration 20260930212107. ColdLion reuses prod_line_seq inside one
# production order, so the (company_code, prod_order_no, prod_line_seq) unique key
# was dropped; the vendor row id pkey stays the only identity. This contract is
# v1 with that key replaced by an assertion that prod_detail carries NO unique
# constraint at all. It reads pg_constraint (not information_schema, which is
# role-filtered for coldlion under supabase_read_only_user), and as a
# catalog_contract over the same relations it supersedes v1 in any batch that
# carries both versions.
COLDLION_UNIT_5B_LANDING_CONTRACT_V2 = (
    _shape_contract(
        relations=('coldlion.prepack_detail','coldlion.prod_detail'),
        constraints=(
            ('coldlion.prepack_detail','prepack_detail_pkey'),
            ('coldlion.prod_detail','prod_detail_pkey'),
            ('coldlion.prepack_detail','prepack_detail_run_id_fkey'),
            ('coldlion.prod_detail','prod_detail_run_id_fkey'),
        ),
    )
    + " and (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('coldlion.prepack_detail') and contype='p')='PRIMARY KEY (company_code, prepack_code, sequence_no)'"
    + " and (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('coldlion.prod_detail') and contype='p')='PRIMARY KEY (company_code, pkey)'"
    + " and (select count(*) from pg_constraint where conrelid=to_regclass('coldlion.prod_detail') and contype='u')=0"
    + _COLDLION_UNIT_5B_LANDING_COMMON
)
CATALOG_CONTRACTS["coldlion_unit_5b_landing_v2"] = (
    COLDLION_UNIT_5B_LANDING_CONTRACT_V2
)


# Issue #2988. api.dam_order_list must keep invoker semantics while reading the
# two party display names through narrow authenticated-only directories, so a
# signed-in PopDAM user with no app.user_role row stops paying a per-row
# core.customer / core.factory policy evaluation on every bounded page.
DAM_ORDER_LIST_ROLE_FREE_PARTY_NAMES_CONTRACT = (
    "exists (select 1 from pg_class c where c.oid=to_regclass('api.dam_order_list')"
    " and c.relkind='v'"
    " and c.reloptions @> array['security_invoker=true']::text[]"
    " and position('dam_order_list_customer_directory' in pg_get_viewdef(c.oid,true))>0"
    " and position('dam_order_list_vendor_directory' in pg_get_viewdef(c.oid,true))>0"
    " and position('core.customer' in pg_get_viewdef(c.oid,true))=0"
    " and position('core.factory' in pg_get_viewdef(c.oid,true))=0"
    " and has_table_privilege('authenticated',c.oid,'SELECT')"
    # The roles that read this view today must still be able to read it. The
    # first shape of this repair raised insufficient_privilege from a joined
    # SECURITY DEFINER helper, which a LEFT JOIN does not swallow, so
    # service_role and every no-JWT session got 42501 instead of rows. Nothing
    # in the catalog caught that, so it is pinned here.
    " and has_table_privilege('service_role',c.oid,'SELECT')"
    " and not has_table_privilege('anon',c.oid,'SELECT'))"
    # Both directories are OWNER-evaluated views, never invoker views and never
    # functions: a view cannot raise, so it cannot abort the order list.
    " and exists (select 1 from pg_class c"
    " where c.oid=to_regclass('dam.dam_order_list_customer_directory')"
    " and c.relkind='v' and c.relowner::regrole::text='postgres'"
    " and coalesce(c.reloptions,array[]::text[])"
    " @> array['security_invoker=false']::text[]"
    " and position('customer_id' in pg_get_viewdef(c.oid,true))>0"
    " and position('customer_name' in pg_get_viewdef(c.oid,true))>0"
    " and position('core.customer' in pg_get_viewdef(c.oid,true))>0"
    " and position('has_any_role' in pg_get_viewdef(c.oid,true))=0"
    " and (select count(*) from pg_attribute a where a.attrelid=c.oid"
    " and a.attnum>0 and not a.attisdropped)=2"
    " and has_table_privilege('authenticated',c.oid,'SELECT')"
    " and has_table_privilege('service_role',c.oid,'SELECT')"
    " and not has_table_privilege('anon',c.oid,'SELECT'))"
    " and exists (select 1 from pg_class c"
    " where c.oid=to_regclass('dam.dam_order_list_vendor_directory')"
    " and c.relkind='v' and c.relowner::regrole::text='postgres'"
    " and coalesce(c.reloptions,array[]::text[])"
    " @> array['security_invoker=false']::text[]"
    " and position('vendor_id' in pg_get_viewdef(c.oid,true))>0"
    " and position('vendor_name' in pg_get_viewdef(c.oid,true))>0"
    " and position('core.factory' in pg_get_viewdef(c.oid,true))>0"
    " and position('has_any_role' in pg_get_viewdef(c.oid,true))=0"
    " and (select count(*) from pg_attribute a where a.attrelid=c.oid"
    " and a.attnum>0 and not a.attisdropped)=2"
    " and has_table_privilege('authenticated',c.oid,'SELECT')"
    " and has_table_privilege('service_role',c.oid,'SELECT')"
    " and not has_table_privilege('anon',c.oid,'SELECT'))"
    # The owner reading is only safe while neither source table forces RLS on
    # its owner, and the repair must not have been bought by widening either
    # table: both keep exactly the two policies they carry today.
    " and (select count(*) from pg_class c join pg_namespace n"
    " on n.oid=c.relnamespace where n.nspname='core'"
    " and c.relname in ('customer','factory')"
    " and c.relrowsecurity and not c.relforcerowsecurity"
    " and c.relowner::regrole::text='postgres')=2"
    " and (select count(*) from pg_policies where schemaname='core'"
    " and tablename in ('customer','factory')"
    " and policyname in ('shared_read','admin_write'))=4"
    " and not exists (select 1 from pg_policies where schemaname='core'"
    " and tablename in ('customer','factory')"
    " and policyname not in ('shared_read','admin_write'))"
    # No SECURITY DEFINER helper of the abandoned first shape may survive.
    " and to_regprocedure('dam.dam_order_list_customer_directory()') is null"
    " and to_regprocedure('dam.dam_order_list_vendor_directory()') is null"
    " and to_regprocedure('app.dam_order_list_customer_directory()') is null"
    " and to_regprocedure('app.dam_order_list_vendor_directory()') is null"
)
CATALOG_CONTRACTS["dam_order_list_role_free_party_names_v1"] = (
    DAM_ORDER_LIST_ROLE_FREE_PARTY_NAMES_CONTRACT
)


CATALOG_CONTRACTS["master_data_rfq_lookup_predicate_v1"] = (
    """exists (
      select 1 from pg_class c
      where c.oid = to_regclass('public.style_tracker_rows_with_bridge')
        and c.relkind = 'v'
        and strpos(
          pg_get_viewdef(c.oid),
          $predicate$(NULLIF(TRIM(BOTH FROM i."rfqItem_style_number"), ''::text) IS NOT NULL)$predicate$
        ) > 0
    )"""
)


# Issue #6996 (C4). The style-tracker view reads the licensor fallback name from
# core.licensor, the bridge FK targets core.licensor, and the retired copies are gone.
CATALOG_CONTRACTS["c4_style_tracker_core_licensor_v1"] = (
    """exists (
      select 1 from pg_class c
      where c.oid = to_regclass('public.style_tracker_rows_with_bridge')
        and c.relkind = 'v'
        and strpos(pg_get_viewdef(c.oid), 'LEFT JOIN core.licensor public_lic ON') > 0
    )
    and exists (
      select 1 from pg_constraint k
      where k.conrelid = to_regclass('plm.style_tracker_item_bridge')
        and k.conname = 'style_tracker_item_bridge_public_licensor_id_fkey'
        and k.confrelid = to_regclass('core.licensor')
    )
    and to_regclass('public.licensors') is null
    and to_regclass('public.properties') is null
    and to_regclass('public.characters') is null
    and to_regclass('public.dam_character_catalog') is null
    and to_regclass('dam.character_core_map') is null"""
)

POPSG_REFRESH_SEARCH_SYNC_QUEUE_CONTRACT = (
    # Issue #3023. The refresh reads search-sync candidates from a narrow queue
    # fed by a trigger instead of scanning every style guide file.
    "exists (select 1 from pg_class c where c.oid=to_regclass('public.style_guide_search_sync_queue')"
    " and c.relkind='r' and c.relrowsecurity"
    " and not has_table_privilege('anon',c.oid,'SELECT')"
    " and not has_table_privilege('authenticated',c.oid,'SELECT')"
    " and has_table_privilege('service_role',c.oid,'SELECT'))"
    " and exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.style_guide_files_queue_search_sync()')"
    " and p.prosecdef and md5(p.prosrc)='abddc252ee3f9c30c35e13eba7020402'"
    " and not has_function_privilege('authenticated',p.oid,'EXECUTE'))"
    " and exists (select 1 from pg_trigger t where t.tgrelid=to_regclass('public.style_guide_files')"
    " and t.tgname='trg_style_guide_files_queue_search_sync' and not t.tgisinternal and t.tgenabled='O'"
    " and t.tgfoid=to_regprocedure('public.style_guide_files_queue_search_sync()'))"
    " and exists (select 1 from pg_proc p where p.oid=to_regprocedure('public.refresh_style_guide_matviews(uuid,integer)')"
    " and p.prosecdef and md5(p.prosrc)='044a40244377bb9b64dc65efbc7ccf6a'"
    " and not has_function_privilege('authenticated',p.oid,'EXECUTE')"
    " and has_function_privilege('service_role',p.oid,'EXECUTE'))"
)
CATALOG_CONTRACTS["popsg_refresh_search_sync_queue_v1"] = (
    POPSG_REFRESH_SEARCH_SYNC_QUEUE_CONTRACT
)

# Issue #2179. ColdLion /itemImages METADATA landing table. Structure only; the
# post-apply check is the proven grain (company_code, pkey), the complete owner
# field disposition (14 ingested source fields + 5 provenance), NO image-content
# column, and the landing-layer lockdown (RLS on, no policy, no anon/authenticated
# privilege). pg_attribute and has_table_privilege are used because
# information_schema is role-filtered under supabase_read_only_user.
COLDLION_ITEM_IMAGE_METADATA_CONTRACT = (
    _shape_contract(
        relations=('coldlion.item_image_metadata',),
        constraints=(
            ('coldlion.item_image_metadata','item_image_metadata_pkey'),
            ('coldlion.item_image_metadata','item_image_metadata_run_id_fkey'),
        ),
    )
    + " and (select pg_get_constraintdef(oid) from pg_constraint where conrelid=to_regclass('coldlion.item_image_metadata') and contype='p')='PRIMARY KEY (company_code, pkey)'"
    + " and (select count(*) from pg_constraint where conrelid=to_regclass('coldlion.item_image_metadata') and contype='u')=0"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.item_image_metadata') and a.attnum>0 and not a.attisdropped)=19"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.item_image_metadata') and a.attnum>0 and not a.attisdropped and a.attname in ('company_code','pkey','resource_id','division_code','item_no','color_code','label_code','file_name','file_type','item_image_desc','created_time','created_user','mod_time','mod_user','run_id','fetched_at','source_hash','first_seen_at','last_seen_at'))=19"
    + " and (select relkind from pg_class where oid=to_regclass('coldlion.item_image_metadata'))='r'"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.item_image_metadata') and a.attnum>0 and not a.attisdropped and ((a.attname='company_code' and a.atttypid='text'::regtype) or (a.attname='pkey' and a.atttypid='int8'::regtype) or (a.attname='resource_id' and a.atttypid='int8'::regtype) or (a.attname='division_code' and a.atttypid='text'::regtype) or (a.attname='item_no' and a.atttypid='text'::regtype) or (a.attname='color_code' and a.atttypid='text'::regtype) or (a.attname='label_code' and a.atttypid='text'::regtype) or (a.attname='file_name' and a.atttypid='text'::regtype) or (a.attname='file_type' and a.atttypid='text'::regtype) or (a.attname='item_image_desc' and a.atttypid='text'::regtype) or (a.attname='created_time' and a.atttypid='timestamptz'::regtype) or (a.attname='created_user' and a.atttypid='text'::regtype) or (a.attname='mod_time' and a.atttypid='timestamptz'::regtype) or (a.attname='mod_user' and a.atttypid='text'::regtype) or (a.attname='run_id' and a.atttypid='uuid'::regtype) or (a.attname='fetched_at' and a.atttypid='timestamptz'::regtype) or (a.attname='source_hash' and a.atttypid='text'::regtype) or (a.attname='first_seen_at' and a.atttypid='timestamptz'::regtype) or (a.attname='last_seen_at' and a.atttypid='timestamptz'::regtype)))=19"
    + " and (select count(*) from pg_constraint c where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='c')=2"
    + " and (select count(*) from pg_constraint c where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='c' and position('^[0-9a-f]{64}$' in pg_get_constraintdef(c.oid))>0)=1"
    + " and (select count(*) from pg_constraint c where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='c' and pg_get_constraintdef(c.oid) ~ 'last_seen_at.*first_seen_at')=1"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.item_image_metadata') and a.attnum>0 and not a.attisdropped and a.attnotnull and a.attname in ('company_code','pkey','run_id','fetched_at','source_hash','first_seen_at','last_seen_at'))=7"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.item_image_metadata') and a.attnum>0 and not a.attisdropped and not a.attnotnull and a.attname in ('resource_id','division_code','item_no','color_code','label_code','file_name','file_type','item_image_desc','created_time','created_user','mod_time','mod_user'))=12"
    + " and (select count(*) from pg_constraint c where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='f' and pg_get_constraintdef(c.oid) ~ 'FOREIGN KEY [(]run_id[)] REFERENCES coldlion[.]sync_run[(]id[)]')=1"
    + " and (select count(*) from pg_constraint c where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='f' and pg_get_constraintdef(c.oid) !~* 'ON (DELETE|UPDATE)')=1"
    + " and (select count(*) from pg_class i join pg_index x on x.indexrelid=i.oid where i.relname='item_image_metadata_pkey_idx' and x.indrelid=to_regclass('coldlion.item_image_metadata') and pg_get_indexdef(i.oid) ~ '[(]pkey[)]')=1"
    + " and (select count(*) from pg_class i join pg_index x on x.indexrelid=i.oid where i.relname='item_image_metadata_run_id_idx' and x.indrelid=to_regclass('coldlion.item_image_metadata') and pg_get_indexdef(i.oid) ~ '[(]run_id[)]')=1"
    + " and has_table_privilege('service_role','coldlion.item_image_metadata','SELECT')"
    + " and (select count(*) from pg_attribute a where a.attrelid=to_regclass('coldlion.item_image_metadata') and a.attnum>0 and not a.attisdropped and (a.attname in ('resource_content','thumbnail128','thumbnail_128','raw') or a.atttypid='bytea'::regtype))=0"
    + " and (select relrowsecurity from pg_class where oid=to_regclass('coldlion.item_image_metadata'))"
    + " and (select count(*) from unnest(array['anon','authenticated']) g(r) cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p(v) where has_table_privilege(g.r,'coldlion.item_image_metadata',p.v))=0"
    + " and (select count(*) from pg_policies where schemaname='coldlion' and tablename='item_image_metadata')=0"
    + " and (select count(*) from pg_constraint c join pg_class rt on rt.oid=c.confrelid join pg_namespace rn on rn.oid=rt.relnamespace where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='f' and (rn.nspname<>'coldlion' or rt.relname<>'sync_run'))=0"
    + " and (select count(*) from pg_constraint c join pg_class rt on rt.oid=c.confrelid join pg_namespace rn on rn.oid=rt.relnamespace where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='f' and rn.nspname='coldlion' and rt.relname='sync_run')=1"
    + " and (select count(*) from pg_constraint c where c.conrelid=to_regclass('coldlion.item_image_metadata') and c.contype='f' and pg_get_constraintdef(c.oid) ilike 'FOREIGN KEY (run_id) REFERENCES%sync_run(id)%')=1"
)
CATALOG_CONTRACTS["coldlion_item_image_metadata_v1"] = (
    COLDLION_ITEM_IMAGE_METADATA_CONTRACT
)

WB_VALIDATE_NORMALIZED_ROW_STABLE_CONTRACT = (
    # Issue #3725. ALTER-only migration 20260928183916 marks the validator STABLE
    # (it casts text to timestamptz, which depends on TimeZone) and must leave the
    # body, search_path, security mode, return type and grants unchanged.
    "exists (select 1 from pg_proc p where p.oid=to_regprocedure('plm.wb_validate_normalized_row(text,jsonb)')"
    " and p.provolatile='s' and not p.prosecdef and p.prorettype='void'::regtype"
    " and p.proconfig=array['search_path=pg_catalog']"
    " and md5(p.prosrc)='e28fedd3c0534399a3d890f5cf69a9ec'"
    " and not has_function_privilege('anon',p.oid,'EXECUTE')"
    " and not has_function_privilege('authenticated',p.oid,'EXECUTE')"
    " and has_function_privilege('service_role',p.oid,'EXECUTE'))"
)
CATALOG_CONTRACTS["wb_validate_normalized_row_stable_v1"] = (
    WB_VALIDATE_NORMALIZED_ROW_STABLE_CONTRACT
)



# #4015 / #3890. Exact schema-only relocation: both production and sandbox
# must carry the same legacy eight-column integer shape. No row/access assertion
# is replaced by this contract; the eleven original checks remain hash-bound.
CATALOG_CONTRACTS["designflow_legacy_properties_dflow_shape_v1"] = """
exists (select 1 from pg_class where oid=to_regclass('dflow.properties_and_characters') and relkind='r')
and (select count(*) from pg_attribute where attrelid=to_regclass('dflow.properties_and_characters') and attnum>0 and not attisdropped)=8
and (select count(*) from (values
 ('id','integer',true),('name','character varying(255)',true),('type','character varying(50)',true),('licensor_id','integer',true),
 ('source_licensed_property_id','character varying(100)',false),('source_character_id','character varying(100)',false),('created_at','timestamp with time zone',true),('updated_at','timestamp with time zone',true)
) expected(name,type,not_null) join pg_attribute a on a.attrelid=to_regclass('dflow.properties_and_characters') and a.attname=expected.name and a.attnum>0 and not a.attisdropped and format_type(a.atttypid,a.atttypmod)=expected.type and a.attnotnull=expected.not_null)=8
and exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attname='id' where c.conrelid=to_regclass('dflow.properties_and_characters') and c.contype='p' and c.conkey=array[a.attnum])
"""

# #4015: information_schema.table_constraints hides constraints from a
# SELECT-only verification role. Indexed pg_catalog proves the actual validated
# id key without requiring ownership or write privileges.
CATALOG_CONTRACTS["designflow_legacy_properties_id_primary_key_v1"] = """
exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attname='id' and a.attnum>0 and not a.attisdropped where c.conrelid=to_regclass('dflow.properties_and_characters') and c.contype='p' and c.convalidated and c.conkey=array[a.attnum])
"""

# #4111: exact serving columns, dependency shapes and RPC signatures after apply.
CATALOG_CONTRACTS["dam_order_sheets_integration_v1"] = """
not exists(select 1 from (values
    ('api.dam_order_list','snapshot_test_report','text'),
    ('api.dam_order_list','snapshot_professional_photos','text'),
    ('api.dam_order_list','snapshot_contractual_sample_reorder','boolean'),
    ('plm.production_order','booking_state','text'),
    ('plm.production_order','container_booking_group','text'),
    ('plm.production_order','mbl','text'),
    ('api.dam_order_customer_settings','customer_normalized','text'),
    ('api.dam_order_customer_settings','suffix','text'),
    ('api.dam_order_customer_settings','updated_at','timestamp with time zone'),
    ('api.dam_order_customer_settings','updated_by','uuid'),
    ('api.dam_order_list','order_line_id','uuid'),
    ('api.dam_order_list','order_id','uuid'),
    ('api.dam_order_list','production_order_number','text'),
    ('api.dam_order_list','order_status','text'),
    ('api.dam_order_list','company_id','uuid'),
    ('api.dam_order_list','customer_name','text'),
    ('api.dam_order_list','factory_id','uuid'),
    ('api.dam_order_list','vendor_name','text'),
    ('api.dam_order_list','ordering_company','text'),
    ('api.dam_order_list','order_date','date'),
    ('api.dam_order_list','sent_po_date','date'),
    ('api.dam_order_list','seal_container_date','date'),
    ('api.dam_order_list','vendor_delivery_date','date'),
    ('api.dam_order_list','requested_ship_date','date'),
    ('api.dam_order_list','actual_ship_date','date'),
    ('api.dam_order_list','booking_state','text'),
    ('api.dam_order_list','etd','date'),
    ('api.dam_order_list','eta','date'),
    ('api.dam_order_list','warehouse_date','date'),
    ('api.dam_order_list','container_booking_group','text'),
    ('api.dam_order_list','mbl','text'),
    ('api.dam_order_list','close_tracking','boolean'),
    ('api.dam_order_list','order_voided_at','timestamp with time zone'),
    ('api.dam_order_list','order_void_reason','text'),
    ('api.dam_order_list','line_number','text'),
    ('api.dam_order_list','order_person','text'),
    ('api.dam_order_list','order_type','text'),
    ('api.dam_order_list','customer_suffix','text'),
    ('api.dam_order_list','customer_po_number','text'),
    ('api.dam_order_list','assortment_id','text'),
    ('api.dam_order_list','assortment_component_ordinal','integer'),
    ('api.dam_order_list','sku','text'),
    ('api.dam_order_list','sku_normalized','text'),
    ('api.dam_order_list','quantity_ordered','numeric'),
    ('api.dam_order_list','quantity_shipped','numeric'),
    ('api.dam_order_list','unit_cost','numeric'),
    ('api.dam_order_list','order_depth_inches','numeric'),
    ('api.dam_order_list','case_pack','numeric'),
    ('api.dam_order_list','cases_reported','numeric'),
    ('api.dam_order_list','ship_to','text'),
    ('api.dam_order_list','start_ship_date','date'),
    ('api.dam_order_list','start_ship_raw','text'),
    ('api.dam_order_list','cancel_date','date'),
    ('api.dam_order_list','cancel_raw','text'),
    ('api.dam_order_list','cargo_forecast_date','date'),
    ('api.dam_order_list','cargo_forecast_raw','text'),
    ('api.dam_order_list','test_report','text'),
    ('api.dam_order_list','professional_photos','text'),
    ('api.dam_order_list','contractual_sample_reorder','boolean'),
    ('api.dam_order_list','line_status','text'),
    ('api.dam_order_list','line_voided_at','timestamp with time zone'),
    ('api.dam_order_list','line_void_reason','text'),
    ('api.dam_order_list','source_style_type','text'),
    ('api.dam_order_list','master_data_match_status','text'),
    ('api.dam_order_list','item_id','uuid'),
    ('api.dam_order_list','item_number','text'),
    ('api.dam_order_list','item_style_number','text'),
    ('api.dam_order_list','item_name','text'),
    ('api.dam_order_list','item_description','text'),
    ('api.dam_order_list','style_tracker_bridge_id','uuid'),
    ('api.dam_order_list','style_tracker_row_id','uuid'),
    ('api.dam_order_list','master_data_tracker_type','text'),
    ('api.dam_order_list','master_data_description','text'),
    ('api.dam_order_list','master_data_license_status','text'),
    ('api.dam_order_list','master_data_licensor','text'),
    ('api.dam_order_list','master_data_default_vendor','text'),
    ('api.dam_order_list','master_data_customer','text'),
    ('api.dam_order_list','snapshot_sku','text'),
    ('api.dam_order_list','snapshot_description','text'),
    ('api.dam_order_list','snapshot_license_status','text'),
    ('api.dam_order_list','snapshot_style_type','text'),
    ('api.dam_order_list','snapshot_source_row','text'),
    ('api.dam_order_list','item_link_missing','boolean'),
    ('api.dam_order_list','item_link_type_mismatch','boolean'),
    ('api.dam_order_list','google_source_id','text'),
    ('api.dam_order_list','coldlion_source_id','text'),
    ('api.dam_order_list','line_created_at','timestamp with time zone'),
    ('api.dam_order_list','line_updated_at','timestamp with time zone'),
    ('api.dam_order_list','product_workflow_source','text'),
    ('api.dam_order_list','master_data_sample_vendor','text'),
    ('api.dam_order_list','sample_depth_inches','numeric'),
    ('api.dam_order_list','cases_error','text'),
    ('api.dam_order_list','assortment_parent_quantity','numeric'),
    ('api.dam_order_list','assortment_parent_cases','numeric'),
    ('api.dam_order_list','assortment_parent_key','text'),
    ('api.dam_order_sample_depth','sku_normalized','text'),
    ('api.dam_order_sample_depth','customer_normalized','text'),
    ('api.dam_order_sample_depth','depth_inches','numeric'),
    ('api.dam_order_sample_depth','depth_raw','text'),
    ('api.dam_order_sample_depth','source_workbook_id','text'),
    ('api.dam_order_sample_depth','source_row_number','integer'),
    ('api.dam_order_sample_depth','updated_at','timestamp with time zone'),
    ('api.dam_order_sample_depth','updated_by','uuid'),
    ('dam.dam_order_tracking','order_id','uuid'),
    ('dam.dam_order_tracking','production_order_number','text'),
    ('dam.dam_order_tracking','order_date','date'),
    ('dam.dam_order_tracking','order_voided_at','timestamp with time zone'),
    ('dam.dam_order_tracking','customer_name','text'),
    ('dam.dam_order_tracking','vendor_name','text'),
    ('dam.dam_order_tracking','factory_id','uuid'),
    ('dam.dam_order_tracking','company_id','uuid'),
    ('dam.dam_order_tracking','line_count','bigint'),
    ('dam.dam_order_tracking','total_cases','numeric'),
    ('dam.dam_order_tracking','invalid_case_lines','bigint'),
    ('dam.dam_order_tracking','missing_test_reports','bigint'),
    ('dam.dam_order_tracking','missing_photos','bigint'),
    ('dam.dam_order_tracking','unresolved_product_lines','bigint'),
    ('dam.dam_order_tracking','order_type','text'),
    ('dam.dam_order_tracking','start_ship_date','date'),
    ('dam.dam_order_tracking','cancel_date','date'),
    ('dam.dam_order_tracking','cargo_forecast_date','date'),
    ('dam.dam_order_tracking','customer_po_number','text'),
    ('dam.dam_order_tracking','customer_suffix','text'),
    ('dam.dam_order_tracking','components','jsonb'),
    ('dam.dam_order_tracking','sent_po_date','date'),
    ('dam.dam_order_tracking','vendor_delivery_date','date'),
    ('dam.dam_order_tracking','seal_container_forecast','date'),
    ('dam.dam_order_tracking','booking_state','text'),
    ('dam.dam_order_tracking','etd','date'),
    ('dam.dam_order_tracking','eta','date'),
    ('dam.dam_order_tracking','warehouse_date','date'),
    ('dam.dam_order_tracking','days_delay','integer'),
    ('dam.dam_order_tracking','worksheet_days_remaining','integer'),
    ('dam.dam_order_tracking','container_booking_group','text'),
    ('dam.dam_order_tracking','mbl','text'),
    ('dam.dam_order_tracking','close_tracking','boolean'),
    ('dam.dam_order_tracking','agent','text'),
    ('dam.dam_order_tracking','cbm','numeric'),
    ('dam.dam_order_tracking','comment','text'),
    ('dam.dam_order_tracking','vessel','text'),
    ('dam.dam_order_tracking','sent_to_coldlion','boolean'),
    ('dam.dam_order_tracking','worksheet_done','boolean'),
    ('dam.dam_order_tracking','inspection_passed','date'),
    ('dam.dam_order_tracking','inspection_note','text'),
    ('dam.dam_order_tracking','document_invoice','boolean'),
    ('dam.dam_order_tracking','document_packing_list','boolean'),
    ('dam.dam_order_tracking','document_bill_of_lading','boolean'),
    ('dam.dam_order_tracking','document_tsca','boolean'),
    ('dam.dam_order_tracking','document_lacey_act','boolean'),
    ('dam.dam_order_tracking','document_telex','boolean'),
    ('dam.dam_order_tracking','request_wire','boolean'),
    ('dam.dam_order_tracking','payment_note','text'),
    ('dam.dam_order_tracking','tracking_updated_at','timestamp with time zone'),
    ('dam.dam_order_tracking','svn_number','text'),
    ('dam.dam_order_tracking','booking_string','text'),
    ('dam.dam_order_tracking','days_delay_status','text'),
    ('dam.dam_order_tracking','seal_container_forecast_status','text'),
    ('dam.dam_order_tracking','unknown_case_groups','bigint'),
    ('api.dam_order_vendor_statistics','factory_id','uuid'),
    ('api.dam_order_vendor_statistics','vendor_name','text'),
    ('api.dam_order_vendor_statistics','order_count','bigint'),
    ('api.dam_order_vendor_statistics','closed_orders','bigint'),
    ('api.dam_order_vendor_statistics','open_orders','bigint'),
    ('api.dam_order_vendor_statistics','last_sent_po_date','date'),
    ('api.dam_order_vendor_statistics','activity_status','text'),
    ('dam.order_tracking_ext','order_id','uuid'),
    ('dam.order_tracking_ext','agent','text'),
    ('dam.order_tracking_ext','cbm','numeric'),
    ('dam.order_tracking_ext','comment','text'),
    ('dam.order_tracking_ext','vessel','text'),
    ('dam.order_tracking_ext','sent_to_coldlion','boolean'),
    ('dam.order_tracking_ext','worksheet_done','boolean'),
    ('dam.order_tracking_ext','inspection_passed','date'),
    ('dam.order_tracking_ext','inspection_note','text'),
    ('dam.order_tracking_ext','document_invoice','boolean'),
    ('dam.order_tracking_ext','document_packing_list','boolean'),
    ('dam.order_tracking_ext','document_bill_of_lading','boolean'),
    ('dam.order_tracking_ext','document_tsca','boolean'),
    ('dam.order_tracking_ext','document_lacey_act','boolean'),
    ('dam.order_tracking_ext','document_telex','boolean'),
    ('dam.order_tracking_ext','request_wire','boolean'),
    ('dam.order_tracking_ext','payment_note','text'),
    ('dam.order_tracking_ext','updated_at','timestamp with time zone'),
    ('dam.order_tracking_ext','updated_by','uuid'),
    ('dam.orderlist_customer_settings','customer_normalized','text'),
    ('dam.orderlist_customer_settings','suffix','text'),
    ('dam.orderlist_customer_settings','updated_at','timestamp with time zone'),
    ('dam.orderlist_customer_settings','updated_by','uuid'),
    ('dam.orderlist_sample_depth','sku_normalized','text'),
    ('dam.orderlist_sample_depth','customer_normalized','text'),
    ('dam.orderlist_sample_depth','depth_inches','numeric'),
    ('dam.orderlist_sample_depth','depth_raw','text'),
    ('dam.orderlist_sample_depth','source_workbook_id','text'),
    ('dam.orderlist_sample_depth','source_row_number','integer'),
    ('dam.orderlist_sample_depth','updated_at','timestamp with time zone'),
    ('dam.orderlist_sample_depth','updated_by','uuid'),
    ('dam.order_tracking_ext','crd_override_set','boolean'),
    ('dam.order_tracking_ext','eta_override_set','boolean'),
    ('api.dam_order_list','sample_depth_raw','text'),
    ('api.dam_order_list','sample_depth_source_row','integer'),
    ('plm.production_order','id','uuid'),
    ('plm.production_order','production_order_number','text'),
    ('plm.production_order','metadata','jsonb'),
    ('plm.production_order','vendor_delivery_date','date'),
    ('plm.production_order','seal_container_date','date'),
    ('plm.production_order','eta','date'),
    ('plm.production_order','etd','date'),
    ('plm.production_order','warehouse_date','date'),
    ('plm.production_order','sent_po_date','date'),
    ('plm.production_order','factory_id','uuid'),
    ('plm.production_order','company_id','uuid'),
    ('plm.production_order','close_tracking','boolean'),
    ('plm.production_order_line','id','uuid'),
    ('plm.production_order_line','production_order_id','uuid'),
    ('plm.production_order_line','item_id','uuid'),
    ('plm.production_order_line','sku_normalized','text'),
    ('plm.production_order_line','metadata','jsonb'),
    ('plm.production_order_line','quantity_ordered','numeric'),
    ('plm.production_order_line','case_pack','numeric'),
    ('plm.production_order_line','assortment_component_ordinal','integer'),
    ('plm.item','id','uuid'),
    ('plm.item','description','text'),
    ('plm.item','style_number','text'),
    ('plm.item','item_number','text'),
    ('plm.style_tracker_item_bridge','id','uuid'),
    ('plm.style_tracker_item_bridge','plm_item_id','uuid'),
    ('plm.style_tracker_item_bridge','style_tracker_row_id','uuid'),
    ('plm.style_tracker_item_bridge','tracker_type','text'),
    ('public.style_tracker_rows','id','uuid'),
    ('public.style_tracker_rows','tracker_type','text'),
    ('public.style_tracker_rows','row_data','jsonb'),
    ('public.style_tracker_rows','discontinued','boolean'),
    ('public.style_tracker_rows','license_status','text'),
    ('public.style_tracker_rows','licensor','text'),
    ('public.style_tracker_rows','customer','text'),
    ('public.style_tracker_rows','default_vendor','text'),
    ('plm.production_order_line_source_ref','production_order_line_id','uuid'),
    ('plm.production_order_line_source_ref','source_system','text'),
    ('plm.production_order_line_source_ref','source_id','text'),
    ('plm.production_order_line_source_ref','is_primary','boolean'),
    ('dam.dam_order_list_customer_directory','customer_id','uuid'),
    ('dam.dam_order_list_customer_directory','customer_name','text'),
    ('dam.dam_order_list_vendor_directory','vendor_id','uuid'),
    ('dam.dam_order_list_vendor_directory','vendor_name','text')
  ) expected(relation,column_name,type_name) where not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(expected.relation) and a.attname=expected.column_name and a.attnum>0 and not a.attisdropped and format_type(a.atttypid,a.atttypmod)=expected.type_name))
and to_regprocedure('plm.dam_order_tracking_allowed_header_keys()') is not null and has_function_privilege('authenticated','plm.dam_order_tracking_allowed_header_keys()','execute') and not has_function_privilege('anon','plm.dam_order_tracking_allowed_header_keys()','execute')
and to_regprocedure('dam.orderlist_parse_number(text)') is not null and has_function_privilege('authenticated','dam.orderlist_parse_number(text)','execute') and not has_function_privilege('anon','dam.orderlist_parse_number(text)','execute')
and to_regprocedure('dam.orderlist_parse_boolean(text)') is not null and has_function_privilege('authenticated','dam.orderlist_parse_boolean(text)','execute') and not has_function_privilege('anon','dam.orderlist_parse_boolean(text)','execute')
and to_regprocedure('dam.orderlist_license_status(jsonb,boolean)') is not null and has_function_privilege('authenticated','dam.orderlist_license_status(jsonb,boolean)','execute') and not has_function_privilege('anon','dam.orderlist_license_status(jsonb,boolean)','execute')
and to_regprocedure('dam.orderlist_po_status(text,text,text,numeric,numeric,boolean,text,date,date,date,text)') is not null and has_function_privilege('authenticated','dam.orderlist_po_status(text,text,text,numeric,numeric,boolean,text,date,date,date,text)','execute') and not has_function_privilege('anon','dam.orderlist_po_status(text,text,text,numeric,numeric,boolean,text,date,date,date,text)','execute')
and to_regprocedure('dam.orderlist_cargo_forecast(text,text,date)') is not null and has_function_privilege('authenticated','dam.orderlist_cargo_forecast(text,text,date)','execute') and not has_function_privilege('anon','dam.orderlist_cargo_forecast(text,text,date)','execute')
and to_regprocedure('dam.orderlist_product_facts(uuid,text)') is not null and has_function_privilege('authenticated','dam.orderlist_product_facts(uuid,text)','execute') and not has_function_privilege('anon','dam.orderlist_product_facts(uuid,text)','execute')
and to_regprocedure('public.update_dam_order_tracking(uuid,jsonb)') is not null and has_function_privilege('authenticated','public.update_dam_order_tracking(uuid,jsonb)','execute') and not has_function_privilege('anon','public.update_dam_order_tracking(uuid,jsonb)','execute')
and to_regprocedure('public.upsert_dam_order_sample_depth(text,text,numeric)') is not null and has_function_privilege('authenticated','public.upsert_dam_order_sample_depth(text,text,numeric)','execute') and not has_function_privilege('anon','public.upsert_dam_order_sample_depth(text,text,numeric)','execute')
and to_regprocedure('public.upsert_dam_order_customer_settings(text,text)') is not null and has_function_privilege('authenticated','public.upsert_dam_order_customer_settings(text,text)','execute') and not has_function_privilege('anon','public.upsert_dam_order_customer_settings(text,text)','execute')
and to_regprocedure('public.get_dam_style_tracker_license_status(uuid[])') is not null and has_function_privilege('authenticated','public.get_dam_style_tracker_license_status(uuid[])','execute') and not has_function_privilege('anon','public.get_dam_style_tracker_license_status(uuid[])','execute')
and to_regprocedure('public.get_dam_order_tracking(integer,integer,text,boolean)') is not null and has_function_privilege('authenticated','public.get_dam_order_tracking(integer,integer,text,boolean)','execute') and not has_function_privilege('anon','public.get_dam_order_tracking(integer,integer,text,boolean)','execute')
and exists(select 1 from pg_class c where c.oid=to_regclass('dam.order_tracking_ext') and c.relkind='r' and c.relrowsecurity)
and exists(select 1 from pg_class c where c.oid=to_regclass('dam.orderlist_sample_depth') and c.relkind='r' and c.relrowsecurity)
and exists(select 1 from pg_class c where c.oid=to_regclass('dam.orderlist_customer_settings') and c.relkind='r' and c.relrowsecurity)
and exists(select 1 from pg_class c where c.oid=to_regclass('api.dam_order_list') and c.relkind='v' and c.reloptions @> array['security_invoker=true']::text[])
and exists(select 1 from pg_class c where c.oid=to_regclass('dam.dam_order_tracking') and c.relkind='v' and c.reloptions @> array['security_invoker=true']::text[])
and exists(select 1 from pg_class c where c.oid=to_regclass('api.dam_order_vendor_statistics') and c.relkind='v' and c.reloptions @> array['security_invoker=true']::text[])
and exists(select 1 from pg_class c where c.oid=to_regclass('api.dam_order_sample_depth') and c.relkind='v' and c.reloptions @> array['security_invoker=true']::text[])
and exists(select 1 from pg_class c where c.oid=to_regclass('api.dam_order_customer_settings') and c.relkind='v' and c.reloptions @> array['security_invoker=true']::text[])
and to_regprocedure('plm.assert_dam_order_keys(jsonb,text[],text)') is not null and to_regprocedure('app.has_role(app.app_role)') is not null and exists(select 1 from pg_type where oid=to_regtype('app.app_role') and typtype='e')
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('plm.dam_order_tracking_allowed_header_keys()') and p.prokind='f' and p.provolatile='i' and p.prosecdef=false and p.proretset=false and p.prorettype=to_regtype('text[]') and p.proparallel='s' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('dam.orderlist_parse_number(text)') and p.prokind='f' and p.provolatile='i' and p.prosecdef=false and p.proretset=false and p.prorettype=to_regtype('numeric') and p.proparallel='s' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('dam.orderlist_parse_boolean(text)') and p.prokind='f' and p.provolatile='i' and p.prosecdef=false and p.proretset=false and p.prorettype=to_regtype('boolean') and p.proparallel='s' and p.proconfig is null)
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('dam.orderlist_license_status(jsonb,boolean)') and p.prokind='f' and p.provolatile='i' and p.prosecdef=false and p.proretset=false and p.prorettype=to_regtype('text') and p.proparallel='s' and p.proconfig is null)
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('dam.orderlist_po_status(text,text,text,numeric,numeric,boolean,text,date,date,date,text)') and p.prokind='f' and p.provolatile='i' and p.prosecdef=false and p.proretset=false and p.prorettype=to_regtype('text') and p.proparallel='s' and p.proconfig is null)
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('dam.orderlist_cargo_forecast(text,text,date)') and p.prokind='f' and p.provolatile='i' and p.prosecdef=false and p.proretset=false and p.prorettype=to_regtype('date') and p.proparallel='s' and p.proconfig is null)
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('dam.orderlist_product_facts(uuid,text)') and p.prokind='f' and p.provolatile='s' and p.prosecdef=false and p.proretset=true and p.prorettype=to_regtype('jsonb') and p.proparallel='u' and p.proconfig is null and p.prosqlbody is not null)
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.update_dam_order_tracking(uuid,jsonb)') and p.prokind='f' and p.provolatile='v' and p.prosecdef=true and p.proretset=false and p.prorettype=to_regtype('uuid') and p.proparallel='u' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.upsert_dam_order_sample_depth(text,text,numeric)') and p.prokind='f' and p.provolatile='v' and p.prosecdef=true and p.proretset=false and p.prorettype=to_regtype('void') and p.proparallel='u' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.upsert_dam_order_customer_settings(text,text)') and p.prokind='f' and p.provolatile='v' and p.prosecdef=true and p.proretset=false and p.prorettype=to_regtype('void') and p.proparallel='u' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.get_dam_style_tracker_license_status(uuid[])') and p.prokind='f' and p.provolatile='s' and p.prosecdef=false and p.proretset=true and p.prorettype=to_regtype('record') and p.proparallel='u' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
and exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.get_dam_order_tracking(integer,integer,text,boolean)') and p.prokind='f' and p.provolatile='s' and p.prosecdef=false and p.proretset=true and p.prorettype=to_regtype('dam.dam_order_tracking') and p.proparallel='u' and p.proconfig=array['search_path=pg_catalog, pg_temp']::text[])
"""



# Owner: #2421. Generated verbatim from its authoritative committed probe;
# the equality test requires regeneration whenever that source changes.
CATALOG_CONTRACTS["style_group_differential_installed_v1"] = "(-- #2421 installed-state probe only. Read-only; application acceptance separately\n-- requires the deployed differential worker and a full week of zero drift.\nWITH installed AS (\n  SELECT oid,prosecdef,provolatile,proconfig,proretset FROM pg_proc\n  WHERE oid=to_regprocedure('public.rebuild_style_groups_batch(uuid,integer,timestamptz)')\n), clocks AS (\n  SELECT count(*) AS n FROM pg_attribute a\n  JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum\n  WHERE attrelid IN ('public.assets'::regclass,'public.style_groups'::regclass)\n    AND attname='style_group_changed_at' AND atttypid='timestamptz'::regtype\n    AND attnotnull AND NOT attisdropped\n    AND pg_get_expr(d.adbin,d.adrelid)='now()'\n), triggers AS (\n  SELECT count(*) AS n FROM (VALUES\n    ('public.assets','assets_style_group_change_clock','public.stamp_style_group_asset_change()',23),\n    ('public.style_groups','style_groups_style_group_change_clock','public.stamp_style_group_definition_change()',23),\n    ('public.style_group_tags','style_group_tags_change_clock','public.touch_style_group_tag_change()',29)\n  ) e(relation,name,signature,type)\n  JOIN pg_trigger t ON t.tgrelid=to_regclass(e.relation) AND t.tgname=e.name\n    AND t.tgfoid=to_regprocedure(e.signature) AND t.tgtype=e.type\n    AND t.tgnargs=0 AND NOT t.tgisinternal AND t.tgenabled='O'\n), indexes AS (\n  SELECT count(*) AS n FROM (VALUES\n    ('public.assets_style_group_changed_at_idx','CREATE INDEX assets_style_group_changed_at_idx ON public.assets USING btree (style_group_changed_at, id) WHERE (is_deleted = false)'),\n    ('public.style_groups_style_group_changed_at_idx','CREATE INDEX style_groups_style_group_changed_at_idx ON public.style_groups USING btree (style_group_changed_at, id)'),\n    ('public.assets_ungrouped_style_cursor_idx','CREATE INDEX assets_ungrouped_style_cursor_idx ON public.assets USING btree (id) WHERE ((is_deleted = false) AND (style_group_id IS NULL))'),\n    ('public.assets_style_group_id_active_idx','CREATE INDEX assets_style_group_id_active_idx ON public.assets USING btree (style_group_id, id) WHERE ((is_deleted = false) AND (style_group_id IS NOT NULL))')\n  ) e(name,definition)\n  JOIN pg_index i ON i.indexrelid=to_regclass(e.name)\n    AND i.indisvalid AND i.indisready AND pg_get_indexdef(i.indexrelid)=e.definition\n)\nSELECT coalesce((\n  EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20261012012727')\n  AND (SELECT n=2 FROM clocks) AND (SELECT n=3 FROM triggers)\n  AND (SELECT n=4 FROM indexes)\n  AND EXISTS(SELECT FROM installed WHERE prosecdef AND provolatile='v' AND proretset\n    AND pg_get_function_result(oid)='TABLE(next_cursor uuid, groups_created integer, assets_assigned integer, assets_ungrouped integer, done boolean, rows_examined integer)'\n    AND md5(pg_get_functiondef(oid))='9222e39f7953290f2050123aa07811b6'\n    AND proconfig @> ARRAY['search_path=public','statement_timeout=120s','lock_timeout=0']\n    AND has_function_privilege('service_role',oid,'EXECUTE')\n    AND NOT has_function_privilege('anon',oid,'EXECUTE')\n    AND NOT has_function_privilege('authenticated',oid,'EXECUTE'))\n  AND md5(pg_get_functiondef(to_regprocedure('public.rebuild_style_groups_batch(uuid,integer)')))='65c89b152f1d4aa49f3877043a16bd6b'\n  AND md5(pg_get_functiondef(to_regprocedure('public.clear_style_group_batch(uuid,integer)')))='3dbea0ab37aa21181efa966cbb4e1d8f'\n  AND EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('public.style_group_key_for_sku(text)')\n    AND p.provolatile='i' AND p.proisstrict AND p.proparallel='s'\n    AND md5(pg_get_functiondef(p.oid))='2edf6ba6ecea92b56defb5ddc811e701')\n  AND NOT EXISTS(SELECT FROM (VALUES\n    ('public.stamp_style_group_asset_change()'),\n    ('public.stamp_style_group_definition_change()'),\n    ('public.touch_style_group_tag_change()')\n  ) e(signature) LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)\n    WHERE p.oid IS NULL OR NOT p.prosecdef OR p.provolatile<>'v'\n      OR NOT coalesce(p.proconfig,ARRAY[]::text[]) @> ARRAY['search_path=public, pg_temp']\n      OR has_function_privilege('anon',p.oid,'EXECUTE')\n      OR has_function_privilege('authenticated',p.oid,'EXECUTE'))\n  AND EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('public.queue_nightly_rebuild_style_groups()')\n    AND p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=public']\n    AND has_function_privilege('service_role',p.oid,'EXECUTE')\n    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')\n    AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')\n    AND md5(pg_get_functiondef(p.oid))='ae23005822bc9f0b500c06776ab9bee4')\n),false) as passed)"

# Fixed, read-only catalog contract for issue #3869 / migration 20261024234538.
# The sidecar binds this contract to the complete canonical migration bytes;
# these checks bind the installed view definition and every access assertion
# made by that migration's post-checks.
CATALOG_CONTRACTS["dflow_tracking_catalog_v1"] = r"""
select coalesce((
  exists (select 1 from pg_class c
    where c.oid=to_regclass('dflow_prod.v_prod_order_sales_order_link')
      and c.relkind='v'
      and c.reloptions @> array['security_invoker=true']::text[]
      and md5(pg_get_viewdef(c.oid,true))='8b6c0b76bc35da4e3cfe4fbbd15a64ee'
      )
  and (select string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod),',' order by a.attnum)
       from pg_attribute a where a.attrelid=to_regclass('dflow_prod.v_prod_order_sales_order_link')
       and a.attnum>0 and not a.attisdropped) =
      'prod_order_header_id:integer,company_code:character varying,prod_order_no:character varying,prod_reference_no:character varying,sales_order_no:bigint,link_sources:text[],source_count:integer,latest_fetched_at:timestamp with time zone,sales_order_start_date:date,sales_order_start_date_max:date,sales_order_cancel_date:date,sales_order_start_date_ever_changed:boolean'
  and exists (select 1 from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=i.indkey[0]
    where i.indexrelid=to_regclass('dflow_prod.prod_order_header_id_uidx')
      and i.indrelid=to_regclass('dflow_prod."ProdOrderHeader"')
      and i.indisunique and i.indisvalid and i.indisready and i.indislive
      and i.indpred is null and i.indexprs is null and i.indnkeyatts=1 and i.indnatts=1 and a.attname='id')
  and (select count(*)=1 and bool_and(privilege_type='SELECT' and not is_grantable) from aclexplode((select relacl from pg_class where oid=to_regclass('coldlion.order_history_line'))) where grantee='designflow_prod_tracking_grants'::regrole)
  and (select count(*)=1 and bool_and(privilege_type='SELECT' and not is_grantable) from aclexplode((select relacl from pg_class where oid=to_regclass('coldlion.prod_history_line'))) where grantee='designflow_prod_tracking_grants'::regrole)
  and (select count(*)=1 and bool_and(privilege_type='SELECT' and not is_grantable) from aclexplode((select relacl from pg_class where oid=to_regclass('dflow_prod.v_prod_order_sales_order_link'))) where grantee='designflow_prod_tracking_grants'::regrole)
  and has_schema_privilege('designflow_prod_tracking_grants','coldlion','USAGE')
  and exists (select 1 from pg_roles where rolname='designflow_prod_tracking_grants' and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb)
  and exists (select 1 from pg_policies where schemaname='coldlion' and tablename='order_history_line' and policyname='coldlion_history_tracking_read' and permissive='PERMISSIVE' and cmd='SELECT' and roles=array['designflow_prod_tracking_grants']::name[] and qual='true')
  and exists (select 1 from pg_policies where schemaname='coldlion' and tablename='prod_history_line' and policyname='coldlion_history_tracking_read' and permissive='PERMISSIVE' and cmd='SELECT' and roles=array['designflow_prod_tracking_grants']::name[] and qual='true')
  and exists (select 1 from pg_class where oid=to_regclass('coldlion.order_history_line') and relrowsecurity)
  and exists (select 1 from pg_class where oid=to_regclass('coldlion.prod_history_line') and relrowsecurity)
  and not has_table_privilege('anon','dflow_prod.v_prod_order_sales_order_link','SELECT')
  and not has_table_privilege('authenticated','dflow_prod.v_prod_order_sales_order_link','SELECT')
  and not has_table_privilege('service_role','dflow_prod.v_prod_order_sales_order_link','SELECT')
  and has_table_privilege('designflow_prod_tracking_runtime','dflow_prod.v_prod_order_sales_order_link','SELECT')
  and (not pg_has_role('designflow_prod_backend_runtime','designflow_prod_tracking_grants','member') or has_table_privilege('designflow_prod_backend_runtime','dflow_prod.v_prod_order_sales_order_link','SELECT'))
),false) as passed
"""


# Issue #4878: current semantic postconditions of the applied #2599 curated load.
# All labels stay inside the database. Its immutable key-manifest and each
# exact-label SHA256 bind the eight source keys not enumerated in the code map.
# source_licensor_id is derived by core.guard_taxonomy_source_ref_identity()
# (20260911152203), not invented by this recovery. No generated UUID/status or
# unrelated-row historical continuity is claimed. This definition is inert until
# a separately reviewed, migration-hash-bound sidecar activates it.
CATALOG_CONTRACTS["vm_submission_properties_current_v1"] = """(
WITH expected AS (
  SELECT '5f951f5e-aaee-4add-bb51-fea888951405'::uuid AS vm,
    '36fb2b6d-a728-4bf4-bb4c-d04b03125a2b'::uuid AS capture_id,
    'paramount-trackerplus-2026-10-25-4bb087a7bb2514a0'::text AS capture_key,
    '263eccc71645bf9c63e658d8521cba1706f965dd256f47360b6cb63db1c97b6b'::text AS manifest,
    '32917567f1f57c78346922361faf0792e4a1fc3142c1bb82747141f4278ee724'::text AS workbook
), reviewed_map(code, source_key) AS (VALUES
    ('90','d77c37fd1c1d426a1dc3b24ec73faba375bebb856e911963ca46e665b140b4d6'),
    ('AM1','efe401285997afdcc59ae945b1581da3ba72299448eeeb293bc327975aa64c8a'),
    ('AM2','75f1ce3fc920d016c2b6f35187096ff1adbc1a6f9020a30d65a62016e99137e4'),
    ('AT','bd03eb784c85de3be8d7179166656d6ef01452f3965852af2cd457ba6a1aae24'),
    ('BB','4f7cecae689ed321865bcbca217cb1d3671628780bd17b9499760230341e5e46'),
    ('BH','bd94353f3769002c7f71d65736160fc363de6d86b4660849d2035b3ed38270a3'),
    ('CU','fde22786c4e5e5358901028b53133622758a06f22e1e0354631dfc42440815be'),
    ('DN','b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147'),
    ('EN','b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147'),
    ('EP','2ba82e8fe6da526d195cf411c3c1d1f6ab03feb293b312571e6b4b4113f892bb'),
    ('FB','db96ab45578f557826803ab1958f66208a514cd85f0cae30e68f966a3ca9f2ef'),
    ('FE','6ae08a70bc7eacef76689c0732d631a9bbca37a690640f674b8d99ec51ec94af'),
    ('FG','f7d2485466399e902ddadecc23fb123fc3850bb635d58f6efd4ba068dd41bc02'),
    ('GE','53a9e30a298862ec5ca6203d0bb00a9eb1941de66049798ec2fd3736cf2b629c'),
    ('GE1','7eb07dab6bae24395858f445f9d02ce0d789167f9e57cc3e57dac3dbdd22d873'),
    ('GH','5810d66ac44b8f2380962269fdc1829466753186aa086fec7482e012396babb9'),
    ('GRE','d9607a5345f7bc7e70b94aa837ef7a0966bec2a57d2f92ef41e2d3478bac87f3'),
    ('HDS','0ac2efd260724f5aac4bf0bd3a78564d721191478a20145bddcc451db97c367f'),
    ('MA','b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147'),
    ('MG1','c668c436a414113ffbb2df349ce0f27a21bb931ad83fd8c4a3e251b49f9850f4'),
    ('MG2','f984a50a4a0993225fcc59512d8ff9a179fb4ea2b416c2b256e2492559921e84'),
    ('MGM','b16f62f4728e0ef7aecc6db4686bac8e1e7c815d8610703ef5216d4182309694'),
    ('NT','b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147'),
    ('RA','b0e25444e346e2a0d69c32cf74bd9745f8848fc29164a87bf7dda03fb58b7147'),
    ('SB','bb6d2425b630031d0904b2a9b76e344aa1f101c0b7d6c1085f92818deabe5eb2'),
    ('SCM','0072bff034316806df9812e10594ffdf4b632c963af3f42357fdbb9801aebc45'),
    ('SM1','0072bff034316806df9812e10594ffdf4b632c963af3f42357fdbb9801aebc45'),
    ('SM6','1abf201aa851cb819c3a5965f721229f91d7473c39fc561b975ca6c7905eec75'),
    ('SM7','88f663890fa7325dfd47ca40385b209d44082ef2feb414c96f312161e8a2a577'),
    ('TNT','e78009d31a69904d8b34dffffe303a1f61a86d365f27440354e57b8121fbeb32'),
    ('TU','5dbe1eb9778bad2f0c9bb0632e07292287d9e4d0e51047f0fb961154f5070900'),
    ('TZ1','78bfa4a8d018abaffa4846ad5c3077e877d56172a26d730299c8b4d035833f73'),
    ('TZ2','b7a9af80772100eb17c0f3017675d3459d3a4d0ac43d56720f46b9e969e997ea'),
    ('TZ3','c0b5473ac392ea78d127e834bc378e574cf43db535b86cd0720639850752b180'),
    ('WND','90b05904cfb9749a36d25ac6393b3774957a52e97c593453e269424ebfd2684d'),
    ('YS','314a356c641835f1c9a19554d3c0b6178dd026c853d7881283b76bacdd33fa4c'),
    ('ZM','5744915091dbd41a9ea5f61b01dc5d8a1d775c0a44c79d13d3145b571447dd5a')
), capture AS (
  SELECT c.* FROM plm.pmt_trackerplus_submission_capture c, expected e
  WHERE c.capture_key=e.capture_key
), source AS (
  SELECT s.* FROM plm.pmt_trackerplus_submission_property s, expected e
  WHERE s.capture_id=e.capture_id
), refs AS (
  SELECT r.* FROM core.taxonomy_source_ref r
  WHERE r.source_system='paramount_trackerplus'
    AND r.source_table='plm.pmt_trackerplus_submission_property'
), mappings AS (
  SELECT r.* FROM core.taxonomy_source_ref r
  WHERE r.source_system='licensing_mg06_submission_mapping'
    AND r.source_table='mg06-to-submissions-mapping-20261015'
    AND r.source_id LIKE 'VM/%'
), capture_proof AS (
  SELECT count(*)=1 AND bool_and((c.id=e.capture_id AND c.status='complete'
    AND c.expected_property_count=40 AND c.observed_property_count=40
    AND c.expected_property_manifest_sha256=e.manifest
    AND c.observed_property_manifest_sha256=e.manifest
    AND c.load_completed_at IS NOT NULL AND c.errors='[]'::jsonb) IS TRUE) AS passed
  FROM capture c CROSS JOIN expected e
), source_proof AS (
  SELECT count(*)=40 AND count(DISTINCT s.property_local_key)=40
    AND count(DISTINCT s.ordinal)=40
    AND bool_and((s.identity_method='exact-label-sha256' AND s.ordinal>=0
      AND btrim(s.exact_label)<>''
      AND s.property_local_key=encode(sha256(convert_to(s.exact_label,'UTF8')),'hex')) IS TRUE)
    AND encode(sha256(convert_to(string_agg(s.property_local_key,E'\n'
      ORDER BY s.property_local_key),'UTF8')),'hex')=(SELECT manifest FROM expected) AS passed
  FROM source s
), refs_proof AS (
  SELECT count(*)=40 AND count(DISTINCT s.property_local_key)=40
    AND count(DISTINCT r.entity_id)=40
    AND bool_and((r.entity_schema='core' AND r.entity_table='property'
      AND r.source_licensor_id=e.vm AND p.licensor_id=e.vm
      AND r.confidence='verified' AND r.source_code IS NULL
      AND convert_to(r.source_name,'UTF8')=convert_to(s.exact_label,'UTF8')
      AND convert_to(p.name,'UTF8')=convert_to(s.exact_label,'UTF8')
      AND r.raw @> jsonb_build_object('authorising_issue',2599,
        'capture_id',e.capture_id,'identity_method','exact_label_sha256')) IS TRUE) AS passed
  FROM source s JOIN refs r ON r.source_id=s.property_local_key
    JOIN core.property p ON p.id=r.entity_id CROSS JOIN expected e
), mappings_proof AS (
  SELECT count(*)=37 AND count(DISTINCT m.code)=37
    AND bool_and((r.entity_schema='core' AND r.entity_table='property'
      AND r.source_licensor_id=e.vm AND r.entity_id=t.entity_id
      AND r.confidence='verified' AND r.source_name IS NULL
      AND r.source_code=m.code
      AND r.raw @> jsonb_build_object('authorising_issue',2599,'related_issue',2541,
        'workbook_sha256',e.workbook,'property_local_key',m.source_key)) IS TRUE) AS passed
  FROM reviewed_map m JOIN mappings r ON r.source_id='VM/'||m.code
    JOIN refs t ON t.source_id=m.source_key CROSS JOIN expected e
)
SELECT coalesce(
  (SELECT passed FROM capture_proof) AND (SELECT passed FROM source_proof)
  AND (SELECT passed FROM refs_proof) AND (SELECT passed FROM mappings_proof)
  AND (SELECT count(*)=40 FROM refs) AND (SELECT count(*)=37 FROM mappings)
  AND (SELECT count(*)=37 AND count(DISTINCT code)=37 FROM reviewed_map)
  AND NOT EXISTS (SELECT 1 FROM reviewed_map m
    WHERE NOT EXISTS (SELECT 1 FROM source s WHERE s.property_local_key=m.source_key))
  AND NOT EXISTS (SELECT 1 FROM refs r
    WHERE NOT EXISTS (SELECT 1 FROM source s WHERE s.property_local_key=r.source_id))
  AND NOT EXISTS (SELECT 1 FROM mappings r
    WHERE NOT EXISTS (SELECT 1 FROM reviewed_map m WHERE r.source_id='VM/'||m.code))
  AND NOT EXISTS (SELECT 1 FROM source s CROSS JOIN expected e
    WHERE (SELECT count(*) FROM core.property p
      WHERE p.licensor_id=e.vm AND lower(p.name)=lower(s.exact_label))<>1)
  AND (SELECT count(*)=1 FROM core.licensor l CROSS JOIN expected e
    WHERE l.id=e.vm AND l.code='VM' AND l.name='VIACOM MULTI')
  AND EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE version='20261026150931'),false)
)"""

# #5609 verification-only recovery: exact PostgreSQL 17 deparser prefixes bind
# event coverage and every WHEN predicate; routine OIDs are checked separately
# so caller search_path cannot affect function-name qualification. No source DDL.
CATALOG_CONTRACTS["assets_update_trigger_scoping_v1"] = """(SELECT coalesce((SELECT count(*)=10 FROM (VALUES
    ('trg_auto_queue_render','public.auto_queue_render()',17,'6d292c5ad846cc05bb3290b926bf1d20'),
    ('trg_auto_queue_render_ins_del','public.auto_queue_render()',5,'caa4f524dd84c8e24d36fc8d68c59c89'),
    ('trg_dam_search_assets_refresh','public.trg_refresh_dam_asset_search_document()',17,'3adf740fb4f20406f6620052b23e28c3'),
    ('trg_dam_search_assets_refresh_ins_del','public.trg_refresh_dam_asset_search_document()',13,'9fb1930126a935df0ff11d05bbcfdd4b'),
    ('trg_sync_cover_description_to_style_group','public.sync_cover_description_to_style_group()',17,'dac32eaf299fd77dfa9ac6827a18211a'),
    ('trg_sync_cover_description_to_style_group_ins_del','public.sync_cover_description_to_style_group()',5,'b4ddc43b9e60e91649c6fca65ad10f6e'),
    ('trg_sync_designer_to_style_group','public.sync_designer_to_style_group()',17,'a2037258e3fd300113b8489f25ee62a9'),
    ('trg_sync_designer_to_style_group_ins_del','public.sync_designer_to_style_group()',5,'24a12b32508aee5a6b24075d011e6897'),
    ('trg_sync_primary_on_thumbnail','public.sync_primary_asset_on_thumbnail()',17,'224aa60d20a0b9f58a052b6f603598b8'),
    ('trg_sync_primary_on_thumbnail_ins_del','public.sync_primary_asset_on_thumbnail()',5,'f7870cdb13d8aedf4901696cf1bc5622')
  ) expected(name,signature,event_type,definition_md5)
  JOIN pg_trigger t ON t.tgrelid=to_regclass('public.assets') AND t.tgname=expected.name
  WHERE NOT t.tgisinternal AND t.tgenabled='O' AND NOT t.tgdeferrable AND NOT t.tginitdeferred
    AND t.tgnargs=0 AND t.tgattr=''::int2vector AND t.tgtype=expected.event_type
    AND t.tgfoid=to_regprocedure(expected.signature)
    AND md5(split_part(pg_get_triggerdef(t.oid,false),' EXECUTE FUNCTION ',1))=expected.definition_md5
),false))"""

# #5608: fixed identity/security contract for the two existing v4 resolver helpers.
CATALOG_CONTRACTS["sku_style_guide_input_snapshot_v4"] = """
not exists (
  select 1 from (values
    ('public.prepare_sku_style_guide_resolution(boolean)','search_path=public, pg_temp','d59eab95461811d644d1ce3a0f5bc07a'),
    ('public.resolve_sku_style_guide_batch(integer)','search_path=public','9e14ef0dd7ea8c92529c806b46f5637a')
  ) e(signature,search_path,body_md5)
  left join pg_catalog.pg_proc p on p.oid=to_regprocedure(e.signature)
  where p.oid is null or pg_get_userbyid(p.proowner) is distinct from 'postgres'
    or p.prosecdef is distinct from true or p.prokind is distinct from 'f'::"char"
    or p.proconfig is distinct from array[e.search_path]::text[]
    or md5(p.prosrc) is distinct from e.body_md5
    or not has_function_privilege('service_role',p.oid,'EXECUTE')
    or has_function_privilege('anon',p.oid,'EXECUTE')
    or has_function_privilege('authenticated',p.oid,'EXECUTE')
    or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0)
)
"""




# Claim #6252 (designflow-item-master#205 3.1b), migration 20261114231235. The
# merchandise-group key on core.mg_category_merch_group references
# dflow_prod."merchGroup"(mg_id) on delete cascade, and is VALIDATED wherever
# that parent holds any row (production). Only an empty parent (unseeded
# preview) may carry it NOT VALID.
CATALOG_CONTRACTS["core_mg_category_merch_group_fk_dflow_prod_v1"] = (
    "exists (select 1 from pg_constraint con"
    " where con.conrelid=to_regclass('core.mg_category_merch_group')"
    " and con.conname='mg_category_merch_group_merch_group_mg_id_fkey'"
    " and con.contype='f' and con.confrelid=to_regclass('dflow_prod.\"merchGroup\"')"
    " and con.confdeltype='c'"
    " and (con.convalidated or not exists (select 1 from dflow_prod.\"merchGroup\")))"
    " and (select count(*) from pg_constraint where conrelid=to_regclass('core.mg_category_merch_group') and contype='f'"
    " and conname='mg_category_merch_group_merch_group_mg_id_fkey')=1"
)


# Claim #7133 (#7132), migration 20261225141301. Role ai_readonly_reader for AI
# helper tools: bypasses row rules, holds only SELECT, and cannot read the
# DesignFlow password column. LOGIN is enabled outside git, so not asserted.
CATALOG_CONTRACTS["ai_readonly_reader_role_v1"] = (
    "exists (select 1 from pg_roles where rolname='ai_readonly_reader'"
    " and rolbypassrls and not rolsuper and not rolcreatedb and not rolcreaterole and not rolreplication)"
    " and not exists (select 1 from information_schema.role_table_grants"
    " where grantee='ai_readonly_reader' and privilege_type<>'SELECT')"
    " and (to_regclass('dflow_prod.users') is null"
    " or not has_column_privilege('ai_readonly_reader','dflow_prod.users','passw','SELECT'))"
    " and (to_regclass('dflow_prod.\"Roles\"') is null"
    " or has_table_privilege('ai_readonly_reader','dflow_prod.\"Roles\"','SELECT'))"
)


# Claim #7110 (#7041 follow-up, designflow-item-master#194 step 5.1), migration
# 20261225130904, DesignFlow sandbox only. dflow.item_description_parts.item_fk
# references plm."itemHeader"(item_id_pk) ON DELETE CASCADE (the table the
# sandbox item service writes), exactly once.
CATALOG_CONTRACTS["dflow_item_description_parts_item_fk_plm_v1"] = (
    "exists (select 1 from pg_constraint con"
    " where con.conrelid=to_regclass('dflow.item_description_parts')"
    " and con.conname='item_description_parts_item_fk_fkey'"
    " and con.contype='f' and con.confrelid=to_regclass('plm.\"itemHeader\"')"
    " and con.confdeltype='c' and con.convalidated)"
    " and (select count(*) from pg_constraint where conrelid=to_regclass('dflow.item_description_parts') and contype='f'"
    " and conname='item_description_parts_item_fk_fkey')=1"
)


# Claim #6343 (designflow-item-master#205 3.1, remaining links), migration
# 20261115060819. The ten merchandise-group keys on dflow.art_piece (9) and
# dflow.artists (1) reference dflow_prod."merchGroup"(mg_id), NO ACTION, and are
# VALIDATED wherever that parent holds any row (production).
CATALOG_CONTRACTS["dflow_art_piece_mg_fks_dflow_prod_v1"] = (
    "(select count(*) from pg_constraint con"
    " where con.contype='f' and con.conrelid in (to_regclass('dflow.art_piece'), to_regclass('dflow.artists'))"
    " and con.conname in ('art_piece_age_group_id_fkey','art_piece_art_source_id_fkey','art_piece_art_type_id_fkey',"
    "'art_piece_artist_id_fkey','art_piece_big_theme_id_fkey','art_piece_licensor_id_fkey','art_piece_little_theme_id_fkey',"
    "'art_piece_property_id_fkey','art_piece_style_guide_id_fkey','artists_art_source_id_fkey')"
    " and con.confrelid=to_regclass('dflow_prod.\"merchGroup\"')"
    " and con.confdeltype='a' and con.confupdtype='a'"
    " and (con.convalidated or not exists (select 1 from dflow_prod.\"merchGroup\")))=10"
)

# Claim #6345 (designflow-item-master#205 3.2), migration 20261115085448,
# followed by post-retention drop under claim #7339 (20261225153711). The
# stale core."merchGroup" / "merchGroupHeaders" remain absent under their
# original names (renamed to *_retired_<YYYYMMDD>, then dropped after retention).
CATALOG_CONTRACTS["core_merch_group_prod_retired_v1"] = (
    "to_regclass('core.\"merchGroup\"') is null"
    " and to_regclass('core.\"merchGroupHeaders\"') is null"
    " and to_regclass('dflow_prod.\"merchGroup\"') is not null"
    " and to_regclass('dflow_prod.\"merchGroupHeaders\"') is not null"
)


# Issue #6693. The shared preview contains both service schemas. Production
# and the separate sandbox each install only their existing schema's facade.
# The SQL lives in a guarded DO block, so the ordinary catalog lexer cannot
# derive these targets directly.
CATALOG_CONTRACTS["dflow_property_suggestion_service_facade_v1"] = """
  (to_regnamespace('dflow_prod') is not null or to_regnamespace('dflow') is not null)
  and not exists (
    select 1
    from (values
      ('dflow_prod', to_regprocedure('dflow_prod.suggested_property_for_sku(text)')),
      ('dflow', to_regprocedure('dflow.suggested_property_for_sku(text)'))
    ) as target(schema_name, routine)
    where to_regnamespace(target.schema_name) is not null
      and not exists (
        select 1 from pg_proc p
        where p.oid = target.routine and p.proowner = 'postgres'::regrole
          and p.prosecdef and p.proisstrict and p.provolatile = 's'
          and p.proconfig = array['search_path=pg_catalog, pg_temp']
          and pg_get_function_result(p.oid) =
            'TABLE(mg_code text, mg_desc text, file_count bigint, basis text, file_names text[])'
          and not has_function_privilege('public', p.oid, 'EXECUTE')
          and not has_function_privilege('anon', p.oid, 'EXECUTE')
          and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
          and not has_function_privilege('service_role', p.oid, 'EXECUTE')
          and (
            target.schema_name = 'dflow'
            or (
              has_function_privilege(to_regrole('designflow_prod_backend_runtime'), p.oid, 'EXECUTE')
              and not has_schema_privilege(to_regrole('designflow_prod_backend_runtime'), 'plm', 'USAGE,CREATE')
            )
          )
      )
  )
  and exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('plm.suggested_property_for_sku(text)')
      and not p.prosecdef and md5(p.prosrc) = '5a545f4b0e46a3b0b596000216d92163'
  )
"""

# #6658: these checks recover historical apply evidence for guarded dynamic DDL.
# Test the retired name and a valid keeper on the exact, ordered key columns.
# A missing parent is allowed only for optional environment-specific copies.
def _retired_index_twins_contract(rows: str, unique: bool) -> str:
    return f"""
      (select bool_and(
        to_regclass(format('%I.%I', expected.schema_name, expected.twin_name)) is null
        and (parent.oid is null and expected.optional_parent
          or parent.relkind = 'r' and exists (
            select from pg_index ix
            join pg_class keeper on keeper.oid = ix.indexrelid
            join pg_am am on am.oid = keeper.relam
            where ix.indrelid = parent.oid and keeper.relname <> expected.twin_name
              and ix.indisunique = {str(unique).lower()} and ix.indisvalid and ix.indisready
              and am.amname = 'btree' and ix.indpred is null and ix.indexprs is null
              and ix.indnatts = ix.indnkeyatts
              and (select array_agg(a.attname::text order by key.ord)
                   from unnest(ix.indkey) with ordinality as key(attnum, ord)
                   join pg_attribute a on a.attrelid = parent.oid and a.attnum = key.attnum)
                  = expected.column_names
          ))
        is true)
       from (values {rows}) expected(schema_name, table_name, twin_name, column_names, optional_parent)
       left join pg_class parent on parent.oid = to_regclass(format('%I.%I', expected.schema_name, expected.table_name)))
    """


CATALOG_CONTRACTS["retired_plain_index_twins_6658_v1"] = _retired_index_twins_contract("""
    ('plm', 'production_order', 'plm_production_order_number_idx', array['production_order_number'], false),
    ('plm', 'opa_property_character', 'plm_opa_property_character_character_idx', array['character_id'], false),
    ('public', 'app_access', 'app_access_user_id_idx', array['user_id'], false)
""", unique=False)

CATALOG_CONTRACTS["retired_unique_index_twins_6658_v1"] = _retired_index_twins_contract("""
    ('app', 'quote_auth_token', 'quote_auth_token_pkey', array['id'], false),
    ('dflow', 'quote_auth_token', 'quote_auth_token_pkey', array['id'], true),
    ('dflow_prod', 'quote_auth_token', 'quote_auth_token_pkey', array['id'], true),
    ('dflow', 'GridLayout', 'GridLayout_pkey', array['id'], true),
    ('dflow_prod', 'GridLayout', 'GridLayout_pkey', array['id'], true),
    ('plm', 'GridLayout', 'GridLayout_pkey', array['id'], true),
    ('dflow', 'StandardizedDetail', 'StandardizedVersionDetail_pkey', array['id'], true),
    ('dflow_prod', 'StandardizedDetail', 'StandardizedVersionDetail_pkey', array['id'], true),
    ('plm', 'StandardizedDetail', 'StandardizedVersionDetail_pkey', array['id'], true),
    ('app', 'RolePermissions', 'RolePermissions_unique_role_user_element', array['RoleId', 'UserId', 'ElementId'], false),
    ('dflow', 'RolePermissions', 'RolePermissions_unique_role_user_element', array['RoleId', 'UserId', 'ElementId'], true),
    ('dflow_prod', 'RolePermissions', 'RolePermissions_unique_role_user_element', array['RoleId', 'UserId', 'ElementId'], true),
    ('dflow', 'item_prod_order_detail_associations', 'item_prod_order_detail_associations_unique_pair', array['item_header_id', 'prod_order_detail_pkey'], true),
    ('dflow_prod', 'item_prod_order_detail_associations', 'item_prod_order_detail_associations_unique_pair', array['item_header_id', 'prod_order_detail_pkey'], true),
    ('plm', 'item_prod_order_detail_associations', 'item_prod_order_detail_associations_unique_pair', array['item_header_id', 'prod_order_detail_pkey'], true),
    ('dflow', 'licensingMilestone', 'unique_item_stage', array['itemheader_id_fk', 'stage'], true),
    ('dflow_prod', 'licensingMilestone', 'unique_item_stage', array['itemheader_id_fk', 'stage'], true),
    ('plm', 'licensingMilestone', 'unique_item_stage', array['itemheader_id_fk', 'stage'], true)
""", unique=True)

CATALOG_CONTRACTS["retired_opa_pair_constraint_6658_v1"] = """
    to_regclass('plm.plm_opa_property_character_pair_key') is null
    and not exists (
      select from pg_constraint c
      where c.conrelid = to_regclass('plm.opa_property_character')
        and c.conname = 'plm_opa_property_character_pair_key')
    and exists (
      select from pg_constraint c
      join pg_index ix on ix.indexrelid = c.conindid
      where c.conrelid = to_regclass('plm.opa_property_character')
        and c.contype = 'p' and c.convalidated and ix.indisvalid and ix.indisready
        and (select array_agg(a.attname order by key.ord)
             from unnest(c.conkey) with ordinality as key(attnum, ord)
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = key.attnum)
            = array['licensed_property_id', 'character_id']::name[])
"""

CATALOG_CONTRACTS["trigger_execute_revoke_6658_v1"] = """
    (select count(*) > 0 and bool_and(
        not has_function_privilege('anon', p.oid, 'EXECUTE')
        and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where p.prorettype = 'trigger'::regtype
       and n.nspname not in ('auth', 'extensions', 'pg_catalog', 'storage', 'realtime', 'cron', 'repack'))
"""


if __name__ == "__main__":
    raise SystemExit(main())
