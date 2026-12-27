#!/usr/bin/env python3
"""Nightly merge of the Google Master Data and OrderList sheets into our copies.

Runs unattended from popcre/shared-db `.github/workflows/google-sheet-refresh.yml`.
Unlike the two hand-run refresh scripts whose parsers it reuses, this one merges:

- a cell edited by a person in PopDAM keeps the person's value;
- ColdLion's descriptions and the lines ColdLion or staff added stay;
- an empty Google cell never erases an OrderList value;
- it stops, writing nothing, when rows or a column's filled cells fall by over 5%.

Without --apply the same transaction runs and is rolled back. Output is counts only:
the logs are public, so never print a cell, name or order number.
"""
import argparse
import csv
import importlib.util
import json
import os
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path
import re
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
MAX_FALL = 0.05
LETTER = re.compile(r'[A-Z]{1,2}')
SYNCED = 'sheet'


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / file)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


style = load('style_refresh', 'refresh-style-tracker-rows.py')
orders = load('order_refresh', 'refresh-google-orderlist-rows.py')


class Stop(ValueError):
    """The sheet or the database is not what a safe refresh expects."""


def guard_fall(what, before, after):
    if before and after < before * (1 - MAX_FALL):
        raise Stop(f'{what} fell from {before} to {after}, more than 5%; nothing was written')


def connect(url):
    import psycopg
    conn = psycopg.connect(url, connect_timeout=15, prepare_threshold=None)
    if style.TARGET not in (conn.info.user or '') + (conn.info.host or ''):
        conn.close()
        raise Stop('The connection is not the production database')
    conn.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
    return conn


def lock(conn, tables, key):
    # Before the first SELECT, so the snapshot cannot be older than the lock.
    conn.execute("set local lock_timeout = '2min'")
    conn.execute("set local statement_timeout = '15min'")
    conn.execute('lock table ' + ', '.join(tables) + ' in exclusive mode')
    if not conn.execute('select pg_try_advisory_xact_lock(%s)', (key,)).fetchone()[0]:
        raise Stop('Another refresh is active')


# ------------------------------------------------------------- Master Data


def origin(row):
    return (row.get('row_data') or {}).get('origin') or SYNCED


def match_key(row):
    """The style number, or the whole content of a line that has none."""
    sku = style.normalize(row['sku'])
    return row['source_sheet'], sku or json.dumps(
        {f: row[f] for f in style.FIELDS if f != 'source_row_number'}, sort_keys=True, default=str)


def match_rows(old_rows, new_rows):
    """Keep proven identities and refuse ambiguous duplicate groups."""
    matches = style.identity_matches(old_rows, new_rows)
    taken = {row['id'] for row in matches.values()}
    unmatched = {match_key(row) for row in old_rows if row['id'] not in taken}
    for index, row in enumerate(new_rows):
        if index not in matches and match_key(row) in unmatched:
            raise Stop('Ambiguous duplicate Master Data rows; nothing was written')
    return matches


def person_edits(audit):
    """Row id -> column letters whose latest change was made by a person."""
    latest = {}
    for row_id, letter, person, _ in sorted(audit, key=lambda a: a[3]):
        latest[(str(row_id), letter)] = person
    out = defaultdict(set)
    for (row_id, letter), person in latest.items():
        if person:
            out[row_id].add(letter)
    return out


def merge_style_row(old, new, columns, edited=()):
    """The row to store. `columns` is the converter's layout for this tab."""
    result = {field: new[field] for field in style.FIELDS}
    before, sheet = dict(old['row_data'] or {}), new['row_data']
    from_sheet = origin(old) == SYNCED
    legacy, typed = columns['legacy'], {v: k for k, v in columns['typed'].items() if v}
    sheet_keys = set(legacy.values())
    data = dict(before)
    for key in set(before) | set(sheet):
        if key in sheet:
            data[key] = sheet[key]
        elif from_sheet and (LETTER.fullmatch(key) or key in sheet_keys):
            data.pop(key)  # cleared in the sheet
    keep = set(edited)
    description = next(k for k, v in legacy.items() if v == 'description')
    filled_for_us = old['description'] and not before.get('description')
    if ('pre_coldlion_description' in before or filled_for_us
            or (not from_sheet and old['description'])):
        keep.add(description)  # ColdLion's description is the one we use
        if new['description']:
            data['pre_coldlion_description'] = new['description']
    if not from_sheet:
        for field in columns['typed']:
            if result[field] in (None, False) and old[field]:
                result[field] = old[field]
        if old['discontinued']:
            keep.add(columns['typed']['discontinued'])
    for letter in keep:
        for key in (letter, legacy.get(letter)):
            if key is None:
                continue
            data.pop(key, None)
            if key in before:
                data[key] = before[key]
        if letter in typed:
            result[typed[letter]] = old[typed[letter]]
    result['row_data'] = data
    return result


