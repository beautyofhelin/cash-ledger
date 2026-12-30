# The Cash Ledger

![The Cash Ledger: five tech giants, operating cash versus capital spending, 2017 to the latest 12 months](docs/screenshot-hero.png)

A static, open-source explorer of how **366 large US-listed public companies** earn operating cash, fund capital spending, and reconcile total sources and uses of cash — built directly from official SEC EDGAR XBRL filings.

*Plain-English educational data tool. Not investment advice.*

## What It Shows

- **First-Screen Story — Big Five Cloud & Tech (2017 → Latest 12M):** Tracks how Microsoft (`MSFT`), Alphabet (`GOOGL`), Amazon (`AMZN`), Meta (`META`), and Oracle (`ORCL`) moved from spending **31.5%** of operating cash on capital spending in 2017 (**$42.0B** on **$133.2B** OCF) to **97.5%** in the latest 12 months (**$709.8B** on **$728.1B** OCF), with Amazon (**127.9%**) and Oracle (**184.2%**) spending more than they earned.
- **Honest Sources & Uses of Cash:** Because cash is fungible, capital spending can be funded by debt issuance, stock issuance, or existing cash balances — not just operating cash flow. Every company's Latest 12M balance reconciles to its SEC-reported net change in cash with an explicit *Other* residual.
- **Matched-Set Ratios Everywhere:** Aggregate ratios (Capital Spending / OCF, Stock Pay / OCF, Buybacks / OCF) strictly use matched numerator and denominator sets. Missing capital spending is labeled *Not extracted* (our extraction did not recover it, which does not mean the company failed to report it). Other missing metrics are labeled *Not reported*. Neither is treated as zero.
- **Strict Freshness Cutoff (`2026-06-30`):** The default Latest 12M cohort (**272 current non-financials**, period ends `2026-08-28` to `2026-12-03`) excludes older annual-only filings (32 companies, mostly foreign `20-F` filers), which are shown in a separate cohort.
- **Visible SEC Filing Arithmetic:** Every company dossier displays the exact `FY + Current YTD − Prior YTD = Latest 12M` (or direct 12M `10-Q`) arithmetic with clickable `sec.gov` filing links.

## Quick Start

```bash
# Run offline unit and dataset integrity tests
npm test

# Serve the static site locally (http://127.0.0.1:4189)
npm run serve

# One-command full SEC bulk download, build, and verification
npm run refresh
```

## Methodology & Data Integrity

- **Universe:** NYSE and Nasdaq Large Accelerated Filers (top 300 by annual revenue union top 250 by operating cash flow), excluding non-operating trusts and vehicles (`GBTC`, `BIPH`, `BBUC`). Filterable to US Domestic (`10-K`/`10-Q`) filers only.
- **Banks & Insurers (SIC 6000–6499):** Separated into their own cohort because operating cash flow includes customer deposits, loans, and trading books.
- **Custom & Lagging Inline XBRL Recovery:** Where SEC `companyfacts.zip` lagged recent `10-Q` filings (17 domestic filings) or issuers reported capital spending under company-specific Inline XBRL extension tags, documented supplements in `lib/filing-supplements.json` recover the figures directly from official SEC filing HTML.
- **Capital Spending Definitions:** Where a company splits capital spending across several cash-flow lines, or reports it under a company-specific tag, the lines are summed as documented in `lib/filing-supplements.json` (`capitalSpendingDefinitions`). Each affected company page states what its capital spending covers. Examples: Valero includes deferred turnaround and catalyst costs and the consolidated Diamond Green Diesel venture; NextEra includes independent power investments and nuclear fuel; CNH includes equipment built for operating leases.
- **REITs:** For the five REITs (American Tower, Prologis, Simon Property Group, Equinix, Realty Income), capital spending includes cash paid to buy, develop and improve real estate, including property acquisitions shown on the cash-flow statement. Because that mixes property purchases with ordinary capital spending, the headline capital-spending total and ratio leave REITs out: **$1.52T, 48.3% of matched operating cash across 267 companies**. Including the five REITs it is **$1.54T, 48.6% across 272 companies**.
- **Two Operating Cash Totals:** The Operating Cash Flow card shows the net total, **$3.17T**, after subtracting the 6 companies whose operating cash was negative. Sources & Uses shows only positive operating cash as a source, **$3.18T**, and lists the negative amounts separately as operating cash deficits.
- **Chart Periods:** On the Big Five chart, 2017-2025 are fiscal years. The dashed last segment leads to the latest 12 months, which overlaps fiscal 2025. The five companies close their fiscal years on different dates.
- **Accounting Caveats:** Not all capital spending at the Big Five is AI (Amazon includes retail warehouses and fulfillment, and all five include maintenance). Cross-company comparisons are also affected by finance leases (e.g., Microsoft) and customer prepayments (e.g., Oracle).

## License

MIT
