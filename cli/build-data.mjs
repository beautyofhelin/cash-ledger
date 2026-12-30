#!/usr/bin/env node
// Reproducible SEC EDGAR bulk pipeline for The Cash Ledger (v3).
// Applies SELECTION_RULE, injects documented Inline XBRL supplements from
// lib/filing-supplements.json, computes matched-set ratios and reconciled
// Sources & Uses of Cash, and writes compact static JSON + CSV exports.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SELECTION_RULE, MAX_LATEST_AGE_CUTOFF, classifySic, isNonOperatingEntity } from "../lib/universe.mjs";
import {
  buildCompanyRecord,
  mergeCompanyFacts,
  injectSupplementalFacts,
  computeMatchedRatio,
} from "../lib/xbrl.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BULK_DIR = process.env.CASH_LEDGER_BULK || "/tmp/cash-ledger-bulk";
const OUT_DIR = path.join(ROOT, "web", "data");
const COMPANIES_DIR = path.join(OUT_DIR, "companies");
const SUPPLEMENTS_PATH = path.join(ROOT, "lib", "filing-supplements.json");

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(COMPANIES_DIR, { recursive: true });

const supplements = fs.existsSync(SUPPLEMENTS_PATH)
  ? JSON.parse(fs.readFileSync(SUPPLEMENTS_PATH, "utf8"))
  : { customCapexMapping: {}, laggingFilingsRecovered: [], injectedFactsByCik: {} };