def plan_master(old_rows, new_rows, audit, layout):
    if not new_rows:
        raise Stop('The Master Data sheet is empty')
    matches = match_rows(old_rows, new_rows)
    edits = person_edits(audit)
    rows = []  # (old row or None, desired row)
    for index, new in enumerate(new_rows):
        old = matches.get(index)
        if old is None:
            rows.append((None, {field: new[field] for field in style.FIELDS}))
        else:
            rows.append((old, merge_style_row(
                old, new, layout[new['source_sheet']], edits.get(str(old['id']), ()))))
    kept = {row['id'] for row in matches.values()}
    unmatched = [row for row in old_rows if row['id'] not in kept]
    removed = [row for row in unmatched if origin(row) == SYNCED]
    last = Counter()
    for new in new_rows:
        last[new['source_sheet']] = max(last[new['source_sheet']], new['source_row_number'])
    for row in sorted((r for r in unmatched if origin(r) != SYNCED),
                      key=lambda r: (r['source_sheet'], r['source_row_number'])):
        # Lines ColdLion or staff added stay, below the sheet's own rows.
        position = row['source_row_number']
        if position <= last[row['source_sheet']]:
            position = last[row['source_sheet']] + 1
        last[row['source_sheet']] = position
        rows.append((row, {**{f: row[f] for f in style.FIELDS}, 'source_row_number': position}))
    def filled(rows):
        return Counter(k for row in rows for k, value in (row['row_data'] or {}).items()
                       if LETTER.fullmatch(k) and value not in (None, ''))

    for tab in layout:
        sheet_before = [r for r in old_rows if r['source_sheet'] == tab and origin(r) == SYNCED]
        sheet_after = [r for r in new_rows if r['source_sheet'] == tab]
        guard_fall(f'{tab} rows', len(sheet_before), len(sheet_after))
        guard_fall(f'{tab} kept rows', len(sheet_before),
                   len(sheet_before) - sum(r['source_sheet'] == tab for r in removed))
        after = filled(sheet_after)
        for letter, before in filled(sheet_before).items():
            guard_fall(f'{tab} column {letter}', before, after[letter])
    return rows, removed


