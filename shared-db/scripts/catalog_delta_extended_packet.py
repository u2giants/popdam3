"""Validate the extended release packet and publish through typed contracts."""
from __future__ import annotations

from hashlib import sha256
import json

from licensor_catalog_delta_packet import (
    FILE_NAME, HASH, PacketError, assert_no_contact_values, read_private_file,
)

PACKAGE_COMMIT = "a49ee5afc70cad67c7fe8b406f1435a87883ae3d"
PACKAGE_DIR = "outputs/catalog-delta-2026-12-04-extended-release"
MANIFEST_SHA256 = "0ada280e5c6239c36c3198114d36af0cd13550e78561eaf780997fbc588198a1"
SOURCE_REPO = "u2giants/licensor-source-data"
SOURCE_ACTOR = "shared-db automatic catalog promotion"
EXPECTED_FILES = 14
EXPECTED_EVIDENCE_COUNT = 34265
EXPECTED_TYPED_COUNT = 16375
MAX_PACKAGE_BYTES = 24 * 1024 * 1024
WARNER_FIELDS = {
    "property_style_guides": (
        "plm.wb_starlabs2_property_style_guide",
        "property_uuid text, property_title text, style_guide_name text, doc_count integer, source_row_sha256 text",
    ),
    "property_characters": (
        "plm.wb_starlabs2_property_character",
        "property_uuid text, property_title text, character_uuid text, character_title text, doc_count integer, source_row_sha256 text",
    ),
    "submission_properties": (
        "plm.wb_starlabs2_submission_property",
        "contract_number text, property_label text, source_row_sha256 text",
    ),
}
CAF_FIELDS = {
    "choices": (
        "plm.caf_submission_choice",
        "field_kind text, choice_value text, choice_label text, source_row_sha256 text",
    ),
    "tags": (
        "plm.caf_tag",
        "tag_kind text, tag_id text, tag_title text, raw jsonb, source_row_sha256 text",
    ),
}


def load_extended_packet(read) -> dict:
    try:
        raw = read("manifest.json")
        if sha256(raw).hexdigest() != MANIFEST_SHA256:
            raise PacketError("Extended catalog manifest checksum changed")
        manifest = json.loads(raw)
        if manifest["format_version"] != 1 or len(manifest["files"]) != EXPECTED_FILES:
            raise PacketError("Extended catalog manifest shape disagrees with the release")
        payloads = {}
        total_bytes = 0
        for entry in manifest["files"]:
            name = entry["file"]
            if not FILE_NAME.fullmatch(name) or name == "manifest.json" or name in payloads:
                raise PacketError("Extended catalog file inventory is invalid")
            payload = read(name)
            total_bytes += len(payload)
            if (total_bytes > MAX_PACKAGE_BYTES or len(payload) != entry["bytes"]
                    or not HASH.fullmatch(entry["sha256"])
                    or sha256(payload).hexdigest() != entry["sha256"]):
                raise PacketError("Extended catalog packet checksum or byte count changed")
            body = json.loads(payload)
            sections = body["sections"]
            if (entry["status"] != body["status"] or set(sections) != set(entry["counts"])
                    or any(not isinstance(rows, list) or len(rows) != entry["counts"][section]
                           for section, rows in sections.items())):
                raise PacketError("Extended catalog packet section counts disagree with the manifest")
            payloads[name] = (body, entry["sha256"])
        return payloads
    except (KeyError, TypeError, ValueError, UnicodeError):
        raise PacketError("Extended catalog packet has an invalid shape") from None


def insert_typed_rows(cursor, capture_id, fields, sections) -> None:
    from psycopg.types.json import Jsonb

    if set(sections) != set(fields):
        raise PacketError("Typed catalog capture contains unexpected sections")
    for section, (table, definition) in fields.items():
        names = ", ".join(field.split()[0] for field in definition.split(", "))
        # Identifiers and column definitions come from the fixed sections above.
        cursor.execute(
            f"INSERT INTO {table} (capture_id, {names}) "
            f"SELECT %s, {names} FROM jsonb_to_recordset(%s) AS items({definition})",
            (capture_id, Jsonb(sections[section])),
        )
        if cursor.rowcount != len(sections[section]):
            raise PacketError("Typed catalog write count disagrees with the manifest")
        cursor.execute(f"SELECT count(*) FROM {table} WHERE capture_id = %s", (capture_id,))
        if cursor.fetchone() != (len(sections[section]),):
            raise PacketError("Typed catalog read-back count disagrees with the manifest")


