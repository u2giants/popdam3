"""Offline tests of the nightly sheet merge: python scripts/test-nightly-sheet-refresh.py"""
import importlib.util
import unittest
from pathlib import Path
from types import SimpleNamespace

SPEC = importlib.util.spec_from_file_location(
    'nightly', Path(__file__).with_name('nightly-sheet-refresh.py'))
n = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(n)

LAYOUT = {'License.Style': {
    'typed': {'sku': 'B', 'description': 'D', 'customer': 'E', 'discontinued': 'AK', 'notes': 'AU'},
    'legacy': {'B': 'style_sku', 'D': 'description', 'E': 'originally_designed_for',
               'T': 'request_pre_production_sample', 'AK': 'discontinued', 'AU': 'note'}}}


def row(number, sku, row_id=None, **cells):
    letters = {'B': sku, **{k: v for k, v in cells.items() if k.isupper()}}
    legacy, typed = LAYOUT['License.Style']['legacy'], LAYOUT['License.Style']['typed']
    data = {**letters, **{legacy[k]: v for k, v in letters.items()},
            **{k: v for k, v in cells.items() if not k.isupper()}}
    data = {k: v for k, v in data.items() if v is not None}
    out = {f: None for f in n.style.FIELDS}
    out.update({f: letters.get(letter) for f, letter in typed.items()})
    out.update(source_workbook_id='w', source_sheet='License.Style', source_row_number=number,
               tracker_type='licensed', discontinued=bool(letters.get('AK')), row_data=data)
    if row_id:
        out.update(id=row_id, customer_id=None)
    return out


def plan(old, new, audit=()):
    return n.plan_master(old, new, list(audit), LAYOUT)


class MasterData(unittest.TestCase):
    def test_a_new_sheet_date_is_taken_and_a_cleared_one_goes(self):
        old = [row(3, 'AAA1', 'a', T='1/2/2026'), row(4, 'AAA2', 'b')]
        ((_, a), (_, b)), removed = plan(old, [row(3, 'AAA1'), row(4, 'AAA2', T='3/4/2026')])
        self.assertNotIn('request_pre_production_sample', a['row_data'])
        self.assertEqual(b['row_data']['request_pre_production_sample'], '3/4/2026')
        self.assertEqual(removed, [])

    def test_a_persons_edit_in_the_app_wins(self):
        old = [row(3, 'AAA1', 'a', AU='ours', T='1/1/2026')]
        new = [row(3, 'AAA1', AU='x', T='2/2/2026')]
        ((_, want),), _ = plan(old, new, [('a', 'AU', False, 1), ('a', 'AU', True, 2)])
        self.assertEqual((want['notes'], want['row_data']['note'], want['row_data']['AU']), ('ours',) * 3)
        self.assertEqual(want['row_data']['T'], '2/2/2026')
        # A later refresh by the system is not a person's edit.
        ((_, want),), _ = plan(old, new, [('a', 'AU', True, 1), ('a', 'AU', False, 2)])
        self.assertEqual(want['notes'], 'x')

    def test_coldlions_description_stays(self):
        old = [row(3, 'AAA1', 'a', D='ColdLion words', pre_coldlion_description='Sheet words')]
        ((_, want),), _ = plan(old, [row(3, 'AAA1', D='New sheet words')])
        self.assertEqual((want['description'], want['row_data']['description']), ('ColdLion words',) * 2)
        self.assertEqual(want['row_data']['pre_coldlion_description'], 'New sheet words')

    def test_a_description_filled_for_a_blank_sheet_cell_stays(self):
        old = row(3, 'AAA1', 'a')
        old['description'] = 'ColdLion words'
        ((_, want),), _ = plan([old], [row(3, 'AAA1')])
        self.assertEqual(want['description'], 'ColdLion words')
        ((_, want),), _ = plan([old], [row(3, 'AAA1', D='Sheet words')])
        self.assertEqual(want['description'], 'ColdLion words')
        self.assertEqual(want['row_data']['pre_coldlion_description'], 'Sheet words')

    def test_lines_added_outside_the_sheet_stay_below_it(self):
        old = [row(3, 'AAA1', 'a'), row(4, 'NEW1', 'b', origin='plm_item_autoflow', D='ColdLion words'),
               row(5, 'NEW2', 'c', origin='user_added')]
        rows, removed = plan(old, [row(3, 'AAA1'), row(4, 'AAA2'), row(5, 'NEW1', E='Buyer')])
        self.assertEqual(removed, [])
        got = {w['sku']: (w['source_row_number'], o and o['id']) for o, w in rows}
        self.assertEqual(got, {'AAA1': (3, 'a'), 'AAA2': (4, None), 'NEW1': (5, 'b'), 'NEW2': (6, 'c')})
        first = next(w for _, w in rows if w['sku'] == 'NEW1')
        self.assertEqual((first['description'], first['customer']), ('ColdLion words', 'Buyer'))
        self.assertEqual(first['row_data']['origin'], 'plm_item_autoflow')

    def test_a_second_run_changes_nothing(self):
        new = [row(3, 'DUP', T='1/1/2026'), row(4, 'DUP', T='2/2/2026'),
               row(5, None, D='x'), row(6, None, D='y')]
        with self.assertRaises(n.Stop):
            plan([row(3, 'DUP', 'a'), row(9, 'DUP', 'b')], new)
        rows, _ = plan([row(3, 'DUP', 'a', T='2/2/2026'), row(9, 'DUP', 'b', T='1/1/2026')], new)
        self.assertEqual([o['id'] for o, _ in rows[:2]], ['b', 'a'])
        stored = [{**w, 'id': str(i), 'customer_id': None} for i, (_, w) in enumerate(rows)]
        again, removed = plan(stored, new)
        self.assertEqual(removed, [])
        self.assertTrue(all(o and all(o[f] == w[f] for f in n.style.FIELDS) for o, w in again))

    def test_a_shrunken_sheet_or_column_stops_the_run(self):
        with self.assertRaises(n.Stop):
            plan([row(3, 'AAA1', 'a', T='1/1/2026')], [row(3, 'AAA1')])
        old = [row(i + 3, f'S{i}', str(i), T='1/1/2026') for i in range(300)]
        full = [row(i + 3, f'S{i}', T='1/1/2026') for i in range(300)]
        plan(old, full[:290])  # 3% fewer is ordinary
        emptied = [row(i + 3, f'S{i}', T=None if i < 20 else '1/1/2026') for i in range(300)]
        replaced = [row(i + 3, f'Z{i}', T='1/1/2026') for i in range(300)]
        for bad in (full[:280], [], emptied, replaced):
            with self.assertRaises(n.Stop):
                plan(old, bad)