def refresh_master(conn, args):
    from psycopg.types.json import Jsonb
    converter = load('style_converter', 'import-style-tracker-xlsx.py')
    new_rows = style.read_rows(args.source)
    lock(conn, style.TABLES, 852000728)
    old_rows = [r[0] for r in conn.execute(
        'select to_jsonb(t) from public.style_tracker_rows t').fetchall()]
    audit = conn.execute(
        "select style_tracker_row_id, column_letter, changed_by is not null, changed_at "
        "from public.style_tracker_audit_log where event_type = 'cell_update' "
        "and style_tracker_row_id is not null and column_letter ~ '^[A-Z]{1,2}$'").fetchall()
    bridges = {str(r[0]): r[1] for r in conn.execute(
        'select style_tracker_row_id, to_jsonb(b) from plm.style_tracker_item_bridge b').fetchall()}
    rows, removed = plan_master(old_rows, new_rows, audit, converter.SHEETS)
    counts = Counter(removed=len(removed))
    for row in removed:  # the same record the app keeps, so a line can be put back
        conn.execute(
            'insert into public.style_tracker_audit_log '
            '(event_type, source_sheet, source_row_number, metadata) '
            "values ('row_deleted', %s, %s, %s)",
            (row['source_sheet'], row['source_row_number'], Jsonb({
                'sku': row['sku'], 'origin': 'google_sheet', 'tracker_type': row['tracker_type'],
                'row_data': row['row_data'], 'reason': 'no longer in the Google sheet'})))
    conn.execute('delete from public.style_tracker_rows where id = any(%s::uuid[])',
                 ([r['id'] for r in removed],))
    moving = [o['id'] for o, w in rows if o and o['source_row_number'] != w['source_row_number']]
    conn.execute('update public.style_tracker_rows set source_row_number = -source_row_number '
                 'where id = any(%s::uuid[])', (moving,))
    inserts, updates, moves = [], [], []
    for old, want in rows:
        values = [Jsonb(want[f]) if f == 'row_data' else want[f] for f in style.FIELDS]
        if old is None:
            inserts.append(values)
        elif any(want[f] != old[f] for f in style.FIELDS if f != 'source_row_number'):
            same = style.normalize(want['customer']) == style.normalize(old['customer'])
            updates.append([*values, old['customer_id'] if same else None, old['id']])
        elif want['source_row_number'] != old['source_row_number']:
            moves.append([want['source_row_number'], old['id']])
    counts.update(inserted=len(inserts), changed=len(updates), moved=len(moves))
    with conn.cursor() as cur:
        if moves:
            cur.executemany(
                'update public.style_tracker_rows set source_row_number=%s where id=%s', moves)
        if updates:
            cur.executemany('update public.style_tracker_rows set '
                            + ', '.join(f + '=%s' for f in style.FIELDS)
                            + ', customer_id=%s where id=%s', updates)
        if inserts:
            cur.executemany('insert into public.style_tracker_rows (' + ', '.join(style.FIELDS)
                            + ') values (' + ', '.join(['%s'] * len(style.FIELDS)) + ')', inserts)
    conn.execute('select * from public.refresh_style_tracker_item_bridge()').fetchall()
    current = {str(r[0]): r[1] for r in conn.execute(
        'select style_tracker_row_id, to_jsonb(b) from plm.style_tracker_item_bridge b').fetchall()}
    for old, want in rows:
        prior = old and bridges.get(str(old['id']))
        patch = prior and style.bridge_patch(want, old, prior, current.get(str(old['id']), {}))
        if patch:
            conn.execute('update plm.style_tracker_item_bridge set '
                         + ', '.join(c + '=%s' for c in patch)
                         + ' where style_tracker_row_id=%s', (*patch.values(), old['id']))
    stored = {(r[0]['source_sheet'], r[0]['source_row_number']): r[0] for r in conn.execute(
        'select to_jsonb(t) from public.style_tracker_rows t').fetchall()}
    if len(stored) != len(rows) or any(
            stored.get((w['source_sheet'], w['source_row_number']), {}).get(f) != w[f]
            for _, w in rows for f in style.FIELDS):
        raise Stop('The stored rows are not the planned rows')
    if len(current) != len(rows):
        raise Stop('Not every row has its item link record')
    return {'rows_before': len(old_rows), 'rows_after': len(rows), **counts}


# --------------------------------------------------------------- OrderList

# Staff can change these in PopDAM, so Google wins only when Google itself changed.
APP_FIELDS = ('quantity_ordered', 'order_person', 'order_type', 'customer_po_number',
              'assortment_id', 'order_depth_inches', 'case_pack', 'ship_to',
              'start_ship_date', 'cancel_date', 'source_style_type')
BASE = 'google_last_seen'


def same_value(a, b):
    if a is None or b is None:
        return a is b
    try:
        return float(a) == float(b)
    except (TypeError, ValueError):
        return str(a) == str(b)


NUMBERS = ('quantity_ordered', 'order_depth_inches', 'case_pack', 'cases_reported')


def held(old, field):
    value = old.get(field)
    return Decimal(str(value)) if field in NUMBERS and value is not None else value


