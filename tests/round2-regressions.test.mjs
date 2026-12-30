import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  METRIC_TAGS,
  classifyDuration,
  economicYear,
  extractMetricSeries,
  computeTtmForMetric,
  extractStandaloneQuarters,
  detectSplits,
  splitFactorForFiling,
  buildFilingMap,
  mergeCompanyFacts,
  edgarUrl,
  buildCompanyRecord,
} from "../lib/xbrl.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "web", "data");

describe("XBRL Parser & TTM Unit Tests", () => {
  it("classifies durations and calendar-aligned economic years accurately", () => {
    assert.equal(classifyDuration(364), "FY");
    assert.equal(classifyDuration(273), "YTD9");
    assert.equal(classifyDuration(181), "YTD6");
    assert.equal(classifyDuration(91), "Q");
    assert.equal(classifyDuration(45), "OTHER");
    assert.equal(economicYear("2026-01-25"), 2025);
    assert.equal(economicYear("2025-12-31"), 2025);
  });

  it("never labels a 10-Q direct 12-month trailing figure as FY (Amazon bug regression)", () => {
    const obs = [
      { kind: "FY", form: "10-K", start: "2025-01-01", end: "2025-12-31", days: 364, val: 139_514_000_000, filed: "2026-02-06", accn: "a1" },
      { kind: "FY", form: "10-Q", start: "2025-10-01", end: "2026-09-30", days: 364, val: 168_300_000_000, filed: "2026-10-30", accn: "a2" },
    ];
    const ttm = computeTtmForMetric(obs, "2026-09-30");
    assert.equal(ttm.val, 168_300_000_000);
    assert.equal(ttm.method, "Direct 12M (10-Q, unaudited)");
    assert.equal(ttm.unaudited, true);

    const fy = computeTtmForMetric(obs, "2025-12-31");
    assert.equal(fy.method, "FY (10-K)");
    assert.equal(fy.unaudited, false);
  });

  it("excludes 10-Q 12-month trailing rows from annual 10-K series (Amazon annual leak regression)", () => {
    const mockCf = {
      cik: "0001018724",
      entityName: "AMAZON COM INC",
      facts: {
        "us-gaap": {
          NetCashProvidedByUsedInOperatingActivities: {
            units: {
              USD: [
                { form: "10-Q", start: "2024-04-01", end: "2025-03-31", val: 113_900_000_000, filed: "2025-05-02", accn: "0001018724-25-000036" },
                { form: "10-K", start: "2025-01-01", end: "2025-12-31", val: 139_514_000_000, filed: "2026-02-06", accn: "0001018724-26-000004" },
              ],
            },
          },
        },
      },
    };
    const rec = buildCompanyRecord({ ticker: "AMZN", cik: "0001018724", name: "Amazon", sector: "Consumer & Retail" }, mockCf, {});
    assert.equal(rec.annual.length, 1);
    assert.equal(rec.annual[0].fyEnd, "2025-12-31");
    assert.equal(rec.annual[0].ocf, 139_514_000_000);
  });

  it("merges predecessor CIK facts and preserves per-accession CIK in SEC URLs (ExxonMobil regression)", () => {
    const predCf = {
      cik: "0000034088",
      facts: { "us-gaap": { NetCashProvidedByUsedInOperatingActivities: { units: { USD: [{ form: "10-K", start: "2025-01-01", end: "2025-12-31", val: 51_970_000_000, filed: "2026-02-18", accn: "0000034088-26-000045" }] } } } },
    };
    const newCf = {
      cik: "0002115436",
      facts: { "us-gaap": { NetCashProvidedByUsedInOperatingActivities: { units: { USD: [{ form: "10-Q", start: "2026-01-01", end: "2026-09-30", val: 57_910_000_000, filed: "2026-11-02", accn: "0002115436-26-000020" }] } } } },
    };
    const merged = mergeCompanyFacts(newCf, predCf);
    assert.equal(merged.facts["us-gaap"].NetCashProvidedByUsedInOperatingActivities.units.USD.length, 2);

    const fMap = buildFilingMap([
      { cik: "0002115436", filings: { recent: { accessionNumber: ["0002115436-26-000020"], form: ["10-Q"], filingDate: ["2026-11-02"], reportDate: ["2026-09-30"], primaryDocument: ["xom-20260930.htm"] } } },
      { cik: "0000034088", filings: { recent: { accessionNumber: ["0000034088-26-000045"], form: ["10-K"], filingDate: ["2026-02-18"], reportDate: ["2025-12-31"], primaryDocument: ["xom-20251231.htm"] } } },
    ]);
    assert.ok(edgarUrl("0002115436", "0000034088-26-000045", fMap).includes("/34088/"));
    assert.ok(edgarUrl("0002115436", "0002115436-26-000020", fMap).includes("/2115436/"));
  });

  it("guards against XBRL share-unit scaling mismatches (MCD/KSS/AMX regression)", () => {
    const mockCf = {
      cik: "0000063908",
      facts: {
        "us-gaap": {
          NetCashProvidedByUsedInOperatingActivities: {
            units: {
              USD: [
                { form: "10-K", start: "2020-01-01", end: "2020-12-31", val: 6_000_000_000, filed: "2021-02-20", accn: "a1" },
                { form: "10-K", start: "2021-01-01", end: "2021-12-31", val: 9_000_000_000, filed: "2022-02-20", accn: "a2" },
                { form: "10-K", start: "2025-01-01", end: "2025-12-31", val: 10_500_000_000, filed: "2026-02-20", accn: "a3" },
              ],
            },
          },
          WeightedAverageNumberOfDilutedSharesOutstanding: {
            units: {
              shares: [
                { form: "10-K", start: "2020-01-01", end: "2020-12-31", val: 750_000_000, filed: "2021-02-20", accn: "a1" },
                { form: "10-K", start: "2021-01-01", end: "2021-12-31", val: 752, filed: "2022-02-20", accn: "a2" },
                { form: "10-K", start: "2025-01-01", end: "2025-12-31", val: 716, filed: "2026-02-20", accn: "a3" },
              ],
            },
          },
        },
      },
    };
    const rec = buildCompanyRecord({ ticker: "MCD", cik: "0000063908", name: "McDonalds", sector: "Consumer & Retail" }, mockCf, {});
    assert.equal(rec.buybackSummary.shareChangePct, null);
  });

  it("excludes non-cash CapitalExpendituresIncurredButNotYetPaid from capex tags", () => {
    assert.equal(METRIC_TAGS.capex["us-gaap"].includes("CapitalExpendituresIncurredButNotYetPaid"), false);
    assert.equal(METRIC_TAGS.capex["us-gaap"].includes("PaymentsToAcquireOtherProductiveAssets"), true);
  });

  it("computes FY + YTD - priorYTD TTM and detects stock splits", () => {
    const obs = [
      { kind: "FY", form: "10-K", start: "2025-01-01", end: "2025-12-31", days: 364, val: 100, filed: "2026-02-01", accn: "k1" },
      { kind: "YTD9", form: "10-Q", start: "2025-01-01", end: "2025-09-30", days: 272, val: 70, filed: "2026-10-30", accn: "q3" },
      { kind: "YTD9", form: "10-Q", start: "2026-01-01", end: "2026-09-30", days: 272, val: 90, filed: "2026-10-30", accn: "q3" },
    ];
    const ttm = computeTtmForMetric(obs, "2026-09-30");
    assert.equal(ttm.val, 120);
    assert.equal(ttm.unaudited, true);

    const splits = detectSplits([
      { ratio: 10.01, oldFiled: "2024-05-29", newFiled: "2024-08-28", periodEnd: "2024-04-28", oldAccn: "a", newAccn: "b" },
    ]);
    assert.equal(splits.length, 1);
    assert.equal(splits[0].factor, 10);
    assert.equal(splitFactorForFiling("2024-02-21", splits), 10);
    assert.equal(splitFactorForFiling("2024-08-28", splits), 1);
  });
});

