"""Synthetic integrity tests for the catalog evidence and typed release."""
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

import catalog_delta_extended_packet as extended
from licensor_catalog_delta_packet import PacketError


class ExtendedPacketTest(unittest.TestCase):
    def test_packet_integrity_and_section_count(self):
        body = json.dumps({
            "status": "scoped_evidence",
            "sections": {"one_category": [{"fixture_id": 1}]},
        }).encode()
        entry = {
            "file": "fixture.json",
            "sha256": sha256(body).hexdigest(),
            "bytes": len(body),
            "status": "scoped_evidence",
            "counts": {"one_category": 1},
        }

        def load(record):
            raw = json.dumps({"files": [record], "format_version": 1}).encode()
            with patch.multiple(extended, EXPECTED_FILES=1, MANIFEST_SHA256=sha256(raw).hexdigest()):
                return extended.load_extended_packet({"manifest.json": raw, "fixture.json": body}.__getitem__)

        self.assertEqual(len(load(entry)), 1)
        with self.assertRaisesRegex(PacketError, "checksum"):
            load({**entry, "sha256": "0" * 64})
        with self.assertRaisesRegex(PacketError, "section counts"):
            load({**entry, "counts": {"one_category": 2}})


if __name__ == "__main__":
    unittest.main()
