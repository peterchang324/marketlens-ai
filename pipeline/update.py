"""Fetch and publish verified public data. A failed feed retains its last good records."""
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
import argparse
import json
import math
import os
import re
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree as ET
from zoneinfo import ZoneInfo

if __package__:
    from .issuer_releases import ISSUER_HOSTS, issuer_quarter
    from .official_releases import BEA_GDP, BEA_RELEASES, SEC_FACTS, ISSUERS, ReleaseRows, bea_release, bea_gdp, bea_gdp_product, bea_pce, sec_latest_quarter
else:
    from issuer_releases import ISSUER_HOSTS, issuer_quarter
    from official_releases import BEA_GDP, BEA_RELEASES, SEC_FACTS, ISSUERS, ReleaseRows, bea_release, bea_gdp, bea_gdp_product, bea_pce, sec_latest_quarter

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data/market.json"
ISSUER_REPORTS = Path(__file__).with_name("issuer_reports.json")
TREASURY = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml"
BLS = "https://api.bls.gov/publicAPI/v1/timeseries/data/"
FED = "https://www.federalreserve.gov/feeds/press_monetary.xml"
BLS_ICS = "https://www.bls.gov/schedule/news_release/bls.ics"
BLS_CALENDAR = "https://www.bls.gov/schedule/{year}/{month:02}_sched_list.htm"
FRED_CALENDAR = "https://fred.stlouisfed.org/releases/calendar"
FRED_RELEASES = (10, 50, 46, 192)
BLS_EVENTS = (
    ("Consumer Price Index", "消費者物價指數", "inflation"),
    ("Employment Situation", "美國就業報告", "macro"),
    ("Producer Price Index", "生產者物價指數", "inflation"),
    ("Job Openings and Labor Turnover", "JOLTS 職缺報告", "macro"),
)
FR = "https://www.federalregister.gov/api/v1/documents.json"
HOSTS = {"home.treasury.gov", "api.bls.gov", "www.bls.gov", "www.federalreserve.gov", "www.federalregister.gov", "www.bea.gov", "bea.gov", "data.sec.gov", "fred.stlouisfed.org"} | ISSUER_HOSTS
OBSERVATIONS = {"cpi": "CUSR0000SA0", "core": "CUSR0000SA0L1E", "unadjusted": "CUUR0000SA0", "core_unadjusted": "CUUR0000SA0L1E", "unemployment": "LNS14000000"}
MAX_BODY = 5_000_000


def check_url(url, hosts):
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.hostname not in hosts or parsed.username
            or parsed.password or parsed.port not in (None, 443)):
        raise ValueError("unexpected source URL")
    return url


class RestrictedRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl, {urlsplit(req.full_url).hostname})
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url):
    host = urlsplit(url).hostname
    attempts, wait = (1, 6) if host == "fred.stlouisfed.org" else (3, 18)
    if host in ISSUER_HOSTS:
        attempts, wait = (2, 8)
    agent = "MarketLens AI public research dashboard/1.0"
    limit = MAX_BODY
    if host == "data.sec.gov":
        contact = os.environ.get("MARKETLENS_SEC_CONTACT", "").strip()
        if contact and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", contact):
            raise ValueError("invalid SEC contact email")
        agent += " " + (contact or "https://github.com/peterchang324/marketlens-ai/issues")
        limit = 20_000_000
    request = Request(check_url(url, HOSTS), headers={"User-Agent": agent})
    opener = build_opener(RestrictedRedirect())
    for attempt in range(attempts):
        try:
            with opener.open(request, timeout=wait) as response:
                data = response.read(limit + 1)
        except HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == attempts-1:
                raise
            retry_after = exc.headers.get("Retry-After", "")
            time.sleep(min(12, int(retry_after)) if retry_after.isdecimal() else 2 ** attempt)
        except (URLError, TimeoutError):
            if attempt == attempts-1:
                raise
            time.sleep(2 ** attempt)
        else:
            if len(data) > limit:
                raise ValueError("source response too large")
            return data


def parse_day(value):
    return date.fromisoformat(value[:10]).isoformat()


def round_rate(now, previous):
    return round((now / previous - 1) * 100, 1) if now is not None and previous else None


def finite(raw):
    try:
        number = float(raw)
    except (ValueError, TypeError):
        return None
    return number if math.isfinite(number) else None


def strip_xml(raw):
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise ValueError("unexpected XML declaration")
    return ET.fromstring(raw)


def parse_treasury(raw):
    root = strip_xml(raw)
    rows = []
    for entry in root.findall(".//{*}properties"):
        stamp = entry.findtext("{*}NEW_DATE", default="")
        rates = [finite(entry.findtext("{*}BC_" + key)) for key in ("2YEAR", "10YEAR", "30YEAR")]
        if stamp and any(rate is not None for rate in rates):
            rows.append([parse_day(stamp), *rates])
    if not rows:
        raise ValueError("empty Treasury feed")
    return rows


