# The Cash Ledger

A forensic cash-flow, capital-spending, and share-dilution atlas for 58 major US-listed public companies, built straight from U.S. SEC EDGAR XBRL filings.

Every company reports Free Cash Flow, Buybacks, and Net Income. This tool puts the raw primary-filing numbers side by side — **Operating Cash Flow**, **Capital Expenditures**, **Stock-Based Compensation (SBC)**, **Depreciation & Amortization**, **Buybacks**, and **Long-Term Debt** — and links every single figure directly to the official `sec.gov` 10-K, 10-Q, or 20-F filing where it came from.

> **Not investment advice.** This project is for factual, educational, and data-engineering research only. It makes no buy/sell recommendations, price targets, or accusations. Always verify figures against the linked SEC filings.

## What You Can Explore

1. **Capex & SBC Gravity Atlas (2017 → TTM 2026)** — Interactive time-lapse map plotting **Capex as % of Operating Cash Flow** against **SBC as % of Operating Cash Flow**. Hit **Play** to watch the five major hyperscalers (Microsoft, Amazon, Alphabet, Meta, Oracle) move across the 100% capex-to-OCF wall between 2021 and late 2026.
2. **Forensic Ledger Table** — Sortable Trailing 12 Months (TTM) table across all 58 filers, with one-click filters for companies spending >75% of OCF on capex, companies whose positive Free Cash Flow flips negative once SBC is deducted, high-SBC software filers, and foreign `20-F` filers.
3. **The Buyback Mirage (2020 → Latest)** — Compares cumulative cash spent on share repurchases against cumulative SBC and actual **split-adjusted diluted share count change**, with SEC-detected stock splits called out explicitly.
4. **Company Dossiers (`#company/TICKER`)** — Direct shareable link for every company with a TTM Cash-Flow Bridge, 10-year Annual & de-cumulated Quarterly OCF-vs-Capex-vs-D&A chart, detected filing revisions, and an exact XBRL provenance receipt table.

## Run Locally

Requires Node.js 20+ (zero external npm dependencies).

```bash
# 1. Fetch primary SEC EDGAR companyfacts & submissions and rebuild web/data/ledger.json
npm run build

# 2. Run parser, YTD de-cumulation, TTM, split, and data-integrity tests
npm test

# 3. Serve the static site locally (works directly on GitHub Pages too)
npm run serve
# Open http://127.0.0.1:4189
```

Raw SEC EDGAR JSON responses are cached in `/tmp/cash-ledger-cache` (override via `CASH_LEDGER_CACHE`) with polite pacing (<6 req/sec) and a descriptive SEC contact header (override via `SEC_CONTACT_HEADER`).

## Method & Edge Cases Handled

- **Primary source only:** SEC EDGAR `data.sec.gov/api/xbrl/companyfacts` and `data.sec.gov/submissions`. No third-party financial aggregators.
- **YTD-to-standalone quarterly de-cumulation:** Most US companies report cash flows cumulatively year-to-date on Form 10-Q. Standalone quarters are computed via `Q2 = YTD6 − Q1`, `Q3 = YTD9 − YTD6`, and `Q4 = FY − YTD9`.
- **Trailing 12 Months (TTM):** Uses `Latest FY + Current YTD − Prior-Year Same-Length YTD` when interim 10-Qs follow the latest 10-K, falling back to 4 consecutive standalone quarters when YTD is absent.
- **Amended filings & quiet revisions:** Authoritative forms (`10-K`, `10-K/A`, `10-Q`, `10-Q/A`, `20-F`, `20-F/A`) are ordered by filing date with `/A` amendments taking precedence. Material same-tag revisions (≥1.5% and ≥$15M) are surfaced with links to both the original and revised filings.
- **Stock splits:** Detected directly from comparative prior-period share-count restatements across consecutive SEC filings and chained backward.
- **Foreign private issuers (`20-F`):** TSM, ASML, NVO, and SAP are parsed across `ifrs-full` and `us-gaap` namespaces using the currency of their most recent filing, displayed in their reported currency (`EUR`, `DKK`, `USD`), and excluded from USD-summed aggregates.

## Limits

- **No deposit-taking commercial banks:** Banks (such as JPM or BAC) are excluded because customer loan and deposit movements make standard operating cash flow non-comparable to industrial and technology companies.
- **Omitted line items:** When a company halts buybacks or does not break out immaterial capex on a 10-Q, the ledger displays `—` instead of inventing a zero.
- **Share count drivers:** Changes in diluted share count reflect buybacks, employee stock grants, IPOs, convertibles, and stock-funded acquisitions (such as Exxon/Pioneer or Chevron/Hess), not buybacks alone.
- **Revisions are not accusations:** Many detected same-tag revisions come from spin-offs and discontinued-operations reclassifications (e.g., GE's spin-offs of GE HealthCare and GE Vernova).

## Data & Credits

- Primary data: [U.S. Securities and Exchange Commission — EDGAR APIs](https://www.sec.gov/edgar/sec-api-documentation) (public domain U.S. government filings).
- License: MIT.
