// Objective, reproducible universe selection rules and SIC sector classification
// for large US-listed public companies built directly from SEC EDGAR public bulk files.

export const MAX_LATEST_AGE_CUTOFF = "2026-06-30";

export const BIG_FIVE_TICKERS = ["MSFT", "GOOGL", "AMZN", "META", "ORCL"];

export const EXCLUDED_NON_OPERATING_TICKERS = new Set([
  "GBTC", // Grayscale Bitcoin Trust ETF (spot commodity ETF, not an operating company)
  "BIPH", // Brookfield Infrastructure Partners subordinated notes ticker (non-common)
  "AMUB", // Non-common preferred/subsidiary vehicle
  "BBUC", // Paired-share private-equity corporate vehicle (Brookfield Business Corp)
]);

export const SELECTION_RULE = {
  version: "3.0",
  snapshotDate: "2026-12-30",
  maxLatestAgeCutoff: MAX_LATEST_AGE_CUTOFF,
  sources: [
    "https://www.sec.gov/files/company_tickers_exchange.json",
    "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip",
    "https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip",
  ],
  criteria: [
    "Primary common-stock ticker listed on NYSE or Nasdaq in SEC company_tickers_exchange.json (first non-preferred/non-warrant ticker per CIK; BRK-B and BF-B preserved).",
    "Excludes spot ETFs, grantor trusts (SIC 6221/6726/6722 with ETF or Trust in name), and non-common debt/paired-share vehicles (GBTC, BIPH, AMUB, BBUC).",
    "Classified by the SEC as a Large Accelerated Filer (public float >= $700M) in submissions.zip, preventing micro-cap XBRL unit-scaling errors.",
    "Filed an SEC annual report (10-K, 10-K/A, 20-F, or 20-F/A) with a fiscal year ending on or after 2024-10-01 reporting USD Operating Cash Flow.",
    "Ranked within the Top 300 by latest full-fiscal-year Revenue (USD) OR Top 250 by latest full-fiscal-year Operating Cash Flow (USD).",
    "Banks, insurers, and broker-dealers (SIC 6000-6499) are kept with an explicit isFinancial flag and excluded by default from non-financial corporate totals.",
    "Latest 12M aggregate totals include only companies with a period end on or after 2026-06-30 (within 6 months of the 2026-12-30 snapshot); annual-only 20-F and older filers are shown separately.",
  ],
  predecessorCiks: {
    "0002115436": "0000034088", // ExxonMobil 2026 holding-company reorganization
  },
  bigFiveCaveats: [
    "Capital spending for Microsoft, Alphabet, Amazon, Meta, and Oracle covers cloud data centers, networking, logistics/fulfillment warehouses, retail, and routine maintenance — not solely AI.",
    "Cash capital spending excludes non-cash finance leases (significant for data-center leases at Microsoft, Oracle, and Amazon) and does not separate customer cloud prepayments inside operating cash flow.",
  ],
};

export function isNonOperatingEntity(ticker, name, sicStr) {
  if (EXCLUDED_NON_OPERATING_TICKERS.has(ticker)) return true;
  const sic = Number(sicStr);
  if ((sic === 6221 || sic === 6726 || sic === 6722) && /\b(ETF|Trust)\b/i.test(name || "")) {
    return true;
  }
  return false;
}

export function classifySic(sicStr) {
  const sic = Number(sicStr);
  if (sic >= 6000 && sic <= 6299) {
    return { sector: "Banks & Brokers", isFinancial: true, financialType: "Bank / Broker-Dealer" };
  }
  if (sic >= 6300 && sic <= 6499) {
    return { sector: "Insurance", isFinancial: true, financialType: "Insurer" };
  }
  if (sic >= 6500 && sic <= 6799) {
    return { sector: "Real Estate & REITs", isFinancial: false, financialType: null };
  }
  if (sic === 3674 || sic === 3559 || sic === 3672) {
    return { sector: "Semiconductors", isFinancial: false, financialType: null };
  }
  if ((sic >= 7370 && sic <= 7379) || sic === 3571 || sic === 3572 || sic === 3576 || sic === 3577 || sic === 3661 || sic === 3663) {
    return { sector: "Tech & Software", isFinancial: false, financialType: null };
  }
  if ((sic >= 2830 && sic <= 2836) || (sic >= 3841 && sic <= 3851) || (sic >= 8000 && sic <= 8099) || sic === 5122) {
    return { sector: "Healthcare & Pharma", isFinancial: false, financialType: null };
  }
  if ((sic >= 1300 && sic <= 1389) || sic === 2911 || (sic >= 4900 && sic <= 4999) || sic === 4610) {
    return { sector: "Energy & Utilities", isFinancial: false, financialType: null };
  }
  if ((sic >= 4812 && sic <= 4899) || sic === 7812 || sic === 7841 || sic === 7990) {
    return { sector: "Telecom & Media", isFinancial: false, financialType: null };
  }
  if ((sic >= 2000 && sic <= 2199) || (sic >= 2300 && sic <= 2399) || (sic >= 5200 && sic <= 5999) || sic === 3711 || sic === 7011) {
    return { sector: "Consumer & Retail", isFinancial: false, financialType: null };
  }
  if ((sic >= 3400 && sic <= 3999) || (sic >= 4000 && sic <= 4799) || (sic >= 1500 && sic <= 1799)) {
    return { sector: "Industrials & Transport", isFinancial: false, financialType: null };
  }
  if ((sic >= 1000 && sic <= 1499) || (sic >= 2400 && sic <= 2999) || (sic >= 3200 && sic <= 3399)) {
    return { sector: "Materials & Chemicals", isFinancial: false, financialType: null };
  }
  return { sector: "Business Services & Other", isFinancial: false, financialType: null };
}