def treasury_update(data, today, get):
    rows = []
    for year in range((today-timedelta(days=395)).year, today.year+1):
        url = TREASURY + "?" + urlencode({"data": "daily_treasury_yield_curve", "field_tdr_date_value": year})
        rows.extend(parse_treasury(get(url)))
    start = (today-timedelta(days=395)).isoformat()
    for row in rows:
        if row[0] > today.isoformat():
            raise ValueError("future Treasury observation")
    merged = {row[0]: row for row in data["treasury"]+rows}
    data["treasury"] = [merged[key] for key in sorted(merged) if key >= start]
    latest = data["treasury"][-1][0]
    return latest, (today-date.fromisoformat(latest)).days <= 5


def observations(raw):
    payload = json.loads(raw)
    if payload.get("status") != "REQUEST_SUCCEEDED":
        raise ValueError("BLS request failed")
    result = {}
    for row in payload["Results"]["series"][0]["data"]:
        if re.fullmatch(r"M(0[1-9]|1[0-2])", row["period"]):
            result[row["year"]+"-"+row["period"][1:]] = finite(row["value"])
    if not result:
        raise ValueError("empty BLS request")
    return result


def prior_month(month, years=0):
    y, m = map(int, month.split("-"))
    return f"{y-years:04}-{m:02}" if years else f"{y-1:04}-12" if m == 1 else f"{y:04}-{m-1:02}"


def bls_update(data, today, get):
    series = {key: observations(get(BLS+code)) for key, code in OBSERVATIONS.items()}
    def latest(values):
        return max(key for key, value in values.items() if value is not None and key <= today.isoformat()[:7])
    month = latest(series["cpi"])
    past = prior_month(month)
    year_ago = prior_month(month, 1)
    unemployment_month = latest(series["unemployment"])
    if month < data["metrics"]["month"] or unemployment_month < data["metrics"].get("unemploymentMonth", ""):
        raise ValueError("BLS release older than the stored reference month")
    data["metrics"].update(
        month=month, unemploymentMonth=unemployment_month,
        cpiMoM=round_rate(series["cpi"].get(month), series["cpi"].get(past)),
        coreCpiMoM=round_rate(series["core"].get(month), series["core"].get(past)),
        cpiYoY=round_rate(series["unadjusted"].get(month), series["unadjusted"].get(year_ago)),
        coreCpiYoY=round_rate(series["core_unadjusted"].get(month), series["core_unadjusted"].get(year_ago)),
        unemployment=series["unemployment"][unemployment_month])
    return month, (today-date.fromisoformat(month+"-01")).days <= 75


def rate_number(value):
    whole, sep, fraction = value.partition("-")
    if not sep:
        return float(whole)
    numerator, denominator = fraction.split("/")
    return int(whole) + int(numerator) / int(denominator)


def parse_fed_range(text):
    text = re.sub(r"[\u2010-\u2014\u2212]", "-", text)
    number = r"(\d+(?:-\d/\d|\.\d+)?)"
    pattern = r"target range for the federal funds rate.{0,85}?\b"+number+r"\s*(?:percent|%)?\s*(?:to|–)\s*"+number+r"\s*(?:percent|%)"
    match = re.search(pattern, text, re.I)
    return tuple(rate_number(value) for value in match.groups()) if match else None


def fed_update(data, today, get):
    rss = strip_xml(get(FED))
    found = []
    new_rate = None
    for item in rss.findall(".//item"):
        title = " ".join(item.findtext("title", "").split())
        target = item.findtext("link", "")
        stamp = item.findtext("pubDate", "")
        if not re.search(r"FOMC statement|Minutes of the Federal Open Market Committee", title, re.I) or not stamp:
            continue
        published_time = parsedate_to_datetime(stamp)
        published = published_time.astimezone(ZoneInfo("America/New_York")).date().isoformat()
        if published > today.isoformat():
            continue
        check_url(target, {"www.federalreserve.gov"})
        statement = "statement" in title.lower()
        if statement and new_rate is None:
            html = get(target).decode("utf-8", "replace")
            import html as entities
            text = " ".join(entities.unescape(re.sub(r"<[^>]+>", " ", html)).split())
            bounds = parse_fed_range(text)
            if bounds and 0 <= bounds[0] <= bounds[1] <= 25:
                new_rate = (bounds, target)
        found.append(dict(id="fed-"+published+("-statement" if statement else "-minutes"), date=published, kind="fed",
                          en="Federal Reserve issues an FOMC statement" if statement else "Federal Reserve releases FOMC minutes",
                          zh="聯準會發布 FOMC 聲明" if statement else "聯準會公布 FOMC 會議紀要",
                          factEn="The Federal Reserve published the linked official release.",
                          factZh="聯準會已發布連結中的官方公告。",
                          logicEn="The release informs policy expectations. Compare it with a separate record of market prices before attributing a market move.",
                          logicZh="公告可用於判斷政策預期。若要歸因，需核對獨立行情紀錄。",
                          source="Federal Reserve", url=target, stage=None, tickers=[], publishedAt=iso_utc(published_time)))
    if not found:
        raise ValueError("no recognized Fed release")
    for item in found:
        for stored in data["events"]:
            if stored["url"] == item["url"] and stored["date"] == item["date"]:
                stored.setdefault("publishedAt", item["publishedAt"])
    merge_events(data, found, today)
    if new_rate:
        bounds, target = new_rate
        data["metrics"].update(fedLow=bounds[0],fedHigh=bounds[1],fedSource=target)
    newest = max(x["date"] for x in found)
    return newest, (today-date.fromisoformat(newest)).days <= 70


