// Objective, reproducible universe selection rules and SIC sector classification
// for US-listed public companies built directly from SEC EDGAR public bulk files.

export const SELECTION_RULE = {
  version: "2.0",
  snapshotDate: "2026-12-30",
  sources: [
    "https://www.sec.gov/files/company_tickers_exchange.json",
    "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip",
    "https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip",
  ],
  criteria: [
    "Primary common-stock ticker listed on NYSE or Nasdaq in SEC company_tickers_exchange.json (first non-preferred/non-warrant ticker per CIK; BRK-B and BF-B preserved).",
    "Classified by the SEC as a Large Accelerated Filer (public float >= $700M) in submissions.zip, eliminating micro-cap XBRL unit-scaling errors.",
    "Filed an SEC annual report (10-K, 10-K/A, 20-F, or 20-F/A) with a fiscal year ending on or after 2024-10-01 reporting USD Operating Cash Flow.",
    "Ranked within the Top 300 by latest full-fiscal-year Revenue (USD) OR Top 250 by latest full-fiscal-year Operating Cash Flow (USD).",
    "Banks, insurers, and broker-dealers (SIC 6000-6499) are kept in the dataset with an explicit isFinancial flag and excluded by default from corporate cash-flow aggregate totals because lending, deposit, and trading flows dominate their operating cash flow.",
  ],
  predecessorCiks: {
    // ExxonMobil reorganized into holding company ExxonMobil Holdings Corp (CIK 0002115436) in mid-2026.
    // Merging predecessor CIK 0000034088 preserves 2016-2025 10-Ks alongside Q2-Q3 2026 10-Qs.
    "0002115436": "0000034088",
  },
};

export function classifySic(sicStr, ticker = "") {
  const sic = Number(sicStr);
  // Explicit financial institutions (Banks, Broker-Dealers, Insurers)
  if (sic >= 6000 && sic <= 6299) {
    return { sector: "Banks & Brokers", isFinancial: true, financialType: "Bank / Broker-Dealer" };
  }
  if (sic >= 6300 && sic <= 6499) {
    return { sector: "Insurance", isFinancial: true, financialType: "Insurer" };
  }
  if (sic >= 6500 && sic <= 6799) {
    return { sector: "Real Estate & REITs", isFinancial: false, financialType: null };
  }
  // Technology & Semiconductors
  if (sic === 3674 || sic === 3559 || sic === 3672) {
    return { sector: "Semiconductors", isFinancial: false, financialType: null };
  }
  if ((sic >= 7370 && sic <= 7379) || sic === 3571 || sic === 3572 || sic === 3576 || sic === 3577 || sic === 3661 || sic === 3663) {
    return { sector: "Tech & Software", isFinancial: false, financialType: null };
  }
  // Healthcare & Pharma
  if ((sic >= 2830 && sic <= 2836) || (sic >= 3841 && sic <= 3851) || (sic >= 8000 && sic <= 8099) || sic === 5122) {
    return { sector: "Healthcare & Pharma", isFinancial: false, financialType: null };
  }
  // Energy & Utilities
  if ((sic >= 1300 && sic <= 1389) || sic === 2911 || (sic >= 4900 && sic <= 4999) || sic === 4610) {
    return { sector: "Energy & Utilities", isFinancial: false, financialType: null };
  }
  // Telecom & Media
  if ((sic >= 4812 && sic <= 4899) || sic === 7812 || sic === 7841 || sic === 7990) {
    return { sector: "Telecom & Media", isFinancial: false, financialType: null };
  }
  // Consumer & Retail
  if ((sic >= 2000 && sic <= 2199) || (sic >= 2300 && sic <= 2399) || (sic >= 5200 && sic <= 5999) || sic === 3711 || sic === 7011) {
    return { sector: "Consumer & Retail", isFinancial: false, financialType: null };
  }
  // Industrials, Aerospace & Transport
  if ((sic >= 3400 && sic <= 3999) || (sic >= 4000 && sic <= 4799) || (sic >= 1500 && sic <= 1799)) {
    return { sector: "Industrials & Transport", isFinancial: false, financialType: null };
  }
  // Materials & Chemicals
  if ((sic >= 1000 && sic <= 1499) || (sic >= 2400 && sic <= 2999) || (sic >= 3200 && sic <= 3399)) {
    return { sector: "Materials & Chemicals", isFinancial: false, financialType: null };
  }
  return { sector: "Business Services & Other", isFinancial: false, financialType: null };
}
