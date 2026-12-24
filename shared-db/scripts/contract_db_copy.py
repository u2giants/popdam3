#!/usr/bin/env python3
"""Start the contract-test database from a saved copy instead of replaying every migration (#8092).

Copies are made only by the push run on main, which always does the full rebuild. Pull-request
and merge-queue runs may use one. There are two, and the difference matters:

  A  taken after pass 1. The run replays only the newer migrations, then the baseline and
     pass 2 as usual, so the order of work is exactly that of a full rebuild.
  B  taken after pass 2. Only for an IDENTICAL migration list. With newer migrations it ends
     in a different database that still passes every contract test (measured in #8092).

A pull-request run can write anything into its own caches and artifacts, and this check's records are
production evidence. So a copy is an artifact whose run GitHub itself records as this workflow's
push run on main, and its bytes must match the digest GitHub recorded. Its contents prove nothing.

A copy is used only when every file that shaped it is byte-identical here and its migrations are
an exact leading part of this checkout's list. Any doubt means the full rebuild.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

# Every file that shapes the database before a copy is taken. production_migration_guard.py is
# left out on purpose: it reaches the database only through the unit6 retirement check, which
# the workflow performs on every run, copy or no copy.
CONTEXT = (
    ".github/workflows/database-contract-tests.yml",
    "supabase/config.toml",
    "supabase/ci-bootstrap/010_pre_adoption_baseline.sql",
    "scripts/contract_db_copy.py",
    "scripts/start-ephemeral-contract-db.sh",
    "scripts/check_pass2_routine_supersession.py",
    "scripts/atomic_migration_apply.py",
    "scripts/nontransactional_index_maintenance.py",
    "scripts/health_initial_index_maintenance.py",
    "scripts/preview_ledger_orphan_reconcile.py",
    "scripts/test_atomic_migration_apply_postgres.py",
    "scripts/test_hts_evaluation_access_postgres.py",
    "scripts/test_health_initial_index_maintenance_postgres.py",
    "scripts/test_preview_ledger_orphan_reconcile_postgres.py",
)
ARCHIVE = "data.tar.zst"
DATA_DIR = "/var/lib/postgresql/data"
MAX_LOOKUPS = 10  # One request each: this list, then without its last migration, and so on.
WORKFLOW = CONTEXT[0]
# A copy keeps the clock it was made with: rows stamped now(), and Supabase's daily
# realtime.messages partitions, which reach three days ahead. Main remakes it many times a day.
MAX_AGE_SECONDS = 12 * 60 * 60
APPLIED, FAILED, FAILED_PASS2, SKIPPED = (
    "applied-migrations.txt", "failed-migrations.txt", "failed-migrations-pass2.txt",
    "skipped-retired-unit6.txt")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def tree(root: Path) -> tuple[list, list]:
    """The files that shape a copy, and the migration list, as [name, digest] pairs."""
    context = [[p, sha((root / p).read_bytes()) if (root / p).is_file() else "absent"] for p in CONTEXT]
    files = sorted((root / "supabase/migrations").glob("*.sql"), key=lambda p: p.name)
    return context, [[p.name, sha(p.read_bytes())] for p in files]


def key(context: list, migrations: list) -> str:
    return sha(json.dumps([context, migrations]).encode())[:40]


def candidates(root: Path) -> list[str]:
    """This exact list first, then without its last migration, and so on."""
    context, migrations = tree(root)
    return [key(context, migrations[:len(migrations) - n]) for n in range(min(MAX_LOOKUPS, len(migrations)))]


def lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8").split()


def refuse(manifest, kind: str, root: Path, copy: Path) -> str | None:
    """Why this copy must not be used here, or None when it may be."""
    try:
        context, migrations = tree(root)
        if manifest["kind"] != kind:
            return "it is the other kind of copy"
        if not -300 <= time.time() - manifest["made"] <= MAX_AGE_SECONDS:
            return "it is more than 12 hours old"
        if manifest["context"] != context:
            return "a file that shaped it differs here"
        copied = manifest["migrations"]
        if not copied or copied != migrations[:len(copied)]:
            return "its migrations are not an exact leading part of these"
        if kind == "B" and len(copied) != len(migrations):
            return "there are newer migrations, and an after-pass-2 copy cannot take them"
        for name, digest in manifest["files"].items():
            if sha((copy / name).read_bytes()) != digest:
                return f"{name} is damaged or altered"
        records = lines(copy / APPLIED) + lines(copy / SKIPPED)
        records += lines(copy / (FAILED if kind == "A" else FAILED_PASS2))
        if sorted(records) != [name for name, _ in copied]:
            return "its records do not account for every migration exactly once"
    except (AttributeError, KeyError, TypeError, OSError, ValueError) as exc:
        return f"it is unreadable ({type(exc).__name__})"
    return None


def github(path: str) -> bytes:
    return subprocess.run(["gh", "api", path], check=True, stdout=subprocess.PIPE, timeout=120).stdout


def made_by_main(artifact: dict, repository: str, api=github) -> bool:
    """GitHub's own record of the run, never anything the copy says about itself."""
    source = artifact.get("workflow_run") or {}
    if artifact.get("expired") is not False or source.get("head_branch") != "main":
        return False
    made = json.loads(api(f"repos/{repository}/actions/runs/{int(source['id'])}"))
    return (made.get("id") == source["id"] and made.get("event") == "push" and made.get("path") == WORKFLOW
            and made.get("head_branch") == "main"
            and (made.get("repository") or {}).get("full_name") == repository
            and (made.get("head_repository") or {}).get("full_name") == repository)