function prepareBulkSelection() {
  const manifestPath = path.join(BULK_DIR, "selected-manifest.json");
  const extractDir = path.join(BULK_DIR, "extracted");
  fs.mkdirSync(extractDir, { recursive: true });

  const pyHelper = path.join(BULK_DIR, "_select_universe.py");
  const pyCode = [
    "import json, os, re, zipfile",
    "BULK = " + JSON.stringify(BULK_DIR),
    "EXTRACT = os.path.join(BULK, 'extracted')",
    "os.makedirs(EXTRACT, exist_ok=True)",
    "PREDECESSORS = " + JSON.stringify(SELECTION_RULE.predecessorCiks),
    "with open(os.path.join(BULK, 'company_tickers_exchange.json')) as f:",
    "    cte = json.load(f)",
    "by_cik = {}",
    "for cik_num, name, ticker, exch in cte['data']:",
    "    if exch not in ('NYSE', 'Nasdaq') or not ticker: continue",
    "    if re.search(r'[-.]', ticker) and ticker not in ('BRK-B', 'BF-B'): continue",
    "    cik = str(cik_num).zfill(10)",
    "    if cik not in by_cik:",
    "        by_cik[cik] = {'cik': cik, 'name': name, 'ticker': ticker, 'exchange': exch}",
    "sub_info = {}",
    "with zipfile.ZipFile(os.path.join(BULK, 'submissions.zip')) as sz:",
    "    for cik in by_cik:",
    "        fn = f'CIK{cik}.json'",
    "        if fn in sz.NameToInfo:",
    "            s = json.loads(sz.read(fn))",
    "            sub_info[cik] = {'sic': s.get('sic') or '', 'sicDesc': s.get('sicDescription') or '', 'category': s.get('category') or '', 'name': s.get('name') or by_cik[cik]['name']}",
    "OCF_TAGS = [('us-gaap','NetCashProvidedByUsedInOperatingActivities'),('us-gaap','NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'),('ifrs-full','CashFlowsFromUsedInOperatingActivities')]",
    "REV_TAGS = [('us-gaap','RevenueFromContractWithCustomerExcludingAssessedTax'),('us-gaap','Revenues'),('us-gaap','SalesRevenueNet'),('us-gaap','RevenuesNetOfInterestExpense'),('us-gaap','InterestAndDividendIncomeOperating'),('ifrs-full','Revenue')]",
    "def latest_annual_val(facts, tags, min_end='2024-10-01'):",
    "    for ns, tag in tags:",
    "        arr = facts.get(ns, {}).get(tag, {}).get('units', {}).get('USD')",
    "        if not arr: continue",
    "        best = None",
    "        for item in arr:",
    "            form = item.get('form', '')",
    "            if form not in ('10-K','10-K/A','20-F','20-F/A'): continue",
    "            start, end = item.get('start'), item.get('end')",
    "            if not start or not end or end < min_end: continue",
    "            try:",
    "                days = (int(end[:4])-int(start[:4]))*365 + (int(end[5:7])-int(start[5:7]))*30 + (int(end[8:10])-int(start[8:10]))",
    "            except Exception: continue",
    "            if not (330 <= days <= 395): continue",
    "            val = item.get('val')",
    "            if not isinstance(val, (int, float)): continue",
    "            key = (end, item.get('filed', ''), 1 if form.endswith('/A') else 0)",
    "            if best is None or key > best[0]: best = (key, val, end, form)",
    "        if best: return best[1], best[2], best[3]",
    "    return None, None, None",
    "rows = []",
    "with zipfile.ZipFile(os.path.join(BULK, 'companyfacts.zip')) as cz:",
    "    for cik, meta in by_cik.items():",
    "        fn = f'CIK{cik}.json'",
    "        pred = PREDECESSORS.get(cik)",
    "        pred_fn = f'CIK{pred}.json' if pred else None",
    "        if fn not in cz.NameToInfo and (not pred_fn or pred_fn not in cz.NameToInfo): continue",
    "        si = sub_info.get(cik, {})",
    "        if 'large accelerated filer' not in si.get('category', '').lower(): continue",
    "        cf = json.loads(cz.read(fn)) if fn in cz.NameToInfo else {'facts': {}}",
    "        ocf, ocf_end, ocf_form = latest_annual_val(cf.get('facts', {}), OCF_TAGS)",
    "        rev, _, _ = latest_annual_val(cf.get('facts', {}), REV_TAGS)",
    "        if ocf is None and pred_fn and pred_fn in cz.NameToInfo:",
    "            pcf = json.loads(cz.read(pred_fn))",
    "            ocf, ocf_end, ocf_form = latest_annual_val(pcf.get('facts', {}), OCF_TAGS)",
    "            if rev is None: rev, _, _ = latest_annual_val(pcf.get('facts', {}), REV_TAGS)",
    "        if ocf is None: continue",
    "        rows.append({**meta, 'predecessorCik': pred, 'sic': si.get('sic',''), 'sicDescription': si.get('sicDesc',''), 'ocf': ocf, 'ocfEnd': ocf_end, 'form': ocf_form, 'rev': rev})",
    "by_rev = sorted([r for r in rows if r['rev'] and r['rev'] > 0], key=lambda r: r['rev'], reverse=True)",
    "by_ocf = sorted(rows, key=lambda r: r['ocf'], reverse=True)",
    "selected_ciks = {r['cik'] for r in by_rev[:300]} | {r['cik'] for r in by_ocf[:250]}",
    "selected = sorted([r for r in rows if r['cik'] in selected_ciks], key=lambda r: r['ocf'] or 0, reverse=True)",
    "needed_ciks = set(selected_ciks) | {r['predecessorCik'] for r in selected if r.get('predecessorCik')}",
    "with zipfile.ZipFile(os.path.join(BULK, 'companyfacts.zip')) as cz, zipfile.ZipFile(os.path.join(BULK, 'submissions.zip')) as sz:",
    "    for cik in needed_ciks:",
    "        fn = f'CIK{cik}.json'",
    "        cf_out, sub_out = os.path.join(EXTRACT, f'cf-{cik}.json'), os.path.join(EXTRACT, f'sub-{cik}.json')",
    "        if fn in cz.NameToInfo and not os.path.exists(cf_out): open(cf_out, 'wb').write(cz.read(fn))",
    "        if fn in sz.NameToInfo and not os.path.exists(sub_out): open(sub_out, 'wb').write(sz.read(fn))",
    "manifest = {'qualifiedUsdCount': len(rows), 'topRevCutoffUsd': by_rev[299]['rev'] if len(by_rev)>=300 else None, 'topOcfCutoffUsd': by_ocf[249]['ocf'] if len(by_ocf)>=250 else None, 'selectedCount': len(selected), 'companies': selected}",
    "open(os.path.join(BULK, 'selected-manifest.json'), 'w').write(json.dumps(manifest))",
    "print(f'Scanned {len(rows)} qualified Large Accelerated Filers -> selected {len(selected)}.')",
  ].join("\n");

  fs.writeFileSync(pyHelper, pyCode);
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
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function compactCompanyForIndex(rec) {
  return {
    ticker: rec.ticker,
    cik: rec.cik,
    name: rec.name,
    entityName: rec.entityName,
    exchange: rec.exchange,
    sic: rec.sic,
    isReit: rec.isReit || false,
    capitalSpendingDefinition: rec.capitalSpendingDefinition || null,
    sector: rec.sector,
    isFinancial: rec.isFinancial,
    financialType: rec.financialType,
    currency: rec.currency,
    isForeign: rec.isForeign,
    isDomestic: !rec.isForeign,
    splitsCount: rec.splits.length,
    revisionCount: rec.revisionCount,
    ttm: rec.ttm ? {
      asOf: rec.ttm.asOf,
      isCurrent: rec.ttm.isCurrent,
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
      acquisitions: rec.ttm.acquisitions,
      debtIssued: rec.ttm.debtIssued,
      debtRepaid: rec.ttm.debtRepaid,
      stockIssued: rec.ttm.stockIssued,
      cashChange: rec.ttm.cashChange,
      sourcesAndUses: rec.ttm.sourcesAndUses,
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

function summarizeGroupMatched(list, label) {
  const valid = list.filter(c => c.ttm && c.currency === "USD");
  const dates = valid.map(c => c.ttm.asOf).sort();
  const sum = (fn) => valid.reduce((acc, c) => {
    const v = fn(c);
    return v != null ? acc + v : acc;
  }, 0);

  const capMatch = computeMatchedRatio(valid, c => c.ttm.capex, c => c.ttm.ocf);
  const sbcMatch = computeMatchedRatio(valid, c => c.ttm.sbc, c => c.ttm.ocf);
  const buyMatch = computeMatchedRatio(valid, c => c.ttm.buybacks, c => c.ttm.ocf);
  const divMatch = computeMatchedRatio(valid, c => c.ttm.dividends, c => c.ttm.ocf);

  return {
    label,
    companyCount: valid.length,
    periodEndMin: dates[0] || null,
    periodEndMax: dates.at(-1) || null,
    periodEndMedian: medianDate(dates),
    ocf: sum(c => c.ttm.ocf),
    capex: capMatch.numeratorSum,
    capexReportingCount: capMatch.matchedCount,
    capexMatchedOcf: capMatch.denominatorSum,
    capexToOcfPctMatched: capMatch.pct,
    sbc: sbcMatch.numeratorSum,
    sbcReportingCount: sbcMatch.matchedCount,
    sbcMatchedOcf: sbcMatch.denominatorSum,
    sbcToOcfPctMatched: sbcMatch.pct,
    buybacks: buyMatch.numeratorSum,
    buybacksReportingCount: buyMatch.matchedCount,
    buybacksMatchedOcf: buyMatch.denominatorSum,
    buybacksToOcfPctMatched: buyMatch.pct,
    dividends: divMatch.numeratorSum,
    dividendsReportingCount: divMatch.matchedCount,
    dividendsMatchedOcf: divMatch.denominatorSum,
    fcf: sum(c => c.ttm.fcf),
    fcfExSbc: sum(c => c.ttm.fcfExSbc),
    laggingCount: valid.filter(c => c.ttm.filingLag).length,
  };
}

async function main() {
  const manifest = prepareBulkSelection();
  const extractDir = path.join(BULK_DIR, "extracted");

  for (const f of fs.readdirSync(COMPANIES_DIR)) {
    fs.unlinkSync(path.join(COMPANIES_DIR, f));
  }

  const fullRecords = [];
  const excludedNonOp = [];
  const errors = [];

  for (const item of manifest.companies) {
    if (isNonOperatingEntity(item.ticker, item.name, item.sic)) {
      excludedNonOp.push({ ticker: item.ticker, name: item.name, sic: item.sic });
      continue;
    }
    try {
      const cfPath = path.join(extractDir, `cf-${item.cik}.json`);
      const subPath = path.join(extractDir, `sub-${item.cik}.json`);
      let cf = fs.existsSync(cfPath) ? JSON.parse(fs.readFileSync(cfPath, "utf8")) : { cik: item.cik, facts: {} };
      let subs = fs.existsSync(subPath) ? [JSON.parse(fs.readFileSync(subPath, "utf8"))] : [];

      if (item.predecessorCik) {
        const pCfPath = path.join(extractDir, `cf-${item.predecessorCik}.json`);
        const pSubPath = path.join(extractDir, `sub-${item.predecessorCik}.json`);
        if (fs.existsSync(pCfPath)) cf = mergeCompanyFacts(cf, JSON.parse(fs.readFileSync(pCfPath, "utf8")));
        if (fs.existsSync(pSubPath)) subs.push(JSON.parse(fs.readFileSync(pSubPath, "utf8")));
      }

      // Inject documented Inline XBRL supplements (lagging 10-Qs & custom Capex tags)
      const inj = supplements.injectedFactsByCik?.[item.cik];
      if (inj) cf = injectSupplementalFacts(cf, inj);

      const cls = classifySic(item.sic);
      const customCapex = supplements.customCapexMapping?.[item.ticker]?.tags || [];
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
        customCapexTags: customCapex,
      };

      const rec = buildCompanyRecord(meta, cf, subs);
      const capDef = supplements.capitalSpendingDefinitions?.[item.ticker];
      if (capDef) rec.capitalSpendingDefinition = capDef;
      rec.isReit = String(item.sic) === "6798";
      if (!rec.ttm || !Number.isFinite(rec.ttm.ocf)) {
        errors.push({ ticker: item.ticker, error: "No valid TTM OCF" });
        continue;
      }
      fullRecords.push(rec);
      fs.writeFileSync(path.join(COMPANIES_DIR, `${rec.ticker}.json`), JSON.stringify(rec));
    } catch (err) {
      errors.push({ ticker: item.ticker, error: err.message });
    }
  }

  fullRecords.sort((a, b) => (b.ttm?.ocf || 0) - (a.ttm?.ocf || 0));

  const compact = fullRecords.map(compactCompanyForIndex);
  const nonFinAll = compact.filter(c => !c.isFinancial);
  const nonFinCurrent = nonFinAll.filter(c => c.ttm.isCurrent);
  const nonFinOlder = nonFinAll.filter(c => !c.ttm.isCurrent);
  const finAll = compact.filter(c => c.isFinancial);
  const finCurrent = finAll.filter(c => c.ttm.isCurrent);

  // Standardized annual totals (2017..2025) with matched-set ratios
  const annualTotals = {};
  for (let yr = 2017; yr <= 2025; yr++) {
    const rows = [];
    for (const c of nonFinAll) {
      if (c.currency !== "USD") continue;
      const a = c.annual.find(x => x.y === yr);
      if (a) rows.push(a);
    }
    const ends = rows.map(r => r.e).sort();
    const capM = computeMatchedRatio(rows, r => r.cap, r => r.ocf);
    const sbcM = computeMatchedRatio(rows, r => r.sbc, r => r.ocf);
    const buyM = computeMatchedRatio(rows, r => r.buy, r => r.ocf);
    annualTotals[yr] = {
      year: yr,
      companyCount: rows.length,
      fyEndMin: ends[0] || null,
      fyEndMax: ends.at(-1) || null,
      ocf: rows.reduce((s, r) => s + (r.ocf || 0), 0),
      capex: capM.numeratorSum,
      capexReportingCount: capM.matchedCount,
      capexMatchedOcf: capM.denominatorSum,
      capexToOcfPctMatched: capM.pct,
      sbc: sbcM.numeratorSum,
      sbcReportingCount: sbcM.matchedCount,
      sbcMatchedOcf: sbcM.denominatorSum,
      sbcToOcfPctMatched: sbcM.pct,
      buybacks: buyM.numeratorSum,
      buybacksReportingCount: buyM.matchedCount,
      buybacksMatchedOcf: buyM.denominatorSum,
      buybacksToOcfPctMatched: buyM.pct,
      dividends: rows.reduce((s, r) => s + (r.div || 0), 0),
      dividendsReportingCount: rows.filter(r => r.div != null).length,
    };
  }

  // Capital spending aggregate, reported with and without REITs (SIC 6798).
  // REIT capital spending here includes property acquisitions, so the headline
  // capital-spending total and ratio use the cohort without REITs.
  const reitSplit = (list) => {
    const valid = list.filter(c => c.ttm && c.currency === "USD");
    const reits = valid.filter(c => c.isReit);
    const ex = valid.filter(c => !c.isReit);
    const pack = (rows) => {
      const m = computeMatchedRatio(rows, c => c.ttm.capex, c => c.ttm.ocf);
      return { companyCount: rows.length, capex: m.numeratorSum, matchedOcf: m.denominatorSum, capexToOcfPct: m.pct,
        ocfNet: rows.reduce((a, c) => a + (c.ttm.ocf || 0), 0) };
    };
    return {
      headline: "excludingReits",
      reitTickers: reits.map(c => c.ticker).sort(),
      reitDefinition: "For REITs (SIC 6798), capital spending includes cash paid to buy, develop and improve real estate, including property acquisitions shown on the cash-flow statement.",
      includingReits: pack(valid),
      excludingReits: pack(ex),
      reitsOnly: pack(reits),
    };
  };

  const latestFiled = fullRecords
    .map(c => c.ttm?.latestFiled)
    .filter(Boolean)
    .sort()
    .at(-1) || SELECTION_RULE.snapshotDate;

  const indexPayload = {
    schemaVersion: "3.0",
    generatedAt: new Date().toISOString(),
    dataAsOf: latestFiled,
    maxLatestAgeCutoff: MAX_LATEST_AGE_CUTOFF,
    selectionRule: {
      ...SELECTION_RULE,
      qualifiedUsdCount: manifest.qualifiedUsdCount,
      topRevCutoffUsd: manifest.topRevCutoffUsd,
      topOcfCutoffUsd: manifest.topOcfCutoffUsd,
      selectedCount: compact.length,
      excludedNonOperating: excludedNonOp,
    },
    supplementsSummary: {
      laggingFilingsRecovered: supplements.laggingFilingsRecovered || [],
      customCapexMapping: supplements.customCapexMapping || {},
      buybackRecoveryNotes: supplements.buybackRecoveryNotes || {},
    },
    summary: {
      totalCompanies: compact.length,
      nonFinancialCount: nonFinAll.length,
      nonFinancialCurrentCount: nonFinCurrent.length,
      nonFinancialOlderCount: nonFinOlder.length,
      financialCount: finAll.length,
      financialCurrentCount: finCurrent.length,
      domesticCount: compact.filter(c => c.isDomestic).length,
      foreignFilerCount: compact.filter(c => c.isForeign).length,
      totalRevisions: compact.reduce((s, c) => s + c.revisionCount, 0),
      // Default Latest 12M total strictly excludes stale filings (< 2026-06-30) and financial institutions
      nonFinancialCurrentTtm: summarizeGroupMatched(nonFinCurrent, "Current non-financial USD filers (period end >= 2026-06-30; excludes SIC 6000-6499)"),
      reitCapitalSpendingCurrent: reitSplit(nonFinCurrent),
      nonFinancialOlderTtm: summarizeGroupMatched(nonFinOlder, "Annual-only / older non-financial USD filers (period end < 2026-06-30)"),
      financialCurrentTtm: summarizeGroupMatched(finCurrent, "Current banks, brokers & insurers (SIC 6000-6499; period end >= 2026-06-30)"),
      annualTotalsNonFinancial: annualTotals,
      errors,
    },
    companies: compact,
  };

  fs.writeFileSync(path.join(OUT_DIR, "index.json"), JSON.stringify(indexPayload));

  // Documented CSV exports
  const ttmHeaders = [
    "ticker", "cik", "name", "exchange", "sector", "sic", "is_financial", "is_foreign_20f",
    "is_current_ge_2026_06_30", "currency", "ttm_period_end", "latest_form", "latest_filed",
    "ocf_method", "unaudited_interim", "ocf_usd", "capex_usd", "fcf_usd", "sbc_usd",
    "fcf_ex_sbc_usd", "buybacks_usd", "dividends_usd", "acquisitions_usd", "debt_issued_usd",
    "debt_repaid_usd", "stock_issued_usd", "cash_change_usd", "da_usd", "revenue_usd",
    "net_income_usd", "capex_pct_of_ocf", "sbc_pct_of_ocf", "sec_filing_url",
  ];
  // Keep numeric fields blank when missing, and name those fields in a final notes column.
  const csvWithNotes = (headers, values) => {
    const notes = headers
      .map((h, i) => h !== "sec_filing_url" && /_usd$|_adj$|_pct_/.test(h) && values[i] == null ? h + ": Not found in our data" : null)
      .filter(Boolean);
    return [...values, notes.join("; ")].map(csvCell).join(",");
  };
  const ttmLines = [[...ttmHeaders, "missing_value_notes"].join(",")];
  for (const c of compact) {
    const t = c.ttm;
    ttmLines.push(csvWithNotes(ttmHeaders, [
      c.ticker, c.cik, c.name, c.exchange, c.sector, c.sic, c.isFinancial, c.isForeign,
      t.isCurrent, c.currency, t.asOf, t.latestForm, t.latestFiled, t.ocfMethod, t.unaudited,
      t.ocf, t.capex, t.fcf, t.sbc, t.fcfExSbc, t.buybacks, t.dividends,
      t.acquisitions, t.debtIssued, t.debtRepaid, t.stockIssued, t.cashChange,
      t.da, t.revenue, t.netIncome, t.capexToOcfPct, t.sbcToOcfPct, t.latestUrl,
    ]) );
  }
  fs.writeFileSync(path.join(OUT_DIR, "cash-ledger-ttm.csv"), ttmLines.join("\n") + "\n");

  const annHeaders = [
    "ticker", "cik", "name", "sector", "is_financial", "is_foreign_20f", "currency",
    "economic_year", "fy_end", "ocf_usd", "capex_usd", "fcf_usd", "sbc_usd",
    "fcf_ex_sbc_usd", "buybacks_usd", "dividends_usd", "revenue_usd", "diluted_shares_split_adj",
  ];
  const annLines = [[...annHeaders, "missing_value_notes"].join(",")];
  for (const c of fullRecords) {
    for (const a of c.annual.filter(x => x.year >= 2017 && x.year <= 2025)) {
      annLines.push(csvWithNotes(annHeaders, [
        c.ticker, c.cik, c.name, c.sector, c.isFinancial, c.isForeign, c.currency,
        a.year, a.fyEnd, a.ocf, a.capex, a.fcf, a.sbc, a.fcfExSbc, a.buybacks,
        a.dividends, a.revenue, a.dilutedSharesAdj,
      ]) );
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, "cash-ledger-annual.csv"), annLines.join("\n") + "\n");

  const cur = indexPayload.summary.nonFinancialCurrentTtm;
  console.log(`\nBuilt ${compact.length} companies (excluded ${excludedNonOp.length} non-operating: ${excludedNonOp.map(x=>x.ticker).join(",")}, errors=${errors.length}).`);
  console.log(`Non-financial CURRENT (asOf >= ${MAX_LATEST_AGE_CUTOFF}): ${cur.companyCount} companies | Older/Annual-only: ${nonFinOlder.length}`);
  console.log(`Current Non-Fin OCF: $${(cur.ocf/1e12).toFixed(2)}T | Capex: $${(cur.capex/1e12).toFixed(2)}T (${cur.capexReportingCount}/${cur.companyCount}, MATCHED ${cur.capexToOcfPctMatched}%)`);
  console.log(`Current Non-Fin SBC: $${(cur.sbc/1e9).toFixed(1)}B (${cur.sbcReportingCount}/${cur.companyCount}, MATCHED ${cur.sbcToOcfPctMatched}%)`);
  console.log(`Current Non-Fin Buybacks: $${(cur.buybacks/1e9).toFixed(1)}B (${cur.buybacksReportingCount}/${cur.companyCount}, MATCHED ${cur.buybacksToOcfPctMatched}%)`);
  console.log(`Period ends (current): ${cur.periodEndMin} to ${cur.periodEndMax} (median ${cur.periodEndMedian})`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