def trade_update(data, today, get):
    args = urlencode([("per_page","25"),("order","newest"),("conditions[term]","tariff"),
                      ("conditions[agencies][]","trade-representative-office-of-united-states"),
                      ("conditions[publication_date][gte]",(today-timedelta(days=120)).isoformat())]
                     + [("fields[]",v) for v in ("title","type","effective_on","publication_date","html_url","document_number")])
    raw = json.loads(get(FR+"?"+args))
    out = []
    for row in raw["results"]:
        stamp = parse_day(row["publication_date"])
        if stamp > today.isoformat():
            continue
        check_url(row["html_url"], {"www.federalregister.gov"})
        stage = "proposed" if row["type"].lower() == "proposed rule" else None
        if row["type"].lower() == "rule" and row.get("effective_on"):
            stage = "effective" if parse_day(row["effective_on"]) <= today.isoformat() else "announced"
        out.append(dict(id="fr-"+row["document_number"],date=stamp,kind="trade",en=str(row["title"])[:270],
                        zh="美國聯邦公報刊登貿易相關文件 · "+row["document_number"],
                        factEn="The Federal Register published this document. Confirm affected products and dates in the original.",
                        factZh="美國聯邦公報已刊登這份文件。受影響的產品與日期請核對原始文件。",
                        logicEn="If a measure takes effect, import costs may change. The scope and exemptions determine which firms are exposed.",
                        logicZh="措施生效後可能影響進口成本。適用範圍及豁免決定哪些企業受影響。",
                        source="Federal Register",url=row["html_url"],stage=stage or "undetermined",tickers=[]))
    merge_events(data, out, today, refresh=True)
    return max((e["date"] for e in out),default=today.isoformat()), True


def bls_entry(title, instant, url):
    stamp = instant.date().isoformat()
    for name, zh, kind in BLS_EVENTS:
        if title.startswith(name):
            return dict(id="bls-"+name.split()[0].lower()+"-"+stamp, date=stamp, time=instant.strftime("%H:%M"),
                        kind=kind, en=title, zh=zh, source="BLS", url=url, verification="feed")
    return None


def parse_calendar(raw, today):
    text = re.sub(r"\r?\n[ \t]", "", raw.decode("utf-8-sig"))
    groups = re.findall(r"BEGIN:VEVENT\r?\n(.*?)\r?\nEND:VEVENT",text,re.S)
    if not groups:
        raise ValueError("unrecognized BLS calendar")
    out = []
    for group in groups:
        start = re.search(r"^DTSTART(?:;TZID=America/New_York)?:(\d{8}T\d{6}Z?)\s*$",group,re.M)
        summary = re.search(r"^SUMMARY[^:]*:([^\r\n]+)",group,re.M)
        if not start or not summary:
            continue
        instant = datetime.strptime(start[1].removesuffix("Z"),"%Y%m%dT%H%M%S")
        if start[1].endswith("Z"):
            instant=instant.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo("America/New_York"))
        if not today <= instant.date() <= today+timedelta(days=180):
            continue
        entry = bls_entry(summary[1], instant, "https://www.bls.gov/schedule/news_release/")
        if entry:
            out.append(entry)
    return out


def parse_bls_schedule(raw, month, url):
    table = ReleaseRows()
    table.feed(raw.decode("utf-8"))
    items = []
    for row, _ in table.rows:
        fields = re.fullmatch(r"[A-Za-z]+, ([A-Za-z]+ \d{1,2}, \d{4}) (\d{1,2}:\d{2} [AP]M) (.+)", row)
        if not fields:
            continue
        instant = datetime.strptime(fields[1]+" "+fields[2], "%B %d, %Y %I:%M %p")
        if instant.date().replace(day=1) != month:
            continue
        entry = bls_entry(fields[3], instant, url)
        if entry:
            items.append(entry)
    return items