describe("Generated Dataset Integrity (Round 2 checks)", () => {
  it("validates index.json, CSV exports, and key regression fixes", () => {
    const idx = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "index.json"), "utf8"));
    assert.ok(idx.companies.length >= 300, "Universe should have >= 300 companies");
    assert.ok(idx.summary.financialCount > 40, "Should explicitly classify banks & insurers");
    assert.ok(fs.existsSync(path.join(DATA_DIR, "cash-ledger-ttm.csv")));
    assert.ok(fs.existsSync(path.join(DATA_DIR, "cash-ledger-annual.csv")));

    for (const c of idx.companies) {
      assert.ok(c.ttm && Number.isFinite(c.ttm.ocf), `${c.ticker} TTM OCF must be finite`);
      assert.ok(c.ttm.latestUrl?.startsWith("https://www.sec.gov/Archives/edgar/data/"), `${c.ticker} must link to sec.gov`);
      if (c.ttm.capex != null) {
        assert.equal(c.ttm.fcf, c.ttm.ocf - c.ttm.capex, `${c.ticker} FCF arithmetic`);
      }
      if (c.ttm.fcf != null && c.ttm.sbc != null) {
        assert.equal(c.ttm.fcfExSbc, c.ttm.fcf - c.ttm.sbc, `${c.ticker} FCF ex-SBC arithmetic`);
      }
    }

    // Specific regressions
    const amzn = idx.companies.find(c => c.ticker === "AMZN");
    assert.equal(amzn.ttm.ocfMethod, "Direct 12M (10-Q, unaudited)");
    assert.equal(amzn.ttm.unaudited, true);
    assert.ok(amzn.annual.every(a => a.e.endsWith("-12-31")), "AMZN annual rows must be Dec 31 10-K fiscal years");

    const xom = idx.companies.find(c => c.ticker === "XOM");
    assert.equal(xom.ttm.asOf, "2026-09-30", "XOM should be updated to 2026-09-30 via predecessor CIK merge");

    const nee = idx.companies.find(c => c.ticker === "NEE");
    // NEE's newer 10-Q is recovered from the filing HTML, so it is current and no longer flagged as lagging.
    assert.equal(nee.ttm.asOf, "2026-09-30", "NEE should use its recovered 2026-09-30 10-Q");
    assert.equal(nee.ttm.isCurrent, true);

    const vz = idx.companies.find(c => c.ticker === "VZ");
    assert.ok(vz.ttm.capex > 10_000_000_000, "VZ Capex should be captured via PaymentsToAcquireOtherProductiveAssets");

    const mcd = idx.companies.find(c => c.ticker === "MCD");
    assert.equal(mcd.buybackSummary.shareChangePct, null, "MCD share-scale mismatch must be shown as null");

    assert.equal(idx.companies.find(c => c.ticker === "TYGO"), undefined, "Mis-scaled micro-cap TYGO must be excluded");
  });
});
