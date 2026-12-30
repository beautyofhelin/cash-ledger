// SEC EDGAR XBRL parser, YTD-to-TTM calculator,
// stock-split normalizer, and filing-revision detector.

export const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A"]);
export const INTERIM_FORMS = new Set(["10-Q", "10-Q/A"]);
export const VALID_FORMS = new Set([...ANNUAL_FORMS, ...INTERIM_FORMS]);
export const MAX_LATEST_AGE_CUTOFF = "2026-06-30";

export const METRIC_TAGS = {
  ocf: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
    "ifrs-full": [
      "CashFlowsFromUsedInOperatingActivities",
    ],
  },
  capex: {
    type: "duration",
    outflow: true,
    "us-gaap": [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsToAcquireProductiveAssets",
      "PaymentsToAcquireOtherProductiveAssets",
      "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets",
      "PaymentsToAcquireMachineryAndEquipment",
      "PaymentsToAcquireOtherPropertyPlantAndEquipment",
      "PaymentsToAcquireOilAndGasPropertyAndEquipment",
      "PaymentsToExploreAndDevelopOilAndGasProperties",
      "PaymentsForConstructionInProcess",
      "PaymentsForCapitalImprovements",
      "PaymentsForFlightEquipment",
      "PaymentsToDevelopRealEstateAssets",
      "PaymentsToAcquireCommercialRealEstate",
    ],
    "ifrs-full": [
      "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
      "PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets",
      "PurchaseOfOtherLongtermAssetsClassifiedAsInvestingActivities",
      "PurchaseOfExplorationAndEvaluationAssets",
    ],
  },
  sbc: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "ShareBasedCompensation",
      "AllocatedShareBasedCompensationExpense",
      "EmployeeServiceShareBasedCompensationNonvestedAwardsTotalCompensationCostNotYetRecognized", // fallback never used if above exist
    ].slice(0, 2),
    "ifrs-full": [
      "ExpenseFromSharebasedPaymentTransactionsInWhichGoodsOrServicesReceivedDidNotQualifyForRecognitionAsAssets",
      "ExpenseFromSharebasedPaymentTransactionsWithEmployees",
    ],
  },
  sbcTaxWithholding: {
    type: "duration",
    outflow: true,
    "us-gaap": [
      "PaymentsRelatedToTaxWithholdingForShareBasedCompensation",
    ],
    "ifrs-full": [],
  },
  da: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "DepreciationDepletionAndAmortization",
      "DepreciationAmortizationAndAccretionNet",
      "DepreciationAndAmortization",
      "Depreciation",
      "OtherDepreciationAndAmortization",
    ],
    "ifrs-full": [
      "DepreciationAndAmortisationExpense",
      "DepreciationExpense",
      "AdjustmentsForDepreciationAndAmortisationExpense",
    ],
  },
  buybacks: {
    type: "duration",
    outflow: true,
    "us-gaap": [
      "PaymentsForRepurchaseOfCommonStock",
      "PaymentsForRepurchaseOfEquity",
      "StockRepurchasedDuringPeriodValue",
    ],
    "ifrs-full": [
      "PaymentsToAcquireOrRedeemEntitysShares",
      "PurchaseOfTreasuryShares",
    ],
  },
  dividends: {
    type: "duration",
    outflow: true,
    "us-gaap": [
      "PaymentsOfDividendsCommonStock",
      "PaymentsOfDividends",
      "PaymentsOfOrdinaryDividends",
    ],
    "ifrs-full": [
      "DividendsPaidClassifiedAsFinancingActivities",
      "DividendsPaid",
    ],
  },
  revenue: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "SalesRevenueGoodsNet",
      "RevenuesNetOfInterestExpense",
    ],
    "ifrs-full": [
      "Revenue",
      "RevenueFromContractsWithCustomers",
    ],
  },
  netIncome: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "NetIncomeLoss",
      "ProfitLoss",
    ],
    "ifrs-full": [
      "ProfitLoss",
      "ProfitLossAttributableToOwnersOfParent",
    ],
  },
  longTermDebt: {
    type: "instant",
    outflow: false,
    "us-gaap": [
      "LongTermDebtNoncurrent",
      "LongTermDebtAndCapitalLeaseObligations",
      "LongTermDebt",
      "LongTermNotesPayable",
      "LongTermNotesAndLoans",
    ],
    "ifrs-full": [
      "NoncurrentFinancialLiabilities",
      "LongtermBorrowings",
      "NoncurrentPortionOfNoncurrentBorrowings",
    ],
  },
  cash: {
    type: "instant",
    outflow: false,
    "us-gaap": [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    ],
    "ifrs-full": [
      "CashAndCashEquivalents",
    ],
  },
  acquisitions: {
    type: "duration",
    outflow: true,
    "us-gaap": [
      "PaymentsToAcquireBusinessesNetOfCashAcquired",
      "PaymentsToAcquireBusinessesGross",
    ],
    "ifrs-full": [
      "CashFlowsUsedInObtainingControlOfSubsidiariesOrOtherBusinessesClassifiedAsInvestingActivities",
    ],
  },
  debtIssued: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "ProceedsFromIssuanceOfLongTermDebt",
      "ProceedsFromDebtNetOfIssuanceCosts",
      "ProceedsFromIssuanceOfSeniorLongTermDebt",
    ],
    "ifrs-full": [
      "ProceedsFromBorrowingsClassifiedAsFinancingActivities",
    ],
  },
  debtRepaid: {
    type: "duration",
    outflow: true,
    "us-gaap": [
      "RepaymentsOfLongTermDebt",
      "RepaymentsOfDebt",
      "RepaymentsOfSeniorDebt",
    ],
    "ifrs-full": [
      "RepaymentsOfBorrowingsClassifiedAsFinancingActivities",
    ],
  },
  stockIssued: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "ProceedsFromIssuanceOfCommonStock",
      "ProceedsFromStockOptionsExercised",
    ],
    "ifrs-full": [
      "ProceedsFromIssuingShares",
    ],
  },
  cashChange: {
    type: "duration",
    outflow: false,
    "us-gaap": [
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseExcludingExchangeRateEffect",
      "CashAndCashEquivalentsPeriodIncreaseDecrease",
    ],
    "ifrs-full": [
      "IncreaseDecreaseInCashAndCashEquivalents",
      "IncreaseDecreaseInCashAndCashEquivalentsBeforeEffectOfExchangeRateChanges",
    ],
  },
  dilutedShares: {
    type: "duration",
    unitType: "shares",
    outflow: false,
    "us-gaap": [
      "WeightedAverageNumberOfDilutedSharesOutstanding",
      "WeightedAverageNumberOfSharesOutstandingBasic",
    ],
    "ifrs-full": [
      "AdjustedWeightedAverageShares",
      "WeightedAverageShares",
    ],
  },
};

