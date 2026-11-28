# MarketLens AI

**Understand the market. Not just the price.**

MarketLens AI is a bilingual research dashboard for U.S. financial markets and macroeconomics. The overview brings a rules-based brief, official Treasury yields and scheduled releases together. Every event links to its primary release and distinguishes facts from a conditional economic interpretation.

## Open the dashboard

[GitHub Pages](https://peterchang324.github.io/marketlens-ai/) · [繁體中文操作說明](docs/zh-TW.md) · [Sources and methodology](docs/methodology.md)

[Desktop dark](https://peterchang324.github.io/marketlens-ai/screenshots/desktop-dark.png) · [Desktop light](https://peterchang324.github.io/marketlens-ai/screenshots/desktop-light.png) · [Mobile](https://peterchang324.github.io/marketlens-ai/screenshots/mobile-dark.png)

## What you can use

- Treasury yield cards for the 2-year and 10-year constant-maturity yields and their spread. The interactive chart covers 2Y, 10Y and 30Y with 7, 14, 30 and 60 calendar-day ranges and an accessible data table.
- Daily brief, official-news view, searchable event timeline with a custom date range, and dedicated Fed, inflation, Treasury, trade, earnings and AI topics.
- Upcoming events in Eastern, Central, Taipei or UTC time, with per-event calendar export.
- Traditional Chinese and English, light/dark/system themes, and a browser-local watchlist.
- A source registry, data-health view, five educational explainers and official links to equities, volatility, sectors, foreign exchange and commodities.

The historical starter snapshot is verified through November 27, 2026. Individual observations have their own dates. November 25 is the most recent Treasury observation in that starter snapshot. A timestamp in this project is not a real-time quote.

## Architecture

```mermaid
flowchart TD
    U[Official publishers] --> F[Python collectors]
    F --> V[Normalize and validate]
    V --> J[JSON and dated archives]
    J --> R[React dashboard]
    R --> P[GitHub Pages]
```

React, TypeScript and Vite serve a static application. A Python standard-library pipeline runs on the standard hosted GitHub Actions runner. Node's built-in test runner checks financial functions. Python unittest checks normalization and partial failure. Playwright tests the built dashboard at desktop, tablet and mobile widths.

## Local setup

Requires Node 22+ and Python 3.9+. For GitHub's lock file use `npm ci`. If you are using the initial source before the first successful deployment, use `npm install`.

```sh
npm ci
npm run dev
npm test
python3 -m unittest discover -s tests
python3 pipeline/update.py --check
npm run build
npx playwright install chromium
npm run test:e2e
```

To fetch current source data, run `python3 pipeline/update.py` with internet access. The update preserves the last valid response for failed sources. Set `MARKETLENS_SCREENSHOTS` to a directory to keep local Playwright screenshots. The update stores up to 95 days of dated snapshots and roughly a year of observations/events. The live dashboard loads only the current JSON.

## Deployment and operation

1. Use a personal GitHub public repository on the Free plan. In **Settings → Pages**, choose **GitHub Actions** as the source.
2. Open **Actions → MarketLens update and Pages deployment → Run workflow**, or push application changes to `main`.
3. The workflow runs at 08:07, 09:07, 12:37 and 16:37 Eastern Time on weekdays and at 10:17 Eastern on weekend days. Early and midday jobs refresh news and calendars. The morning data and after-close runs refresh the full dataset. Open Run workflow to choose `full`, `news`, `market` or `analysis`. Analysis rebuilds the brief from previously saved data. GitHub can delay scheduled jobs and can stop them after 60 days of repository inactivity. Use **Actions → MarketLens update and Pages deployment → Enable workflow** to re-enable it.
4. If a source shows stale or unavailable, check the job's source-level log, review the provider's official release page and rerun the workflow. If the deployed snapshot is usable, it remains available while one provider fails.
5. No API key is needed in the default app. It uses public Treasury, Federal Reserve, BLS and Federal Register endpoints. Optional AI and licensed quotes are not configured. Do not add paid credentials to the free deployment. No billable provider is invoked by default. Link a new external asset from `src/domain.ts`. Before mirroring a feed, record the display, retention and processing permissions and add collector validation.

## Portfolio description

**GitHub / LinkedIn:** Built MarketLens AI, a bilingual U.S. market intelligence dashboard using React and TypeScript, validated public-source data, interactive Treasury curves, an economic calendar, and uncertainty-aware market briefings. Developed a Python ETL workflow with source-specific fallback, validation and GitHub Pages deployment.

**Résumé:** Developed a bilingual market intelligence dashboard with React and TypeScript and a Python ETL pipeline for official economic releases and Treasury yields, including source attribution, historical filters, and automated validation.

## Coverage limits

Equity and sector prices stay at their official providers. Market sentiment, rebound attribution, consensus expectations and market-implied policy odds need additional licensed or verified inputs. BEA, NVIDIA and the original USTR release shown in the starting snapshot were reviewed manually. The recurring collectors cover the sources listed in the registry. The daily briefing uses deterministic rules. A live AI chat and Gemini integration are outside the current implementation. Pending coverage and workflow behavior are documented in [methodology](docs/methodology.md).


### Launch acceptance

| Status | Coverage |
| --- | --- |
| Verified | Public deployment; Traditional Chinese and English; dark, light and system settings; responsive layout; seven automated viewport checks from 320 to 1920 px; chart series and date ranges; event search and source links; custom timeline dates; watchlist storage; calendar zone conversion; formulas and failure fallback. |
| Verified in the first deployed run | Treasury XML, BLS data API, Federal Reserve monetary RSS and Federal Register API. BLS calendar endpoint returned an HTTP error from the runner, so the site retained verified scheduled dates. |
| Configured | Eastern Time schedules and manual refresh modes. Future timer-triggered runs have not yet been observed. |
| Partial | Source-by-source health and observation dates. A dedicated error history, update timestamps to the minute and a correction audit trail are not implemented. Government policy stage is shown where published metadata supports it. |
| Pending data rights or inputs | In-site live equity and sector quotes, heatmaps, market-wide price-move or rebound attribution, breadth and sentiment measures, earnings consensus comparisons and rate-implied probabilities. |
| Pending implementation | Gemini validation and quotas, live AI Q&A, daily-brief PDF/Markdown export, PWA offline mode, systematic news clustering and a Lighthouse or formal WCAG conformance audit. |
