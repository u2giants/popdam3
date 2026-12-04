"""Packet integrity checks use synthetic manifests and payloads."""
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

import licensor_catalog_delta_packet as packet


class PacketTests(unittest.TestCase):
    def setUp(self):
        record = {
            "portal": "marvel_dcp", "family": "guide_property",
            "source_sha256": "a" * 64, "expected_count": 1,
            "capture_key": "fixture", "rows": [{}],
        }
        self.payload = json.dumps(record).encode()
        self.manifest = {
            "format_version": 1, "expected_count": 1, "files": [{
                "name": "fixture.json", "bytes": len(self.payload),
                "sha256": sha256(self.payload).hexdigest(),
                **{k: record[k] for k in ("portal", "family", "source_sha256", "expected_count")},
            }],
        }

    def load(self, manifest=None, payload=None, *, manifest_hash=None):
        raw = json.dumps(self.manifest if manifest is None else manifest).encode()
        files = {"manifest.json": raw, "fixture.json": self.payload if payload is None else payload}
        with patch.multiple(packet, EXPECTED_COUNT=1, EXPECTED_CAPTURES=1,
                            MANIFEST_SHA256=manifest_hash or sha256(raw).hexdigest()):
            return packet.load_packet("synthetic-token", lambda name, _token: files[name])

    def test_complete_packet(self):
        self.assertEqual(self.load(), [json.loads(self.payload)])

    def test_rejects_tampering(self):
        with self.assertRaisesRegex(packet.PacketError, "manifest checksum"):
            self.load(manifest_hash="f" * 64)
        with self.assertRaisesRegex(packet.PacketError, "payload checksum"):
            self.load(payload=self.payload.replace(b"marvel", b"disney"))

    def test_rejects_path_traversal(self):
        self.manifest["files"][0]["name"] = "../fixture.json"
        with self.assertRaisesRegex(packet.PacketError, "file list"):
            self.load()

    def test_rejects_contact_data_before_database_transport(self):
        with self.assertRaisesRegex(packet.PacketError, "contact field"):
            packet.assert_no_contact_values({"source": [{"Phone_Number": "fixture only"}]})
        with self.assertRaisesRegex(packet.PacketError, "email-like value"):
            packet.assert_no_contact_values({"guide": "fixture" + "@" + "example.invalid"})

    def test_rejects_protected_exclusion(self):
        record = json.loads(self.payload)
        record["portal"] = "nbcu_workfront"
        self.payload = json.dumps(record).encode()
        self.manifest["files"][0].update(
            portal=record["portal"], bytes=len(self.payload), sha256=sha256(self.payload).hexdigest()
        )
        with self.assertRaisesRegex(packet.PacketError, "ineligible"):
            self.load()


if __name__ == "__main__":
    unittest.main()
