#!/usr/bin/env python3
"""Run every Python script test; fail when one fails or reports no tests (issue #2056)."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PATTERNS = ("scripts/test-*.py", "scripts/colab/test_*.py")


def run(path: Path) -> tuple[bool, str, str]:
    name = path.relative_to(ROOT).as_posix()
    # Files in scripts/ start themselves; the notebook test is a plain unittest module.
    starts_itself = path.parent == ROOT / "scripts"
    command = [sys.executable, name] if starts_itself else [sys.executable, "-m", "unittest", name]
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=600)
    output = result.stdout + result.stderr
    count = sum(int(number) for number in re.findall(r"^Ran (\d+) tests?", output, re.MULTILINE))
    # The Postgres test is one scenario that prints its own result line.
    if count == 0 and '"result": "PASS"' in output:
        count = 1
    skipped = sum(int(number) for number in re.findall(r"skipped=(\d+)", output))
    summary = f"{name}: {count} tests, {skipped} skipped, exit {result.returncode}"
    return result.returncode == 0 and count > 0, summary, output


def main() -> int:
    files = sorted(path for pattern in PATTERNS for path in ROOT.glob(pattern))
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(run, files))
    for ok, _, output in results:
        if not ok:
            print(output)
    print("Tests per file:")
    for ok, summary, _ in results:
        print(f"  {'ok  ' if ok else 'FAIL'} {summary}")
    return 0 if results and all(ok for ok, _, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