def parse_fred_schedule(raw, title, url, today, until):
    table = ReleaseRows()
    html = raw.decode("utf-8")
    if "US Central Time" not in html:
        raise ValueError("FRED calendar timezone is missing")
    table.feed(html)
    current_day = None
    items = []
    for row, _ in table.rows:
        date_row = re.match(r"^[A-Za-z]+ ([A-Za-z]+ \d{1,2}, \d{4})(?:\s|$)", row)
        if date_row:
            current_day = datetime.strptime(date_row[1], "%B %d, %Y").date()
            continue
        clock = re.match(r"^(\d{1,2}:\d{2} [ap]m) "+re.escape(title)+r"\b", row, re.I)
        if not clock or current_day is None or not today <= current_day <= until:
            continue
        central = datetime.combine(current_day, datetime.strptime(clock[1], "%I:%M %p").time(), ZoneInfo("America/Chicago"))
        entry = bls_entry(title, central.astimezone(ZoneInfo("America/New_York")), url)
        if entry:
            entry["verification"] = "fred"
            items.append(entry)
    return items


def fred_calendar(today, get):
    until = today + timedelta(days=180)
    items = []
    for year in range(today.year, until.year+1):
        for rid, (title, _, _) in zip(FRED_RELEASES, BLS_EVENTS):
            url = FRED_CALENDAR + "?" + urlencode({"rid": rid, "y": year})
            try:
                items.extend(parse_fred_schedule(get(url), title, url, today, until))
            except HTTPError:
                continue
            except (URLError, TimeoutError):
                return items
            except (OSError, ValueError):
                continue
    return items


def calendar_update(data, today, get):
    download_error = None
    try:
        items = parse_calendar(get(BLS_ICS), today)
    except (OSError, ValueError) as exc:
        download_error = exc
        items = []
    covered = set()
    if items:
        covered = {item["date"][:7] for item in items}
    else:
        month = today.replace(day=1)
        for _ in range(3):
            url = BLS_CALENDAR.format(year=month.year, month=month.month)
            try:
                releases = parse_bls_schedule(get(url), month, url)
            except (OSError, ValueError):
                releases = []
            if releases:
                covered.add(month.strftime("%Y-%m"))
                items.extend(item for item in releases if item["date"] >= today.isoformat())
            month = (month+timedelta(days=32)).replace(day=1)
    if not items:
        items = fred_calendar(today, get)
    if not items:
        if download_error is not None:
            raise download_error
        raise ValueError("no matching upcoming BLS release")
    fetched_days = {(entry["date"], entry["zh"]) for entry in items}
    aliases = {"CPI 消費者物價指數": "消費者物價指數", "PPI 生產者物價指數": "生產者物價指數"}
    retained = [e for e in data["calendar"] if e["source"] != "BLS" or (
        e["date"][:7] not in covered and (e["date"], aliases.get(e["zh"], e["zh"])) not in fetched_days)]
    by_id = {e["id"]: e for e in retained+items}
    data["calendar"] = sorted(by_id.values(), key=lambda e:(e["date"], e["time"]))
    return max(item["date"] for item in items), True


def merge_events(data, entries, today, refresh=False):
    cutoff = (today-timedelta(days=366)).isoformat()
    by_url = {e["url"]:e for e in data["events"]}
    for event in entries:
        if refresh or event["url"] not in by_url:
            by_url[event["url"]] = event
    data["events"] = sorted((e for e in by_url.values() if cutoff <= e["date"] <= today.isoformat()),key=lambda e:e["date"],reverse=True)