class OrderList(unittest.TestCase):
    def merge(self, held, google, last=None):
        old = {'cancel_date': held, 'test_report': 'yes',
               'metadata': {} if last is None else {n.BASE: {'cancel_date': last}}}
        payload = {'cancel_date': google, 'test_report': None, 'metadata': {}}
        return n.merge_order_line(old, payload, payload)

    def test_three_way(self):
        taken, _ = self.merge('2026-01-01', '2026-02-02', '2026-01-01')
        self.assertEqual(taken['cancel_date'], '2026-02-02')
        kept, count = self.merge('2026-01-05', '2026-01-01', '2026-01-01')  # changed in PopDAM
        self.assertEqual((kept['cancel_date'], count), ('2026-01-05', 1))
        self.assertEqual(self.merge('2026-01-05', '2026-01-01')[0]['cancel_date'], '2026-01-05')
        self.assertEqual(self.merge(None, '2026-01-01')[0]['cancel_date'], '2026-01-01')

    def test_staff_clear_stays_until_google_changes(self):
        merged, kept = self.merge(None, '2026-01-01', '2026-01-01')
        self.assertEqual((merged['cancel_date'], kept), (None, 1))
        self.assertEqual(self.merge(None, '2026-01-02', '2026-01-01')[0]['cancel_date'], '2026-01-02')

    def test_an_empty_google_cell_erases_nothing(self):
        merged, _ = self.merge('2026-01-01', None, '2026-01-01')
        self.assertEqual((merged['cancel_date'], merged['test_report']), ('2026-01-01', 'yes'))
        old = {'etd': '2026-01-01', 'company_id': 'c', 'factory_id': 'f',
               'metadata': {'customer_name': 'Buyer', 'vendor_id_raw': 'Vendor'}}
        payload = {'etd': None, 'company_id': None, 'factory_id': None,
                   'metadata': {'customer_name': None, 'vendor_id_raw': None}}
        self.assertEqual(n.merge_order_header(old, payload), old)
        payload['metadata'] = {'customer_name': 'Other', 'vendor_id_raw': 'New'}
        header = n.merge_order_header(old, payload)
        self.assertIsNone(header['company_id'])
        self.assertIsNone(header['factory_id'])

    def test_guard_all_google_columns(self):
        line = SimpleNamespace(sheet_row=2, metadata={}, payload={})
        source = n.orders.m.SourceRow(2, ('',) * 47 + ('filled',))
        n.guard_orders([line], {}, {}, [source], {})
        self.assertEqual(line.metadata[n.FILLED], ['AV'])
        empty = n.orders.m.SourceRow(2, ('',) * 48)
        for metadata in (line.metadata, {n.BASE: {'ship_to': 'here'}},
                         {'raw_evidence': {'Q': 'value'}}):
            with self.assertRaises(n.Stop):
                n.guard_orders([line], {'id': {'metadata': metadata}}, {'s': 'id'}, [empty], {})

    def test_assortment_uses_one_physical_row_and_component_description(self):
        metadata = {'order_list_source': {'sheet_row': 2},
                    'order_list_snapshot': {'description': 'component'}}
        lines = {i: {'assortment_component_ordinal': i, 'metadata': metadata} for i in (1, 2)}
        writable = [SimpleNamespace(sheet_row=2, metadata={}, payload={}) for _ in lines]
        source = n.orders.m.SourceRow(2, ('',) * 45 + ('component', '', ''))
        n.guard_orders(writable, lines, {'a': 1, 'b': 2}, [source], {})
        self.assertEqual(writable[0].metadata[n.FILLED], ['AT'])
        with self.assertRaises(n.Stop):
            n.guard_orders(writable, lines, {'a': 1, 'b': 2}, [n.orders.m.SourceRow(2, ('',) * 48)], {})

    def test_google_is_remembered_even_when_it_loses(self):
        merged, _ = self.merge('2026-01-05', '2026-01-01')
        self.assertEqual(merged['metadata'][n.BASE]['cancel_date'], '2026-01-01')

    def test_a_kept_quantity_is_not_written_again(self):
        old = {'quantity_ordered': 24.5, 'metadata': {}}
        blank = {'quantity_ordered': None, 'metadata': {}}
        merged, _ = n.merge_order_line(old, blank, blank)
        stored = {**old, 'metadata': merged['metadata']}
        self.assertFalse(n.orders.changed_fields(merged, stored))

    def test_fall_guard(self):
        n.guard_fall('x', 100, 95)
        with self.assertRaises(n.Stop):
            n.guard_fall('x', 100, 94)


if __name__ == '__main__':
    unittest.main()
