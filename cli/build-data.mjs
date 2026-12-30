#!/usr/bin/env node
// Reproducible SEC EDGAR bulk pipeline for The Cash Ledger.
// Selects large US-listed NYSE/Nasdaq companies by a documented, objective rule
// from SEC EDGAR bulk files, parses XBRL cash flows, and writes compact static
// JSON and CSV files for the web app and external analysis.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SELECTION_RULE, classifySic } from "../lib/universe.mjs";
import { buildCompanyRecord, mergeCompanyFacts } from "../lib/xbrl.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BULK_DIR = process.env.CASH_LEDGER_BULK || "/tmp/cash-ledger-bulk";
const OUT_DIR = path.join(ROOT, "web", "data");
const COMPANIES_DIR = path.join(OUT_DIR, "companies");

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(COMPANIES_DIR, { recursive: true });

// Step 1: Run a deterministic scan over SEC bulk zips to select the universe
// according to SELECTION_RULE (written to BULK_DIR/selected-manifest.json and
// extracted JSONs in BULK_DIR/extracted/).
function prepareBulkSelection() {
  const manifestPath = path.join(BULK_DIR, "selected-manifest.json");
  const extractDir = path.join(BULK_DIR, "extracted");
  fs.mkdirSync(extractDir, { recursive: true });

  const pyHelper = path.join(BULK_DIR, "_select_universe.py");
  fs.writeFileSync(pyHelper, `import json, os, re, zipfile

BULK = ${JSON.stringify(BULK_DIR)}
EXTRACT = os.path.join(BULK, "extracted")
os.makedirs(EXTRACT, exist_ok=True)
PREDECESSORS = ${JSON.stringify(SELECTION_RULE.predecessorCiks)}

with open(os.path.join(BULK, "company_tickers_exchange.json")) as f:
    cte = json.load(f)

# Keep first primary common-stock NYSE/Nasdaq ticker per CIK
by_cik = {}
for cik_num, name, ticker, exch in cte["data"]:
    if exch not in ("NYSE", "Nasdaq") or not ticker:
        continue
    if re.search(r"[-.]", ticker) and ticker not in ("BRK-B", "BF-B"):
        continue
    cik = str(cik_num).zfill(10)
    if cik not in by_cik:
        by_cik[cik] = {"cik": cik, "name": name, "ticker": ticker, "exchange": exch}

sub_info = {}
with zipfile.ZipFile(os.path.join(BULK, "submissions.zip")) as sz:
    for cik in by_cik:
        fn = f"CIK{cik}.json"
        if fn in sz.NameToInfo:
            s = json.loads(sz.read(fn))
            sub_info[cik] = {
                "sic": s.get("sic") or "",
                "sicDesc": s.get("sicDescription") or "",
                "category": s.get("category") or "",
                "name": s.get("name") or by_cik[cik]["name"],
            }

OCF_TAGS = [
    ("us-gaap", "NetCashProvidedByUsedInOperatingActivities"),
    ("us-gaap", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"),
    ("ifrs-full", "CashFlowsFromUsedInOperatingActivities"),
]
REV_TAGS = [
    ("us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"),
    ("us-gaap", "Revenues"),
    ("us-gaap", "SalesRevenueNet"),
    ("us-gaap", "RevenuesNetOfInterestExpense"),
    ("us-gaap", "InterestAndDividendIncomeOperating"),
    ("ifrs-full", "Revenue"),
]

def latest_annual_val(facts, tags, min_end="2024-10-01"):
    for ns, tag in tags:
        arr = facts.get(ns, {}).get(tag, {}).get("units", {}).get("USD")
        if not arr:
            continue
        best = None
        for item in arr:
            form = item.get("form", "")
            if form not in ("10-K", "10-K/A", "20-F", "20-F/A"):
                continue
            start, end = item.get("start"), item.get("end")
            if not start or not end or end < min_end:
                continue
            try:
                y1, m1, d1 = int(start[:4]), int(start[5:7]), int(start[8:10])
                y2, m2, d2 = int(end[:4]), int(end[5:7]), int(end[8:10])
                days = (y2 - y1)*365 + (m2 - m1)*30 + (d2 - d1)
            except Exception:
                continue
            if not (330 <= days <= 395):
                continue
            val = item.get("val")
            if not isinstance(val, (int, float)):
                continue
            key = (end, item.get("filed", ""), 1 if form.endswith("/A") else 0)
            if best is None or key > best[0]:
                best = (key, val, end, form)
        if best:
            return best[1], best[2], best[3]
    return None, None, None

rows = []
with zipfile.ZipFile(os.path.join(BULK, "companyfacts.zip")) as cz:
    for cik, meta in by_cik.items():
        fn = f"CIK{cik}.json"
        pred = PREDECESSORS.get(cik)
        pred_fn = f"CIK{pred}.json" if pred else None
        if fn not in cz.NameToInfo and (not pred_fn or pred_fn not in cz.NameToInfo):
            continue
        cf = json.loads(cz.read(fn)) if fn in cz.NameToInfo else {"facts": {}}
        ocf, ocf_end, ocf_form = latest_annual_val(cf.get("facts", {}), OCF_TAGS)
        rev, _, _ = latest_annual_val(cf.get("facts", {}), REV_TAGS)
        if ocf is None and pred_fn and pred_fn in cz.NameToInfo:
            pcf = json.loads(cz.read(pred_fn))
            ocf, ocf_end, ocf_form = latest_annual_val(pcf.get("facts", {}), OCF_TAGS)
            if rev is None:
                rev, _, _ = latest_annual_val(pcf.get("facts", {}), REV_TAGS)
        if ocf is None:
            continue
        si = sub_info.get(cik, {})
        if "large accelerated filer" not in si.get("category", "").lower():
            continue
        rows.append({
            **meta,
            "predecessorCik": pred,
            "sic": si.get("sic", ""),
            "sicDescription": si.get("sicDesc", ""),
            "ocf": ocf,
            "ocfEnd": ocf_end,
            "form": ocf_form,
            "rev": rev,
        })

by_rev = sorted([r for r in rows if r["rev"] and r["rev"] > 0], key=lambda r: r["rev"], reverse=True)
by_ocf = sorted(rows, key=lambda r: r["ocf"], reverse=True)

top_rev = {r["cik"] for r in by_rev[:300]}
top_ocf = {r["cik"] for r in by_ocf[:250]}
selected_ciks = top_rev | top_ocf

selected = [r for r in rows if r["cik"] in selected_ciks]
selected.sort(key=lambda r: (r["ocf"] or 0), reverse=True)

# Extract only selected companyfacts & submissions JSONs for fast Node parsing
needed_ciks = set(selected_ciks)
for r in selected:
    if r.get("predecessorCik"):
        needed_ciks.add(r["predecessorCik"])

with zipfile.ZipFile(os.path.join(BULK, "companyfacts.zip")) as cz, zipfile.ZipFile(os.path.join(BULK, "submissions.zip")) as sz:
    for cik in needed_ciks:
        fn = f"CIK{cik}.json"
        cf_out = os.path.join(EXTRACT, f"cf-{cik}.json")
        sub_out = os.path.join(EXTRACT, f"sub-{cik}.json")
        if fn in cz.NameToInfo and not os.path.exists(cf_out):
            with open(cf_out, "wb") as out:
                out.write(cz.read(fn))
        if fn in sz.NameToInfo and not os.path.exists(sub_out):
            with open(sub_out, "wb") as out:
                out.write(sz.read(fn))

manifest = {
    "qualifiedUsdCount": len(rows),
    "topRevCutoffUsd": by_rev[299]["rev"] if len(by_rev) >= 300 else None,
    "topOcfCutoffUsd": by_ocf[249]["ocf"] if len(by_ocf) >= 250 else None,
    "selectedCount": len(selected),
    "companies": selected,
}
with open(os.path.join(BULK, "selected-manifest.json"), "w") as f:
    json.dump(manifest, f)
print(f"Selected {len(selected)} companies from {len(rows)} qualified NYSE/Nasdaq USD filers.")
`);

  execFileSync("python3", ["-I", pyHelper], { stdio: "inherit" });
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function medianDate(dates) {
  if (!dates.length) return null;
  const s = [...dates].sort();
  return s[Math.floor(s.length / 2)];
}

function csvCell(v) {
  if (v == null) return "";
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function compactCompanyForIndex(rec) {
  return {
    ticker: rec.ticker,
    cik: rec.cik,
    name: rec.name,
    entityName: rec.entityName,
    exchange: rec.exchange,
    sic: rec.sic,
    sector: rec.sector,
    isFinancial: rec.isFinancial,
    financialType: rec.financialType,
    currency: rec.currency,
    isForeign: rec.isForeign,
    splitsCount: rec.splits.length,
    revisionCount: rec.revisionCount,
    ttm: rec.ttm ? {
      asOf: rec.ttm.asOf,
      latestForm: rec.ttm.latestForm,
      latestFiled: rec.ttm.latestFiled,
      latestUrl: rec.ttm.latestUrl,
      ocfMethod: rec.ttm.ocfMethod,
      isAnnualOnly: rec.ttm.isAnnualOnly,
      unaudited: rec.ttm.unaudited,
      filingLag: rec.ttm.filingLagNote ? {
        newerForm: rec.ttm.filingLagNote.newerForm,
        newerReportDate: rec.ttm.filingLagNote.newerReportDate,
      } : null,
      ocf: rec.ttm.ocf,
      capex: rec.ttm.capex,
      sbc: rec.ttm.sbc,
      da: rec.ttm.da,
      buybacks: rec.ttm.buybacks,
      dividends: rec.ttm.dividends,
      revenue: rec.ttm.revenue,
      netIncome: rec.ttm.netIncome,
      fcf: rec.ttm.fcf,
      fcfExSbc: rec.ttm.fcfExSbc,
      capexToOcfPct: rec.ttm.capexToOcfPct,
      sbcToOcfPct: rec.ttm.sbcToOcfPct,
      capexToDaRatio: rec.ttm.capexToDaRatio,
    } : null,
    annual: rec.annual
      .filter(a => a.year >= 2017 && a.year <= 2025)
      .map(a => {
        const row = { y: a.year, e: a.fyEnd, ocf: a.ocf };
        if (a.capex != null) row.cap = a.capex;
        if (a.sbc != null) row.sbc = a.sbc;
        if (a.buybacks != null) row.buy = a.buybacks;
        if (a.dividends != null) row.div = a.dividends;
        if (a.revenue != null) row.rev = a.revenue;
        if (a.fcf != null) row.fcf = a.fcf;
        if (a.fcfExSbc != null) row.fx = a.fcfExSbc;
        if (a.capexToOcfPct != null) row.cp = a.capexToOcfPct;
        if (a.sbcToOcfPct != null) row.sp = a.sbcToOcfPct;
        return row;
      }),
    buybackSummary: rec.buybackSummary,
  };
}

function summarizeGroup(list, label) {
  const withTtm = list.filter(c => c.ttm && c.currency === "USD");
  const dates = withTtm.map(c => c.ttm.asOf).sort();
  const sum = (fn) => withTtm.reduce((acc, c) => {
    const v = fn(c);
    return v != null ? acc + v : acc;
  }, 0);
  const count = (fn) => withTtm.filter(c => fn(c) != null).length;

  return {
    label,
    companyCount: withTtm.length,
    periodEndMin: dates[0] || null,
    periodEndMax: dates.at(-1) || null,
    periodEndMedian: medianDate(dates),
    ocf: sum(c => c.ttm.ocf),
    capex: sum(c => c.ttm.capex),
    capexReportingCount: count(c => c.ttm.capex),
    sbc: sum(c => c.ttm.sbc),
    sbcReportingCount: count(c => c.ttm.sbc),
    buybacks: sum(c => c.ttm.buybacks),
    buybacksReportingCount: count(c => c.ttm.buybacks),
    dividends: sum(c => c.ttm.dividends),
    dividendsReportingCount: count(c => c.ttm.dividends),
    fcf: sum(c => c.ttm.fcf),
    fcfExSbc: sum(c => c.ttm.fcfExSbc),
    laggingCount: withTtm.filter(c => c.ttm.filingLag).length,
  };
}

async function main() {
  const manifest = prepareBulkSelection();
  const extractDir = path.join(BULK_DIR, "extracted");

  // Clean old per-company JSONs and old monolithic ledger.json
  for (const f of fs.readdirSync(COMPANIES_DIR)) {
    fs.unlinkSync(path.join(COMPANIES_DIR, f));
  }
  const oldLedger = path.join(OUT_DIR, "ledger.json");
  if (fs.existsSync(oldLedger)) fs.unlinkSync(oldLedger);

  const fullRecords = [];
  const errors = [];

  for (const item of manifest.companies) {
    try {
      const cfPath = path.join(extractDir, `cf-${item.cik}.json`);
      const subPath = path.join(extractDir, `sub-${item.cik}.json`);
      let cf = fs.existsSync(cfPath) ? JSON.parse(fs.readFileSync(cfPath, "utf8")) : { cik: item.cik, facts: {} };
      let subs = fs.existsSync(subPath) ? [JSON.parse(fs.readFileSync(subPath, "utf8"))] : [];

      if (item.predecessorCik) {
        const pCfPath = path.join(extractDir, `cf-${item.predecessorCik}.json`);
        const pSubPath = path.join(extractDir, `sub-${item.predecessorCik}.json`);
        if (fs.existsSync(pCfPath)) {
          cf = mergeCompanyFacts(cf, JSON.parse(fs.readFileSync(pCfPath, "utf8")));
        }
        if (fs.existsSync(pSubPath)) {
          subs.push(JSON.parse(fs.readFileSync(pSubPath, "utf8")));
        }
      }

      const cls = classifySic(item.sic, item.ticker);
      const meta = {
        ticker: item.ticker,
        cik: item.cik,
        predecessorCik: item.predecessorCik || null,
        name: item.name,
        exchange: item.exchange,
        sic: item.sic,
        sicDescription: item.sicDescription,
        sector: cls.sector,
        isFinancial: cls.isFinancial,
        financialType: cls.financialType,
        foreign: item.form?.startsWith("20-F") || false,
      };

      const rec = buildCompanyRecord(meta, cf, subs);
      if (!rec.ttm || !Number.isFinite(rec.ttm.ocf)) {
        errors.push({ ticker: item.ticker, error: "No valid TTM OCF" });
        continue;
      }
      fullRecords.push(rec);
      fs.writeFileSync(
        path.join(COMPANIES_DIR, `${rec.ticker}.json`),
        JSON.stringify(rec)
      );
    } catch (err) {
      errors.push({ ticker: item.ticker, error: err.message });
    }
  }

  // Sort by TTM OCF descending
  fullRecords.sort((a, b) => (b.ttm?.ocf || 0) - (a.ttm?.ocf || 0));

  const compact = fullRecords.map(compactCompanyForIndex);
  const nonFin = compact.filter(c => !c.isFinancial);
  const fin = compact.filter(c => c.isFinancial);

  // Standardized annual totals by economic year (2017..2025) for non-financial USD filers
  const annualTotals = {};
  for (let yr = 2017; yr <= 2025; yr++) {
    const rows = [];
    for (const c of nonFin) {
      if (c.currency !== "USD") continue;
      const a = c.annual.find(x => x.y === yr);
      if (a) rows.push(a);
    }
    const ends = rows.map(r => r.e).sort();
    annualTotals[yr] = {
      year: yr,
      companyCount: rows.length,
      fyEndMin: ends[0] || null,
      fyEndMax: ends.at(-1) || null,
      ocf: rows.reduce((s, r) => s + (r.ocf || 0), 0),
      capex: rows.reduce((s, r) => s + (r.cap || 0), 0),
      capexReportingCount: rows.filter(r => r.cap != null).length,
      sbc: rows.reduce((s, r) => s + (r.sbc || 0), 0),
      sbcReportingCount: rows.filter(r => r.sbc != null).length,
      buybacks: rows.reduce((s, r) => s + (r.buy || 0), 0),
      buybacksReportingCount: rows.filter(r => r.buy != null).length,
      dividends: rows.reduce((s, r) => s + (r.div || 0), 0),
      dividendsReportingCount: rows.filter(r => r.div != null).length,
    };
  }

  const latestFiled = fullRecords
    .map(c => c.ttm?.latestFiled)
    .filter(Boolean)
    .sort()
    .at(-1) || SELECTION_RULE.snapshotDate;

  const indexPayload = {
    schemaVersion: "2.0",
    generatedAt: new Date().toISOString(),
    dataAsOf: latestFiled,
    selectionRule: {
      ...SELECTION_RULE,
      qualifiedUsdCount: manifest.qualifiedUsdCount,
      topRevCutoffUsd: manifest.topRevCutoffUsd,
      topOcfCutoffUsd: manifest.topOcfCutoffUsd,
      selectedCount: compact.length,
    },
    summary: {
      totalCompanies: compact.length,
      nonFinancialCount: nonFin.length,
      financialCount: fin.length,
      foreignFilerCount: compact.filter(c => c.isForeign).length,
      totalRevisions: compact.reduce((s, c) => s + c.revisionCount, 0),
      nonFinancialTtm: summarizeGroup(nonFin, "Non-financial USD filers (excludes SIC 6000-6499 banks, brokers & insurers)"),
      financialTtm: summarizeGroup(fin, "Banks, brokers & insurers (SIC 6000-6499)"),
      allTtm: summarizeGroup(compact, "All USD filers (including banks, brokers & insurers)"),
      annualTotalsNonFinancial: annualTotals,
      errors,
    },
    companies: compact,
  };

  fs.writeFileSync(path.join(OUT_DIR, "index.json"), JSON.stringify(indexPayload));

  // Write documented CSV exports
  const ttmHeaders = [
    "ticker", "cik", "name", "exchange", "sector", "sic", "is_financial", "is_foreign_20f",
    "currency", "ttm_period_end", "latest_form", "latest_filed", "ocf_method", "unaudited_interim",
    "ocf_usd", "capex_usd", "fcf_usd", "sbc_usd", "fcf_ex_sbc_usd", "buybacks_usd", "dividends_usd",
    "da_usd", "revenue_usd", "net_income_usd", "capex_pct_of_ocf", "sbc_pct_of_ocf", "sec_filing_url",
  ];
  const ttmLines = [ttmHeaders.join(",")];
  for (const c of compact) {
    const t = c.ttm;
    ttmLines.push([
      c.ticker, c.cik, c.name, c.exchange, c.sector, c.sic, c.isFinancial, c.isForeign,
      c.currency, t.asOf, t.latestForm, t.latestFiled, t.ocfMethod, t.unaudited,
      t.ocf, t.capex, t.fcf, t.sbc, t.fcfExSbc, t.buybacks, t.dividends,
      t.da, t.revenue, t.netIncome, t.capexToOcfPct, t.sbcToOcfPct, t.latestUrl,
    ].map(csvCell).join(","));
  }
  fs.writeFileSync(path.join(OUT_DIR, "cash-ledger-ttm.csv"), ttmLines.join("\n") + "\n");

  const annHeaders = [
    "ticker", "cik", "name", "sector", "is_financial", "currency", "economic_year", "fy_end",
    "ocf_usd", "capex_usd", "fcf_usd", "sbc_usd", "fcf_ex_sbc_usd", "buybacks_usd", "dividends_usd",
    "revenue_usd", "diluted_shares_split_adj",
  ];
  const annLines = [annHeaders.join(",")];
  for (const c of fullRecords) {
    for (const a of c.annual.filter(x => x.year >= 2017 && x.year <= 2025)) {
      annLines.push([
        c.ticker, c.cik, c.name, c.sector, c.isFinancial, c.currency, a.year, a.fyEnd,
        a.ocf, a.capex, a.fcf, a.sbc, a.fcfExSbc, a.buybacks, a.dividends,
        a.revenue, a.dilutedSharesAdj,
      ].map(csvCell).join(","));
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, "cash-ledger-annual.csv"), annLines.join("\n") + "\n");

  const idxSize = fs.statSync(path.join(OUT_DIR, "index.json")).size;
  console.log(`\nBuilt ${compact.length} companies (${nonFin.length} non-financial, ${fin.length} financial, ${errors.length} errors).`);
  console.log(`index.json: ${(idxSize / 1024).toFixed(1)} KB`);
  console.log(`Non-financial TTM OCF: $${(indexPayload.summary.nonFinancialTtm.ocf / 1e12).toFixed(2)}T, Capex: $${(indexPayload.summary.nonFinancialTtm.capex / 1e12).toFixed(2)}T`);
  console.log(`Period ends: ${indexPayload.summary.nonFinancialTtm.periodEndMin} to ${indexPayload.summary.nonFinancialTtm.periodEndMax} (median ${indexPayload.summary.nonFinancialTtm.periodEndMedian})`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