export function daysBetween(startStr, endStr) {
  const s = Date.parse(startStr + "T00:00:00Z");
  const e = Date.parse(endStr + "T00:00:00Z");
  return Math.round((e - s) / 86400000);
}

export function classifyDuration(days) {
  if (days >= 335 && days <= 385) return "FY";
  if (days >= 250 && days <= 295) return "YTD9";
  if (days >= 160 && days <= 200) return "YTD6";
  if (days >= 70 && days <= 108) return "Q";
  // Four-month first quarters exist (e.g. FedEx Q1 FY2027 ran 2026-06-01 to 2026-09-30, 121 days).
  if (days >= 109 && days <= 159) return "YTD4";
  return "OTHER";
}

// Standard Compustat/SEC calendar-year alignment:
// A fiscal year ending in January (e.g. NVDA 2026-01-25) represents the prior calendar year (2025).
export function economicYear(endDateStr) {
  const y = Number(endDateStr.slice(0, 4));
  const m = Number(endDateStr.slice(5, 7));
  return m === 1 ? y - 1 : y;
}

export function buildFilingMap(submissions, fallbackCik = null) {
  const map = new Map();
  const list = Array.isArray(submissions) ? submissions : [submissions];
  for (const sub of list) {
    const recent = sub?.filings?.recent;
    if (!recent || !Array.isArray(recent.accessionNumber)) continue;
    const subCik = sub.cik ? String(sub.cik).padStart(10, "0") : fallbackCik;
    for (let i = 0; i < recent.accessionNumber.length; i++) {
      const accn = recent.accessionNumber[i];
      if (!map.has(accn)) {
        map.set(accn, {
          cik: subCik,
          form: recent.form[i],
          filingDate: recent.filingDate[i],
          reportDate: recent.reportDate[i],
          primaryDocument: recent.primaryDocument[i],
        });
      }
    }
  }
  return map;
}

export function mergeCompanyFacts(primaryCf, predecessorCf) {
  if (!predecessorCf) return primaryCf;
  const merged = {
    cik: primaryCf.cik,
    entityName: primaryCf.entityName || predecessorCf.entityName,
    facts: {},
  };
  const namespaces = new Set([
    ...Object.keys(predecessorCf.facts || {}),
    ...Object.keys(primaryCf.facts || {}),
  ]);
  for (const ns of namespaces) {
    merged.facts[ns] = {};
    const pTags = predecessorCf.facts?.[ns] || {};
    const cTags = primaryCf.facts?.[ns] || {};
    const allTags = new Set([...Object.keys(pTags), ...Object.keys(cTags)]);
    for (const tag of allTags) {
      const units = {};
      const pUnits = pTags[tag]?.units || {};
      const cUnits = cTags[tag]?.units || {};
      const allUnits = new Set([...Object.keys(pUnits), ...Object.keys(cUnits)]);
      for (const u of allUnits) {
        units[u] = [...(pUnits[u] || []), ...(cUnits[u] || [])];
      }
      merged.facts[ns][tag] = {
        label: cTags[tag]?.label || pTags[tag]?.label || tag,
        units,
      };
    }
  }
  return merged;
}

export function injectSupplementalFacts(companyFacts, injectedForCik) {
  if (!injectedForCik || !Object.keys(injectedForCik).length) return companyFacts;
  const clone = {
    cik: companyFacts.cik,
    entityName: companyFacts.entityName,
    facts: { ...(companyFacts.facts || {}) },
  };
  for (const [fullTag, obsList] of Object.entries(injectedForCik)) {
    const [ns, tag] = fullTag.split(":");
    if (!ns || !tag) continue;
    clone.facts[ns] = { ...(clone.facts[ns] || {}) };
    const prevTag = clone.facts[ns][tag] || { label: tag, units: {} };
    const prevUsd = prevTag.units?.USD || [];
    clone.facts[ns][tag] = {
      ...prevTag,
      units: {
        ...(prevTag.units || {}),
        USD: [...prevUsd, ...obsList],
      },
    };
  }
  return clone;
}

// Compute a matched-set ratio: sum(numerator) / sum(denominator) strictly over items
// where BOTH numerator and denominator are finite numbers (never treating missing as zero).
export function computeMatchedRatio(items, numFn, denFn) {
  let numSum = 0;
  let denSum = 0;
  let matchedCount = 0;
  for (const item of items) {
    const n = numFn(item);
    const d = denFn(item);
    if (n != null && Number.isFinite(n) && d != null && Number.isFinite(d)) {
      numSum += n;
      denSum += d;
      matchedCount++;
    }
  }
  return {
    matchedCount,
    numeratorSum: numSum,
    denominatorSum: denSum,
    pct: denSum > 0 ? Number(((numSum / denSum) * 100).toFixed(2)) : null,
  };
}

