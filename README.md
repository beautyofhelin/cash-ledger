# The Cash Ledger

Follow every **$1 of operating cash** across **369 large US-listed companies** — how much goes into buildings, equipment, and AI data centers (capital spending), how much goes to employee stock pay, how much goes to share buybacks and dividends, and how much is left over.

Every figure is parsed directly from U.S. SEC EDGAR XBRL primary filings and links straight to the official `sec.gov` 10-K, 10-Q, or 20-F document where it was reported.

> **Not investment advice.** This project is for factual research and data-engineering study only. Annual 10-K and 20-F figures are audited; quarterly 10-Q and trailing-12-month (Latest 12M) interim figures are unaudited. Always verify numbers against the linked official SEC filings.

## What You Can Explore

1. **Follow Every Dollar (Interactive Cash-Flow River, 2017 &rarr; Latest 12M)** — Watch sectors and top companies flow into total cash earned and split into capital spending, share buybacks, cash dividends, and retained cash (with employee stock pay called out separately as non-cash dilution). Switch instantly between **All Non-Financials (306)**, **5 AI Hyperscalers**, individual sectors, or **Banks & Insurers (63)**, and press **Play** to scrub from audited FY 2017 through Latest 12M. On phones, the page switches to a dedicated mobile dollar-flow card layout rather than shrinking the desktop chart.
2. **Cash Territory Map** — Proportional squarified sector treemap sized by cash earned and colored by percentage reinvested into capital spending.
3. **Company Ledger** — Sortable and filterable table across all 369 companies with presets for companies reinvesting >100% of cash earned, companies whose cash left over flips negative after stock pay, banks/insurers, foreign 20-F filers, and companies with detected SEC `companyfacts` filing lags.
4. **Buybacks & Share Count (2020 &rarr; Latest)** — Compares cumulative cash spent on share buybacks against cumulative stock-based pay and split-adjusted diluted share count change. Doubtful XBRL share-unit scaling mismatches are shown as missing (`—`).
5. **Company Dossiers (`#company/TICKER`) & Share Cards (`#share/TICKER`)** — Plain-English summary, audited annual history, filing-revision links, exact XBRL provenance receipts, and a clean shareable single-company snapshot with source filing link and snapshot date.
6. **Plain English / Accounting Terms Toggle** — Switch every label between everyday English (*Cash Earned*, *Reinvested in Gear & Buildings*, *Cash Left Over*) and standard accounting terms (*OCF*, *Capex*, *FCF*, *SBC*).

## Universe Selection Rule (Reproducible)

Snapshot date: **2026-12-30**, built strictly from SEC EDGAR public bulk files (`company_tickers_exchange.json`, `companyfacts.zip`, `submissions.zip`):

1. Primary common-stock ticker listed on **NYSE** or **Nasdaq** in SEC `company_tickers_exchange.json` (first non-preferred/non-warrant ticker per CIK; `BRK-B` and `BF-B` preserved).
2. Classified by the SEC as a **Large Accelerated Filer** (public float &ge; $700M) in `submissions.zip`, preventing micro-cap XBRL unit-scaling errors from distorting the ranking.
3. Filed an SEC annual report (`10-K`, `10-K/A`, `20-F`, or `20-F/A`) with a fiscal year ending on or after `2024-10-01` reporting **USD Operating Cash Flow**.
4. Ranked within the **Top 300 by latest full-fiscal-year Revenue (USD)** **OR** **Top 250 by latest full-fiscal-year Operating Cash Flow (USD)** (cutoffs on 2026-12-30: Revenue &ge; $15.3B, OCF &ge; $2.7B).
5. **Predecessor CIK continuity:** ExxonMobil reorganized into holding company ExxonMobil Holdings Corp (`CIK 0002115436`) in mid-2026; merging predecessor `CIK 0000034088` preserves 2017–2025 10-Ks alongside Q2–Q3 2026 10-Qs.
6. **Banks, Brokers & Insurers (SIC 6000–6499):** Included with an explicit `isFinancial` flag (63 companies) and **excluded by default** from non-financial corporate cash-flow totals because lending, deposit, and trading-book swings dominate bank operating cash flow.

## Documented Data Exports

Static exports are generated on every build in `web/data/`:

- `web/data/cash-ledger-ttm.csv` — Latest 12M metrics for all 369 companies (`ticker`, `cik`, `name`, `exchange`, `sector`, `sic`, `is_financial`, `is_foreign_20f`, `currency`, `ttm_period_end`, `latest_form`, `latest_filed`, `ocf_method`, `unaudited_interim`, `ocf_usd`, `capex_usd`, `fcf_usd`, `sbc_usd`, `fcf_ex_sbc_usd`, `buybacks_usd`, `dividends_usd`, `da_usd`, `revenue_usd`, `net_income_usd`, `capex_pct_of_ocf`, `sbc_pct_of_ocf`, `sec_filing_url`).
- `web/data/cash-ledger-annual.csv` — Audited annual fiscal-year series (2017–2025) for all 369 companies.
- `web/data/index.json` — Compact JSON index powering the site (857 KB raw).
- `web/data/companies/{TICKER}.json` — Full per-company JSON with XBRL tag provenance, standalone quarters, split events, filing-lag notes, and filing revisions.

## Run Locally

Requires Node.js 20+ (zero external npm dependencies) and Python 3 (for reading SEC bulk zip archives).

```bash
# 1. Download SEC bulk files to /tmp/cash-ledger-bulk (override via CASH_LEDGER_BULK)
mkdir -p /tmp/cash-ledger-bulk
curl -H "User-Agent: CashLedger/2.0 (your@email.com)" -o /tmp/cash-ledger-bulk/company_tickers_exchange.json https://www.sec.gov/files/company_tickers_exchange.json
curl -H "User-Agent: CashLedger/2.0 (your@email.com)" -o /tmp/cash-ledger-bulk/companyfacts.zip https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip
curl -H "User-Agent: CashLedger/2.0 (your@email.com)" -o /tmp/cash-ledger-bulk/submissions.zip https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip

# 2. Rebuild web/data/ JSON and CSV files
npm run build

# 3. Run parser, regression, and dataset-integrity tests
npm test

# 4. Serve the static site locally
npm run serve
```

## Method & Known Limits

- **Audited vs. unaudited:** Annual 2017–2025 series strictly use annual `10-K`/`20-F` filings (audited). Latest 12M (TTM) uses `FY + Current YTD - Prior-Year YTD` or directly reported 10-Q 12-month trailing lines (labeled `Direct 12M (10-Q, unaudited)`).
- **Period-end transparency:** Every aggregate total states its exact company count and period-end date range. Use the **FY 2025** slider position for standardized full-year totals.
- **Missing vs. zero:** Companies that report capital spending or stock pay only under company-specific custom extension tags (or omit them) display `—` rather than `$0`.
- **SEC `companyfacts` ingestion lags:** When SEC `submissions.zip` shows a newer 10-K/10-Q/20-F than `companyfacts.zip` has ingested (for example NextEra Energy `NEE` and Duke Energy `DUK`), the company is flagged with a `LAG` badge and a direct link to the newer filing.

## License

MIT License — see [`LICENSE`](./LICENSE).