def publish_warner(cursor, packet, file_sha) -> None:
    sections = packet["sections"]
    counts = tuple(len(sections[section]) for section in WARNER_FIELDS)
    cursor.execute(
        """
        INSERT INTO plm.wb_starlabs2_delta_capture (
          capture_key, source_repository, source_commit_sha, source_manifest_sha256,
          source_captured_at, expected_prop_sg_count, expected_prop_char_count,
          expected_sub_prop_count, created_by
        ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
        """,
        (f"wb-sl2-20261204:{file_sha[:16]}", SOURCE_REPO, packet["source_revision"], file_sha,
         packet["captured_at"], *counts, SOURCE_ACTOR),
    )
    capture_id = cursor.fetchone()[0]
    insert_typed_rows(cursor, capture_id, WARNER_FIELDS, sections)
    cursor.execute(
        """
        UPDATE plm.wb_starlabs2_delta_capture
        SET status = 'complete', observed_prop_sg_count = %s,
            observed_prop_char_count = %s, observed_sub_prop_count = %s,
            load_completed_at = clock_timestamp()
        WHERE id = %s AND status = 'loading'
        RETURNING observed_prop_sg_count, observed_prop_char_count, observed_sub_prop_count
        """,
        (*counts, capture_id),
    )
    if cursor.fetchone() != counts:
        raise PacketError("Warner typed catalog publication did not reconcile")


def publish_nbcu(cursor, packet, file_sha) -> None:
    sections = packet["sections"]
    counts = tuple(len(sections[section]) for section in CAF_FIELDS)
    cursor.execute(
        "SELECT plm.begin_caf_taxonomy_capture(%s,%s,%s,%s,%s,%s,%s,%s)",
        (f"nbcu-caf-20261204:{file_sha[:16]}", SOURCE_REPO, packet["source_revision"], file_sha,
         packet["captured_at"], *counts, SOURCE_ACTOR),
    )
    capture_id = cursor.fetchone()[0]
    insert_typed_rows(cursor, capture_id, CAF_FIELDS, sections)
    cursor.execute("SELECT plm.finalize_caf_taxonomy_capture(%s)", (capture_id,))
    receipt = cursor.fetchone()[0]
    if (receipt["status"], receipt["choices"], receipt["tags"]) != ("complete", *counts):
        raise PacketError("NBCU typed catalog publication did not reconcile")


def publish_extended_evidence(cursor, payloads) -> int:
    """Preserve exact observations without treating a partial slice as a full catalog."""
    from psycopg.types.json import Jsonb

    total = 0
    for file_name, (body, checksum) in payloads.items():
        if file_name in (
            "warner_typed_snapshot.json",
            "nbcu_typed_taxonomy.json",
            "sesame_changed_category_inventory.json",
        ):
            continue
        sections = body["sections"]
        cursor.execute(
            """
            INSERT INTO plm.licensor_catalog_delta_record_batch
              (source_checksum, source_revision, source_family, disposition, source_artifacts)
            VALUES (%s,%s,%s,%s,%s)
            """,
            (checksum, body["source_revision"], body["family"], body["status"], Jsonb(body["artifacts"])),
        )
        for section, rows in sections.items():
            cursor.execute(
                """
                INSERT INTO plm.licensor_catalog_delta_record
                  (source_checksum, section, source_position, observation)
                SELECT %s, %s, ordinality, item
                FROM jsonb_array_elements(%s) WITH ORDINALITY AS input(item, ordinality)
                WHERE jsonb_typeof(item) = 'object'
                """,
                (checksum, section, Jsonb(rows)),
            )
            cursor.execute(
                """
                SELECT count(*) FROM plm.licensor_catalog_delta_record
                WHERE source_checksum = %s AND section = %s
                """,
                (checksum, section),
            )
            if cursor.fetchone() != (len(rows),):
                raise PacketError("Extended catalog evidence read-back disagrees with its packet")
            total += len(rows)
    return total


NAMESPACE_PACKAGE_COMMIT = "8732b77900e6bab1ab1fb55b976444989a61dc62"
NAMESPACE_PACKAGE_DIR = "outputs/catalog-delta-2026-12-04-nbcu-untyped-tags"
NAMESPACE_MANIFEST_SHA256 = "7878f0c465969b7763486c25b885903fc5a69eb55394e22c476062dc291f62ac"
NAMESPACE_EXPECTED_COUNT = 6600


def load_namespace_packet(read) -> dict:
    """Qualify the narrower typed set and the rest of the portal tag inventory."""
    try:
        raw = read("manifest.json")
        if sha256(raw).hexdigest() != NAMESPACE_MANIFEST_SHA256:
            raise PacketError("NBCU namespace evidence manifest checksum changed")
        manifest = json.loads(raw)
        if (manifest["format_version"], manifest["source_entries"], manifest["existing_typed_entries"],
                manifest["expected_count"], len(manifest["files"])) != (1, 8972, 2372, NAMESPACE_EXPECTED_COUNT, 1):
            raise PacketError("NBCU namespace evidence manifest coverage changed")
        entry = manifest["files"][0]
        name = entry["name"]
        if not FILE_NAME.fullmatch(name) or name == "manifest.json":
            raise PacketError("NBCU namespace evidence has an invalid file name")
        body = read(name)
        if len(body) != entry["bytes"] or sha256(body).hexdigest() != entry["sha256"]:
            raise PacketError("NBCU namespace evidence packet checksum changed")
        data = json.loads(body)
        rows = data["rows"]
        if ((len(rows), entry["count"], data["expected_count"]) != (NAMESPACE_EXPECTED_COUNT,) * 3
                or data["source_sha256"] != manifest["source_sha256"]
                or data["status"] != manifest["status"]
                or any(set(row) != {"namespace", "source_label", "tag_id"} for row in rows)
                or len({row["tag_id"] for row in rows}) != NAMESPACE_EXPECTED_COUNT):
            raise PacketError("NBCU namespace evidence does not reconcile")
        return {name: (
            {
                "source_revision": NAMESPACE_PACKAGE_COMMIT,
                "family": data["family"],
                "status": data["status"],
                "artifacts": [{"path": manifest["source_path"], "sha256": manifest["source_sha256"]}],
                "sections": {"tag_namespace_observations": rows},
            },
            entry["sha256"],
        )}
    except (KeyError, TypeError, ValueError, UnicodeError):
        raise PacketError("NBCU namespace evidence has invalid shape") from None