// Reconcile Sources and Uses of Cash against reported net change in cash, with an explicit
// "otherSources" or "otherUses" residual so Total Sources === Total Uses.
export function buildSourcesAndUses(m) {
  if (!m || !Number.isFinite(m.ocf)) return null;
  const ocfIn = m.ocf > 0 ? m.ocf : 0;
  const ocfOut = m.ocf < 0 ? Math.abs(m.ocf) : 0;
  const debtIssued = m.debtIssued != null && m.debtIssued > 0 ? m.debtIssued : 0;
  const stockIssued = m.stockIssued != null && m.stockIssued > 0 ? m.stockIssued : 0;
  const capex = m.capex != null && m.capex > 0 ? m.capex : 0;
  const acquisitions = m.acquisitions != null && m.acquisitions > 0 ? m.acquisitions : 0;
  const buybacks = m.buybacks != null && m.buybacks > 0 ? m.buybacks : 0;
  const dividends = m.dividends != null && m.dividends > 0 ? m.dividends : 0;
  const debtRepaid = m.debtRepaid != null && m.debtRepaid > 0 ? m.debtRepaid : 0;

  const hasCashChange = m.cashChange != null && Number.isFinite(m.cashChange);
  const cashDrawdown = hasCashChange && m.cashChange < 0 ? Math.abs(m.cashChange) : 0;
  const cashAdded = hasCashChange && m.cashChange > 0 ? m.cashChange : 0;

  const knownSources = ocfIn + debtIssued + stockIssued + cashDrawdown;
  const knownUses = ocfOut + capex + acquisitions + buybacks + dividends + debtRepaid + cashAdded;
  const diff = knownUses - knownSources;
  const otherSources = diff > 0 ? diff : 0;
  const otherUses = diff < 0 ? Math.abs(diff) : 0;
  const total = knownSources + otherSources;

  return {
    reconciledToCashChange: hasCashChange,
    reportedCashChange: hasCashChange ? m.cashChange : null,
    total,
    sources: {
      ocf: ocfIn,
      debtIssued,
      stockIssued,
      cashDrawdown,
      other: otherSources,
    },
    uses: {
      ocfDeficit: ocfOut,
      capex,
      acquisitions,
      buybacks,
      dividends,
      debtRepaid,
      cashAdded,
      other: otherUses,
    },
  };
}

