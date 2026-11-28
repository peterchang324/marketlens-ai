# Sources and methodology

Sources reviewed on November 27, 2026. Stored snapshots carry the observation or release date. Data supplied by each source has different latency.

| Source and endpoint | Use | Authentication | Display and storage | Last reviewed |
| --- | --- | --- | --- | --- |
| [U.S. Treasury Treasury XML](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed) | 2Y, 10Y and 30Y constant-maturity yields, business days | None | Official U.S. government numeric data with source attribution | 2026-11-27 |
| [BLS public data API v1](https://www.bls.gov/bls/api_features.htm) | Monthly seasonally adjusted CPI and unemployment, and unadjusted CPI year-over-year | None. Bounded to five series per run | BLS public numeric data with source attribution | 2026-11-27 |
| [BLS calendar](https://www.bls.gov/help/hlpiCAL.htm) | Scheduled CPI, PPI, job openings and employment releases | None | Links and release metadata | 2026-11-27 |
| [Federal Reserve monetary RSS](https://www.federalreserve.gov/feeds/feeds.htm) | FOMC statement and minutes discovery, extraction of target range | None | Release dates, links and limited original summaries | 2026-11-27 |
| [Federal Register API](https://www.federalregister.gov/developers/documentation/api/v1) | USTR document metadata, trade-related proposals and final notices | None | Government publication dates, titles and authoritative links | 2026-11-27 |
| [BEA current releases](https://www.bea.gov/news/current-releases) and [release schedule](https://www.bea.gov/news/schedule) | Real GDP annualized growth, monthly PCE price index, core PCE and scheduled release dates | None for public pages | Factual figures, original paraphrases and release links | 2026-11-28 |
| [SEC EDGAR company facts](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) | GAAP quarterly revenue and diluted EPS from the same 10-Q filing, for NVDA, MSFT, AAPL and GOOGL | Public endpoint, identified User-Agent | Issuer-reported figures and linked filings | 2026-11-28 |
| [USTR](https://ustr.gov/) | Curated original Section 301 announcement | None | Original paraphrase and official link | 2026-11-27 |
| [NVIDIA Investor Relations](https://investor.nvidia.com/) | Curated fiscal earnings fact for AI and earnings views | None | Limited factual figures and issuer link. No article text is stored | 2026-11-27 |
| [NYSE schedule](https://www.nyse.com/trade/hours-calendars) | 2026 and 2027 calendar status for the regular stock session | None | Schedule facts and link | 2026-11-27 |
| [S&P DJI terms](https://www.spglobal.com/spdji/en/documents/legal/dow-jones-indexes-terms-conditions.pdf), Nasdaq, Cboe and other market providers | External research links | Provider specific | Links only. No quote extraction or republication | 2026-11-27 |

No source data is sent to a model. The rule-based brief calculates the latest Treasury move, lists recent official announcements and identifies mechanisms as conditional. A change in yields across consecutive official observations is `(current − previous) × 100` basis points. Period falls and rebounds use ordered observations within the selected window. The curve spread uses two maturities on the same date. A year-over-year CPI comparison uses matching unadjusted monthly periods. Missing comparisons remain null, including October 2026. Chart annotations match publication and observation dates. Daily data cannot establish which came first within the day.

The collector uses HTTPS, bounded response sizes, allowlisted source hosts and atomic writes. No-paywall collections are limited to source families documented above. With one provider down the previous valid records are kept for that provider. A successful fetch with old observations can still be classified as stale. Official records can be corrected by updating their canonical entry and linking the original revision. The current UI does not show a dedicated correction audit log.

The starter calendar includes reviewed FOMC and BEA dates. Only the selected BLS calendar series refresh automatically. The site includes no real-time securities feed, consensus-based surprise scores, market sentiment index, licensed sector heatmap or automated equity rebound attribution. Company announcements are identified as issuer-reported. Daily market-driver attribution requires reliable price movements and independent contemporaneous evidence.