def fetch(kind: str, root: Path, temp: Path, repository: str, api=github) -> bool:
    """Download the newest fitting copy that main made. False when there is none."""
    for wanted in candidates(root)[:1 if kind == "B" else None]:
        name = f"contract-db-{kind}-{wanted}"
        found = json.loads(api(f"repos/{repository}/actions/artifacts?name={name}&per_page=20"))["artifacts"]
        for artifact in sorted(found, key=lambda a: a["created_at"], reverse=True):
            if artifact.get("name") != name or not made_by_main(artifact, repository, api):
                continue
            data = api(f"repos/{repository}/actions/artifacts/{int(artifact['id'])}/zip")
            if artifact.get("digest") != "sha256:" + sha(data):
                print(f"Copy {kind}: downloaded bytes do not match GitHub's digest.")
                continue
            copy = temp / f"db-copy-{kind}"
            copy.mkdir()
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                for member in ("manifest.json", ARCHIVE, APPLIED, FAILED, FAILED_PASS2, SKIPPED):
                    if member in archive.namelist():
                        (copy / member).write_bytes(archive.read(member))
            print(f"Copy {kind}: from main's run {artifact['workflow_run']['id']}.")
            return True
    return False


def choose(root: Path, temp: Path, repository: str = "", api=github) -> str:
    for kind in "BA":
        if repository:
            try:
                fetch(kind, root, temp, repository, api)
            except (subprocess.SubprocessError, OSError, KeyError, TypeError, ValueError, zipfile.BadZipFile) as exc:
                print(f"Copy {kind}: lookup failed ({type(exc).__name__}).")
        copy = temp / f"db-copy-{kind}"
        if not (copy / "manifest.json").is_file():
            print(f"Copy {kind}: none available.")
            continue
        try:
            manifest = json.loads((copy / "manifest.json").read_text(encoding="utf-8"))
        except ValueError:
            manifest = None
        why = refuse(manifest, kind, root, copy)
        print(f"Copy {kind}: {'not used, ' + why if why else 'accepted'}.")
        if why is None:
            return kind
    return "none"


def run(*args: str, **kwargs) -> str:
    return subprocess.run(args, check=True, text=True, stdout=subprocess.PIPE, **kwargs).stdout.strip()


def sql(statement: str) -> str:
    # The local throwaway stack's fixed superuser, documented by the Supabase CLI. Not a secret.
    env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": "54322", "PGUSER": "supabase_admin",
           "PGPASSWORD": "postgres", "PGDATABASE": "postgres"}
    return run("psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", statement, env=env)


def pause_timers() -> None:
    """Hold pg_cron, so a job that happens to fire is not frozen into a copy every run then uses."""
    sql("alter system set cron.launch_active_jobs = off")
    sql("select pg_reload_conf()")
    for _ in range(40):
        if sql("show cron.launch_active_jobs") == "off":
            return
        time.sleep(0.25)
    raise SystemExit("REFUSED: pg_cron did not pause")


class Database:
    """The one local throwaway database container and its data volume."""

    def __init__(self) -> None:
        if os.environ.get("GITHUB_ACTIONS") != "true":
            raise SystemExit("REFUSED: only on a disposable CI runner")
        names = [n for n in run("docker", "ps", "-a", "--format", "{{.Names}}").splitlines()
                 if n.startswith("supabase_db_")]
        if len(names) != 1:
            raise SystemExit(f"REFUSED: expected one local database container, found {len(names)}")
        self.name = names[0]
        info = json.loads(run("docker", "inspect", self.name))[0]
        self.image = info["Config"]["Image"]
        mounts = [m for m in info["Mounts"] if m["Type"] == "volume"]
        if [m["Destination"] for m in mounts] != [DATA_DIR]:
            raise SystemExit("REFUSED: the database keeps data outside the one expected volume")
        self.volume, self.source = mounts[0]["Name"], mounts[0]["Source"]
        if self.source != f"/var/lib/docker/volumes/{self.volume}/_data":
            raise SystemExit(f"REFUSED: unexpected volume path {self.source}")

    def closed_cleanly(self) -> bool:
        out = run("docker", "run", "--rm", "--network", "none", "-v", f"{self.volume}:/d:ro",
                  "--entrypoint", "pg_controldata", self.image, "/d")
        return any(line.split(":", 1)[1].strip() == "shut down"
                   for line in out.splitlines() if line.startswith("Database cluster state"))

    def stop(self) -> None:
        # `docker stop` is ignored by the image's first process, so it times out and kills the
        # server, which leaves a crashed copy. Ask PostgreSQL itself and prove it closed.
        run("docker", "update", "--restart=no", self.name)
        subprocess.run(["docker", "exec", "-u", "postgres", self.name, "pg_ctl", "stop", "-D", DATA_DIR,
                        "-m", "fast", "-w", "-t", "60"], check=False)
        try:
            run("docker", "wait", self.name, timeout=20)
        except subprocess.TimeoutExpired:
            subprocess.run(["docker", "kill", self.name], check=False)
        if not self.closed_cleanly():
            raise SystemExit("REFUSED: the database did not close cleanly")

    def start(self) -> None:
        run("docker", "start", self.name)
        for _ in range(240):
            try:
                sql("select 1")
                return
            except subprocess.CalledProcessError:
                time.sleep(0.25)
        raise SystemExit("REFUSED: the database did not come back")


