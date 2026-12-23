"""Offline tests for tools/customs-refresh (#7571). Stubs replace PyMuPDF, Codex and Graph."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]
TOOLS = REPO / 'tools' / 'customs-refresh'
NODE = shutil.which('node')

STUB_FITZ = '''
class _Page:
    def __init__(self, text): self.text = text
    def get_text(self): return self.text
def open(path):
    with __builtins__['open'](path[:-4] + '.txt', encoding='utf-8') as handle:
        return [_Page(handle.read())]
'''

ENTRY = 'ABC-1234567-8'
TEXT = f'''Entry {ENTRY}
STYLEAA1   0000.00.0001
STYLEBB2-BC   0000.00.0002
STYLECC3
                 0000.00.0003
STYLEZZ9   0000.00.0001
'''


def line(style, hts, po=''):
    return dict(style=style, hts=hts, po=po, description='fixture', materials='')


class BuildDatasetTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root / 'stub').mkdir()
        (self.root / 'stub' / 'fitz.py').write_text(STUB_FITZ)
        self.pdfdir = self.root / 'pdfs'
        self.pdfdir.mkdir()
        self.lines = [line('STYLEAA1', '0000.00.0001'), line('STYLEBB2', '0000.00.0002'),
                      line('STYLECC3', '0000.00.0003'), line('STYLEZZ9', '0000.00.0001')]
        self.add('one', self.lines, ENTRY)
        self.master = self.root / 'master.json'
        self.master.write_text(json.dumps({'rows': [{'style': s} for s in ('STYLEAA1', 'STYLEBB2', 'STYLECC3')]}))
        self.out = self.root / 'out'

    def add(self, name, lines, entry, text=TEXT):
        index_path = self.pdfdir / 'index.json'
        index = json.loads(index_path.read_text()) if index_path.exists() else []
        (self.pdfdir / f'{name}.pdf').write_bytes(b'%PDF-' + name.encode())
        (self.pdfdir / f'{name}.txt').write_text(text, encoding='utf-8')
        index.append(dict(file=f'{name}.pdf', name=f'{name} Merged.PDF', invoice='B00000001', received='2026-01-01T00:00:00Z'))
        index_path.write_text(json.dumps(index))
        self.extracted = getattr(self, 'extracted', {})
        self.extracted[f'{name}.txt'] = dict(entry_number=entry, summary_date='', lines=lines)

    def build(self):
        ex = self.root / 'extracted.json'
        ex.write_text(json.dumps(self.extracted))
        return subprocess.run(
            [sys.executable, '-X', 'utf8', str(TOOLS / 'build-dataset.py'), str(self.pdfdir), str(ex),
             str(self.master), str(self.out), '20260101'],
            env=dict(os.environ, PYTHONPATH=str(self.root / 'stub')), capture_output=True, text=True)

    def report(self):
        return json.loads((self.out / 'intelligence_20260101' / 'intelligence.json').read_text(encoding='utf-8'))

    def test_exact_only_for_same_row_exact_style_and_read_entry(self):
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        data = self.report()
        self.assertEqual({r['style']: r['status'] for r in data['matches']},
                         {'STYLEAA1': 'Historical link candidate', 'STYLECC3': 'Packet-level candidate'})
        self.assertEqual([r['style'] for r in data['unmatched']], ['STYLEZZ9'])
        cover = data['coverage'][0]
        self.assertEqual((cover['linked_lines'], cover['unmatched_lines'], cover['rejected_lines']), (2, 1, 1))
        self.assertTrue((self.out / 'extraction_inputs' / 'extracted.json').is_file())
        self.assertTrue((self.out / 'extraction_inputs' / 'index.json').is_file())

    def test_entry_number_not_in_the_pdf_is_not_trusted(self):
        self.extracted['one.txt']['entry_number'] = 'ABC-0000000-0'
        self.assertEqual(self.build().returncode, 0)
        data = self.report()
        self.assertEqual({r['status'] for r in data['matches']}, {'Packet-level candidate'})
        self.assertEqual({r['entry'] for r in data['matches']}, {''})

    def test_each_source_keeps_its_own_observation(self):
        self.add('two', [line('STYLEAA1', '0000.00.0001')], None)
        self.add('three', [line('STYLEAA1', '0000.00.0001')], None, text=TEXT + 'second\n')
        self.assertEqual(self.build().returncode, 0)
        data = self.report()
        self.assertEqual(sum(r['style'] == 'STYLEAA1' for r in data['matches']), 3)
        self.assertEqual({c['linked_lines'] for c in data['coverage']}, {1, 2})

    def test_refuses_a_non_empty_output_folder_and_deletes_nothing(self):
        self.out.mkdir()
        (self.out / 'keep.pdf').write_bytes(b'earlier work')
        result = self.build()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('new or empty', result.stderr)
        self.assertEqual((self.out / 'keep.pdf').read_bytes(), b'earlier work')

    def assert_refused(self, reason):
        result = self.build()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(reason, result.stderr)
        self.assertFalse(self.out.exists())

    def test_refuses_missing_extraction(self):
        del self.extracted['one.txt']
        self.assert_refused('not extracted')

    def test_refuses_failed_extraction(self):
        self.extracted['one.txt'] = {'error': 'service unavailable'}
        self.assert_refused('failed or malformed')

    def test_refuses_missing_text_and_unindexed_pdf(self):
        (self.pdfdir / 'one.txt').unlink()
        (self.pdfdir / 'extra.pdf').write_bytes(b'%PDF-')
        self.assert_refused('PDF text is missing')

    def test_refuses_wrong_master_shape(self):
        self.master.write_text(json.dumps([{'item_num_id': 'STYLEAA1'}]))
        self.assert_refused('master.json must be')


@unittest.skipUnless(NODE, 'node is not installed')
class NodeToolTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_oversized_packet_fails_instead_of_being_cut(self):
        (self.root / 'big.txt').write_text('x' * 400001)
        out = self.root / 'extracted.json'
        result = subprocess.run([NODE, str(TOOLS / 'extract-lines.js'), str(self.root), str(out)],
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('longer than', json.loads(out.read_text())['big.txt']['error'])

    def fetch(self, body, status, skip):
        stub = self.root / 'stub.js'
        stub.write_text('''
const {generateKeyPairSync}=require('crypto');
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
process.env.PEM=privateKey+'\\n-----BEGIN CERTIFICATE-----\\nAAAA\\n-----END CERTIFICATE-----\\n';
const json=v=>({ok:true,json:async()=>v});
globalThis.fetch=async url=>{
  if(url.includes('oauth2'))return json({access_token:'fixture'});
  if(url.includes('$value'))return {ok:%s,status:%d,arrayBuffer:async()=>Buffer.from(%s)};
  if(url.includes('/attachments?'))return json({value:['a','b'].map(id=>({id,size:9,name:'INVOICE B00000001 - Merged.PDF',contentType:'application/pdf'}))});
  if(url.includes('/messages?'))return json({value:[{id:'m',receivedDateTime:'2026-01-01T00:00:00Z'}]});
  const name=url.includes('childFolders?$top=200')?'Shipping':url.includes('childFolders')?'Customs':'Inbox';
  return json({value:[{id:name,displayName:name}]});
};
''' % ('true' if status < 300 else 'false', status, json.dumps(body)))
        (self.root / 'skip.json').write_text(json.dumps(skip))
        out = self.root / 'fetched'
        result = subprocess.run([NODE, '-r', str(stub), str(TOOLS / 'fetch-merged-pdfs.js'), str(out), str(self.root / 'skip.json')],
                                capture_output=True, text=True, timeout=60, env=dict(os.environ, MAILBOX='fixture'))
        return result, out

    def test_fetch_keeps_same_sized_attachments_apart(self):
        result, out = self.fetch('%PDF-fixture', 200, [])
        self.assertEqual(result.returncode, 0, result.stderr)
        index = json.loads((out / 'index.json').read_text())
        self.assertEqual(len({r['file'] for r in index}), 2)

    def test_fetch_refuses_an_error_response(self):
        for body, status in (('{"error":"denied"}', 403), ('{"error":"denied"}', 200)):
            result, out = self.fetch(body, status, [])
            self.assertEqual(result.returncode, 1, result.stdout)
            self.assertFalse((out / 'index.json').exists())

    def test_fetch_skips_by_whole_attachment_name(self):
        result, out = self.fetch('%PDF-fixture', 200, ['C-AIR - INVOICE B00000001 COHHAZNYC - Merged.PDF'])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads((out / 'index.json').read_text()), [])


if __name__ == '__main__':
    unittest.main()