SESAME_PACKAGE_COMMIT = "a9ea986a3cc41987867e2f45cdb8d319b994e26e"
SESAME_PACKAGE_DIR = "outputs/catalog-delta-2026-12-04-sesame-live-recheck"
SESAME_MANIFEST_SHA256 = "876e5ac1376707aea75aa9fa0208f495949ab09384bb3d715c2bd56399d03c2b"
SESAME_EXPECTED_COUNTS = {
    "sesame-category-asset-reconciliation.json": {"19": 219, "17842": 4340, "23463": 443},
    "sesame-category-licensing-attributes.json": {"19": 219, "17842": 4340},
}


def load_sesame_recheck_packet(read) -> dict:
    """Keep complete category observations scoped to their categories."""
    try:
        raw = read("manifest.json")
        if sha256(raw).hexdigest() != SESAME_MANIFEST_SHA256:
            raise PacketError("Sesame live recheck manifest checksum changed")
        manifest = json.loads(raw)
        if (manifest["format_version"] != 1
                or len(manifest["files"]) != len(SESAME_EXPECTED_COUNTS)
                or set(entry["name"] for entry in manifest["files"]) != set(SESAME_EXPECTED_COUNTS)
                or manifest["existing_catalog_replacement"] is not False):
            raise PacketError("Sesame live recheck scope changed")
        packets = {}
        category_keys = {}
        for entry in manifest["files"]:
            name = entry["name"]
            raw_payload = read(name)
            if len(raw_payload) != entry["bytes"] or sha256(raw_payload).hexdigest() != entry["sha256"]:
                raise PacketError("Sesame live recheck payload integrity changed")
            source = json.loads(raw_payload)
            expected = SESAME_EXPECTED_COUNTS[name]
            if set(source["categories"]) != set(expected):
                raise PacketError("Sesame live recheck categories changed")
            sections = {}
            for category, data in source["categories"].items():
                rows = data["assets"]
                row_keys = {row["assetId"] for row in rows}
                if len(row_keys) != expected[category] or len(row_keys) != len(rows):
                    raise PacketError("Sesame live recheck category rows failed reconciliation")
                if category in category_keys and category_keys[category] != row_keys:
                    raise PacketError("Sesame independent category observations disagree")
                category_keys[category] = row_keys
                sections[f"category_{category}"] = rows
            packets[name] = ({
                "source_revision": SESAME_PACKAGE_COMMIT,
                "family": "sesame_category_live_recheck",
                "status": "complete_within_listed_categories_only",
                "artifacts": [{"path": f"{SESAME_PACKAGE_DIR}/{name}", "sha256": entry["sha256"]}],
                "sections": sections,
            }, entry["sha256"])
        return packets
    except (KeyError, TypeError, ValueError, UnicodeError):
        raise PacketError("Sesame live recheck packet has invalid shape") from None



def read_extended_release(token: str) -> dict:
    """Fetch only the three exact release manifests and their pinned JSON bytes."""
    packets = {}
    for loader, directory, revision in (
        (load_extended_packet, PACKAGE_DIR, PACKAGE_COMMIT),
        (load_namespace_packet, NAMESPACE_PACKAGE_DIR, NAMESPACE_PACKAGE_COMMIT),
        (load_sesame_recheck_packet, SESAME_PACKAGE_DIR, SESAME_PACKAGE_COMMIT),
    ):
        def read(name):
            return read_private_file(name, token, directory=directory, revision=revision,
                                     size_limit=8 * 1024 * 1024)

        current = loader(read)
        if packets.keys() & current.keys():
            raise PacketError("Extended catalog package has repeated payload names")
        packets.update(current)
    assert_no_contact_values([source for source, _ in packets.values()])
    return packets


def apply_extended_release(cursor, packets: dict) -> None:
    warner, warner_sha = packets["warner_typed_snapshot.json"]
    nbcu, nbcu_sha = packets["nbcu_typed_taxonomy.json"]
    if sum(len(rows) for source in (warner, nbcu) for rows in source["sections"].values()) != EXPECTED_TYPED_COUNT:
        raise PacketError("Extended catalog typed counts do not match the release")
    publish_warner(cursor, warner, warner_sha)
    publish_nbcu(cursor, nbcu, nbcu_sha)
    if publish_extended_evidence(cursor, packets) != EXPECTED_EVIDENCE_COUNT:
        raise PacketError("Extended catalog evidence total does not match the release")
