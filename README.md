# MarketLens AI

**Understand the market. Not just the price.**

MarketLens AI is a bilingual research dashboard for U.S. financial markets and macroeconomics. The overview brings a rules-based brief, official Treasury yields and scheduled releases together. Every event links to its primary release and distinguishes facts from a conditional economic interpretation.

## Open the dashboard

[GitHub Pages](https://peterchang324.github.io/marketlens-ai/) · [繁體中文操作說明](docs/zh-TW.md) · [Sources and methodology](docs/methodology.md)

[Desktop dark](https://peterchang324.github.io/marketlens-ai/screenshots/desktop-dark.png) · [Desktop light](https://peterchang324.github.io/marketlens-ai/screenshots/desktop-light.png) · [Mobile](https://peterchang324.github.io/marketlens-ai/screenshots/mobile-dark.png)

## What you can use

- Treasury cards for the 2-year and 10-year constant-maturity yields and their spread. The chart supports 2Y, 10Y, 30Y and calendar windows from seven days to one year, with a data table.
- Custom-period Treasury analysis with first/last readings, yield changes, falls and rebounds in basis points, and clickable markers where observation and release dates coincide.
- Daily brief with official links and Markdown download, searchable event timeline and table, and dedicated Fed, inflation, Treasury, trade, earnings and AI topics.
- Upcoming events in Eastern, Central, Taipei or UTC time, with countdowns, date filters and per-event calendar export.
- Traditional Chinese and English, light/dark/system themes, and a browser-local watchlist.
- A source registry, data-health view, five educational explainers and official links to equities, volatility, sectors, foreign exchange and commodities.
- [S&P 500 and stock heatmap](https://peterchang324.github.io/marketlens-ai/#sectors) embeds the SPY ETF chart and the sector-grouped S&P 500 component heatmap. A link opens the SPX index quote at TradingView. Free embedded quotes can be delayed.

The historical starter snapshot is dated November 27, 2026. The dashboard separates observation dates, release dates and feed check times. Data status reports the stored coverage and last recorded check or success per feed.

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

To fetch current source data, run `python3 pipeline/update.py` with internet access. Full updates use Poppler's `pdftotext` to read the official earnings PDF linked from Alphabet's financial reports feed. Set `MARKETLENS_SEC_CONTACT` to a monitored contact email for [SEC's required request identification](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). On GitHub, use a repository Actions secret of that name. The update preserves the last valid response for failed sources. Set `MARKETLENS_SCREENSHOTS` to a directory to keep local Playwright screenshots. The update stores up to 95 days of dated snapshots and roughly a year of observations/events. The live dashboard loads only the current JSON.

## Deployment and operation

1. Use a personal GitHub public repository on the Free plan. In **Settings → Pages**, choose **GitHub Actions** as the source.
2. Open **Actions → MarketLens update and Pages deployment → Run workflow**, or push application changes to `main`.
3. The workflow runs at 08:07, 09:07, 12:37 and 16:37 Eastern Time on weekdays and at 10:17 Eastern on weekend days. Early and midday jobs refresh news and calendars. The morning data and after-close runs refresh the full dataset. Open Run workflow to choose `full`, `news`, `market` or `analysis`. Analysis rebuilds the brief from previously saved data. GitHub can delay scheduled jobs and can stop them after 60 days of repository inactivity. Use **Actions → MarketLens update and Pages deployment → Enable workflow** to re-enable it.
4. If a source shows stale or unavailable, check the job's source-level log, review the provider's official release page and rerun the workflow. If the deployed snapshot is usable, it remains available while one provider fails.
5. No API key is needed in the default app. It uses Treasury, Federal Reserve, BLS and Federal Register endpoints, BEA releases and SEC EDGAR structured filings. Before mirroring a feed, record the display, retention and processing permissions and add collector validation.

## Portfolio description

**GitHub / LinkedIn:** Built MarketLens AI, a bilingual U.S. market intelligence dashboard using React and TypeScript, validated public-source data, interactive Treasury curves, an economic calendar, and uncertainty-aware market briefings. Developed a Python ETL workflow with source-specific fallback, validation and GitHub Pages deployment.

**Résumé:** Developed a bilingual market intelligence dashboard with React and TypeScript and a Python ETL pipeline for official economic releases and Treasury yields, including source attribution, historical filters, and automated validation.

## Coverage limits

The market page displays provider widgets. The stored research dataset uses public official sources and verified issuer releases. Market sentiment, equity rebound attribution, consensus expectations and market-implied policy odds need additional licensed or verified inputs. The daily briefing uses deterministic rules. See [methodology](docs/methodology.md) for coverage.


### Launch acceptance

| Status | Coverage |
| --- | --- |
| Automated checks | Seven browser widths from 320 to 1920 px, chart-date alignment, custom-period counts, chart marker keyboard interaction, Markdown download, watchlist persistence and calendar zones. Unit checks cover calculations, time zones, release parsing and source-specific fallback. |
| Data status | The dashboard shows actual provider attempts and successes. A correction audit trail and full error history are still open. |
| Scheduled operation | Eastern Time schedules and manual scopes are configured. Check the Actions history for observed run origins and provider responses. |
| Pending data rights or inputs | Guaranteed real-time equities data, stored price series for equity move attribution, breadth and sentiment measures, earnings consensus comparisons and rate-implied probabilities. |
| Pending implementation | Gemini, live AI Q&A, daily-brief PDF, PWA offline mode, systematic news clustering and a formal accessibility audit. |
