"""Fetch the immutable December catalog packet without executing private code."""
from __future__ import annotations

from hashlib import sha256
import json
import re
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener

CATALOG_DELTA_VERSION = "20261225163101"
PACKAGE_COMMIT = "a49ee5afc70cad67c7fe8b406f1435a87883ae3d"
PACKAGE_DIR = "outputs/catalog-delta-2026-12-04-ingestion-release"
MANIFEST_SHA256 = "6b404235973d993c036cd4f42fa7d111bd99d311bdb01535fc99d58744e14cae"
EXPECTED_CAPTURES = 12
EXPECTED_COUNT = 12338
MAX_FILE_BYTES = 4 * 1024 * 1024
FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}\.json")
HASH = re.compile(r"[0-9a-f]{64}")
CONTACT_KEYS = frozenset({
    "address", "contact", "contactname", "email", "emailaddress", "phone",
    "phonenumber", "postaladdress", "streetaddress", "submittedby", "telephone", "username",
})
EMAIL_VALUE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)


class PacketError(RuntimeError):
    """A refusal whose message contains no protected input."""


def assert_no_contact_values(value) -> None:
    """Enforce the catalog contact-data rule before any private row is sent to SQL."""
    pending = [value]
    while pending:
        node = pending.pop()
        if isinstance(node, dict):
            for name, child in node.items():
                if child and re.sub(r"[^a-z]", "", name.lower()) in CONTACT_KEYS:
                    raise PacketError("Private catalog packet contains a populated contact field")
                pending.append(child)
        elif isinstance(node, list):
            pending.extend(node)
        elif isinstance(node, str) and EMAIL_VALUE.search(node):
            raise PacketError("Private catalog packet contains an email-like value")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise PacketError("Private catalog file fetch redirected")


def read_private_file(name: str, token: str, *, directory: str = PACKAGE_DIR,
                      revision: str = PACKAGE_COMMIT, size_limit: int = MAX_FILE_BYTES) -> bytes:
    if not token:
        raise PacketError("Private catalog source credential is unavailable")
    if not FILE_NAME.fullmatch(name):
        raise PacketError("Private catalog file name is invalid")
    if (not re.fullmatch(r"outputs/[A-Za-z0-9_-]+", directory)
            or not re.fullmatch(r"[0-9a-f]{40}", revision)
            or not 0 < size_limit <= 8 * 1024 * 1024):
        raise PacketError("Private catalog source pin or file size is invalid")
    path = quote(f"{directory}/{name}", safe="/")
    request = Request(
        f"https://api.github.com/repos/u2giants/licensor-source-data/contents/{path}?ref={revision}",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github.raw+json"},
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=15) as response:
            raw = response.read(size_limit + 1)
    except (URLError, TimeoutError):
        raise PacketError("Private catalog file fetch failed") from None
    if len(raw) > size_limit:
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
        assert_no_contact_values(payloads)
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
