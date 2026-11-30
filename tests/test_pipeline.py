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

    def test_rejects_wrong_numeric_type_bad_clock_and_missing_event_fields(self):
        self.seed["metrics"]["cpiMoM"] = "bad"
        with self.assertRaisesRegex(ValueError, "cpiMoM"):
            update.validate(self.seed)
        self.setUp()
        self.seed["calendar"][0]["time"] = "99:99"
        with self.assertRaisesRegex(ValueError, "release time"):
            update.validate(self.seed)
        self.setUp()
        self.seed["events"][0].pop("tickers")
        with self.assertRaisesRegex(ValueError, "tickers"):
            update.validate(self.seed)

    def test_invalid_collector_result_keeps_its_last_good_value(self):
        from unittest.mock import patch

        def broken(data, today, get):
            data["metrics"]["cpiMoM"] = "bad"
            return today.isoformat(), True

        with patch.object(update, "SOURCES", (("BLS", broken),)):
            result, successful = update.update(self.seed, date.fromisoformat(self.seed["asOf"]), scope="market")
        self.assertEqual(successful, 0)
        self.assertEqual(result["metrics"], self.seed["metrics"])
        self.assertEqual(next(s for s in result["health"] if s["source"] == "BLS")["status"], "stale")
        self.assertIn("checkedAt", result)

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

    def test_bls_official_schedule_fallback_retains_unchecked_months(self):
        from urllib.error import HTTPError

        today = date(2026, 11, 29)
        december = update.BLS_CALENDAR.format(year=2026, month=12)
        later = dict(self.seed["calendar"][0], id="later", source="BLS", date="2027-01-12")
        self.seed["calendar"].append(later)
        markup = b'<table><tr><td>Friday, December 04, 2026</td><td>08:30 AM</td><td>Employment Situation for November 2026</td></tr></table>'

        def fetch(url):
            if url == december:
                return markup
            raise HTTPError(url,403,"Forbidden",None,None)

        self.assertEqual(update.calendar_update(self.seed,today,fetch),("2026-12-04",True))
        release = next(item for item in self.seed["calendar"] if item["id"]=="bls-employment-2026-12-04")
        self.assertEqual((release["url"],release["verification"],release["time"]),(december,"feed","08:30"))
        self.assertIn(later,self.seed["calendar"])

    def test_fred_calendar_fallback_uses_central_time_and_deduplicates(self):
        from urllib.error import HTTPError

        today = date(2026, 11, 29)
        markup = b'<table><tr><td>Thursday December 10, 2026</td></tr><tr><td>7:30 am</td><td><a href="/release?rid=10">Consumer Price Index</a></td></tr></table><p>All times are US Central Time.</p>'

        def fetch(url):
            if url == update.FRED_CALENDAR+"?rid=10&y=2026":
                return markup
            raise HTTPError(url,403,"Forbidden",None,None)

        self.assertEqual(update.calendar_update(self.seed,today,fetch),("2026-12-10",True))
        releases=[e for e in self.seed["calendar"] if e["date"]=="2026-12-10" and "Price Index" in e["en"]]
        self.assertEqual([(e["time"],e["verification"]) for e in releases],[("08:30","fred")])

    def test_reviewed_company_releases_stay_distinct_from_sec_filing_data(self):
        today = date(2026, 11, 29)
        self.seed["events"] = [e for e in self.seed["events"] if e["kind"] != "earnings"]
        self.assertEqual(update.add_reviewed_earnings(self.seed,today),"2026-11-17")
        reports = [e for e in self.seed["events"] if e["id"].startswith("issuer-")]
        self.assertEqual({e["tickers"][0] for e in reports},{"NVDA","AAPL","MSFT","GOOGL"})
        self.assertNotIn("financials", reports[0])
        update.add_reviewed_earnings(self.seed,today)
        self.assertEqual(len([e for e in self.seed["events"] if e["id"].startswith("issuer-")]),4)
        update.validate(self.seed)

    def test_issuer_report_updates_when_sec_returns_forbidden(self):
        from unittest.mock import patch
        from urllib.error import HTTPError
        from pipeline.issuer_releases import RELEASE_INDEXES

        symbol = "NVDA"
        index = RELEASE_INDEXES[symbol]
        path = "/news/nvidia-announces-financial-results-for-first-quarter-fiscal-2028"
        official = "https://nvidianews.nvidia.com" + path
        today = date(2027, 5, 30)
        self.seed["health"] = [row for row in self.seed["health"] if row["source"] != "SEC NVDA"]

        def get(url):
            if url == index:
                return f'<a href="https://example.com{path}">Unofficial</a><a href="{path}">Results</a>'.encode()
            if url == official:
                return b'<h1>NVIDIA Announces Financial Results for First Quarter Fiscal 2028</h1><time>May 26, 2027</time><p>NVIDIA today reported revenue for the first quarter ended April 25, 2027, of $120.4 billion. GAAP and non-GAAP earnings per diluted share were $2.83 and $2.81, respectively.</p>'
            raise HTTPError(url, 403, "Forbidden", None, None)

        collectors = (("SEC NVDA", update.sec_update(symbol)), ("NVDA investor relations", update.issuer_update(symbol)))
        with patch.object(update, "SOURCES", collectors):
            result, successful = update.update(self.seed, today, get)
        self.assertEqual(successful, 1)
        item = next(e for e in result["events"] if e["id"] == "issuer-nvda-2027-04-25")
        self.assertEqual(item["url"], official)
        self.assertEqual(item["financials"]["dilutedEpsUsd"], 2.83)
        self.assertEqual(item["financials"]["revenueUsd"], 120_400_000_000)
        sources = {row["source"]: row["status"] for row in result["health"]}
        self.assertEqual(sources["SEC NVDA"], "unavailable")
        self.assertEqual(sources["NVDA investor relations"], "ok")
        self.assertNotIn("Issuer earnings", sources)

    def test_issuer_parsers_pick_current_gaap_values_and_quarter(self):
        from subprocess import CompletedProcess
        from unittest.mock import patch
        from pipeline.issuer_releases import ALPHABET_REPORTS, alphabet_release, html_release, issuer_quarter

        apple = b'<div>PRESS RELEASE November 2, 2026</div><p>fourth quarter ended September 26, 2026. The company posted quarterly revenue of $114.5 billion. Diluted earnings per share was $2.10.</p>'
        microsoft = '<p>REDMOND, Wash. — October 28, 2026 — financial results for the quarter ended September 30, 2026.</p><p>Revenue was $92.3 billion. Diluted earnings per share was $4.92 on a GAAP basis and $4.89 on a non-GAAP basis.</p><table><tr><td>Total revenue</td><td>92,279</td><td>77,673</td></tr></table>'.encode()
        self.assertEqual(html_release("AAPL", apple), ("November 2, 2026", "September 26, 2026", 114_500_000_000, 2.1))
        self.assertEqual(html_release("MSFT", microsoft), ("October 28, 2026", "September 30, 2026", 92_279_000_000, 4.92))
        alphabet = '''MOUNTAIN VIEW, Calif. – October 28, 2026 – Alphabet Inc. announced results for the
quarter ended September 30, 2026.
                                            Quarter Ended September 30,
                                                2025              2026
Revenues                                    $ 102,346         $ 127,577
Diluted net income per common share         $ 2.87            $ 2.12
'''.encode()
        with patch("pipeline.issuer_releases.subprocess.run", return_value=CompletedProcess([], 0, alphabet)):
            self.assertEqual(alphabet_release(b"%PDF-fixture"), ("October 28, 2026", "September 30, 2026", 127_577_000_000, 2.12))
            doc = {"DocumentCategory": "news", "DocumentTitle": "Earnings Release", "DocumentPath": "https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/q3-earnings-release.pdf"}
            report = {"ReportDate": "09/30/2026 00:00:00", "Documents": [doc]}
            pages = {ALPHABET_REPORTS: json.dumps({"GetFinancialReportListResult": [report]}).encode(), doc["DocumentPath"]: b"%PDF-fixture"}
            fact = issuer_quarter("GOOGL", date(2026, 11, 29), pages.__getitem__)
            self.assertEqual((fact["periodEnd"], fact["url"]), ("2026-09-30", doc["DocumentPath"]))
            with self.assertRaisesRegex(ValueError, "not a PDF"):
                alphabet_release(b"<html>error</html>")

    def test_bea_uses_price_index_and_keeps_the_reference_period(self):
        from pipeline.official_releases import bea_release, bea_gdp, bea_pce
        today = date(2026, 11, 28)
        index = b'<table><tr><td><a href="/news/2026/personal-income-and-outlays-October-2026">Personal Income and Outlays, October 2026</a></td><td>November 25, 2026</td></tr></table>'
        stamp, title, url = bea_release(index, "PCE", today)
        self.assertEqual(stamp, "2026-11-25")
        self.assertTrue(url.endswith("/personal-income-and-outlays-October-2026"))
        release = b'''<p>Nominal spending increased 0.7 percent.</p>
        <p>From the preceding month, the PCE price index for October increased 0.3 percent. Excluding food and energy, the PCE price index also increased 0.3 percent.</p>
        <p>From the same month one year ago, the PCE price index for October increased 3.8 percent. Excluding food and energy, the PCE price index increased 3.3 percent from one year ago.</p>'''
        self.assertEqual(bea_pce(release, title), ("2026-10", [0.3, 0.3, 3.8, 3.3]))
        self.assertEqual(bea_gdp(b'<p>Real gross domestic product (GDP) decreased at an annual rate of <b>0.5 percent</b></p>', "GDP (Second Estimate), 3rd Quarter 2026"), (-0.5, "2026Q3"))
        title = "GDP (Second Estimate) and Corporate Profits, 3rd Quarter 2026"
        self.assertEqual(bea_gdp(b'<p>Real gross domestic product (<abbr>GDP</abbr>) increased at an annual rate of 4.3 percent.</p>', title), (4.3, "2026Q3"))
        table = b'<table><tr><th>Real GDP</th><td>3.4</td><td>4.3</td></tr><tr><th>Current-dollar GDP</th><td>5.6</td><td>6.2</td></tr></table>'
        self.assertEqual(bea_gdp(table, title), (4.3, "2026Q3"))
        with self.assertRaisesRegex(ValueError, "headline and core"):
            bea_pce(release.replace(b" Excluding food and energy, the PCE price index also increased 0.3 percent.",b""), "Personal Income and Outlays, October 2026")

    def test_bea_gdp_product_uses_same_published_quarter(self):
        from pipeline.official_releases import bea_gdp_product

        title = "GDP (Second Estimate), 3rd Quarter 2026"
        raw = b'<h1>GDP</h1><p>Q3 2026 (2nd) <b>+4.3%</b> Q2 2026 +2.2%</p><p>Current release: November 25, 2026</p>'
        self.assertEqual(bea_gdp_product(raw,title,"2026-11-25"), (4.3,"2026Q3"))
        with self.assertRaisesRegex(ValueError, "does not match"):
            bea_gdp_product(raw,title,"2026-12-23")

    def test_sec_values_use_the_same_accession_and_period(self):
        from pipeline.official_releases import sec_latest_quarter
        row = {"start":"2026-07-01","end":"2026-09-30","filed":"2026-11-02","form":"10-Q",
               "accn":"0001045810-26-000123"}
        fixture = {"cik":1045810,"facts":{"us-gaap":{
            "Revenues":{"units":{"USD":[dict(row,val=250000000)]}},
            "EarningsPerShareDiluted":{"units":{"USD/shares":[dict(row,val=1.25),dict(row,val=17.5,accn="0001045810-26-000999")]}}
        }}}
        fact = sec_latest_quarter(json.dumps(fixture).encode(), "0001045810", date(2026,11,28))
        self.assertEqual(fact["dilutedEpsUsd"],1.25)
        self.assertEqual(fact["periodEnd"],"2026-09-30")
        self.assertEqual(fact["revenueUsd"],250000000)
