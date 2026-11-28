import json
import unittest
from pathlib import Path
from datetime import date
from pipeline import update

DATA = Path(__file__).resolve().parents[1] / "public/data/market.json"


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.seed = json.loads(DATA.read_text(encoding="utf-8"))

    def test_snapshot_validates(self):
        update.validate(self.seed)
        self.assertTrue(self.seed["treasury"])

    def test_treasury_namespace_null_and_basis_inputs(self):
        fixture = b'<feed xmlns="a"><entry><properties xmlns="b"><NEW_DATE xmlns="c">2026-11-25T00:00:00</NEW_DATE><BC_2YEAR xmlns="c">4.61</BC_2YEAR><BC_10YEAR xmlns="c">4.85</BC_10YEAR></properties></entry></feed>'
        self.assertEqual(update.parse_treasury(fixture), [["2026-11-25", 4.61, 4.85, None]])

    def test_bls_unavailable_comparison_is_null(self):
        self.assertIsNone(update.round_rate(337.5, None))
        self.assertEqual(update.prior_month("2027-01"),"2026-12")
        self.assertEqual(update.prior_month("2026-10",1),"2025-10")

    def test_fed_target_parsing(self):
        self.assertEqual(update.parse_fed_range("target range for the federal funds rate at 3-3/4 to 4 percent"), (3.75, 4.0))
        self.assertIsNone(update.parse_fed_range("target range unspecified"))

    def test_all_feeds_fail_preserves_last_good(self):
        def offline(_):
            raise OSError("simulated failed fetch")
        result, success = update.update(self.seed,date.fromisoformat(self.seed["asOf"]),offline)
        self.assertEqual(success,0)
        self.assertEqual(result["treasury"],self.seed["treasury"])
        self.assertEqual(result["events"],self.seed["events"])
        self.assertEqual(result["asOf"],self.seed["asOf"])
        self.assertTrue(any(x["status"]=="stale" for x in result["health"]))

    def test_trade_isolated_from_other_failures(self):
        now = date.fromisoformat(self.seed["asOf"])
        def browser_fixture(url):
            if not url.startswith(update.FR):
                raise OSError("simulated failed fetch")
            return json.dumps({"results":[{"document_number":"fixture-123","title":"Fixture tariff proposal","publication_date":now.isoformat(),"type":"Proposed Rule","html_url":"https://www.federalregister.gov/documents/fixture-123"}]}).encode()
        result, success = update.update(self.seed,now,browser_fixture)
        self.assertEqual(success,1)
        self.assertEqual(next(x for x in result["events"] if x["id"]=="fr-fixture-123")["stage"],"proposed")

    def test_reject_other_hosts_and_external_entities(self):
        with self.assertRaises(ValueError):
            update.check_url("https://bad.example/data",update.HOSTS)
        with self.assertRaises(ValueError):
            update.parse_treasury(b'<!DOCTYPE x [<!ENTITY x "bad">]><x/>')

    def test_calendar_translates_utc_to_release_timezone(self):
        fixture=b'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261204T133000Z\r\nSUMMARY:Employment Situation for November\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
        result=update.parse_calendar(fixture,date(2026,11,27))
        self.assertEqual((result[0]["date"],result[0]["time"]),("2026-12-04","08:30"))
