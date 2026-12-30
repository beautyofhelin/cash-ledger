import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  daysBetween,
  classifyDuration,
  economicYear,
  detectSplits,
  splitFactorForFiling,
  computeTtmForMetric,
  extractStandaloneQuarters,
  extractMetricSeries,
  edgarUrl,
} from "../lib/xbrl.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEDGER_PATH = path.resolve(__dirname, "..", "web", "data", "ledger.json");

describe("Date & Period Classification", () => {
  it("classifies FY, YTD9, YTD6, Q, and OTHER spans accurately", () => {
    assert.equal(classifyDuration(daysBetween("2025-01-01", "2025-12-31")), "FY");
    assert.equal(classifyDuration(daysBetween("2025-01-27", "2026-01-25")), "FY");
    assert.equal(classifyDuration(daysBetween("2026-01-01", "2026-09-30")), "YTD9");
    assert.equal(classifyDuration(daysBetween("2026-01-01", "2026-06-30")), "YTD6");
    assert.equal(classifyDuration(daysBetween("2026-07-01", "2026-09-30")), "Q");
    assert.equal(classifyDuration(daysBetween("2026-01-01", "2026-01-15")), "OTHER");
  });

  it("aligns January fiscal year-ends to the prior economic calendar year", () => {
    assert.equal(economicYear("2026-01-25"), 2025);
    assert.equal(economicYear("2026-01-31"), 2025);
    assert.equal(economicYear("2026-02-01"), 2026);
    assert.equal(economicYear("2025-12-31"), 2025);
  });
});

describe("YTD-to-Standalone Quarterly De-cumulation", () => {
  it("de-cumulates Q2, Q3, and Q4 from cumulative YTD and FY observations", () => {
    const obs = [
      { kind: "Q",    start: "2025-01-01", end: "2025-03-31", days: 89,  val: 100, url: "u1" },
      { kind: "YTD6", start: "2025-01-01", end: "2025-06-30", days: 180, val: 240, url: "u2" },
      { kind: "YTD9", start: "2025-01-01", end: "2025-09-30", days: 272, val: 400, url: "u3" },
      { kind: "FY",   start: "2025-01-01", end: "2025-12-31", days: 364, val: 600, url: "u4" },
    ];
    const qs = extractStandaloneQuarters(obs);
    assert.equal(qs.length, 4);
    assert.deepEqual(qs.map(q => q.val), [100, 140, 160, 200]);
    assert.deepEqual(qs.map(q => q.method), ["direct", "YTD6 - Q", "YTD9 - YTD6", "FY - YTD9"]);
  });
});

describe("Trailing 12 Months (TTM) Engine", () => {
  it("uses FY + Current YTD - Prior YTD when interim filings follow latest FY", () => {
    const obs = [
      { kind: "YTD9", start: "2025-01-01", end: "2025-09-30", days: 272, val: 750 },
      { kind: "FY",   start: "2025-01-01", end: "2025-12-31", days: 364, val: 1000 },
      { kind: "YTD9", start: "2026-01-01", end: "2026-09-30", days: 272, val: 900 },
    ];
    const ttm = computeTtmForMetric(obs, "2026-09-30");
    assert.equal(ttm.method, "FY + YTD - priorYTD");
    assert.equal(ttm.val, 1150);
  });

  it("uses FY directly when target end matches latest fiscal year", () => {
    const obs = [
      { kind: "FY", start: "2025-01-01", end: "2025-12-31", days: 364, val: 500 },
    ];
    const ttm = computeTtmForMetric(obs, "2025-12-31");
    assert.equal(ttm.method, "FY");
    assert.equal(ttm.val, 500);
  });

  it("falls back to 4 consecutive standalone quarters when YTD is absent", () => {
    const obs = [
      { kind: "Q", start: "2025-10-01", end: "2025-12-31", days: 91, val: 10 },
      { kind: "Q", start: "2026-01-01", end: "2026-03-31", days: 89, val: 20 },
      { kind: "Q", start: "2026-04-01", end: "2026-06-30", days: 90, val: 30 },
      { kind: "Q", start: "2026-07-01", end: "2026-09-30", days: 91, val: 40 },
    ];
    const ttm = computeTtmForMetric(obs, "2026-09-30");
    assert.equal(ttm.method, "4Q sum");
    assert.equal(ttm.val, 100);
  });
});

