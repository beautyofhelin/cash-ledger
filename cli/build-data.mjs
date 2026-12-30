#!/usr/bin/env node
// Reproducible CLI pipeline: fetches primary SEC EDGAR XBRL companyfacts & submissions
// with polite rate limiting, parses cash-flow / capex / SBC / buyback / split / revision data,
// and writes static JSON files for the web app.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UNIVERSE } from "../lib/universe.mjs";
import { buildCompanyRecord } from "../lib/xbrl.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = process.env.CASH_LEDGER_CACHE || "/tmp/cash-ledger-cache";
const OUT_DIR = path.join(ROOT, "web", "data");
const SEC_CONTACT = process.env.SEC_CONTACT_HEADER || "CashLedger/1.0 (beautyofhelin@gmail.com)";

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const args = new Set(process.argv.slice(2));
const FORCE_REFRESH = args.has("--refresh");
const ONLY_TICKERS = process.argv.slice(2).filter(a => !a.startsWith("--")).map(s => s.toUpperCase());

let lastFetchAt = 0;
async function politeFetchJson(url, cacheFile) {
  const fp = path.join(CACHE_DIR, cacheFile);
  if (!FORCE_REFRESH && fs.existsSync(fp)) {
    return JSON.parse(fs.readFileSync(fp, "utf8"));
  }
  const wait = Math.max(0, 160 - (Date.now() - lastFetchAt));
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastFetchAt = Date.now();

  const res = await fetch(url, {
    headers: {
      "User-Agent": SEC_CONTACT,
      "Accept": "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const text = await res.text();
  fs.writeFileSync(fp, text);
  return JSON.parse(text);
}

async function main() {
  const targets = ONLY_TICKERS.length
    ? UNIVERSE.filter(u => ONLY_TICKERS.includes(u.ticker))
    : UNIVERSE;

  console.log(`Building Cash Ledger for ${targets.length} companies (cache: ${CACHE_DIR})...`);
  const companies = [];
  const errors = [];

  for (let i = 0; i < targets.length; i++) {
    const meta = targets[i];
    try {
      const [cf, subs] = await Promise.all([
        politeFetchJson(
          `https://data.sec.gov/api/xbrl/companyfacts/CIK${meta.cik}.json`,
          `cf-${meta.cik}.json`
        ),
        politeFetchJson(
          `https://data.sec.gov/submissions/CIK${meta.cik}.json`,
          `sub-${meta.cik}.json`
        ),
      ]);
      const rec = buildCompanyRecord(meta, cf, subs);
      companies.push(rec);
      const ttmInfo = rec.ttm
        ? `asOf=${rec.ttm.asOf} OCF=${(rec.ttm.ocf/1e9).toFixed(1)}B Capex=${rec.ttm.capex!=null?(rec.ttm.capex/1e9).toFixed(1)+'B':'n/a'} SBC=${rec.ttm.sbc!=null?(rec.ttm.sbc/1e9).toFixed(1)+'B':'n/a'} (${rec.currency})`
        : "NO TTM";
      console.log(`[${String(i+1).padStart(2)}/${targets.length}] ${meta.ticker.padEnd(5)} ${ttmInfo} | yrs=${rec.annual.length} splits=${rec.splits.length} revs=${rec.revisionCount}`);
    } catch (err) {
      console.error(`[${i+1}/${targets.length}] ${meta.ticker} ERROR:`, err.message);
      errors.push({ ticker: meta.ticker, error: err.message });
    }
  }

  // Compute aggregate stats for USD companies
  const usdCompanies = companies.filter(c => c.currency === "USD" && c.ttm);
  const latestFilingDate = companies
    .map(c => c.ttm?.latestFiled)
    .filter(Boolean)
    .sort()
    .at(-1) || new Date().toISOString().slice(0, 10);

  const summary = {
    generatedAt: new Date().toISOString(),
    dataAsOf: latestFilingDate,
    source: "U.S. Securities and Exchange Commission (SEC EDGAR XBRL Company Facts & Submissions API)",
    companyCount: companies.length,
    usdCompanyCount: usdCompanies.length,
    foreignFilerCount: companies.filter(c => c.isForeign).length,
    totalTtmOcfUsd: usdCompanies.reduce((s, c) => s + (c.ttm.ocf || 0), 0),
    totalTtmCapexUsd: usdCompanies.reduce((s, c) => s + (c.ttm.capex || 0), 0),
    totalTtmSbcUsd: usdCompanies.reduce((s, c) => s + (c.ttm.sbc || 0), 0),
    totalTtmBuybacksUsd: usdCompanies.reduce((s, c) => s + (c.ttm.buybacks || 0), 0),
    totalRevisionsDetected: companies.reduce((s, c) => s + c.revisionCount, 0),
    errors,
  };

  // Write compact master ledger for fast browser loading
  const outPath = path.join(OUT_DIR, "ledger.json");
  fs.writeFileSync(outPath, JSON.stringify({ summary, companies }, null, 0));
  const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(`\nWrote ${outPath} (${sizeMb} MB). Latest SEC filing date: ${latestFilingDate}. Errors: ${errors.length}.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