def bea_update(series):
    def collect(data, today, get):
        stamp, title, url = bea_release(get(BEA_RELEASES), series, today)
        cutoff = (today-timedelta(days=100 if series == "GDP" else 70)).isoformat()
        metrics = data["metrics"]
        if stamp < metrics.get("gdpRelease" if series == "GDP" else "pceRelease", ""):
            raise ValueError("BEA release older than the stored release")
        if series == "GDP":
            try:
                value, period = bea_gdp(get(url), title)
            except (OSError, ValueError):
                value, period = bea_gdp_product(get(BEA_GDP), title, stamp)
            metrics.update(gdpAnnualized=value, gdpPeriod=period, gdpRelease=stamp, gdpUrl=url)
            summary_en = f"BEA reported {period} real GDP growth of {value:+.1f}% at an annual rate."
            summary_zh = f"BEA 公布 {period} 實質 GDP 年化成長 {value:+.1f}%。"
            name_zh = "美國實質 GDP · " + period
            logic_en = "A growth release can change expectations for demand, profits and policy. Revisions can change the interpretation."
            logic_zh = "成長數據可能改變需求、企業獲利及貨幣政策預期。後續修正可能影響解讀。"
        else:
            period, (monthly, core_monthly, annual, core_annual) = bea_pce(get(url), title)
            metrics.update(pceMonth=period, pceRelease=stamp, pceUrl=url, pcePriceMoM=monthly,
                           corePcePriceMoM=core_monthly, pcePriceYoY=annual, corePcePriceYoY=core_annual)
            summary_en = f"The PCE price index for {period} moved {monthly:+.1f}% month over month and {annual:+.1f}% year over year. Core PCE was {core_annual:+.1f}% year over year."
            summary_zh = f"{period} PCE 物價指數月增率 {monthly:+.1f}%，年增率 {annual:+.1f}%，核心年增率 {core_annual:+.1f}%。"
            name_zh = "美國 PCE 物價指數 · " + period
            logic_en = "Persistent price pressure can affect policy expectations. Comparing core and headline series helps separate short-lived components."
            logic_zh = "持續物價壓力可能影響政策預期。分開看整體與核心指數，有助辨認短期成分。"
        event = dict(id="bea-"+series.lower()+"-"+stamp,date=stamp,kind="macro" if series=="GDP" else "inflation",
                     en=title, zh=name_zh, factEn=summary_en, factZh=summary_zh, logicEn=logic_en, logicZh=logic_zh,
                     source="BEA",url=url,stage=None,tickers=[])
        seed_id = "gdp-2026q3" if series == "GDP" else "pce-2026-10"
        data["events"] = [e for e in data["events"] if not (e["id"] == seed_id and e["date"] == stamp)]
        merge_events(data, [event], today, refresh=True)
        return stamp, stamp >= cutoff
    return collect


def sec_update(symbol):
    cik, issuer = ISSUERS[symbol]

    def collect(data, today, get):
        fact = sec_latest_quarter(get(SEC_FACTS+cik+".json"), cik, today)
        stamp, end = fact["filed"], fact["periodEnd"]
        usd, eps = fact["revenueUsd"], fact["dilutedEpsUsd"]
        report = dict(id="sec-"+symbol.lower()+"-"+fact["accession"],date=stamp,kind="earnings",
                      en=f"{issuer} SEC quarterly filing",zh=f"{issuer} 向 SEC 申報季度財報",
                      factEn=f"Quarter ended {end}: GAAP revenue USD {usd/1e9:,.2f} billion, diluted EPS USD {eps:.2f}. This is the filing date.",
                      factZh=f"季度截止 {end}。GAAP 營收 {usd/1e8:,.2f} 億美元，稀釋每股盈餘 {eps:.2f} 美元。事件日期為申報日。",
                      logicEn="Reported results describe the quarter. Market reaction also depends on prior expectations and the release time.",
                      logicZh="財報反映該季度。市場反應還須對照事前預期與實際公布時間。",
                      source="SEC EDGAR",url=fact["url"],stage=None,tickers=[symbol],financials=fact)
        merge_events(data,[report],today,refresh=True)
        return stamp, (today-date.fromisoformat(stamp)).days <= 125
    return collect


def issuer_update(symbol):
    _, name = ISSUERS[symbol]

    def collect(data, today, get):
        fact = issuer_quarter(symbol, today, get)
        stamp, period = fact["published"], fact["periodEnd"]
        if any(f.get("published") and f["periodEnd"] > period for event in data["events"]
               if symbol in event["tickers"] and (f := event.get("financials"))):
            raise ValueError("issuer index returned an older quarter")
        if not any(e.get("financials", {}).get("filed") and e["financials"]["periodEnd"] >= period
                   for e in data["events"] if symbol in e["tickers"]):
            usd, eps = fact["revenueUsd"], fact["dilutedEpsUsd"]
            event = dict(id=f"issuer-{symbol.lower()}-{period}", date=stamp, kind="earnings",
                         en=f"{name} quarterly results", zh=f"{name} 公布季度財報",
                         factEn=f"Quarter ended {period}: reported revenue USD {usd/1e9:,.2f} billion and GAAP diluted EPS USD {eps:.2f}. This is the announcement date.",
                         factZh=f"季度截止 {period}。公司公布營收 {usd/1e8:,.2f} 億美元，稀釋每股盈餘 {eps:.2f} 美元（GAAP）。事件日期為公司公告日。",
                         logicEn="Compare the issuer's report with prior expectations before interpreting market reactions.",
                         logicZh="解讀市場反應時，可將公司公布的數字與公告前的市場預期比較。",
                         source=name, url=fact["url"], stage=None, tickers=[symbol], financials=fact)
            data["events"] = [e for e in data["events"] if e["id"] != event["id"]]
            merge_events(data, [event], today, refresh=True)
        print(f"{symbol} issuer quarter {period}: revenue USD {fact['revenueUsd']:,}, diluted EPS USD {fact['dilutedEpsUsd']:.2f}")
        return stamp, (today-date.fromisoformat(stamp)).days <= 125
    return collect


