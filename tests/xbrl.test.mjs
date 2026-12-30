import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractMetricSeries,
  computeTtmForMetric,
  computeMatchedRatio,
  buildSourcesAndUses,
  injectSupplementalFacts,
  MAX_LATEST_AGE_CUTOFF,
} from "../lib/xbrl.mjs";
import { classifySic, isNonOperatingEntity } from "../lib/universe.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("computeMatchedRatio uses matched numerator/denominator sets and ignores null without treating as zero", () => {
  const rows = [
    { ocf: 100, capex: 50 },
    { ocf: 200, capex: null }, // missing! must NOT dilute denominator
    { ocf: 100, capex: 0 },    // real zero! MUST be included in denominator
  ];
  const res = computeMatchedRatio(rows, r => r.capex, r => r.ocf);
  assert.equal(res.matchedCount, 2);
  assert.equal(res.numeratorSum, 50);
  assert.equal(res.denominatorSum, 200); // 100 + 100, excluding the null-capex row's 200
  assert.equal(res.pct, 25.0);
});

test("computeMatchedRatio distinguishes missing from zero when all rows are missing", () => {
  const rows = [{ ocf: 100, capex: null }, { ocf: 200, capex: undefined }];
  const res = computeMatchedRatio(rows, r => r.capex, r => r.ocf);
  assert.equal(res.matchedCount, 0);
  assert.equal(res.pct, null);
});

test("buildSourcesAndUses reconciles total sources === total uses with explicit other residual", () => {
  // Oracle-style shortfall: capex > ocf, funded by debt & stock issuance
  const su = buildSourcesAndUses({
    ocf: 51_281_000_000,
    capex: 94_452_000_000,
    acquisitions: 0,
    buybacks: 0,
    dividends: 6_110_000_000,
    debtIssued: 38_164_000_000,
    debtRepaid: 9_465_000_000,
    stockIssued: 31_235_000_000,
    cashChange: 17_215_000_000,
  });
  assert.equal(su.reconciledToCashChange, true);
  const srcSum = Object.values(su.sources).reduce((a, b) => a + b, 0);
  const useSum = Object.values(su.uses).reduce((a, b) => a + b, 0);
  assert.equal(srcSum, useSum);
  assert.equal(srcSum, su.total);
  assert.equal(su.uses.cashAdded, 17_215_000_000);
  assert.equal(su.sources.cashDrawdown, 0);
  assert.equal(su.sources.other, 6_562_000_000);
  assert.equal(su.uses.other, 0);
});

test("buildSourcesAndUses handles negative OCF and cash drawdown cleanly", () => {
  const su = buildSourcesAndUses({
    ocf: -10, capex: 20, buybacks: 5, dividends: 0, acquisitions: 0,
    debtIssued: 40, debtRepaid: 10, stockIssued: 0, cashChange: -5,
  });
  const srcSum = Object.values(su.sources).reduce((a, b) => a + b, 0);
  const useSum = Object.values(su.uses).reduce((a, b) => a + b, 0);
  assert.equal(srcSum, useSum);
  assert.equal(su.uses.ocfDeficit, 10);
  assert.equal(su.sources.cashDrawdown, 5);
});

test("53-week fiscal calendar tolerance (+/-18 days) allows priorYtd match", () => {
  const cf = {
    facts: {
      "us-gaap": {
        PaymentsToAcquirePropertyPlantAndEquipment: {
          units: {
            USD: [
              { val: 500, start: "2024-12-30", end: "2025-12-28", form: "10-K", filed: "2026-02-20", accn: "0001-26-0001" },
              { val: 400, start: "2025-12-29", end: "2026-09-27", form: "10-Q", filed: "2026-10-30", accn: "0001-26-0002" },
              { val: 350, start: "2024-12-30", end: "2025-09-28", form: "10-Q", filed: "2026-10-30", accn: "0001-26-0002" },
            ],
          },
        },
      },
    },
  };
  const series = extractMetricSeries(cf, "capex", new Map(), "0000000001");
  const ttm = computeTtmForMetric(series.observations, "2026-09-27");
  assert.equal(ttm.val, 550); // 500 + 400 - 350
});

test("injectSupplementalFacts merges custom-tag facts cleanly for extraction", () => {
  const baseCf = { cik: "0001163165", facts: {} };
  const inj = {
    "cop:CapitalExpendituresAndInvestments": [
      { val: 12_000_000_000, start: "2025-01-01", end: "2025-12-31", form: "10-K", filed: "2026-02-19", accn: "0001-26-0001" },
    ],
  };
  const merged = injectSupplementalFacts(baseCf, inj);
  const series = extractMetricSeries(merged, "capex", new Map(), "0001163165", ["cop:CapitalExpendituresAndInvestments"]);
  assert.equal(series.observations.length, 1);
  assert.equal(series.observations[0].val, 12_000_000_000);
});

test("isNonOperatingEntity excludes crypto trusts and non-operating vehicles", () => {
  assert.equal(isNonOperatingEntity("GBTC", "Grayscale Bitcoin Trust ETF", "6221"), true);
  assert.equal(isNonOperatingEntity("BBUC", "Brookfield Business Corp", "6799"), true);
  assert.equal(isNonOperatingEntity("MSFT", "Microsoft Corp", "7372"), false);
});

test("SIC classification separates banks/insurers from non-financials", () => {
  assert.equal(classifySic("6021").isFinancial, true);
  assert.equal(classifySic("6311").isFinancial, true);
  assert.equal(classifySic("7372").isFinancial, false);
});

test("Built dataset integrity: matched ratios, stale-age separation, and Big Five verification", () => {
  const idxPath = path.join(ROOT, "web", "data", "index.json");
  assert.ok(fs.existsSync(idxPath), "web/data/index.json must exist");
  const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));

  assert.equal(idx.maxLatestAgeCutoff, MAX_LATEST_AGE_CUTOFF);
  assert.ok(idx.companies.length >= 350, "Expected >= 350 companies");

  // Non-operating vehicles must be absent
  const tickers = new Set(idx.companies.map(c => c.ticker));
  for (const excluded of ["GBTC", "BIPH", "BBUC"]) {
    assert.equal(tickers.has(excluded), false, `${excluded} should be excluded`);
  }

  // Current non-financial summary must strictly exclude filings older than cutoff
  const cur = idx.summary.nonFinancialCurrentTtm;
  assert.ok(cur.periodEndMin >= MAX_LATEST_AGE_CUTOFF, `Stale filing leaked into current total: ${cur.periodEndMin}`);

  // Verify matched-set ratio invariant on live built data
  const curList = idx.companies.filter(c => !c.isFinancial && c.ttm.isCurrent && c.currency === "USD");
  const recomputedCap = computeMatchedRatio(curList, c => c.ttm.capex, c => c.ttm.ocf);
  assert.equal(cur.capexToOcfPctMatched, recomputedCap.pct);
  assert.equal(cur.capexReportingCount, recomputedCap.matchedCount);

  // Big Five present with reconciled Sources & Uses and current period ends
  for (const t of ["MSFT", "GOOGL", "AMZN", "META", "ORCL"]) {
    const c = idx.companies.find(x => x.ticker === t);
    assert.ok(c, `Missing Big Five company ${t}`);
    assert.equal(c.ttm.isCurrent, true, `${t} must be current`);
    assert.ok(c.ttm.capex > 0, `${t} must have positive capex`);
    assert.ok(c.ttm.sourcesAndUses && c.ttm.sourcesAndUses.total > 0, `${t} must have S&U`);
  }
});
