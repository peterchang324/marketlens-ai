"""Extract quarterly figures from official company investor releases."""

from datetime import datetime
from html.parser import HTMLParser
import json
import re
import subprocess
from urllib.parse import urlencode, urljoin, urlsplit

if __package__:
    from .official_releases import clean_html
else:
    from official_releases import clean_html

RELEASE_INDEXES = {
    "NVDA": "https://nvidianews.nvidia.com/news?q=financial+results",
    "AAPL": "https://www.apple.com/newsroom/topics/company-news/",
    "MSFT": "https://www.microsoft.com/en-us/investor/default",
}
RELEASE_LINKS = {
    "NVDA": ("nvidianews.nvidia.com", r"/news/nvidia-announces-financial-results-for-[a-z0-9-]+"),
    "AAPL": ("www.apple.com", r"/newsroom/\d{4}/\d{2}/apple-reports-[a-z0-9-]+-quarter-results"),
    "MSFT": ("www.microsoft.com", r"/en-us/investor/earnings/fy-\d{4}-q[1-4](?:/press-release-webcast)?"),
}
PDF_HOST = "s206.q4cdn.com"
ALPHABET_REPORTS = "https://abc.xyz/feed/FinancialReport.svc/GetFinancialReportList?" + urlencode({
    "LanguageId": 1, "reportTypes": "First Quarter|Second Quarter|Third Quarter|Fourth Quarter|",
    "reportSubType[]": ["First Quarter", "Second Quarter", "Third Quarter", "Fourth Quarter", ""],
    "reportSubTypeList[]": ["First Quarter", "Second Quarter", "Third Quarter", "Fourth Quarter", ""],
    "pageSize": -1, "pageNumber": 0, "tagList": "", "includeTags": "true", "year": -1, "excludeSelection": 1,
}, doseq=True)
ISSUER_HOSTS = {urlsplit(url).hostname for url in RELEASE_INDEXES.values()} | {"abc.xyz", PDF_HOST}
MONTH_DATE = r"(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}"
EPS = r"(-?\d+\.\d{2})\b"


class Links(HTMLParser):
    def __init__(self, raw):
        super().__init__(convert_charrefs=True)
        self.hrefs = []
        self.feed(raw.decode("utf-8"))

    def handle_starttag(self, tag, attrs):
        if tag == "a" and (url := dict(attrs).get("href")):
            self.hrefs.append(url)


def validated_link(href, origin, host, path_pattern):
    link = urlsplit(urljoin(origin, href))
    if (link.scheme == "https" and link.netloc.lower() == host and
            re.fullmatch(path_pattern, link.path.rstrip("/"), flags=re.I)):
        return f"https://{host}{link.path}"
    return None


def official_link(raw, origin, host, path_pattern):
    for href in Links(raw).hrefs:
        if link := validated_link(href, origin, host, path_pattern):
            return link
    raise ValueError("official earnings link not found")


def captures(pattern, text):
    match = re.search(pattern, text, re.I)
    if not match:
        raise ValueError("expected quarterly figure or date missing in issuer release")
    return match.groups()


def release_date(value):
    return datetime.strptime(value, "%B %d, %Y").date()


def alphabet_release(raw):
    if not raw.startswith(b"%PDF-"):
        raise ValueError("Alphabet earnings release is not a PDF")
    try:
        result = subprocess.run(["pdftotext", "-f", "1", "-l", "1", "-layout", "-", "-"],
                                input=raw, capture_output=True, check=True, timeout=8)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        raise ValueError("could not read the first page of the Alphabet release") from exc
    text = result.stdout.decode("utf-8")
    published, period = captures(r"MOUNTAIN VIEW, Calif\.[\s—–-]+("+MONTH_DATE+r")[\s\S]{0,250}?quarter ended ("+MONTH_DATE+r")", " ".join(text.split()))
    # Alphabet lists the prior period first, followed by the current quarter.
    end = release_date(period)
    month_day = end.strftime("%B ")+str(end.day)
    captures(r"Quarter Ended\s+"+month_day+r",?(?:[ \t]+Year Ended [^\n]+)?\s+"+str(end.year-1)+r"\s+"+str(end.year)+r"\b", text)
    revenues, = captures(r"(?m)^\s*Revenues[ \t]+\$?[ \t]*[\d,]+[ \t]+\$?[ \t]*([\d,]+)\b", text)
    eps, = captures(r"(?m)^\s*Diluted net income per (?:common )?share[ \t]+\$?[ \t]*-?\d+\.\d{2}[ \t]+\$?[ \t]*"+EPS, text)
    return published, period, int(revenues.replace(",", ""))*1_000_000, float(eps)


