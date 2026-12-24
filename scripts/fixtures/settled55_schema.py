"""Tables for scripts/test-orderlist-settled-exception-postgres.py.

The order tables come from the statements in the read-only shared-db migrations,
so this repository keeps no copy of them. Only their parent tables are stand-ins.
"""

from pathlib import Path
import re

MIGRATIONS = Path(__file__).resolve().parents[2] / "shared-db/supabase/migrations"

PARENTS = """
create schema app; create schema core; create schema plm; create schema dam; create schema ingest;
create table core.company (id uuid primary key);
create table core.factory (id uuid primary key);
create table plm.item (id uuid primary key);
create table ingest.sync_run (id uuid primary key);
"""


def _table(migration: str, name: str) -> str:
    text = (MIGRATIONS / migration).read_text(encoding="utf-8")
    match = re.search(rf"^create table (?:if not exists )?{re.escape(name)} \(.*?^\);", text, re.MULTILINE | re.DOTALL)
    if match is None:
        raise RuntimeError(f"{name} is not defined in {migration}")
    return match.group(0)


def schema_sql() -> str:
    domain = "20260621151024_domain_tables.sql"
    contract = (MIGRATIONS / "20260810010000_popdam_order_list_contract.sql").read_text(encoding="utf-8")
    # Order columns, constraints and source-reference tables, up to their triggers and access rules.
    columns = contract[contract.index("alter table plm.production_order\n"):
                       contract.index("drop trigger if exists set_updated_at on plm.production_order_source_ref;")]
    # The step that lets many orders have no legacy source pair.
    nulls = (MIGRATIONS / "20260810060000_popdam_order_list_source_pair_nulls_distinct.sql").read_text(encoding="utf-8")
    nulls = nulls[nulls.index("do $$\n"):nulls.index("comment on constraint")]
    return "\n".join((
        PARENTS,
        _table(domain, "plm.production_order"),
        _table(domain, "plm.production_order_line"),
        _table(domain, "dam.production_order_snapshot"),
        columns,
        nulls,
        _table("20261009073649_popdam_orderlist_sheets_integration.sql", "dam.order_tracking_ext"),
    ))