def add_reviewed_earnings(data, today):
    reports = json.loads(ISSUER_REPORTS.read_text(encoding="utf-8"))
    release_dates = []
    for symbol, report in reports.items():
        stamp, period = date.fromisoformat(report["published"]), date.fromisoformat(report["periodEnd"])
        if not period <= stamp <= today or (today-stamp).days > 125:
            continue
        if any(e.get("financials", {}).get("periodEnd", "") >= report["periodEnd"]
               and symbol in e["tickers"] for e in data["events"]):
            continue
        name, revenue, eps = report["issuer"], report["revenueBillions"], report["dilutedEps"]
        event = dict(
            id=f"issuer-{symbol.lower()}-{period.isoformat()}", date=stamp.isoformat(), kind="earnings",
            en=f"{name} quarterly results", zh=f"{name} 公布季度財報",
            factEn=f"Quarter ended {period}: revenue USD {revenue} billion and diluted GAAP EPS USD {eps:.2f}.",
            factZh=f"季度截止 {period}。營收 {float(revenue)*10:,.2f} 億美元，GAAP（美國一般公認會計原則）稀釋每股盈餘 {eps:.2f} 美元。",
            logicEn="Compare the issuer's report with prior market expectations before interpreting market reactions.",
            logicZh="解讀市場反應時，可將公司公布的數字與公告前的市場預期比較。",
            source=name, url=report["url"], stage=None, tickers=[symbol],
        )
        data["events"] = [e for e in data["events"] if not (
            symbol in e["tickers"] and e["date"] == stamp.isoformat() and e["source"] == name)]
        merge_events(data, [event], today, refresh=True)
        release_dates.append(stamp.isoformat())
    return max(release_dates, default=None)


SOURCES = (("U.S. Treasury", treasury_update), ("BLS", bls_update), ("Federal Reserve", fed_update),
           ("Federal Register", trade_update), ("BLS Calendar", calendar_update),
           ("BEA GDP", bea_update("GDP")), ("BEA PCE", bea_update("PCE")),
           *((f"SEC {symbol}", sec_update(symbol)) for symbol in ISSUERS),
           *((f"{symbol} investor relations", issuer_update(symbol)) for symbol in ISSUERS))


EVENT_KINDS = {"macro", "fed", "rates", "trade", "inflation", "earnings", "tech"}
POLICY_STAGES = {None, "rumor", "proposed", "announced", "scheduled", "effective", "delayed",
                 "suspended", "exempted", "withdrawn", "under_litigation", "undetermined"}
HEALTH_STATES = {"ok", "snapshot", "stale", "unavailable", "rate_limited"}
PUBLIC_SOURCE_HOSTS = HOSTS | {"bea.gov", "www.bea.gov", "www.ustr.gov", "ustr.gov",
                              "nvidianews.nvidia.com", "www.sec.gov", "data.sec.gov",
                              "www.apple.com", "www.microsoft.com", "abc.xyz"}


def require_text(value, path):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(path + " must be nonempty text")


def require_date(value, path):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError(path + " must be an ISO date")
    return date.fromisoformat(value)


def require_month(value, path):
    require_date(value + "-01" if isinstance(value, str) else value, path)


def require_number(value, path, minimum=-100, maximum=100):
    if value is None:
        return
    if type(value) not in (int, float) or not math.isfinite(value) or not minimum <= value <= maximum:
        raise ValueError(path + " must be a finite number in range or null")


def require_utc(value, path):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", value):
        raise ValueError(path + " must be a UTC timestamp")
    return datetime.fromisoformat(value[:-1] + "+00:00")


def validate_metrics(metrics, as_of):
    if not isinstance(metrics, dict):
        raise ValueError("metrics must be an object")
    for key in ("month", "unemploymentMonth"):
        if key == "month" or key in metrics:
            require_month(metrics.get(key), "metrics." + key)
            if metrics[key] > as_of[:7]:
                raise ValueError("future economic reference period")
    for key, bounds in {
        "cpiMoM": (-100, 100), "coreCpiMoM": (-100, 100), "cpiYoY": (-100, 100),
        "unemployment": (0, 100), "fedLow": (0, 25), "fedHigh": (0, 25),
    }.items():
        if key not in metrics:
            raise ValueError("missing metrics." + key)
        require_number(metrics[key], "metrics." + key, *bounds)
    for key in ("coreCpiYoY", "gdpAnnualized", "pcePriceMoM", "pcePriceYoY", "corePcePriceMoM", "corePcePriceYoY"):
        if key in metrics:
            require_number(metrics[key], "metrics." + key)
    low, high = metrics["fedLow"], metrics["fedHigh"]
    if (low is None) != (high is None) or (low is not None and low > high):
        raise ValueError("invalid Federal Reserve target range")
    if "pceMonth" in metrics:
        require_month(metrics["pceMonth"], "metrics.pceMonth")
        if metrics["pceMonth"] > as_of[:7]:
            raise ValueError("future PCE reference period")
    if "gdpPeriod" in metrics and not re.fullmatch(r"\d{4}Q[1-4]", metrics["gdpPeriod"]):
        raise ValueError("invalid GDP reference quarter")
    for key in ("gdpRelease", "pceRelease"):
        if key in metrics:
            require_date(metrics[key], "metrics." + key)
            if metrics[key] > as_of:
                raise ValueError("future BEA release")
    for key in ("gdpUrl", "pceUrl"):
        if key in metrics:
            check_url(metrics[key], {"www.bea.gov", "bea.gov"})
    if "fedSource" in metrics:
        check_url(metrics["fedSource"], {"www.federalreserve.gov"})