def alphabet_quarter(today, get):
    reports = json.loads(get(ALPHABET_REPORTS))["GetFinancialReportListResult"]
    candidates = []
    for report in reports:
        period = datetime.strptime(report["ReportDate"].split()[0], "%m/%d/%Y").date()
        if period > today:
            continue
        for doc in report["Documents"]:
            if doc["DocumentCategory"] == "news" and doc["DocumentTitle"] == "Earnings Release":
                path = r"/479360582/files/doc_financials/\d{4}/q[1-4]/[^/?#]+\.pdf"
                if url := validated_link(doc["DocumentPath"], ALPHABET_REPORTS, PDF_HOST, path):
                    candidates.append((period, url))
    if not candidates:
        raise ValueError("Alphabet financial report feed contains no earnings release")
    period, url = max(candidates)
    published, end, revenue, eps = alphabet_release(get(url))
    if release_date(end) != period:
        raise ValueError("Alphabet report index and PDF give different fiscal quarters")
    return published, end, revenue, eps, url


def html_release(symbol, raw):
    text = clean_html(raw)
    period, = captures(r"\bquarter ended ("+MONTH_DATE+r")", text)
    if symbol == "NVDA":
        published, = captures(r"NVIDIA Announces Financial Results for [^.!?]{1,100}? ("+MONTH_DATE+r")", text)
        revenue, = captures(r"reported (?:record )?revenue for the [a-z -]+ quarter ended "+MONTH_DATE+r",? of \$([\d,.]+) billion", text)
        eps, = captures(r"\bGAAP (?:and non-GAAP )?earnings per diluted share (?:was|were) \$"+EPS, text)
    elif symbol == "AAPL":
        published, = captures(r"PRESS RELEASE ("+MONTH_DATE+r")", text)
        revenue, = captures(r"\bquarterly revenue of \$([\d,.]+) billion", text)
        eps, = captures(r"\bdiluted earnings per share (?:was|of) \$"+EPS, text)
    else:
        published, = captures(r"REDMOND, Wash\.[\s—–-]+("+MONTH_DATE+r")", text)
        revenue, = captures(r"\brevenue was \$([\d,.]+) billion", text)
        eps, = captures(r"\bdiluted earnings per share was \$"+EPS, text)
        # Prefer the unrounded income statement figure, in millions.
        statement = re.search(r"\bTotal revenue (?:\$\s*)?([\d,]+) (?:\$\s*)?[\d,]+\b", text, re.I)
        if statement:
            return published, period, int(statement[1].replace(",", ""))*1_000_000, float(eps)
    return published, period, round(float(revenue.replace(",", ""))*1_000_000_000), float(eps)


def issuer_quarter(symbol, today, get):
    if symbol == "GOOGL":
        published, end, revenue, eps, url = alphabet_quarter(today, get)
    else:
        index = RELEASE_INDEXES[symbol]
        url = official_link(get(index), index, *RELEASE_LINKS[symbol])
        if symbol == "MSFT" and not url.rstrip("/").lower().endswith("/press-release-webcast"):
            url = url.rstrip("/")+"/press-release-webcast"
        published, end, revenue, eps = html_release(symbol, get(url))
    published, end = release_date(published), release_date(end)
    if not end <= published <= today or (published-end).days > 100:
        raise ValueError("issuer release date and quarter do not agree")
    return {"published": published.isoformat(), "periodEnd": end.isoformat(), "revenueUsd": revenue,
            "dilutedEpsUsd": eps, "url": url}
