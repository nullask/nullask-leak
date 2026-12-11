import json
import unittest
from pathlib import Path

from nullask_leak import report, scan, verdict

VECTORS = json.loads((Path(__file__).parents[2] / "vectors.json").read_text("utf-8"))


class Leak(unittest.TestCase):
    def test_the_result_is_the_same_in_each_language(self):
        for v in VECTORS:
            with self.subTest(v["name"]):
                r = report(v["text"])
                self.assertEqual([[f.kind, f.value] for f in r.finds], v["finds"])
                self.assertEqual((r.score, r.rpc), (v["score"], v["rpc"]))

    def test_each_piece_points_to_its_place_in_the_text(self):
        for v in VECTORS:
            for s in scan(v["text"]):
                self.assertEqual(v["text"][s.start : s.end], s.value)

    def test_the_verdict(self):
        self.assertEqual(verdict(90), "A provider can read the full trade.")
        self.assertEqual(verdict(0), "A provider sees no trade.")


if __name__ == "__main__":
    unittest.main()