export function edgarUrl(cik, accn, filingMap) {
  if (!accn) return null;
  const meta = filingMap?.get(accn);
  const effectiveCik = meta?.cik || cik;
  const cikNum = String(Number(effectiveCik));
  const cleanAccn = accn.replace(/-/g, "");
  if (meta?.primaryDocument) {
    return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${cleanAccn}/${meta.primaryDocument}`;
  }
  return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${cleanAccn}/${accn}-index.htm`;
}

function pickPrimaryCurrencyUnit(tagObj) {
  const units = tagObj?.units || {};
  const keys = Object.keys(units).filter(k => /^[A-Z]{3}$/.test(k));
  const pool = keys.length ? keys : Object.keys(units);
  if (!pool.length) return null;
  let best = pool[0];
  let bestEnd = "";
  for (const k of pool) {
    const arr = units[k] || [];
    let maxEnd = "";
    for (const item of arr) {
      if (VALID_FORMS.has(item.form) && item.end && item.end > maxEnd) maxEnd = item.end;
    }
    if (maxEnd > bestEnd || (maxEnd === bestEnd && k === "USD")) {
      bestEnd = maxEnd;
      best = k;
    }
  }
  return best;
}

export function extractMetricSeries(companyFacts, metricName, filingMap, cik, extraTags = []) {
  const baseSpec = METRIC_TAGS[metricName];
  if (!baseSpec) throw new Error("Unknown metric: " + metricName);

  const spec = { ...baseSpec };
  const namespaces = ["us-gaap", "ifrs-full"];
  // Company-specific mapped tags (documented in lib/filing-supplements.json) take priority
  // over generic standard tags when both exist for the same period.
  const mappedFirst = (extraTags || []).includes("ledger:MappedCapitalSpending");
  for (const fullTag of extraTags || []) {
    const [ns, tag] = fullTag.split(":");
    if (!ns || !tag) continue;
    if (!namespaces.includes(ns)) namespaces.push(ns);
    spec[ns] = mappedFirst ? [tag, ...(spec[ns] || [])] : [...(spec[ns] || []), tag];
  }

  const factsRoot = companyFacts?.facts || {};
  const isShares = spec.unitType === "shares";

  // Determine primary currency across namespaces by latest authoritative filing date
  let chosenCurrency = isShares ? "shares" : null;
  if (!isShares) {
    let bestEnd = "";
    for (const ns of namespaces) {
      const nsObj = factsRoot[ns];
      if (!nsObj) continue;
      for (const tag of (spec[ns] || [])) {
        const tagObj = nsObj[tag];
        if (!tagObj?.units) continue;
        for (const [u, arr] of Object.entries(tagObj.units)) {
          if (!/^[A-Z]{3}$/.test(u) || !Array.isArray(arr)) continue;
          let maxEnd = "";
          for (const item of arr) {
            if (VALID_FORMS.has(item.form) && item.end && item.end > maxEnd) maxEnd = item.end;
          }
          if (maxEnd > bestEnd || (maxEnd === bestEnd && u === "USD")) {
            bestEnd = maxEnd;
            chosenCurrency = u;
          }
        }
      }
    }
  }

  // Collect all raw valid observations across namespaces/tags
  const rawObs = [];

  for (const ns of namespaces) {
    const nsObj = factsRoot[ns];
    if (!nsObj) continue;
    const tagList = spec[ns] || [];
    for (let i = 0; i < tagList.length; i++) {
      // Mapped company-specific tags sit ahead of the standard list and get negative
      // priority, so they win even against the first standard tag (priority 0).
      const prio = mappedFirst && ns === "ledger" ? i - tagList.length : i;
      const tag = tagList[i];
      const tagObj = nsObj[tag];
      if (!tagObj?.units) continue;
      const unitKey = isShares
        ? (tagObj.units.shares ? "shares" : Object.keys(tagObj.units)[0])
        : (chosenCurrency && tagObj.units[chosenCurrency] ? chosenCurrency : pickPrimaryCurrencyUnit(tagObj));
      if (!unitKey || !Array.isArray(tagObj.units[unitKey])) continue;
      if (!isShares && chosenCurrency && unitKey !== chosenCurrency) continue;

      for (const item of tagObj.units[unitKey]) {
        if (!VALID_FORMS.has(item.form)) continue;
        if (typeof item.val !== "number" || !Number.isFinite(item.val)) continue;
        if (!item.end || !item.filed) continue;
        if (spec.type === "duration") {
          if (!item.start) continue;
          const days = daysBetween(item.start, item.end);
          const kind = classifyDuration(days);
          if (kind === "OTHER") continue;
          rawObs.push({
            ns, tag, prio, unit: unitKey,
            start: item.start, end: item.end, days, kind,
            val: item.val,
            form: item.form, filed: item.filed, accn: item.accn,
            fy: item.fy ?? null, fp: item.fp ?? null,
          });
        } else {
          rawObs.push({
            ns, tag, prio, unit: unitKey,
            start: null, end: item.end, days: 0, kind: "INSTANT",
            val: item.val,
            form: item.form, filed: item.filed, accn: item.accn,
            fy: item.fy ?? null, fp: item.fp ?? null,
          });
        }
      }
    }
  }

  // Group by exact period key (start|end or end)
  const byPeriod = new Map();
  for (const obs of rawObs) {
    const key = spec.type === "duration" ? `${obs.start}|${obs.end}` : obs.end;
    if (!byPeriod.has(key)) byPeriod.set(key, []);
    byPeriod.get(key).push(obs);
  }

  const resolved = [];
  const revisions = [];
  const splitSignals = [];

  for (const [, group] of byPeriod.entries()) {
    // First find best tag priority that has recent/authoritative observations,
    // preferring the highest-priority tag (lowest prio number).
    // Within each tag, sort by filed date asc, amendment after base form.
    const byTag = new Map();
    for (const o of group) {
      const tk = `${o.ns}:${o.tag}`;
      if (!byTag.has(tk)) byTag.set(tk, []);
      byTag.get(tk).push(o);
    }

    // Check revisions & split signals within the same tag across filings
    for (const [, tagObs] of byTag.entries()) {
      tagObs.sort((a, b) => {
        if (a.filed !== b.filed) return a.filed.localeCompare(b.filed);
        const aAm = a.form.endsWith("/A") ? 1 : 0;
        const bAm = b.form.endsWith("/A") ? 1 : 0;
        return aAm - bAm;
      });
      // Deduplicate same-accession entries
      const uniqueByAccn = [];
      const seenAccn = new Set();
      for (const o of tagObs) {
        if (seenAccn.has(o.accn)) continue;
        seenAccn.add(o.accn);
        uniqueByAccn.push(o);
      }
      if (uniqueByAccn.length >= 2) {
        const first = uniqueByAccn[0];
        const last = uniqueByAccn[uniqueByAccn.length - 1];
        if (isShares && first.val > 0 && last.val > 0) {
          const ratio = last.val / first.val;
          if (ratio >= 1.45 || ratio <= 0.68) {
            splitSignals.push({
              periodStart: first.start,
              periodEnd: first.end,
              kind: first.kind,
              oldVal: first.val,
              newVal: last.val,
              ratio,
              oldFiled: first.filed,
              newFiled: last.filed,
              oldAccn: first.accn,
              newAccn: last.accn,
              tag: first.tag,
            });
          }
        } else if (!isShares && (first.kind === "FY" || first.kind === "Q" || first.kind === "YTD9")) {
          const diff = last.val - first.val;
          const pct = Math.abs(first.val) > 0 ? Math.abs(diff) / Math.abs(first.val) : (Math.abs(diff) > 0 ? 1 : 0);
          const minAbs = chosenCurrency === "USD" || chosenCurrency === "EUR" ? 15_000_000 : 100_000_000;
          if (Math.abs(diff) >= minAbs && pct >= 0.015) {
            revisions.push({
              metric: metricName,
              kind: first.kind,
              start: first.start,
              end: first.end,
              tag: first.tag,
              unit: first.unit,
              oldVal: first.val,
              newVal: last.val,
              diff,
              pctDiff: Number((pct * 100).toFixed(2)),
              oldForm: first.form,
              newForm: last.form,
              oldFiled: first.filed,
              newFiled: last.filed,
              oldAccn: first.accn,
              newAccn: last.accn,
              oldUrl: edgarUrl(cik, first.accn, filingMap),
              newUrl: edgarUrl(cik, last.accn, filingMap),
              isAmendment: last.form.endsWith("/A"),
            });
          }
        }
      }
    }

    // Choose winning observation for this period:
    // Lowest prio (most authoritative tag), then latest filed date, then amendment.
    group.sort((a, b) => {
      if (a.prio !== b.prio) return a.prio - b.prio;
      // A full-year period reported in a 10-K/20-F beats a later 10-Q comparative that
      // carries the same date range (Pilgrim's Pride Q2 2026 10-Q tagged a half-year value
      // with the FY2025 date range).
      if (a.kind === "FY" && b.kind === "FY") {
        const aAnn = ANNUAL_FORMS.has(a.form) ? 1 : 0;
        const bAnn = ANNUAL_FORMS.has(b.form) ? 1 : 0;
        if (aAnn !== bAnn) return bAnn - aAnn;
      }
      if (a.filed !== b.filed) return b.filed.localeCompare(a.filed);
      const aAm = a.form.endsWith("/A") ? 1 : 0;
      const bAm = b.form.endsWith("/A") ? 1 : 0;
      return bAm - aAm;
    });
    const win = group[0];
    resolved.push({
      ...win,
      url: edgarUrl(cik, win.accn, filingMap),
    });
  }

  resolved.sort((a, b) => a.end.localeCompare(b.end) || (a.days - b.days));

  return {
    metric: metricName,
    currency: chosenCurrency,
    observations: resolved,
    revisions,
    splitSignals,
  };
}

// Detect clean stock-split events from comparative SEC share-count restatements.
// Returns sorted split events [{ effectiveBetween: [oldFiled, newFiled], factor, label, ... }]
export function detectSplits(splitSignals) {
  if (!splitSignals || splitSignals.length === 0) return [];
  const STANDARD_RATIOS = [
    2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 50,
    1.5, 1.25, 0.5, 0.25, 0.2, 0.125, 0.1,
  ];
  const snapRatio = (r) => {
    for (const std of STANDARD_RATIOS) {
      if (Math.abs(r - std) / std <= 0.035) return std;
    }
    return null;
  };

  // Group signals by snapped factor and overlapping filing-date gap
  const candidates = [];
  for (const sig of splitSignals) {
    const snapped = snapRatio(sig.ratio);
    if (!snapped) continue;
    candidates.push({ ...sig, factor: snapped });
  }
  candidates.sort((a, b) => a.newFiled.localeCompare(b.newFiled));

  // Deduplicate events that represent the same split (same factor, newFiled within 420 days of each other
  // and oldFiled before the previous newFiled)
  const events = [];
  for (const c of candidates) {
    const existing = events.find(ev =>
      ev.factor === c.factor &&
      c.oldFiled <= ev.newFiled &&
      ev.oldFiled <= c.newFiled
    );
    if (!existing) {
      events.push({
        factor: c.factor,
        label: c.factor >= 1 ? `${c.factor}:1` : `1:${Math.round(1 / c.factor)}`,
        oldFiled: c.oldFiled,
        newFiled: c.newFiled,
        periodEnd: c.periodEnd,
        oldAccn: c.oldAccn,
        newAccn: c.newAccn,
      });
    } else if (c.oldFiled > existing.oldFiled && c.oldFiled < existing.newFiled) {
      // Narrow the effective date window
      existing.oldFiled = c.oldFiled;
    }
  }
  return events.sort((a, b) => a.newFiled.localeCompare(b.newFiled));
}

// Compute cumulative split multiplier to bring a share count filed on `filedDate`
// to the latest split basis.
export function splitFactorForFiling(filedDate, splitEvents) {
  let mult = 1;
  for (const ev of splitEvents) {
    if (filedDate <= ev.oldFiled) {
      mult *= ev.factor;
    }
  }
  return mult;
}

// Compute Trailing 12 Months (TTM) for a duration metric as of targetEndDate.
// Uses gold-standard formula: FY + Current YTD - Prior-Year Same-Length YTD.
// Falls back to summing 4 consecutive standalone quarters if YTD is unavailable.
export function computeTtmForMetric(observations, targetEndDate) {
  if (!observations || observations.length === 0) return null;

  // 1. Check if there is a direct 12-month observation ending on targetEndDate (within 5 days).
  // Distinguish audited annual filings (10-K/20-F) from unaudited 10-Q 12-month trailing figures (e.g., AMZN).
  const directAnnual = observations.find(
    o => o.kind === "FY" && ANNUAL_FORMS.has(o.form) && Math.abs(daysBetween(o.end, targetEndDate)) <= 5
  );
  if (directAnnual) {
    return {
      val: directAnnual.val,
      end: directAnnual.end,
      start: directAnnual.start,
      method: `FY (${directAnnual.form})`,
      unaudited: false,
      sources: [directAnnual],
    };
  }
  const directInterim12m = observations.find(
    o => o.kind === "FY" && INTERIM_FORMS.has(o.form) && Math.abs(daysBetween(o.end, targetEndDate)) <= 5
  );
  if (directInterim12m) {
    return {
      val: directInterim12m.val,
      end: directInterim12m.end,
      start: directInterim12m.start,
      method: `Direct 12M (${directInterim12m.form}, unaudited)`,
      unaudited: true,
      sources: [directInterim12m],
    };
  }

  // 2. Find latest annual FY (10-K / 20-F only) ending strictly before targetEndDate
  const fys = observations.filter(o => o.kind === "FY" && ANNUAL_FORMS.has(o.form) && o.end < targetEndDate);
  const latestFy = fys.at(-1);
  if (latestFy) {
    const gapFromFy = daysBetween(latestFy.end, targetEndDate);
    if (gapFromFy >= 65 && gapFromFy <= 310) {
      // Find Current YTD starting right after latestFy.end (within 1..7 days) and ending on targetEndDate (±5 days)
      const currYtd = observations.find(o =>
        Math.abs(daysBetween(o.end, targetEndDate)) <= 5 &&
        Math.abs(daysBetween(latestFy.end, o.start)) <= 7 &&
        o.days >= 70 && o.days <= 300
      );
      if (currYtd) {
        // Find Prior-Year YTD of matching duration (±10 days) ending ~365 days earlier (±14 days)
        const priorYtd = observations.find(o =>
          Math.abs(o.days - currYtd.days) <= 10 &&
          Math.abs(daysBetween(o.end, currYtd.end) - 365) <= 18
        );
        if (priorYtd) {
          return {
            val: latestFy.val + currYtd.val - priorYtd.val,
            end: currYtd.end,
            start: priorYtd.end, // approximate TTM start
            method: "FY + YTD - priorYTD (unaudited interim)",
            unaudited: true,
            sources: [latestFy, currYtd, priorYtd],
          };
        }
      }
    }
  }

  // 3. Fallback: sum 4 consecutive standalone quarters ending on targetEndDate
  const qs = observations
    .filter(o => o.kind === "Q" && o.end <= targetEndDate)
    .sort((a, b) => a.end.localeCompare(b.end));
  if (qs.length >= 4) {
    const last4 = qs.slice(-4);
    if (Math.abs(daysBetween(last4[3].end, targetEndDate)) <= 5) {
      const span = daysBetween(last4[0].start, last4[3].end);
      if (span >= 340 && span <= 385) {
        return {
          val: last4.reduce((s, q) => s + q.val, 0),
          end: last4[3].end,
          start: last4[0].start,
          method: "4Q sum (unaudited interim)",
          unaudited: last4.some(q => INTERIM_FORMS.has(q.form)),
          sources: last4,
        };
      }
    }
  }

  return null;
}

// Extract clean standalone quarters for a metric (directly reported Q + de-cumulated YTD diffs).
export function extractStandaloneQuarters(observations) {
  const byEnd = new Map();
  // First add directly reported standalone quarters
  for (const o of observations) {
    if (o.kind === "Q") {
      byEnd.set(o.end, {
        start: o.start, end: o.end, val: o.val,
        method: "direct", sources: [o],
      });
    }
  }
  // De-cumulate YTD6 - Q1 -> Q2, YTD9 - YTD6 -> Q3, FY - YTD9 -> Q4
  const ytds = observations.filter(o => o.kind === "Q" || o.kind === "YTD6" || o.kind === "YTD9" || (o.kind === "FY" && ANNUAL_FORMS.has(o.form)));
  for (const curr of ytds) {
    if (curr.kind === "Q") continue;
    if (byEnd.has(curr.end)) continue;
    // Find prior period with same start (±5 days) and ~90 days shorter
    const prev = ytds.find(p =>
      p !== curr &&
      Math.abs(daysBetween(p.start, curr.start)) <= 5 &&
      (curr.days - p.days) >= 75 && (curr.days - p.days) <= 108
    );
    if (prev) {
      byEnd.set(curr.end, {
        start: prev.end, end: curr.end,
        val: curr.val - prev.val,
        method: `${curr.kind} - ${prev.kind}`,
        sources: [curr, prev],
      });
    }
  }
  return Array.from(byEnd.values()).sort((a, b) => a.end.localeCompare(b.end));
}

// Normalize outflow magnitude (SEC cash flow tags for capex/buybacks/dividends are usually positive
// in us-gaap PaymentsToAcquire..., though occasionally negative in IFRS or rare filings).
export function normOutflow(val) {
  if (val == null) return null;
  return Math.abs(val);
}

export function buildCompanyRecord(meta, companyFacts, submissions) {
  const filingMap = buildFilingMap(submissions, meta.cik);
  const cik = meta.cik;

  const series = {};
  const allRevisions = [];
  for (const m of Object.keys(METRIC_TAGS)) {
    const extra = m === "capex" ? (meta.customCapexTags || []) : [];
    const ext = extractMetricSeries(companyFacts, m, filingMap, cik, extra);
    series[m] = ext;
    allRevisions.push(...ext.revisions);
  }

  const currency = series.ocf.currency || series.revenue.currency || "USD";
  const isForeign = Boolean(meta.foreign || currency !== "USD");

  // Detect stock splits from dilutedShares comparative restatements
  const splits = detectSplits(series.dilutedShares.splitSignals);

  // Build annual FY series (2016..2026) strictly from annual filings (10-K/20-F), never 10-Q trailing 12M
  const ocfFys = series.ocf.observations.filter(
    o => o.kind === "FY" && ANNUAL_FORMS.has(o.form) && o.end >= "2016-01-01"
  );
  const findFy = (metricName, fyEnd) => {
    const obs = series[metricName]?.observations || [];
    return obs.find(o => o.kind === "FY" && ANNUAL_FORMS.has(o.form) && Math.abs(daysBetween(o.end, fyEnd)) <= 10) || null;
  };
  const findInstant = (metricName, targetDate) => {
    const obs = series[metricName]?.observations || [];
    let best = null;
    let bestDist = Infinity;
    for (const o of obs) {
      const d = Math.abs(daysBetween(o.end, targetDate));
      if (d <= 12 && d < bestDist) {
        best = o;
        bestDist = d;
      }
    }
    return best;
  };

  const annual = [];
  const seenEconYear = new Set();
  for (const ocfObs of ocfFys) {
    const ey = economicYear(ocfObs.end);
    if (seenEconYear.has(ey)) continue;
    seenEconYear.add(ey);

    const capexObs = findFy("capex", ocfObs.end);
    const sbcObs = findFy("sbc", ocfObs.end);
    const sbcTaxObs = findFy("sbcTaxWithholding", ocfObs.end);
    const daObs = findFy("da", ocfObs.end);
    const buybackObs = findFy("buybacks", ocfObs.end);
    const divObs = findFy("dividends", ocfObs.end);
    const revObs = findFy("revenue", ocfObs.end);
    const niObs = findFy("netIncome", ocfObs.end);
    const debtObs = findInstant("longTermDebt", ocfObs.end);
    const cashObs = findInstant("cash", ocfObs.end);
    const sharesObs = findFy("dilutedShares", ocfObs.end);

    const ocf = ocfObs.val;
    const capex = normOutflow(capexObs?.val ?? null);
    const sbc = sbcObs?.val ?? null;
    const sbcTax = normOutflow(sbcTaxObs?.val ?? null);
    const da = daObs?.val != null ? Math.abs(daObs.val) : null;
    const buybacks = normOutflow(buybackObs?.val ?? null);
    const dividends = normOutflow(divObs?.val ?? null);
    const fcf = capex != null ? ocf - capex : null;
    const fcfExSbc = (fcf != null && sbc != null) ? fcf - sbc : null;

    const splitMult = sharesObs ? splitFactorForFiling(sharesObs.filed, splits) : 1;
    const sharesAdj = sharesObs ? Math.round(sharesObs.val * splitMult) : null;

    const pack = (o) => o ? {
      val: o.val, tag: o.tag, ns: o.ns, form: o.form, filed: o.filed,
      accn: o.accn, start: o.start, end: o.end, url: o.url,
    } : null;

    annual.push({
      year: ey,
      fyEnd: ocfObs.end,
      fyStart: ocfObs.start,
      ocf,
      capex,
      sbc,
      sbcTax,
      da,
      buybacks,
      dividends,
      revenue: revObs?.val ?? null,
      netIncome: niObs?.val ?? null,
      longTermDebt: debtObs?.val ?? null,
      cash: cashObs?.val ?? null,
      dilutedSharesRaw: sharesObs?.val ?? null,
      dilutedSharesAdj: sharesAdj,
      splitMult,
      fcf,
      fcfExSbc,
      capexToOcfPct: (capex != null && ocf > 0) ? Number(((capex / ocf) * 100).toFixed(1)) : null,
      sbcToOcfPct: (sbc != null && ocf > 0) ? Number(((sbc / ocf) * 100).toFixed(1)) : null,
      capexToDaRatio: (capex != null && da != null && da > 0) ? Number((capex / da).toFixed(2)) : null,
      provenance: {
        ocf: pack(ocfObs),
        capex: pack(capexObs),
        sbc: pack(sbcObs),
        sbcTax: pack(sbcTaxObs),
        da: pack(daObs),
        buybacks: pack(buybackObs),
        dividends: pack(divObs),
        revenue: pack(revObs),
        netIncome: pack(niObs),
        longTermDebt: pack(debtObs),
        cash: pack(cashObs),
        dilutedShares: pack(sharesObs),
      },
    });
  }

  // Compute Latest TTM anchored on the most recent OCF observation
  const latestOcfObs = series.ocf.observations.at(-1);
  let ttm = null;
  if (latestOcfObs) {
    const targetEnd = latestOcfObs.end;
    const ocfTtm = computeTtmForMetric(series.ocf.observations, targetEnd);
    if (ocfTtm) {
      const capexTtm = computeTtmForMetric(series.capex.observations, targetEnd);
      const sbcTtm = computeTtmForMetric(series.sbc.observations, targetEnd);
      const sbcTaxTtm = computeTtmForMetric(series.sbcTaxWithholding.observations, targetEnd);
      const daTtm = computeTtmForMetric(series.da.observations, targetEnd);
      const buybacksTtm = computeTtmForMetric(series.buybacks.observations, targetEnd);
      const divTtm = computeTtmForMetric(series.dividends.observations, targetEnd);
      const revTtm = computeTtmForMetric(series.revenue.observations, targetEnd);
      const niTtm = computeTtmForMetric(series.netIncome.observations, targetEnd);
      const acqTtm = computeTtmForMetric(series.acquisitions.observations, targetEnd);
      const debtIssTtm = computeTtmForMetric(series.debtIssued.observations, targetEnd);
      const debtRepTtm = computeTtmForMetric(series.debtRepaid.observations, targetEnd);
      const stockIssTtm = computeTtmForMetric(series.stockIssued.observations, targetEnd);
      const cashChgTtm = computeTtmForMetric(series.cashChange.observations, targetEnd);
      const debtInst = findInstant("longTermDebt", targetEnd);
      const cashInst = findInstant("cash", targetEnd);
      const latestShares = series.dilutedShares.observations
        .filter(o => Math.abs(daysBetween(o.end, targetEnd)) <= 10)
        .sort((a, b) => a.days - b.days)[0] || series.dilutedShares.observations.at(-1) || null;

      const ocf = ocfTtm.val;
      const capex = normOutflow(capexTtm?.val ?? null);
      const sbc = sbcTtm?.val ?? null;
      const sbcTax = normOutflow(sbcTaxTtm?.val ?? null);
      const da = daTtm?.val != null ? Math.abs(daTtm.val) : null;
      const buybacks = normOutflow(buybacksTtm?.val ?? null);
      const dividends = normOutflow(divTtm?.val ?? null);
      const acquisitions = normOutflow(acqTtm?.val ?? null);
      const debtIssued = debtIssTtm?.val != null ? Math.abs(debtIssTtm.val) : null;
      const debtRepaid = normOutflow(debtRepTtm?.val ?? null);
      const stockIssued = stockIssTtm?.val != null ? Math.abs(stockIssTtm.val) : null;
      const cashChange = cashChgTtm?.val ?? null;
      const fcf = capex != null ? ocf - capex : null;
      const fcfExSbc = (fcf != null && sbc != null) ? fcf - sbc : null;

      const packTtm = (t) => t ? {
        method: t.method,
        end: t.end,
        sources: t.sources.map(s => ({
          val: s.val, tag: s.tag, form: s.form, filed: s.filed,
          accn: s.accn, start: s.start, end: s.end, url: s.url,
        })),
      } : null;

      ttm = {
        asOf: targetEnd,
        latestForm: latestOcfObs.form,
        latestFiled: latestOcfObs.filed,
        latestAccn: latestOcfObs.accn,
        latestUrl: latestOcfObs.url,
        isAnnualOnly: ocfTtm.sources.every(s => ANNUAL_FORMS.has(s.form)),
        unaudited: Boolean(ocfTtm.unaudited),
        ocfMethod: ocfTtm.method,
        ocf,
        capex,
        sbc,
        sbcTax,
        da,
        buybacks,
        dividends,
        acquisitions,
        debtIssued,
        debtRepaid,
        stockIssued,
        cashChange,
        isCurrent: targetEnd >= MAX_LATEST_AGE_CUTOFF,
        sourcesAndUses: buildSourcesAndUses({ ocf, capex, acquisitions, buybacks, dividends, debtIssued, debtRepaid, stockIssued, cashChange }),
        revenue: revTtm?.val ?? null,
        netIncome: niTtm?.val ?? null,
        longTermDebt: debtInst?.val ?? null,
        cash: cashInst?.val ?? null,
        dilutedShares: latestShares?.val ?? null,
        fcf,
        fcfExSbc,
        capexToOcfPct: (capex != null && ocf > 0) ? Number(((capex / ocf) * 100).toFixed(1)) : null,
        sbcToOcfPct: (sbc != null && ocf > 0) ? Number(((sbc / ocf) * 100).toFixed(1)) : null,
        capexToDaRatio: (capex != null && da != null && da > 0) ? Number((capex / da).toFixed(2)) : null,
        provenance: {
          ocf: packTtm(ocfTtm),
          capex: packTtm(capexTtm),
          sbc: packTtm(sbcTtm),
          sbcTax: packTtm(sbcTaxTtm),
          da: packTtm(daTtm),
          buybacks: packTtm(buybacksTtm),
          dividends: packTtm(divTtm),
          acquisitions: packTtm(acqTtm),
          debtIssued: packTtm(debtIssTtm),
          debtRepaid: packTtm(debtRepTtm),
          stockIssued: packTtm(stockIssTtm),
          cashChange: packTtm(cashChgTtm),
          revenue: packTtm(revTtm),
          netIncome: packTtm(niTtm),
          cash: cashInst ? { method: "Balance Sheet Instant", end: cashInst.end, sources: [{ val: cashInst.val, tag: cashInst.tag, form: cashInst.form, filed: cashInst.filed, accn: cashInst.accn, start: null, end: cashInst.end, url: cashInst.url }] } : null,
          longTermDebt: debtInst ? { method: "Balance Sheet Instant", end: debtInst.end, sources: [{ val: debtInst.val, tag: debtInst.tag, form: debtInst.form, filed: debtInst.filed, accn: debtInst.accn, start: null, end: debtInst.end, url: debtInst.url }] } : null,
        },
      };
    }
  }

  // Recent standalone quarters (last 12 quarters) for Capex vs OCF quarterly surge view
  const qOcf = extractStandaloneQuarters(series.ocf.observations);
  const qCapex = extractStandaloneQuarters(series.capex.observations);
  const qSbc = extractStandaloneQuarters(series.sbc.observations);
  const qMap = new Map();
  for (const q of qOcf) qMap.set(q.end, { end: q.end, ocf: q.val, ocfMethod: q.method, capex: null, sbc: null, url: q.sources[0]?.url });
  for (const q of qCapex) {
    const row = qMap.get(q.end);
    if (row) row.capex = normOutflow(q.val);
  }
  for (const q of qSbc) {
    const row = qMap.get(q.end);
    if (row) row.sbc = q.val;
  }
  const quarters = Array.from(qMap.values())
    .sort((a, b) => a.end.localeCompare(b.end))
    .slice(-16)
    .map(q => ({
      ...q,
      fcf: q.capex != null ? q.ocf - q.capex : null,
      capexToOcfPct: (q.capex != null && q.ocf > 0) ? Number(((q.capex / q.ocf) * 100).toFixed(1)) : null,
    }));

  // Compute 5-year Buyback Mirage metrics (comparing earliest FY >= 2020 to latest FY or TTM)
  const recentAnnual = annual.filter(a => a.year >= 2020);
  let buybackSummary = null;
  if (recentAnnual.length >= 3) {
    const first = recentAnnual[0];
    const last = recentAnnual.at(-1);
    const cumBuybacks = recentAnnual.reduce((s, a) => s + (a.buybacks || 0), 0);
    const cumSbc = recentAnnual.reduce((s, a) => s + (a.sbc || 0), 0);
    const rawStartShares = first.dilutedSharesAdj;
    const rawEndShares = ttm?.dilutedShares || last.dilutedSharesAdj;
    // Guard against XBRL share-unit scaling mismatches (e.g. one filing in millions and another in raw shares)
    let startShares = rawStartShares;
    let endShares = rawEndShares;
    let shareChangePct = null;
    if (startShares && endShares && startShares > 0 && endShares > 0) {
      const ratio = endShares / startShares;
      if (ratio >= 0.05 && ratio <= 20 && startShares >= 100_000 && endShares >= 100_000) {
        shareChangePct = Number((((endShares - startShares) / startShares) * 100).toFixed(2));
      } else {
        // Doubtful unit-scale mismatch across filings: show as missing rather than a distorted percentage
        startShares = null;
        endShares = null;
      }
    }
    buybackSummary = {
      fromYear: first.year,
      toYear: last.year,
      cumBuybacks,
      cumSbc,
      startShares,
      endShares,
      shareChangePct,
    };
  }

  // Detect if SEC submissions shows a newer 10-K/10-Q/20-F than SEC companyfacts has ingested
  let filingLagNote = null;
  if (ttm) {
    let newestSub = null;
    for (const [accn, info] of filingMap.entries()) {
      if (!VALID_FORMS.has(info.form) || !info.reportDate) continue;
      if (!newestSub || info.reportDate > newestSub.reportDate) {
        newestSub = { accn, ...info };
      }
    }
    if (newestSub && daysBetween(ttm.asOf, newestSub.reportDate) > 45) {
      filingLagNote = {
        newerForm: newestSub.form,
        newerReportDate: newestSub.reportDate,
        newerFiled: newestSub.filingDate,
        newerUrl: edgarUrl(newestSub.cik || cik, newestSub.accn, filingMap),
        reason: "Newer filing appears in SEC EDGAR submissions, but its XBRL facts are not yet present in SEC companyfacts.",
      };
    }
  }

  // Sort revisions by absolute dollar impact descending, keep top 15
  allRevisions.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  return {
    ticker: meta.ticker,
    cik,
    predecessorCik: meta.predecessorCik || null,
    name: meta.name,
    entityName: companyFacts.entityName || meta.name,
    exchange: meta.exchange || null,
    sic: meta.sic || null,
    sicDescription: meta.sicDescription || null,
    sector: meta.sector,
    isFinancial: Boolean(meta.isFinancial),
    financialType: meta.financialType || null,
    currency,
    isForeign,
    splits,
    ttm: ttm ? { ...ttm, filingLagNote } : null,
    annual,
    quarters,
    buybackSummary,
    revisions: allRevisions.slice(0, 15),
    revisionCount: allRevisions.length,
  };
}