def merge_order_line(old, payload, google):
    """Three-way: what Google says, what we hold, and what Google said last time.

    `google` is the untouched sheet line; `payload` may already hold a buy-sheet quantity.
    """
    result = dict(payload)
    seen = {f: None if google.get(f) is None else str(google[f]) for f in APP_FIELDS}
    result['metadata'] = {**payload['metadata'], BASE: seen}
    kept = 0
    if old is None:
        return result, kept
    base = (old.get('metadata') or {}).get(BASE)
    for field, value in payload.items():
        if field == 'metadata' or same_value(value, old.get(field)):
            continue
        if value is None:
            result[field] = held(old, field)
        elif field in APP_FIELDS and (
                (base is None and old.get(field) is not None)
                or (base is not None and field in base and same_value(google.get(field), base[field]))):
            result[field] = held(old, field)
            kept += 1
    # The raw text of a date travels with its date.
    for date_field, raw in (('start_ship_date', 'start_ship_raw'), ('cancel_date', 'cancel_raw')):
        if raw in payload and result.get(date_field) != payload.get(date_field):
            result[raw] = old.get(raw)
    return result, kept


def merge_order_header(old, payload):
    if not old:
        return payload
    result = dict(payload)
    metadata = dict(payload.get('metadata') or {})
    prior = old.get('metadata') or {}
    for link, keys in (('company_id', ('customer_name',)),
                       ('factory_id', ('vendor_id_raw', 'order_vendor_name'))):
        if link in payload and not any(orders.normalized(metadata.get(k)) for k in keys):
            result[link] = old.get(link)
            for key in keys:
                if key in prior:
                    metadata[key] = prior[key]
    if 'metadata' in payload:
        result['metadata'] = metadata
    for field, value in payload.items():
        if value is None and field not in ('company_id', 'factory_id', 'metadata'):
            result[field] = old.get(field)
    return result


FILLED = 'google_filled_columns'


def previous_columns(line, header):
    """Recover available source evidence for rows predating the full column baseline."""
    metadata = line.get('metadata') or {}
    if FILLED in metadata:
        return metadata[FILLED]
    snapshot = metadata.get('order_list_snapshot') or {}
    fields = {
        'A': 'status', 'D': 'seal_container_date',
        'E': 'sent_po_date', 'AA': 'vendor_delivery_date', 'AC': 'booking_state',
        'AD': 'etd', 'AE': 'eta', 'AH': 'warehouse_date', 'AI': 'container_booking_group',
        'AJ': 'mbl', 'AK': 'close_tracking',
    }
    cells = {letter: header.get(key) for letter, key in fields.items()}
    info = header.get('metadata') or {}
    cells.update(C=info.get('order_vendor_name'), H=info.get('vendor_id_raw'),
                 I=info.get('ordering_company'), L=info.get('customer_name'),
                 M=line.get('customer_suffix'), AM=snapshot.get('licensor_or_generic_raw'),
                 T=snapshot.get('license_status'), W=line.get('cases_reported'),
                 AB=line.get('cargo_forecast_raw'), AF=line.get('test_report'),
                 AG=line.get('professional_photos'), AN=metadata.get('contractual_sample_reorder_raw'),
                 U=snapshot.get('quantity_raw', snapshot.get('assortment_parent_quantity_raw')))
    if line.get('assortment_component_ordinal') is not None:
        cells.update(AR=snapshot.get('sku'), AT=snapshot.get('description'))
    else:
        cells.update(P=snapshot.get('sku'), S=snapshot.get('description'), AR=snapshot.get('sub_sku_raw'))
    cells.update(metadata.get('raw_evidence') or {})
    return [letter for letter, value in cells.items() if value is not False and orders.normalized(value)]


def guard_orders(writable, lines, line_refs, rows, headers):
    guard_fall('OrderList lines', len(line_refs), len(writable))
    # Count physical rows once, even when an assortment makes several lines.
    prior = {}
    counted_headers = set()
    for line_id in line_refs.values():
        line = lines.get(line_id, {})
        metadata = line.get('metadata') or {}
        number = (metadata.get('order_list_source') or {}).get('sheet_row', line_id)
        header_id = line.get('production_order_id')
        header = {} if header_id in counted_headers else headers.get(header_id, {})
        prior.setdefault(number, set()).update(previous_columns(line, header))
        counted_headers.add(header_id)
    current = {row.sheet_row: [orders.m.column_letter(i) for i, v in enumerate(row.values)
                               if orders.normalized(v)] for row in rows}
    after = Counter(letter for columns in current.values() for letter in columns)
    for letter, count in Counter(letter for columns in prior.values() for letter in columns).items():
        guard_fall(f'OrderList column {letter}', count, after[letter])
    # Earlier refreshes only recorded the editable fields.
    bases = [(lines.get(i, {}).get('metadata') or {}).get(BASE) for i in line_refs.values()]
    for field in APP_FIELDS:
        guard_fall(f'OrderList {field}',
                   sum(b.get(field) is not None for b in bases if b),
                   sum(x.payload.get(field) is not None for x in writable))
    for line in writable:
        line.metadata[FILLED] = current[line.sheet_row]


