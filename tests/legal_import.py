"""Offline regression tests; artificial examples only, no government claims or data."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"))
import legal_kb_import as kb


class ImportTests(unittest.TestCase):
    def test_five_layouts_and_correction_history(self):
        rows,notes=kb.seed_records([
            "1. **slug:** `sample-one` | synthetic answer",
            "**slug:** `sample-two` · topic: example",
            "#### 1. sample-three", "row body",
            "### 1. slug: sample-four", "- topic: training",
            "2. `sample-five` — quoted example", "### b.1 update", "synthetic note",
            "## unrelated section", "outside"
        ],"fake.md",{"sample-two"})
        self.assertEqual([r["format"] for r in rows],["pipe","bold","h4","h3slug","quoted"])
        self.assertEqual(rows[1]["priorStatus"],"quarantine")
        self.assertEqual(notes[0]["id"],"b.1")
        self.assertNotIn("outside",notes[0]["body"])
        self.assertNotIn("synthetic note",rows[-1]["body"])

    def test_join_is_exact_and_preserves_disagreement(self):
        a=[dict(slug="entry",priorStatus="review")]
        b=[dict(slug="entry",verdict="SAI",fix="operator must inspect")]
        self.assertEqual(kb.reconcile(a,b,{"SAI":1},{"review":1})[0]["review"],b[0])
        for bad in ([],[dict(b[0],slug="Entry")],b+b,[dict(b[0],verdict="DUNG")]):
            with self.assertRaises(ValueError): kb.reconcile(a,bad,{"SAI":1},{"review":1})
        with self.assertRaises(ValueError): kb.reconcile(a+a,b,{"SAI":1},{"review":1})
        with self.assertRaises(ValueError): kb.reconcile(a,b,{"SAI":1},{"quarantine":1})

    def test_registry_and_watchlist_stay_separate(self):
        header="| # | Số hiệu | Tên | URL |"
        rows=[header,"|---|---|---|---|","| 1 | EX-1 | Example | https://example.invalid/a |",
              "| 2 | EX-1 | Earlier entry | unavailable |"]
        sources,updates=kb.registry(rows,"sources.md")
        watch,_=kb.registry(rows,"watch.md",True)
        self.assertEqual(len(sources),1)
        self.assertEqual(len(sources[0]["additionalEvidence"]),1)
        self.assertEqual(len(watch),2)
        self.assertFalse(updates)
        self.assertNotIn("verified",sources[0])
        with self.assertRaises(ValueError): kb.registry(rows+["| malformed |"],"sources.md")

    def test_private_write(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"result.json"
            kb.save_private(p,{"test":"á"})
            self.assertEqual(p.stat().st_mode & 0o077,0)
            self.assertIn("á",p.read_text())


if __name__=="__main__": unittest.main()
