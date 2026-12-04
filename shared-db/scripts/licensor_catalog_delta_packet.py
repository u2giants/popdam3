"""Fetch the immutable December catalog packet without executing private code."""
from __future__ import annotations

from hashlib import sha256
import json
import re
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener

CATALOG_DELTA_VERSION = "20261225163001"
PACKAGE_COMMIT = "96c0a3ea40f5d47100999719615e1f557e58fbad"
PACKAGE_DIR = "outputs/catalog-delta-2026-12-04-ingestion"
MANIFEST_SHA256 = "bdea559a230e588f98675ef520bff692a0f7b94b37cdd73e19cba31df85def33"
EXPECTED_CAPTURES = 12
EXPECTED_COUNT = 12339
MAX_FILE_BYTES = 4 * 1024 * 1024
FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}\.json")
HASH = re.compile(r"[0-9a-f]{64}")


class PacketError(RuntimeError):
    """A refusal whose message contains no protected input."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise PacketError("Private catalog file fetch redirected")


def read_private_file(name: str, token: str) -> bytes:
    if not token:
        raise PacketError("Private catalog source credential is unavailable")
    if not FILE_NAME.fullmatch(name):
        raise PacketError("Private catalog file name is invalid")
    path = quote(f"{PACKAGE_DIR}/{name}", safe="/")
    request = Request(
        f"https://api.github.com/repos/u2giants/licensor-source-data/contents/{path}?ref={PACKAGE_COMMIT}",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github.raw+json"},
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=15) as response:
            raw = response.read(MAX_FILE_BYTES + 1)
    except (URLError, TimeoutError):
        raise PacketError("Private catalog file fetch failed") from None
    if len(raw) > MAX_FILE_BYTES:
        raise PacketError("Private catalog file exceeded its size bound")
    return raw


def load_packet(token: str, read=read_private_file) -> list[dict]:
    try:
        manifest_raw = read("manifest.json", token)
        if sha256(manifest_raw).hexdigest() != MANIFEST_SHA256:
            raise PacketError("Private catalog manifest checksum changed")
        manifest = json.loads(manifest_raw)
        files = manifest["files"]
        if (manifest["format_version"], manifest["expected_count"], len(files)) != (
            1, EXPECTED_COUNT, EXPECTED_CAPTURES
        ):
            raise PacketError("Private catalog manifest totals changed")
        names, captures = set(), set()
        payloads = []
        for entry in files:
            name = entry["name"]
            if not FILE_NAME.fullmatch(name) or name in names or name == "manifest.json":
                raise PacketError("Private catalog file list is invalid")
            names.add(name)
            if not HASH.fullmatch(entry["sha256"]) or not 0 < entry["bytes"] <= MAX_FILE_BYTES:
                raise PacketError("Private catalog file manifest has an invalid bound")
            raw = read(name, token)
            if len(raw) != entry["bytes"] or sha256(raw).hexdigest() != entry["sha256"]:
                raise PacketError("Private catalog payload checksum or byte count changed")
            payload = json.loads(raw)
            capture = (payload["portal"], payload["family"], payload["capture_key"])
            if capture in captures or payload["portal"] == "nbcu_workfront":
                raise PacketError("Private catalog packet repeats or includes an ineligible capture")
            captures.add(capture)
            if not (
                payload["portal"] == entry["portal"]
                and payload["family"] == entry["family"]
                and payload["source_sha256"] == entry["source_sha256"]
                and payload["expected_count"] == entry["expected_count"] == len(payload["rows"])
            ):
                raise PacketError("Private catalog payload disagrees with its manifest")
            payloads.append(payload)
        if sum(p["expected_count"] for p in payloads) != EXPECTED_COUNT:
            raise PacketError("Private catalog payload totals disagree with manifest")
        return payloads
    except (KeyError, TypeError, ValueError, UnicodeError):
        raise PacketError("Private catalog packet has an invalid shape") from None


def apply_observations(cursor, payloads: list[dict]) -> None:
    """Use server-side bound values and verify each capture before commit."""
    from psycopg.types.json import Jsonb

    for payload in payloads:
        cursor.execute("SELECT api.import_licensor_catalog_delta(%s)", (Jsonb(payload),))
        result = cursor.fetchone()
        count = payload["expected_count"]
        if not result or result[0] != {"status": "imported", "observation_count": count}:
            raise PacketError("Private catalog import receipt disagreed with the manifest")
        cursor.execute(
            """
            SELECT c.observation_count, count(o.subject_key)
            FROM plm.licensor_catalog_delta_capture c
            LEFT JOIN plm.licensor_catalog_delta_observation o USING (portal, family, capture_key)
            WHERE (c.portal, c.family, c.capture_key) = (%s, %s, %s)
            GROUP BY c.observation_count
            """,
            (payload["portal"], payload["family"], payload["capture_key"]),
        )
        if cursor.fetchone() != (count, count):
            raise PacketError("Private catalog read-back count disagreed with the manifest")