def read_orders(source):
    with source.open(encoding='utf-8', newline='') as handle:
        raw = [row + [''] * (48 - len(row)) for row in csv.reader(handle)]
    padded = source.with_suffix('.json')
    padded.write_text(json.dumps(raw))
    return orders.source_rows(padded)


def plan_orders(rows, before, catalog):
    """What to store: headers and lines as (source id, [parent,] old row, payload)."""
    m, o = orders.m, orders
    headers, lines = ({r['id']: r for r in before[t]} for t in o.TABLES[:2])
    header_refs = {r['source_id']: r['production_order_id'] for r in before[o.TABLES[2]]
                   if r['source_system'] == m.SOURCE_SYSTEM}
    line_refs = {r['source_id']: r['production_order_line_id'] for r in before[o.TABLES[3]]
                 if r['source_system'] == m.SOURCE_SYSTEM}
    cold = {r['production_order_line_id'] for r in before[o.TABLES[3]]
            if r['source_system'] == 'coldlion'} & set(lines)
    for key, ids in list(catalog.rows.items()):
        items = {catalog.item_ids.get(i) for i in ids}
        if len(items) == 1 and None not in items:
            catalog.rows[key] = [ids[0]]
    plan = m.build_plan(rows, catalog)
    o.resolve_case_only_header_conflicts(plan, rows)
    writable, planned = list(plan.writable_lines()), list(plan.writable_orders())
    guard_orders(writable, lines, line_refs, rows, headers)
    cold_exact = {o.overlap_key(lines[i]) for i in cold}
    cold_style = {(o.normalized(lines[i].get('customer_po_number')), o.normalized(lines[i].get('sku')))
                  for i in cold}
    counts = Counter()
    want_lines = []
    for line in writable:
        old = lines.get(line_refs.get(line.source_id))
        if old and old['id'] in cold:
            counts['lines_owned_by_coldlion'] += 1
            continue
        if old is None:
            exact, blank = o.overlap_key(line.payload), o.blank_quantity_key(line.payload)
            if (exact and exact in cold_exact) or (blank and blank in cold_style):
                counts['lines_already_in_coldlion'] += 1
                continue
        try:
            payload = o.merged_payload(old, line.payload, line.metadata, m.LINE_COLUMNS, line.source_id)
            o.assert_existing_identity(old, line, header_refs.get(line.order_source_id),
                                       old and headers.get(old['production_order_id']))
        except ValueError:
            counts['lines_held_identity_changed'] += 1  # never replace another line's history
            continue
        payload, kept = merge_order_line(old, payload, line.payload)
        counts['values_kept_from_popdam'] += kept
        want_lines.append((line.source_id, line.order_source_id, old, payload))
    used = {parent for _, parent, _, _ in want_lines}
    want_headers = []
    for order in planned:
        old = headers.get(header_refs.get(order.source_id))
        if old is None and order.source_id not in used:
            continue  # every line of it is already a ColdLion order
        want_headers.append((order.source_id, old,
                             merge_order_header(old, o.order_payload(old, order))))
    return want_headers, want_lines, header_refs, lines, cold, counts


