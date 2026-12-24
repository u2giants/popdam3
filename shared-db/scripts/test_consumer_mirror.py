"""Run the real rsync copy of consumer_mirror.py on small made-up trees (#8197)."""
import importlib.util
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
_SPEC = importlib.util.spec_from_file_location('consumer_mirror', ROOT / 'scripts/consumer_mirror.py')
cm = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(cm)

LIST = '# removal-limit: 0\n.git\n.github\n/apps/\n'
MUST = 'AGENTS.md\ndocs/business-rules/\nsupabase/migrations/\n'
TREE = {
    'AGENTS.md': 'guide', 'docs/business-rules/terms.md': 'rules', 'docs/verification/run.md': 'evidence',
    'supabase/migrations/1_a.sql': 'select 1', 'tools/a.mjs': 'tool', '.github/workflows/sync.yml': 'x',
    'apps/web/index.ts': 'app', 'docs/apps/kept.md': 'deeper apps', '.git/config': 'git',
}


def write(root, files):
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')


# In CI a missing rsync must fail, never skip.
@unittest.skipUnless(os.environ.get('CI') or shutil.which('rsync'), 'rsync is not installed on this computer')
class ConsumerMirror(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.source = pathlib.Path(scratch.name).resolve() / 'source'
        self.target = self.source.parent / 'target/shared-db'
        self.target.mkdir(parents=True)
        write(self.source, {**TREE, cm.EXCLUDE: LIST, cm.MUST_ARRIVE: MUST})

    def rules(self, text):
        write(self.source, {cm.EXCLUDE: text})

    def arrived(self):
        return cm.files_below(self.target)

    def refuses(self, message):
        before = self.arrived()
        with self.assertRaisesRegex(cm.MirrorError, message):
            cm.mirror(self.source, self.target)
        self.assertEqual(self.arrived(), before)

    def test_copies_everything_but_the_listed_paths(self):
        cm.mirror(self.source, self.target)
        self.assertEqual(self.arrived(), {
            'AGENTS.md', 'docs/business-rules/terms.md', 'docs/verification/run.md', 'supabase/migrations/1_a.sql',
            'tools/a.mjs', 'docs/apps/kept.md', cm.EXCLUDE, cm.MUST_ARRIVE})

    def test_must_arrive_paths(self):
        cm.mirror(self.source, self.target)
        for broad in ('docs', '*', '/supabase/', 'terms.md', 'AGENTS.md'):
            with self.subTest(broad):
                self.rules(f'# removal-limit: 999\n{broad}\n')
                self.refuses('must reach')

    def test_must_arrive_path_missing_at_the_source(self):
        cm.mirror(self.source, self.target)
        shutil.rmtree(self.source / 'supabase/migrations')
        self.refuses('is not here')

    def test_missing_or_empty_list(self):
        cm.mirror(self.source, self.target)
        self.rules('# removal-limit: 0\n\n')
        self.refuses('holds no entries')
        (self.source / cm.EXCLUDE).unlink()
        self.refuses('does not exist')

    def test_removal_limit(self):
        cm.mirror(self.source, self.target)
        longer = LIST + '/docs/verification/\n/tools/\n'
        self.rules(longer)
        self.refuses('would remove 2 files .* removal-limit of 0')
        self.rules(longer.replace('limit: 0', 'limit: 2'))
        report = cm.mirror(self.source, self.target)
        self.assertIn('2 removed by the list, 0 deleted at the source', report[0])
        self.assertFalse((self.target / 'docs/verification').exists())
        self.assertFalse((self.target / 'tools').exists())
        self.rules(LIST.replace('# removal-limit: 0\n', ''))
        self.refuses('must state exactly one')

    def test_deleted_at_the_source_is_not_limited(self):
        cm.mirror(self.source, self.target)
        (self.source / 'tools/a.mjs').unlink()
        self.assertIn('0 removed by the list, 1 deleted at the source', cm.mirror(self.source, self.target)[0])
        self.assertNotIn('tools/a.mjs', self.arrived())

    def test_same_name_deeper(self):
        write(self.source, {'docs/tools/guide.md': 'kept'})
        self.rules(LIST + '/tools/\n')
        cm.mirror(self.source, self.target)
        self.assertIn('docs/tools/guide.md', self.arrived())
        self.assertNotIn('tools/a.mjs', self.arrived())

    def test_kept_file_inside_a_left_out_folder(self):
        write(self.source, {'scripts/keep.py': 'k', 'scripts/certs/ca.crt': 'c', 'scripts/other.py': 'o',
                            'scripts/lib/x.mjs': 'x', cm.MUST_ARRIVE: MUST + 'scripts/keep.py\nscripts/certs/\n'})
        self.rules(LIST + '+ /scripts/keep.py\n+ /scripts/certs/\n/scripts/*\n')
        cm.mirror(self.source, self.target)
        self.assertEqual({path for path in self.arrived() if path.startswith('scripts/')},
                         {'scripts/keep.py', 'scripts/certs/ca.crt'})

    def test_new_folder(self):
        def named():
            return any('New at the top of the copy: surprise.' in line for line in cm.mirror(self.source, self.target))
        cm.mirror(self.source, self.target)
        self.assertFalse(named())
        write(self.source, {'surprise/a.md': 'a'})
        self.assertTrue(named())
        self.assertFalse(named())

    def test_odd_files(self):
        outside = self.source.parent / 'outside'
        write(outside, {'secret.txt': 'never copied'})
        write(self.source, {'docs/business-rules/two words é.md': 'spaces'})
        (self.source / 'docs/link').symlink_to(outside)
        cm.mirror(self.source, self.target)
        self.assertIn('docs/business-rules/two words é.md', self.arrived())
        self.assertTrue((self.target / 'docs/link').is_symlink())
        self.assertNotIn('docs/link/secret.txt', self.arrived())

    def test_local_edit(self):
        cm.mirror(self.source, self.target)
        write(self.target, {'AGENTS.md': 'edited by hand, longer', 'docs/mine.md': 'added by hand'})
        cm.mirror(self.source, self.target)
        self.assertEqual((self.target / 'AGENTS.md').read_text(encoding='utf-8'), 'guide')
        self.assertNotIn('docs/mine.md', self.arrived())

    def test_dry_run_changes_nothing(self):
        cm.mirror(self.source, self.target, dry_run=True)
        self.assertEqual(self.arrived(), set())

    def test_real_list_against_this_repository(self):
        listed = subprocess.run(['git', '-C', str(ROOT), 'ls-files', '-z'], capture_output=True, check=True)
        tree = self.source.parent / 'real'
        write(tree, {name: 'x' for name in listed.stdout.decode('utf-8').split('\0') if name})
        for name in (cm.EXCLUDE, cm.MUST_ARRIVE):
            shutil.copy(ROOT / name, tree / name)
        cm.mirror(tree, self.target)


class SyncWorkflow(unittest.TestCase):
    """sync.yml must use the checked copy, and only from `main`."""
    text = (ROOT / '.github/workflows/sync.yml').read_text(encoding='utf-8')
    job = text.split('\n  sync:\n', 1)[1].split('\n  # Run once after the whole matrix.', 1)[0]

    def test_only_main_is_mirrored(self):
        self.assertIn("if: github.ref == 'refs/heads/main' && ", self.job)
        self.assertIn('ref: main\n', self.job)

    def test_copy_is_checked_before_the_commit(self):
        self.assertNotRegex(self.job, re.compile(r'^\s*rsync ', re.M))
        self.assertLess(self.job.index('python3 source/scripts/consumer_mirror.py source '),
                        self.job.index('git commit'))


if __name__ == '__main__':
    unittest.main()
