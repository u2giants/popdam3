#!/usr/bin/env python3
"""Copy this repository into a consumer's `shared-db/` folder (sync.yml, #8197).

    python3 scripts/consumer_mirror.py [--dry-run] SOURCE DESTINATION

What is left out comes from SOURCE/scripts/consumer-mirror/exclude.txt. Every check
runs before the first file is touched, so a bad list changes nothing:

* the list must exist and hold at least one rule;
* every path in SOURCE/scripts/consumer-mirror/must-arrive.txt must be sent in full;
* files that still exist in SOURCE but that the list would take away from the
  destination may not outnumber the list's own `removal-limit`.

Files deleted in SOURCE are deleted in the destination as usual; they do not
count towards the limit.
"""
import argparse
import os
import pathlib
import re
import subprocess
import sys

EXCLUDE = 'scripts/consumer-mirror/exclude.txt'
MUST_ARRIVE = 'scripts/consumer-mirror/must-arrive.txt'


class MirrorError(Exception):
    """The copy must not run. The message says what is wrong and where to look."""


def rules(path):
    """The meaningful lines of a list file."""
    if not path.is_file():
        raise MirrorError(f'{path} does not exist, so what to copy is unknown. Nothing was copied.')
    lines = [line.strip() for line in path.read_text(encoding='utf-8').splitlines()]
    kept = [line for line in lines if line and not line.startswith('#')]
    if not kept:
        raise MirrorError(f'{path} holds no entries. Nothing was copied.')
    return kept


def removal_limit(path):
    found = re.findall(r'^# removal-limit: (\d+)$', path.read_text(encoding='utf-8'), re.M)
    if len(found) != 1:
        raise MirrorError(f'{path} must state exactly one "# removal-limit: N" line. Nothing was copied.')
    return int(found[0])


def rsync(source, destination, *options):
    command = ['rsync', '-a', '-8', '--delete', '--delete-excluded',
               f'--exclude-from={source / EXCLUDE}', *options, f'{source}/', f'{destination}/']
    done = subprocess.run(command, capture_output=True, text=True, encoding='utf-8', errors='surrogateescape')
    if done.returncode:
        raise MirrorError(f'rsync failed with exit code {done.returncode}: {done.stderr.strip()}')
    return done.stdout.splitlines()


def files_below(root):
    """Every file and link under root, relative, never following a link."""
    found = set()
    for folder, folders, files in os.walk(root):
        links = [name for name in folders if os.path.islink(os.path.join(folder, name))]
        for name in files + links:
            found.add(os.path.relpath(os.path.join(folder, name), root).replace(os.sep, '/'))
    return found


def plan(source, destination):
    """What a copy would send and remove, according to rsync itself. Changes nothing."""
    # Compared with a folder that does not exist, everything sent is listed.
    absent = destination.parent / '.consumer-mirror-absent'
    sent = {line for line in rsync(source, absent, '--dry-run', '--out-format=%n') if not line.endswith('/')}
    mark = '*deleting '
    removed = {line[len(mark):].strip() for line in
               rsync(source, destination, '--dry-run', '--out-format=%i %n') if line.startswith(mark)}
    return sent, {path for path in removed if not path.endswith('/')}


def check(source, sent, removed):
    """Refuse a list that breaks a promise. Returns the files the list removes."""
    for wanted in rules(source / MUST_ARRIVE):
        path = source / wanted
        if wanted.endswith('/'):
            present = {wanted + name for name in files_below(path)}
        else:
            present = {wanted} if path.is_file() else set()
        if not present:
            raise MirrorError(f'{wanted} must reach every consumer but is not here. '
                              f'See {MUST_ARRIVE}. Nothing was copied.')
        held = sorted(present - sent)
        if held:
            raise MirrorError(f'{EXCLUDE} holds back {len(held)} file(s) of {wanted}, which must reach '
                              f'every consumer (first: {held[0]}). Nothing was copied.')
    withheld = sorted(path for path in removed if os.path.lexists(source / path))
    limit = removal_limit(source / EXCLUDE)
    if len(withheld) > limit:
        raise MirrorError(f'{EXCLUDE} would remove {len(withheld)} files that still exist here, more than its '
                          f'removal-limit of {limit} (first: {withheld[0]}). Nothing was copied.')
    return withheld


def mirror(source, destination, dry_run=False):
    """Check, then copy. Returns the report lines."""
    rules(source / EXCLUDE)
    before = {entry.name for entry in destination.iterdir()} if destination.is_dir() else set()
    sent, removed = plan(source, destination)
    withheld = check(source, sent, removed)
    report = [f'{"Would send" if dry_run else "Sent"} {len(sent)} files; '
              f'{len(withheld)} removed by the list, {len(removed) - len(withheld)} deleted at the source.']
    new = sorted({path.split('/', 1)[0] for path in sent} - before) if before else []
    if new:
        report.append(f'New at the top of the copy: {", ".join(new)}. If no consumer needs it, add it to {EXCLUDE}.')
    counts = {}
    for path in withheld:
        folder = '/'.join(path.split('/')[:-1][:2]) or path
        counts[folder] = counts.get(folder, 0) + 1
    report += [f'- {folder}: {count}' for folder, count in sorted(counts.items())]
    if not dry_run:
        destination.mkdir(parents=True, exist_ok=True)
        rsync(source, destination)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--dry-run', action='store_true', help='check and report; copy nothing')
    parser.add_argument('source', type=pathlib.Path)
    parser.add_argument('destination', type=pathlib.Path)
    args = parser.parse_args(argv)
    try:
        report = mirror(args.source.resolve(), args.destination.resolve(), args.dry_run)
    except MirrorError as error:
        print(f'::error::{error}')
        return 1
    print('\n'.join(report))
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as handle:
            handle.write('\n'.join(report) + '\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