describe("Amended Filings, Revisions & Stock Splits", () => {
  it("prefers 10-K/A over 10-K and records material same-tag revisions", () => {
    const mockFacts = {
      facts: {
        "us-gaap": {
          NetCashProvidedByUsedInOperatingActivities: {
            units: {
              USD: [
                { form: "10-K",   filed: "2025-02-15", start: "2024-01-01", end: "2024-12-31", val: 10_000_000_000, accn: "0001-25-000001" },
                { form: "10-K/A", filed: "2025-05-01", start: "2024-01-01", end: "2024-12-31", val: 9_200_000_000,  accn: "0001-25-000002" },
              ],
            },
          },
        },
      },
    };
    const res = extractMetricSeries(mockFacts, "ocf", new Map(), "0000000001");
    assert.equal(res.observations.length, 1);
    assert.equal(res.observations[0].val, 9_200_000_000);
    assert.equal(res.observations[0].form, "10-K/A");
    assert.equal(res.revisions.length, 1);
    assert.equal(res.revisions[0].isAmendment, true);
    assert.equal(res.revisions[0].diff, -800_000_000);
  });

  it("detects stock splits and chains cumulative split factors backward", () => {
    const signals = [
      { periodStart: "2020-01-01", periodEnd: "2020-12-31", kind: "FY", oldVal: 600e6, newVal: 2400e6, ratio: 4.0, oldFiled: "2021-02-26", newFiled: "2022-03-18", oldAccn: "a1", newAccn: "a2" },
      { periodStart: "2023-01-01", periodEnd: "2023-12-31", kind: "FY", oldVal: 2490e6, newVal: 24900e6, ratio: 10.0, oldFiled: "2024-02-21", newFiled: "2025-02-26", oldAccn: "a3", newAccn: "a4" },
    ];
    const splits = detectSplits(signals);
    assert.equal(splits.length, 2);
    assert.equal(splits[0].label, "4:1");
    assert.equal(splits[1].label, "10:1");
    assert.equal(splitFactorForFiling("2021-02-26", splits), 40);
    assert.equal(splitFactorForFiling("2023-02-24", splits), 10);
    assert.equal(splitFactorForFiling("2025-02-26", splits), 1);
  });

  it("prefers the currency with the most recent filing date for foreign filers switching to IFRS", () => {
    const mockFacts = {
      facts: {
        "us-gaap": {
          NetCashProvidedByUsedInOperatingActivities: {
            units: {
              USD: [{ form: "20-F", filed: "2018-02-28", start: "2017-01-01", end: "2017-12-31", val: 5_000_000_000, accn: "0001-18-000001" }],
            },
          },
        },
        "ifrs-full": {
          CashFlowsFromUsedInOperatingActivities: {
            units: {
              EUR: [{ form: "20-F", filed: "2026-02-27", start: "2025-01-01", end: "2025-12-31", val: 9_156_000_000, accn: "0001-26-000001" }],
            },
          },
        },
      },
    };
    const res = extractMetricSeries(mockFacts, "ocf", new Map(), "0001000184");
    assert.equal(res.currency, "EUR");
    assert.equal(res.observations[0].val, 9_156_000_000);
  });

  it("builds direct EDGAR document URLs when primaryDocument is known", () => {
    const map = new Map([["0000789019-26-000012", { primaryDocument: "msft-20260930.htm" }]]);
    assert.equal(
      edgarUrl("0000789019", "0000789019-26-000012", map),
      "https://www.sec.gov/Archives/edgar/data/789019/000078901926000012/msft-20260930.htm"
    );
  });
});

describe("Generated Ledger Data Integrity", () => {
  it("contains 58 valid companies with exact arithmetic and traceable SEC URLs", () => {
    const data = JSON.parse(fs.readFileSync(LEDGER_PATH, "utf8"));
    assert.equal(data.companies.length, 58);
    assert.equal(data.summary.errors.length, 0);

    for (const c of data.companies) {
      assert.ok(c.ttm, `${c.ticker} should have TTM`);
      assert.ok(Number.isFinite(c.ttm.ocf), `${c.ticker} TTM OCF must be finite`);
      assert.ok(c.ttm.latestUrl?.startsWith("https://www.sec.gov/Archives/edgar/data/"), `${c.ticker} must have SEC URL`);
      if (c.ttm.capex != null) {
        assert.equal(c.ttm.fcf, c.ttm.ocf - c.ttm.capex, `${c.ticker} FCF = OCF - Capex`);
      }
      if (c.ttm.fcf != null && c.ttm.sbc != null) {
        assert.equal(c.ttm.fcfExSbc, c.ttm.fcf - c.ttm.sbc, `${c.ticker} FCF ex SBC = FCF - SBC`);
      }
    }

    // Check specific fixes: SAP in EUR through 2025, LLY has capex
    const sap = data.companies.find(c => c.ticker === "SAP");
    assert.equal(sap.currency, "EUR");
    assert.ok(sap.ttm.asOf >= "2025-12-31");

    const lly = data.companies.find(c => c.ticker === "LLY");
    assert.ok(lly.ttm.capex > 5_000_000_000, "LLY should have Capex > $5B");
  });
});