def validate_entries(entries, kind, as_of):
    if not isinstance(entries, list):
        raise ValueError(kind + " must be an array")
    seen = set()
    for row in entries:
        if not isinstance(row, dict):
            raise ValueError(kind + " rows must be objects")
        for key in ("id", "en", "zh", "source", "url"):
            require_text(row.get(key), kind + "." + key)
        if row["id"] in seen:
            raise ValueError("duplicate publication id")
        seen.add(row["id"])
        check_url(row["url"], PUBLIC_SOURCE_HOSTS)
        require_date(row.get("date"), kind + ".date")
        if row.get("kind") not in EVENT_KINDS:
            raise ValueError("unsupported event category")
        if kind == "calendar":
            value = row.get("time")
            if not isinstance(value, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
                raise ValueError("invalid Eastern release time")
            if row.get("verification") not in (None, "feed", "fred"):
                raise ValueError("invalid calendar verification method")
            if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", row["id"]):
                raise ValueError("invalid calendar release ID")
            continue
        if row["date"] > as_of:
            raise ValueError("future event")
        for key in ("factEn", "factZh", "logicEn", "logicZh"):
            require_text(row.get(key), "events." + key)
        if row.get("stage") not in POLICY_STAGES:
            raise ValueError("unsupported policy status")
        tickers = row.get("tickers")
        if not isinstance(tickers, list) or any(not isinstance(ticker, str) or not ticker.strip() for ticker in tickers):
            raise ValueError("events.tickers must be an array of nonempty strings")
        if "financials" in row:
            f = row["financials"]
            if not isinstance(f, dict):
                raise ValueError("invalid earnings facts")
            period_end = require_date(f.get("periodEnd"), "financials.periodEnd")
            sec = f.get("filed") is not None
            expected = "filed" if sec else "published"
            if (f.get(expected) != row["date"] or period_end.isoformat() > row["date"] or f.get("url") != row["url"]
                    or row["kind"] != "earnings" or (sec and row["source"] != "SEC EDGAR")
                    or (not sec and (len(tickers) != 1 or ISSUERS.get(tickers[0], (None, None))[1] != row["source"]))):
                raise ValueError("earnings facts do not match the original report")
            require_number(f.get("revenueUsd"), "financials.revenueUsd", 0, 1e15)
            require_number(f.get("dilutedEpsUsd"), "financials.dilutedEpsUsd", -1e6, 1e6)
            if f.get("revenueUsd") is None or f.get("dilutedEpsUsd") is None:
                raise ValueError("missing earnings numeric fact")
        if "publishedAt" in row:
            stamp = require_utc(row["publishedAt"], "events.publishedAt")
            if stamp.astimezone(ZoneInfo("America/New_York")).date().isoformat() != row["date"]:
                raise ValueError("event date differs from the publication timestamp")


def validate_health(health):
    if not isinstance(health, list):
        raise ValueError("health must be an array")
    seen = set()
    for row in health:
        if not isinstance(row, dict):
            raise ValueError("source health rows must be objects")
        source = row.get("source")
        require_text(source, "health.source")
        if source in seen or row.get("status") not in HEALTH_STATES:
            raise ValueError("duplicate source or unsupported health status")
        seen.add(source)
        stamp = row.get("date")
        if isinstance(stamp, str) and re.fullmatch(r"\d{4}-\d{2}", stamp):
            require_month(stamp, "health.date")
        elif stamp != "—":
            require_date(stamp, "health.date")
        for key in ("checkedAt", "lastSuccessfulAt"):
            if key in row:
                require_utc(row[key], "health." + key)


def validate(data):
    if not isinstance(data, dict) or type(data.get("schema")) is not int or data["schema"] != 1:
        raise ValueError("unsupported dataset schema")
    if type(data.get("snapshot")) is not bool:
        raise ValueError("snapshot must be boolean")
    require_date(data.get("asOf"), "asOf")
    for key in ("checkedAt", "lastSuccessfulAt"):
        if key in data:
            require_utc(data[key], key)
    rows = data.get("treasury")
    if not isinstance(rows, list):
        raise ValueError("treasury must be an array")
    previous = ""
    for row in rows:
        if not isinstance(row, list) or len(row) != 4:
            raise ValueError("invalid Treasury row")
        require_date(row[0], "treasury.date")
        if not previous < row[0] <= data["asOf"]:
            raise ValueError("unordered, duplicate, or future Treasury observation")
        previous = row[0]
        for number in row[1:]:
            require_number(number, "treasury.yield")
    validate_metrics(data.get("metrics"), data["asOf"])
    validate_entries(data.get("events"), "events", data["asOf"])
    validate_entries(data.get("calendar"), "calendar", data["asOf"])
    validate_health(data.get("health"))
    json.dumps(data, allow_nan=False)


SCOPES = {
    "full": tuple(source for source, _ in SOURCES),
    "news": ("Federal Reserve", "Federal Register", "BLS Calendar", "BEA GDP", "BEA PCE"),
    "market": ("U.S. Treasury", "BLS", "BEA GDP", "BEA PCE"),
    "analysis": (),
}


def iso_utc(now):
    return now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def update(seed, today, get=fetch, scope="full", now=None):
    result = deepcopy(seed)
    health = {row["source"]: row for row in seed["health"]}
    successful = 0
    checked_at = iso_utc(now or datetime.now(timezone.utc))
    for source, collector in SOURCES:
        if source not in SCOPES[scope]:
            continue
        candidate = deepcopy(result)
        candidate["asOf"] = max(seed["asOf"], today.isoformat())
        previous = health.get(source, {})
        try:
            stamp, fresh = collector(candidate, today, get)
            current = {"source": source, "status": "ok" if fresh else "stale",
                       "date": stamp, "checkedAt": checked_at, "lastSuccessfulAt": checked_at}
            candidate["health"] = list({**health, source: current}.values())
            validate(candidate)
        except (OSError, ValueError, KeyError, IndexError, TypeError, ET.ParseError, OverflowError) as exc:
            last = previous.get("date", "—")
            state = "rate_limited" if isinstance(exc, HTTPError) and exc.code == 429 else "stale" if last != "—" else "unavailable"
            health[source] = {**previous, "source": source, "status": state, "date": last, "checkedAt": checked_at}
            reason = f"HTTP {exc.code}" if isinstance(exc, HTTPError) else type(exc).__name__
            if source.endswith(" investor relations") and type(exc) is ValueError:
                reason += f": {exc}"
            print(f"{source} unavailable ({reason}); retained the last valid data if present", file=sys.stderr)
        else:
            result = candidate
            successful += 1
            health[source] = current
            print(source + " verified through " + stamp)
    if scope == "full" and successful:
        latest_issuer_date = add_reviewed_earnings(result, today)
        if latest_issuer_date:
            result["asOf"] = max(result["asOf"], latest_issuer_date)
            health["Issuer earnings"] = {"source": "Issuer earnings", "status": "snapshot", "date": latest_issuer_date}
            print("Reviewed issuer earnings available through " + latest_issuer_date)
        else:
            health.pop("Issuer earnings", None)
    result["health"] = list(health.values())
    if SCOPES[scope]:
        result["checkedAt"] = checked_at
    if successful:
        result.update(snapshot=False, lastSuccessfulAt=checked_at)
    validate(result)
    return result, successful


def save(path,data):
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=path.parent,delete=False) as handle:
        json.dump(data,handle,ensure_ascii=False,indent=2,allow_nan=False)
        handle.write("\n")
    os.replace(handle.name,path)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check",action="store_true",help="validate existing data without fetching")
    parser.add_argument("--file",type=Path,default=DATA)
    parser.add_argument("--scope",choices=SCOPES,default="full")
    options=parser.parse_args()
    seed=json.loads(options.file.read_text(encoding="utf-8"))
    validate(seed)
    if options.check:
        print("Dataset schema verified")
        return
    today=datetime.now(ZoneInfo("America/New_York")).date()
    if options.scope == "analysis":
        print("Data validated. The website rebuild recalculates the rules-based briefing from the last data.")
        return
    result, successful = update(seed,today,scope=options.scope)
    save(options.file,result)
    if successful:
        archive=options.file.parent/"archive"
        archive.mkdir(exist_ok=True)
        save(archive/(today.isoformat()+".json"),result)
        for old in archive.glob("????-??-??.json"):
            if old.stem < (today-timedelta(days=95)).isoformat():
                old.unlink()
    print(str(successful)+" of "+str(len(SCOPES[options.scope]))+" collectors succeeded")


if __name__ == "__main__":
    main()
