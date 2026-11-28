"""Fetch and publish verified public data. A failed feed retains its last good records."""
from copy import deepcopy
from datetime import date, datetime, timedelta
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

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public/data/market.json"
TREASURY = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml"
BLS = "https://api.bls.gov/publicAPI/v1/timeseries/data/"
FED = "https://www.federalreserve.gov/feeds/press_monetary.xml"
BLS_ICS = "https://www.bls.gov/schedule/news_release/bls.ics"
FR = "https://www.federalregister.gov/api/v1/documents.json"
HOSTS = {"home.treasury.gov", "api.bls.gov", "www.bls.gov", "www.federalreserve.gov", "www.federalregister.gov"}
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
    request = Request(check_url(url, HOSTS), headers={"User-Agent": "MarketLens AI public research dashboard/1.0"})
    opener = build_opener(RestrictedRedirect())
    for attempt in range(3):
        try:
            with opener.open(request, timeout=18) as response:
                data = response.read(MAX_BODY + 1)
        except HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise
            retry_after = exc.headers.get("Retry-After", "")
            time.sleep(min(12, int(retry_after)) if retry_after.isdecimal() else 2 ** attempt)
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
        else:
            if len(data) > MAX_BODY:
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
    data["metrics"].update(
        month=month, unemploymentMonth=unemployment_month,
        cpiMoM=round_rate(series["cpi"].get(month), series["cpi"].get(past)),
        coreCpiMoM=round_rate(series["core"].get(month), series["core"].get(past)),
        cpiYoY=round_rate(series["unadjusted"].get(month), series["unadjusted"].get(year_ago)),
        coreCpiYoY=round_rate(series["core_unadjusted"].get(month), series["core_unadjusted"].get(year_ago)),
        unemployment=series["unemployment"][unemployment_month])
    if month == "2026-10":
        data["metrics"].update(cpiYoY=None, coreCpiYoY=None)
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
        published = parsedate_to_datetime(stamp).astimezone(ZoneInfo("America/New_York")).date().isoformat()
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
                          source="Federal Reserve", url=target, stage=None, tickers=[]))
    if not found:
        raise ValueError("no recognized Fed release")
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


def parse_calendar(raw, today):
    text = re.sub(r"\r?\n[ \t]", "", raw.decode("utf-8-sig"))
    groups = re.findall(r"BEGIN:VEVENT\r?\n(.*?)\r?\nEND:VEVENT",text,re.S)
    if not groups:
        raise ValueError("unrecognized BLS calendar")
    names = [
        ("Consumer Price Index","消費者物價指數","inflation"),
        ("Employment Situation","美國就業報告","macro"),
        ("Producer Price Index","生產者物價指數","inflation"),
        ("Job Openings and Labor Turnover","JOLTS 職缺報告","macro"),
    ]
    out = []
    for group in groups:
        start = re.search(r"^DTSTART(?:;TZID=America/New_York)?:(\d{8}T\d{6}Z?)\s*$",group,re.M)
        summary = re.search(r"^SUMMARY[^:]*:([^\r\n]+)",group,re.M)
        if not start or not summary:
            continue
        instant = datetime.strptime(start[1].removesuffix("Z"),"%Y%m%dT%H%M%S")
        if start[1].endswith("Z"):
            instant=instant.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo("America/New_York"))
        stamp=instant.date().isoformat()
        if not today <= instant.date() <= today+timedelta(days=180):
            continue
        for title, zh, kind in names:
            if summary[1].startswith(title):
                out.append(dict(id="bls-"+title.split()[0].lower()+"-"+stamp,date=stamp,time=instant.strftime("%H:%M"),
                                kind=kind,en=title,zh=zh,source="BLS",url="https://www.bls.gov/schedule/news_release/"))
                break
    return out


def calendar_update(data,today,get):
    items=parse_calendar(get(BLS_ICS),today)
    if not items:
        raise ValueError("no matching upcoming BLS release")
    data["calendar"] = sorted([e for e in data["calendar"] if e["source"]!="BLS"]+items,key=lambda e:(e["date"],e["time"]))
    return today.isoformat(), True


def merge_events(data, entries, today, refresh=False):
    cutoff = (today-timedelta(days=366)).isoformat()
    by_url = {e["url"]:e for e in data["events"]}
    for event in entries:
        if refresh or event["url"] not in by_url:
            by_url[event["url"]] = event
    data["events"] = sorted((e for e in by_url.values() if cutoff <= e["date"] <= today.isoformat()),key=lambda e:e["date"],reverse=True)


SOURCES = (("U.S. Treasury", treasury_update), ("BLS", bls_update), ("Federal Reserve", fed_update),
           ("Federal Register", trade_update), ("BLS Calendar", calendar_update))


def validate(data):
    if data.get("schema") != 1 or parse_day(data["asOf"]) != data["asOf"]:
        raise ValueError("invalid schema/date")
    dates = [row[0] for row in data["treasury"]]
    if dates != sorted(set(dates)):
        raise ValueError("duplicate or unordered Treasury observation")
    if any(parse_day(d)!=d or d>data["asOf"] for d in dates):
        raise ValueError("invalid observation date")
    for row in data["treasury"]:
        if len(row)!=4 or any(n is not None and (not isinstance(n,(float,int)) or not math.isfinite(n) or abs(n)>100) for n in row[1:]):
            raise ValueError("invalid Treasury row")
    allowed = HOSTS | {"bea.gov","www.bea.gov","www.ustr.gov","ustr.gov","nvidianews.nvidia.com"}
    for key in ("events","calendar"):
        entries=data[key]
        if len({row["id"] for row in entries})!=len(entries):
            raise ValueError("duplicate publication id")
        for row in entries:
            check_url(row["url"],allowed)
            if parse_day(row["date"])!=row["date"] or not row["en"] or not row["zh"]:
                raise ValueError("invalid event")
            if key=="events" and row["date"]>data["asOf"]:
                raise ValueError("future event")
    json.dumps(data, allow_nan=False)


SCOPES = {
    "full": tuple(source for source, _ in SOURCES),
    "news": ("Federal Reserve", "Federal Register", "BLS Calendar"),
    "market": ("U.S. Treasury", "BLS"),
    "analysis": (),
}


def update(seed, today, get=fetch, scope="full"):
    result = deepcopy(seed)
    health = {row["source"]:row for row in seed["health"]}
    successful = 0
    for source, collector in SOURCES:
        if source not in SCOPES[scope]:
            continue
        candidate = deepcopy(result)
        try:
            stamp, fresh = collector(candidate,today,get)
        except (OSError,ValueError,KeyError,IndexError,TypeError,ET.ParseError) as exc:
            last = health.get(source,{}).get("date","—")
            health[source] = dict(source=source,status="stale" if last!="—" else "unavailable",date=last)
            print(source+" unavailable ("+type(exc).__name__+")",file=sys.stderr)
        else:
            result = candidate
            successful += 1
            health[source] = dict(source=source,status="ok" if fresh else "stale",date=stamp)
            print(source+" verified through "+stamp)
    result["health"] = list(health.values())
    if successful:
        result.update(asOf=max(seed["asOf"],today.isoformat()),snapshot=False)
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