def refresh_orders(conn, args):
    m, o = orders.m, orders
    rows = read_orders(args.source)
    lock(conn, o.TABLES, 852000727)
    before = {t: [r[0] for r in conn.execute('select to_jsonb(t) from ' + t + ' t').fetchall()]
              for t in o.TABLES}
    want_headers, want_lines, header_refs, lines, cold, counts = plan_orders(
        rows, before, m.load_master_data_catalog(conn))
    header_ids = dict(header_refs)
    header_columns, line_columns = o.ORDER_FIELDS, m.LINE_COLUMNS
    bind = m.PostgresGateway._bind
    new_h, new_hr, upd_h, new_l, new_lr, upd_l = [], [], [], [], [], []
    for source_id, old, payload in want_headers:
        if old is None:
            header_ids[source_id] = str(uuid.uuid4())
            new_h.append([header_ids[source_id], *bind(payload, header_columns)])
            new_hr.append([header_ids[source_id], m.SOURCE_SYSTEM, source_id, True])
        elif o.changed_fields(payload, old):
            upd_h.append([*bind(payload, header_columns), old['id']])
    for source_id, parent, old, payload in want_lines:
        parent_id = header_ids[parent]
        if old is None:
            line_id = str(uuid.uuid4())
            new_l.append([line_id, parent_id, *bind(payload, line_columns)])
            new_lr.append([line_id, m.SOURCE_SYSTEM, source_id, True])
        elif old['production_order_id'] != parent_id or o.changed_fields(payload, old):
            upd_l.append([parent_id, *bind(payload, line_columns), old['id']])
    ref = ('source_system', 'source_id', 'is_primary')
    with conn.cursor() as cur:
        for table, columns, values in (
                (o.TABLES[0], ('id', *header_columns), new_h),
                (o.TABLES[2], ('production_order_id', *ref), new_hr),
                (o.TABLES[1], ('id', 'production_order_id', *line_columns), new_l),
                (o.TABLES[3], ('production_order_line_id', *ref), new_lr)):
            if values:
                cur.executemany('insert into ' + table + ' (' + ', '.join(columns) + ') values ('
                                + ', '.join(['%s'] * len(columns)) + ')', values)
        if upd_h:
            cur.executemany('update ' + o.TABLES[0] + ' set '
                            + ', '.join(c + '=%s' for c in header_columns) + ' where id=%s', upd_h)
        if upd_l:
            cur.executemany('update ' + o.TABLES[1] + ' set production_order_id=%s, '
                            + ', '.join(c + '=%s' for c in line_columns) + ' where id=%s', upd_l)
    after = {r[0]['id']: r[0] for r in conn.execute(
        'select to_jsonb(t) from ' + o.TABLES[1] + ' t').fetchall()}
    if len(after) != len(lines) + len(new_l):
        raise Stop('The stored line count is not the planned count')
    if any(after.get(i) != lines[i] for i in cold):
        raise Stop('A ColdLion line changed')
    if any(o.changed_fields(p, after[old['id']]) for _, _, old, p in want_lines if old):
        raise Stop('The stored lines are not the planned lines')
    counts.update(orders_inserted=len(new_h), orders_updated=len(upd_h),
                  lines_inserted=len(new_l), lines_updated=len(upd_l))
    return {'lines_before': len(lines), 'lines_after': len(after), **counts}


def main():
    p = argparse.ArgumentParser()
    p.add_argument('sheet', choices=('master', 'orders'))
    p.add_argument('--source', type=Path, required=True,
                   help='master: the converted TSV; orders: the CSV export')
    p.add_argument('--apply', action='store_true')
    args = p.parse_args()
    conn = None
    try:
        conn = connect(os.environ['DATABASE_URL'])
        result = (refresh_master if args.sheet == 'master' else refresh_orders)(conn, args)
        if args.apply:
            conn.commit()
        else:
            conn.rollback()
    except Stop as stop:
        print(f'::error::{args.sheet} refresh stopped: {stop}')
        return 1
    except Exception as error:  # its message can quote a row, and the log is public
        where = error.__traceback__
        while where.tb_next:
            where = where.tb_next
        print(f'::error::{args.sheet} refresh failed: {type(error).__name__} '
              f'{getattr(error, "sqlstate", None) or ""} at '
              f'{Path(where.tb_frame.f_code.co_filename).name}:{where.tb_lineno}')
        return 1
    finally:
        if conn is not None:
            conn.close()  # an open transaction is rolled back
    print(json.dumps({'sheet': args.sheet, 'applied': args.apply, **result}))
    return 0


if __name__ == '__main__':
    os.umask(0o077)
    sys.exit(main())