def pipe(command: str, **variables: str) -> None:
    subprocess.run(["bash", "-euo", "pipefail", "-c", command], check=True, env={**os.environ, **variables})


def save(kind: str, root: Path, temp: Path) -> None:
    copy = temp / f"db-copy-{kind}"
    copy.mkdir()
    names = [APPLIED, SKIPPED, FAILED] + ([FAILED_PASS2] if kind == "B" else [])
    for name in names:
        shutil.copyfile(temp / name, copy / name)
    if kind == "B":  # Pass 2 may record the retired original a second time.
        (copy / SKIPPED).write_text("".join(f"{n}\n" for n in sorted(set(lines(copy / SKIPPED)))), encoding="utf-8")
    # The copy must carry the normal settings. No reload, so nothing fires before the stop.
    sql("alter system reset cron.launch_active_jobs")
    database = Database()
    try:
        database.stop()
        pipe('sudo tar -C "$SRC" -cf - . | zstd -q -T0 -3 -o "$OUT"', SRC=database.source, OUT=str(copy / ARCHIVE))
    finally:
        database.start()
    if kind == "A":
        pause_timers()
    context, migrations = tree(root)
    manifest = {"kind": kind, "made": int(time.time()), "context": context, "migrations": migrations,
                "files": {n: sha((copy / n).read_bytes()) for n in [ARCHIVE, *names]}}
    (copy / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    why = refuse(manifest, kind, root, copy)
    if why:
        raise SystemExit(f"REFUSED: the new copy {kind} would not be usable: {why}")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"name=contract-db-{kind}-{key(context, migrations)}\n")
    print(f"Copy {kind}: {len(migrations)} migrations, {(copy / ARCHIVE).stat().st_size} bytes.")


def restore(kind: str, temp: Path) -> None:
    """Replace the empty database with the copy `choose` accepted, and hand its records to the replay."""
    copy = temp / f"db-copy-{kind}"
    database = Database()
    database.stop()
    # Only the disposable runner's own throwaway volume; its path was checked above.
    pipe('sudo find "$SRC" -mindepth 1 -delete; zstd -q -dc "$IN" | sudo tar -C "$SRC" -xf -',
         SRC=database.source, IN=str(copy / ARCHIVE))
    if not database.closed_cleanly():
        raise SystemExit("REFUSED: the restored database is not a cleanly closed one")
    database.start()
    manifest = json.loads((copy / "manifest.json").read_text(encoding="utf-8"))
    records = temp / "db-copy-records"
    records.mkdir()
    (records / "copied.txt").write_text("".join(f"{n}\n" for n, _ in manifest["migrations"]), encoding="utf-8")
    shutil.copyfile(copy / APPLIED, records / APPLIED)
    shutil.copyfile(copy / FAILED, records / FAILED)
    if kind == "B":
        shutil.copyfile(copy / FAILED_PASS2, temp / FAILED_PASS2)
    print(f"Started from copy {kind}, holding {len(manifest['migrations'])} migrations.")


def main(argv: list[str]) -> None:
    root, temp = Path("."), Path(os.environ["RUNNER_TEMP"])
    command, kind = argv[0], (argv[1] if len(argv) > 1 else "")
    if command == "choose":
        allowed = os.environ.get("USE_SAVED_COPY") == "true"
        kind = choose(root, temp, os.environ["GITHUB_REPOSITORY"]) if allowed else "none"
        print("Starting from " + (f"copy {kind}." if kind != "none" else "an empty database: full rebuild."))
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            out.write(f"kind={kind}\n")
    elif command == "pause-timers":
        pause_timers()
    elif command in ("save", "restore") and kind in ("A", "B"):
        save(kind, root, temp) if command == "save" else restore(kind, temp)
    else:
        raise SystemExit("usage: contract_db_copy.py choose|pause-timers|save A|save B|restore A|restore B")


if __name__ == "__main__":
    main(sys.argv[1:])
