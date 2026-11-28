"""Bounded extraction of numeric facts from selected official releases and filings."""

from datetime import date, datetime, timedelta
from html import unescape
from html.parser import HTMLParser
import json
import math
import re
from urllib.parse import urljoin, urlsplit

BEA_RELEASES = "https://www.bea.gov/news/current-releases"
SEC_FACTS = "https://data.sec.gov/api/xbrl/companyfacts/CIK"
ISSUERS = {"NVDA": ("0001045810", "NVIDIA"), "MSFT": ("0000789019", "Microsoft"),
           "AAPL": ("0000320193", "Apple"), "GOOGL": ("0001652044", "Alphabet")}
REVENUE = ("RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet")


class ReleaseRows(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.url = None

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
            self.url = None
        elif tag == "a" and self.row is not None and self.url is None:
            self.url = dict(attrs).get("href")

    def handle_data(self, text):
        if self.row is not None:
            self.row.append(text)

    def handle_endtag(self, tag):
        if tag == "tr" and self.row is not None:
            self.rows.append((" ".join(" ".join(self.row).split()), self.url))
            self.row = None


def bea_release(raw, series, today):
    table = ReleaseRows()
    table.feed(raw.decode("utf-8"))
    name = r"^(?:GDP\s*\(|Gross domestic product,)" if series == "GDP" else r"^Personal Income and Outlays,"
    results = []
    for row, path in table.rows:
        if not path or not re.match(name, row, flags=re.I):
            continue
        stamp = re.search(r"([A-Z][a-z]+ \d{1,2}, \d{4})$", row)
        if not stamp:
            continue
        published = datetime.strptime(stamp[1], "%B %d, %Y").date()
        if published > today:
            continue
        target = urljoin(BEA_RELEASES, path)
        parsed = urlsplit(target)
        if parsed.scheme != "https" or parsed.netloc not in ("www.bea.gov", "bea.gov") or not re.fullmatch(r"/news/\d{4}/[a-z0-9-]+/?", parsed.path, re.I):
            raise ValueError("unexpected BEA release URL")
        results.append((published.isoformat(), row[:stamp.start()].strip(), target))
    if not results:
        raise ValueError("no recognized BEA release")
    return max(results, key=lambda row: row[0])


def clean_html(raw):
    body = raw.decode("utf-8")
    body = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", body, flags=re.I | re.S)
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", body)).split())


def signed_percent(match):
    if match[1].lower() == "was unchanged":
        return 0.0
    return (-1 if match[1].lower() in ("decreased", "fell") else 1) * float(match[2])


def bea_gdp(raw, title):
    text = clean_html(raw)
    value = re.search(r"Real gross domestic product\s*\(GDP\)\s+(?:(increased|decreased|rose|fell) at an annual rate of ([\d.]+) percent|(was unchanged))", text, re.I)
    period = re.search(r"(?:([1-4])(?:st|nd|rd|th)|\b(first|second|third|fourth)) quarter\s+(\d{4})", title, re.I)
    if not value or not period:
        raise ValueError("expected GDP annualized growth and reference quarter")
    n = period[1] or str(("first", "second", "third", "fourth").index(period[2].lower())+1)
    return (0.0 if value[3] else signed_percent(value)), period[3]+"Q"+n


def bea_pce(raw, title):
    text = clean_html(raw)
    month = re.search(r"Personal Income and Outlays,\s*([A-Z][a-z]+ \d{4})", title, re.I)
    if not month:
        raise ValueError("expected PCE reference month")
    periods = ("From the preceding month", "From the same month one year ago")
    results = []
    for marker in periods:
        inside = text.find(marker)
        if inside < 0:
            raise ValueError("expected an explicit PCE comparison period")
        segment = text[inside:inside+400]
        pattern = r"(?:the )?PCE price index(?: for [A-Z][a-z]+)?\s+(?:also\s+)?(increased|decreased|rose|fell|was unchanged)(?:\s+([\d.]+) percent)?"
        matches = list(re.finditer(pattern, segment, re.I))
        second_context = re.search(r"Excluding food and energy.{0,120}", segment, re.I)
        core = re.search(pattern, second_context[0], re.I) if second_context else None
        if not matches or not core:
            raise ValueError("expected headline and core PCE in the same paragraph")
        results.extend((signed_percent(matches[0]), signed_percent(core)))
    return datetime.strptime(month[1], "%B %Y").strftime("%Y-%m"), results


def sec_latest_quarter(raw, cik, today):
    facts = json.loads(raw)
    if int(facts["cik"]) != int(cik):
        raise ValueError("unexpected issuer in SEC response")
    gaap = facts["facts"]["us-gaap"]

    def quarters(keys, unit):
        items = {}
        for key in keys:
            for row in gaap.get(key, {}).get("units", {}).get(unit, []):
                if row.get("form") not in ("10-Q", "10-Q/A") or not row.get("start"):
                    continue
                start, end, filed = (date.fromisoformat(row[k]) for k in ("start", "end", "filed"))
                value = row["val"]
                if (not 75 <= (end-start).days <= 110 or not end <= filed <= today or
                        filed < today-timedelta(days=180) or type(value) not in (int, float) or not math.isfinite(value)):
                    continue
                if not re.fullmatch(r"\d{10}-\d{2}-\d{6}", row.get("accn", "")):
                    continue
                items.setdefault((row["filed"], row["end"], row["start"], row["accn"]), value)
        return items

    revenue = quarters(REVENUE, "USD")
    eps = quarters(("EarningsPerShareDiluted",), "USD/shares")
    possible = [key for key in revenue.keys() & eps.keys() if revenue[key] >= 0]
    if not possible:
        raise ValueError("no matched quarterly revenue and diluted EPS")
    key = max(possible, key=lambda item: (item[1], item[0], item[2], item[3]))
    filed, end, _, accession = key
    return {"filed": filed, "periodEnd": end, "accession": accession, "revenueUsd": revenue[key], "dilutedEpsUsd": eps[key],
            "url": f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{accession.replace('-', '')}/{accession}-index.html"}
