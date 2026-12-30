// The Cash Ledger — Interactive SEC EDGAR Cash-Flow Explorer
// Zero external dependencies. Loads compact index.json upfront and per-company JSON on demand.

const HYPERSCALERS = new Set(["MSFT", "GOOGL", "AMZN", "META", "ORCL"]);
const YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, "TTM"];

const TERMS = {
  plain: {
    ocf: "Cash Earned",
    ocfFull: "Cash Earned from Operations",
    ocfDef: "Real cash the business brought in from running its core operations (Operating Cash Flow).",
    capex: "Reinvested in Gear & Buildings",
    capexShort: "Reinvested",
    capexDef: "Cash spent on factories, servers, AI data centers, and equipment (Capital Expenditures).",
    capexPct: "% Reinvested",
    fcf: "Cash Left Over",
    fcfDef: "Cash Earned minus Cash Reinvested in gear and buildings (Free Cash Flow).",
    sbc: "Paid in Company Stock",
    sbcShort: "Stock Pay",
    sbcDef: "Value of shares handed to employees instead of cash (Stock-Based Compensation — dilutes shareholders).",
    fcfExSbc: "Left After Stock Pay",
    fcfExSbcDef: "Cash Left Over minus employee Stock Pay (Free Cash Flow excluding SBC).",
    buybacks: "Bought Back Own Stock",
    buybacksShort: "Buybacks",
    buybacksDef: "Cash spent buying the company's own shares off the stock market.",
    dividends: "Paid Cash Dividends",
    retained: "Retained Cash / Debt & Deals",
  },
  accounting: {
    ocf: "Operating Cash Flow",
    ocfFull: "Operating Cash Flow (OCF)",
    ocfDef: "Net cash provided by operating activities (us-gaap:NetCashProvidedByUsedInOperatingActivities).",
    capex: "Capital Expenditures (Capex)",
    capexShort: "Capex",
    capexDef: "Cash outflows for property, plant, equipment, and productive assets.",
    capexPct: "Capex / OCF",
    fcf: "Free Cash Flow (FCF)",
    fcfDef: "Operating Cash Flow minus Capital Expenditures.",
    sbc: "Stock-Based Compensation (SBC)",
    sbcShort: "SBC",
    sbcDef: "Non-cash share-based compensation expense recognized in the cash-flow statement.",
    fcfExSbc: "FCF ex-SBC",
    fcfExSbcDef: "Free Cash Flow minus Stock-Based Compensation.",
    buybacks: "Share Repurchases",
    buybacksShort: "Repurchases",
    buybacksDef: "Cash payments for repurchase of common stock / equity.",
    dividends: "Cash Dividends Paid",
    retained: "Retained / Financing & M&A",
  },
};

const state = {
  data: null,
  companyCache: new Map(),
  lang: "plain",
  tab: "river",
  scope: "nonfin",
  yearIdx: YEARS.length - 1, // "TTM"
  playing: false,
  playTimer: null,
  mapYear: "TTM",
  mapIncludeFin: false,
  tablePreset: "nonfin",
  tableSector: "",
  tableQuery: "",
  tableSort: { key: "ocf", dir: "desc" },
  buybackFilter: "top",
  activeTicker: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function T(key) {
  return TERMS[state.lang][key] || key;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtUsd(v, compact = true) {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  if (compact) {
    if (a >= 1e12) return sign + "$" + (a / 1e12).toFixed(2) + "T";
    if (a >= 1e9) return sign + "$" + (a / 1e9).toFixed(1) + "B";
    if (a >= 1e6) return sign + "$" + (a / 1e6).toFixed(0) + "M";
  }
  return sign + "$" + Math.round(a).toLocaleString("en-US");
}

function fmtPct(v, decimals = 1) {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(decimals) + "%";
}

function fmtShares(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
  return Math.round(v).toLocaleString("en-US");
}

function getMetricsForYear(company, yr) {
  if (yr === "TTM") {
    const t = company.ttm;
    if (!t) return null;
    return {
      end: t.asOf,
      ocf: t.ocf,
      capex: t.capex,
      sbc: t.sbc,
      buybacks: t.buybacks,
      dividends: t.dividends,
      fcf: t.fcf,
      fcfExSbc: t.fcfExSbc,
      capexToOcfPct: t.capexToOcfPct,
      sbcToOcfPct: t.sbcToOcfPct,
      unaudited: t.unaudited,
      form: t.latestForm,
    };
  }
  const a = company.annual?.find(x => x.y === yr);
  if (!a) return null;
  return {
    end: a.e,
    ocf: a.ocf,
    capex: a.cap ?? null,
    sbc: a.sbc ?? null,
    buybacks: a.buy ?? null,
    dividends: a.div ?? null,
    fcf: a.fcf ?? null,
    fcfExSbc: a.fx ?? null,
    capexToOcfPct: a.cp ?? null,
    sbcToOcfPct: a.sp ?? null,
    unaudited: false,
    form: company.isForeign ? "20-F" : "10-K",
  };
}

function getScopeCompanies(scope) {
  const all = state.data.companies;
  if (scope === "nonfin") return all.filter(c => !c.isFinancial);
  if (scope === "financials") return all.filter(c => c.isFinancial);
  if (scope === "hyperscalers") return all.filter(c => HYPERSCALERS.has(c.ticker));
  return all.filter(c => !c.isFinancial && c.sector === scope);
}

function aggregateScope(companies, yr) {
  const rows = [];
  for (const c of companies) {
    const m = getMetricsForYear(c, yr);
    if (m && c.currency === "USD") rows.push({ c, m });
  }
  const ends = rows.map(r => r.m.end).filter(Boolean).sort();
  const sum = (fn) => rows.reduce((s, r) => {
    const v = fn(r.m);
    return v != null ? s + v : s;
  }, 0);
  const count = (fn) => rows.filter(r => fn(r.m) != null).length;
  const ocf = sum(m => m.ocf);
  const capex = sum(m => m.capex);
  const sbc = sum(m => m.sbc);
  const buybacks = sum(m => m.buybacks);
  const dividends = sum(m => m.dividends);
  const fcf = sum(m => m.fcf);
  const fcfExSbc = sum(m => m.fcfExSbc);
  return {
    rows,
    count: rows.length,
    endMin: ends[0] || "—",
    endMax: ends.at(-1) || "—",
    endMedian: ends[Math.floor(ends.length / 2)] || "—",
    ocf,
    capex,
    capexCount: count(m => m.capex),
    sbc,
    sbcCount: count(m => m.sbc),
    buybacks,
    buybacksCount: count(m => m.buybacks),
    dividends,
    dividendsCount: count(m => m.dividends),
    fcf,
    fcfExSbc,
    hasUnaudited: yr === "TTM" && rows.some(r => r.m.unaudited),
  };
}

/* ==================== RENDER HEADER & KPIS ==================== */
function renderHeaderAndKpis() {
  const d = state.data;
  const yr = YEARS[state.yearIdx];
  const scopeList = getScopeCompanies(state.scope);
  const agg = aggregateScope(scopeList, yr);

  $("#meta-asof").textContent = `SEC EDGAR snapshot ${d.selectionRule.snapshotDate} · Filings through ${d.dataAsOf}`;

  const scopeName = state.scope === "nonfin"
    ? `${agg.count} non-financial filers (excl. ${d.summary.financialCount} banks/insurers)`
    : state.scope === "financials"
      ? `${agg.count} banks, brokers & insurers (SIC 6000–6499)`
      : state.scope === "hyperscalers"
        ? `5 AI Hyperscalers (MSFT, GOOGL, AMZN, META, ORCL)`
        : `${state.scope} (${agg.count} filers)`;

  const periodDesc = yr === "TTM"
    ? `Latest 12M (unaudited 10-Q + 10-K) · ends ${agg.endMin} to ${agg.endMax} (median ${agg.endMedian})`
    : `FY ${yr} (audited 10-K/20-F) · ends ${agg.endMin} to ${agg.endMax}`;

  $("#scope-banner-text").innerHTML = `<strong>Showing:</strong> ${esc(scopeName)} &nbsp;·&nbsp; <strong>Period:</strong> ${esc(periodDesc)}`;

  const capPct = agg.ocf > 0 ? ((agg.capex / agg.ocf) * 100).toFixed(1) : null;
  const sbcPct = agg.ocf > 0 ? ((agg.sbc / agg.ocf) * 100).toFixed(1) : null;
  const buyPct = agg.ocf > 0 ? ((agg.buybacks / agg.ocf) * 100).toFixed(1) : null;
  const over100Count = agg.rows.filter(r => r.m.capexToOcfPct != null && r.m.capexToOcfPct > 100).length;
  const flipNegCount = agg.rows.filter(r => r.m.fcf != null && r.m.fcf > 0 && r.m.fcfExSbc != null && r.m.fcfExSbc < 0).length;

  const auditNote = yr === "TTM"
    ? "From annual 10-K/20-F (audited) & quarterly 10-Q (unaudited) filings"
    : "From audited annual 10-K & 20-F filings";

  $("#kpi-grid").innerHTML = `
    <div class="kpi-card" title="${esc(T("ocfDef"))}">
      <div class="kpi-label"><span>${esc(T("ocf"))}</span><span>${agg.count} filers</span></div>
      <div class="kpi-val">${fmtUsd(agg.ocf)}</div>
      <div class="kpi-sub">${esc(auditNote)}</div>
    </div>
    <div class="kpi-card kpi-red" title="${esc(T("capexDef"))}">
      <div class="kpi-label"><span>${esc(T("capexShort"))}</span><span>${capPct ? capPct + "% of cash" : "—"}</span></div>
      <div class="kpi-val">${fmtUsd(agg.capex)}</div>
      <div class="kpi-sub">Reported by ${agg.capexCount}/${agg.count} · ${over100Count} spend &gt;100% of cash earned</div>
    </div>
    <div class="kpi-card kpi-amber" title="${esc(T("sbcDef"))}">
      <div class="kpi-label"><span>${esc(T("sbcShort"))}</span><span>${sbcPct ? sbcPct + "% of cash" : "—"}</span></div>
      <div class="kpi-val">${fmtUsd(agg.sbc)}</div>
      <div class="kpi-sub">Reported by ${agg.sbcCount}/${agg.count} · ${flipNegCount} flip negative after stock pay</div>
    </div>
    <div class="kpi-card kpi-indigo" title="${esc(T("buybacksDef"))}">
      <div class="kpi-label"><span>${esc(T("buybacksShort"))}</span><span>${buyPct ? buyPct + "% of cash" : "—"}</span></div>
      <div class="kpi-val">${fmtUsd(agg.buybacks)}</div>
      <div class="kpi-sub">Reported by ${agg.buybacksCount}/${agg.count} · Plus ${fmtUsd(agg.dividends)} cash dividends</div>
    </div>
  `;
}

/* ==================== TAB 1: FOLLOW EVERY DOLLAR (RIVER + MOBILE FLOW) ==================== */
function renderRiverView() {
  const yr = YEARS[state.yearIdx];
  $("#year-label").textContent = yr === "TTM" ? "Latest 12M" : `FY ${yr}`;
  $("#financial-note-banner").hidden = state.scope !== "financials";

  const scopeList = getScopeCompanies(state.scope);
  const agg = aggregateScope(scopeList, yr);
  const posRows = agg.rows.filter(r => r.m.ocf > 0).sort((a, b) => b.m.ocf - a.m.ocf);
  const totPosOcf = posRows.reduce((s, r) => s + r.m.ocf, 0);

  // Left-side sources: if All Non-Financials, show Sectors; if a single sector/hyperscalers/financials, show Top Companies!
  const showCompaniesOnLeft = state.scope !== "nonfin";
  let leftNodes = [];
  if (!showCompaniesOnLeft) {
    const secMap = new Map();
    for (const r of posRows) {
      secMap.set(r.c.sector, (secMap.get(r.c.sector) || 0) + r.m.ocf);
    }
    const sorted = [...secMap.entries()].sort((a, b) => b[1] - a[1]);
    const top6 = sorted.slice(0, 6).map(([name, val]) => ({ id: name, label: name, val, kind: "sector" }));
    const rest = sorted.slice(6).reduce((s, x) => s + x[1], 0);
    if (rest > 0) top6.push({ id: "other", label: "Other Sectors", val: rest, kind: "none" });
    leftNodes = top6;
  } else {
    const top8 = posRows.slice(0, 6).map(r => ({
      id: r.c.ticker,
      label: `${r.c.ticker} · ${r.c.name.slice(0, 20)}`,
      val: r.m.ocf,
      kind: "company",
    }));
    const rest = posRows.slice(6).reduce((s, r) => s + r.m.ocf, 0);
    if (rest > 0) top8.push({ id: "other", label: `${posRows.length - 6} other companies`, val: rest, kind: "none" });
    leftNodes = top8;
  }

  const totCap = posRows.reduce((s, r) => s + (r.m.capex || 0), 0);
  const totBuy = posRows.reduce((s, r) => s + (r.m.buybacks || 0), 0);
  const totDiv = posRows.reduce((s, r) => s + (r.m.dividends || 0), 0);
  const totSbc = posRows.reduce((s, r) => s + (r.m.sbc || 0), 0);
  const totalOutflows = totCap + totBuy + totDiv;
  const retainedOrGap = totPosOcf - totalOutflows;

  const rightNodes = [
    { label: T("capex"), val: totCap, color: "#ef4444" },
    { label: T("buybacks"), val: totBuy, color: "#818cf8" },
    { label: T("dividends"), val: totDiv, color: "#14b8a6" },
  ];
  if (retainedOrGap >= 0) {
    rightNodes.push({ label: T("retained"), val: retainedOrGap, color: "#64748b" });
  } else {
    rightNodes.push({ label: "Funded by Debt / Cash Reserves (Outflows > Cash Earned)", val: Math.abs(retainedOrGap), color: "#f59e0b", isDeficit: true });
  }

  const yrText = yr === "TTM" ? `Latest 12M (median end ${agg.endMedian})` : `Standardized FY ${yr} (audited 10-K/20-F)`;
  $("#river-title").textContent = `Where Every $1 of ${T("ocf")} Went — ${yrText}`;
  $("#river-sub").textContent = `${posRows.length} positive-cash USD filers totaling ${fmtUsd(totPosOcf)} (${agg.count - posRows.length} negative-OCF filers excluded from proportional dollar split).`;
  $("#river-hint").textContent = showCompaniesOnLeft
    ? "Click any company bar on the left to open its SEC filing dossier"
    : "Click any sector bar on the left to drill into its top companies";

  // Build Desktop/Tablet SVG Alluvial River
  const secColors = ["#38bdf8", "#818cf8", "#f59e0b", "#10b981", "#ec4899", "#a855f7", "#22d3ee", "#64748b", "#94a3b8"];
  const W = 1320, H = 340, padT = 26, usableH = 298;
  const xL = 250, xM = 635, xR = 965, barW = 22;

  if (totPosOcf <= 0) {
    $("#river-svg-host").innerHTML = `<p style="padding:36px;text-align:center;color:#94a3b8;">No positive operating cash flow rows in this selection for ${yrText}.</p>`;
  } else {
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Interactive cash flow river">`;
    svg += `<text x="${xL}" y="18" fill="#94a3b8" font-size="11" font-weight="700" text-anchor="end">${showCompaniesOnLeft ? "TOP CASH EARNERS" : "WHO EARNED THE CASH (BY SECTOR)"}</text>`;
    svg += `<text x="${xM + barW / 2}" y="18" fill="#f8fafc" font-size="12" font-weight="800" text-anchor="middle">${esc(T("ocf").toUpperCase())} · ${fmtUsd(totPosOcf)}</text>`;
    svg += `<text x="${xR + barW}" y="18" fill="#94a3b8" font-size="11" font-weight="700">WHERE EVERY DOLLAR WENT</text>`;

    let yL = padT, yM1 = padT;
    const gapL = 7;
    const minH = 28;
    const availL = usableH - Math.max(0, leftNodes.length - 1) * gapL;
    const rawHs = leftNodes.map(n => Math.max(minH, (n.val / totPosOcf) * availL));
    const rawSum = rawHs.reduce((a, b) => a + b, 0) || 1;
    const adjHs = rawHs.map(h => (h / rawSum) * availL);
    const scaleM = usableH / totPosOcf;

    leftNodes.forEach((n, i) => {
      const hL = adjHs[i];
      const hM = n.val * scaleM;
      const col = secColors[i % secColors.length];
      const pct = ((n.val / totPosOcf) * 100).toFixed(0);
      const clickable = n.kind === "sector" || n.kind === "company";
      svg += `<g class="${clickable ? "river-node-hit" : ""}" data-kind="${n.kind}" data-id="${esc(n.id)}" data-tip="${esc(n.label + " · " + fmtUsd(n.val) + " (" + pct + "% of group cash earned)" + (clickable ? " — click to drill in" : ""))}">`;
      svg += `<path class="river-flow" d="M${xL + barW},${yL} C${(xL + xM) / 2},${yL} ${(xL + xM) / 2},${yM1} ${xM},${yM1} L${xM},${yM1 + hM} C${(xL + xM) / 2},${yM1 + hM} ${(xL + xM) / 2},${yL + hL} ${xL + barW},${yL + hL} Z" fill="${col}" fill-opacity="0.28"/>`;
      svg += `<rect x="${xL}" y="${yL}" width="${barW}" height="${hL}" rx="4" fill="${col}"/>`;
      svg += `<text x="${xL - 10}" y="${yL + hL / 2 - 2}" fill="#f1f5f9" font-size="12" font-weight="700" text-anchor="end">${esc(n.label)}</text>`;
      svg += `<text x="${xL - 10}" y="${yL + hL / 2 + 13}" fill="#94a3b8" font-size="11" text-anchor="end">${fmtUsd(n.val)} (${pct}%)</text>`;
      svg += `</g>`;
      yL += hL + gapL;
      yM1 += hM;
    });

    svg += `<rect x="${xM}" y="${padT}" width="${barW}" height="${usableH}" rx="5" fill="#e2e8f0"/>`;

    const outPositive = rightNodes.filter(r => r.val > 0);
    const outSum = outPositive.reduce((s, r) => s + r.val, 0) || 1;
    let yR = padT, yM2 = padT;
    const gapR = 10;
    const scaleR = (usableH - Math.max(0, outPositive.length - 1) * gapR) / outSum;

    outPositive.forEach(o => {
      const hR = Math.max(16, o.val * scaleR);
      const hM = (o.val / outSum) * usableH;
      const cents = Math.round((o.val / totPosOcf) * 100);
      svg += `<path class="river-flow" data-tip="${esc(o.label + " · " + fmtUsd(o.val) + " (" + cents + "¢ per $1 of cash earned)")}" d="M${xM + barW},${yM2} C${(xM + xR) / 2},${yM2} ${(xM + xR) / 2},${yR} ${xR},${yR} L${xR},${yR + hR} C${(xM + xR) / 2},${yR + hR} ${(xM + xR) / 2},${yM2 + hM} ${xM + barW},${yM2 + hM} Z" fill="${o.color}" fill-opacity="0.34"/>`;
      svg += `<rect x="${xR}" y="${yR}" width="${barW}" height="${hR}" rx="4" fill="${o.color}"/>`;
      const leadTxt = o.isDeficit ? `+${cents}¢ beyond $1 · ${fmtUsd(o.val)}` : `${cents}¢ of every $1 · ${fmtUsd(o.val)}`;
      svg += `<text x="${xR + barW + 12}" y="${yR + hR / 2 - 3}" fill="#f8fafc" font-size="13" font-weight="800">${esc(leadTxt)}</text>`;
      svg += `<text x="${xR + barW + 12}" y="${yR + hR / 2 + 13}" fill="#94a3b8" font-size="11.5">${esc(o.label)}</text>`;
      yR += hR + gapR;
      yM2 += hM;
    });

    svg += `</svg>`;
    $("#river-svg-host").innerHTML = svg;

    // Render 2017 -> Latest Capex % of Cash sparkline for current scope
    const sparkPts = YEARS.map((y, idx) => {
      const a = aggregateScope(scopeList, y);
      const pct = a.ocf > 0 ? (a.capex / a.ocf) * 100 : 0;
      return { y, idx, pct };
    });
    const spMax = Math.max(60, ...sparkPts.map(p => p.pct)) * 1.1;
    const spW = 110, spH = 24;
    const spPath = sparkPts.map((p, i) => `${i === 0 ? "M" : "L"}${(i / (sparkPts.length - 1)) * spW},${spH - (p.pct / spMax) * (spH - 4) - 2}`).join(" ");
    const curP = sparkPts[state.yearIdx];
    const cx = (state.yearIdx / (sparkPts.length - 1)) * spW;
    const cy = spH - (curP.pct / spMax) * (spH - 4) - 2;
    $("#river-sparkline").innerHTML = `
      <span>${esc(T("capexPct"))} 2017&rarr;Now</span>
      <svg width="${spW}" height="${spH}" viewBox="0 0 ${spW} ${spH}" style="width:${spW}px;height:${spH}px;overflow:visible">
        <path d="${spPath}" fill="none" stroke="#ef4444" stroke-width="2"/>
        <circle cx="${cx}" cy="${cy}" r="3.5" fill="#f8fafc" stroke="#ef4444" stroke-width="1.5"/>
      </svg>
      <strong style="font-family:var(--mono);color:#fca5a5">${curP.pct.toFixed(0)}%</strong>
    `;

    // Bind tooltips on river flows & nodes
    const tip = $("#tooltip");
    $$("#river-svg-host [data-tip]").forEach(el => {
      el.addEventListener("mousemove", (e) => {
        tip.textContent = el.dataset.tip;
        tip.hidden = false;
        tip.style.left = Math.min(window.innerWidth - 290, e.clientX + 14) + "px";
        tip.style.top = Math.min(window.innerHeight - 80, e.clientY + 14) + "px";
      });
      el.addEventListener("mouseleave", () => { tip.hidden = true; });
    });

    // Bind click-to-drill on left nodes
    $$("#river-svg-host .river-node-hit").forEach(el => {
      el.addEventListener("click", () => {
        const kind = el.dataset.kind;
        const id = el.dataset.id;
        if (kind === "company") openDossier(id);
        else if (kind === "sector") {
          state.scope = id;
          syncScopePills();
          renderAll();
        }
      });
    });
  }

  $("#river-footer").innerHTML = `
    <span class="sbc-callout">Plus ${fmtUsd(totSbc)} (${totPosOcf > 0 ? ((totSbc / totPosOcf) * 100).toFixed(1) : "0"}% of cash) ${esc(T("sbc").toLowerCase())} — non-cash share dilution, separate from cash outflows above.</span>
    <span>Period ends: ${esc(agg.endMin)} to ${esc(agg.endMax)}</span>
  `;

  // Purpose-built Mobile Dollar-Flow Visual (<= 720px)
  const capW = totPosOcf > 0 ? Math.min(100, (totCap / totPosOcf) * 100) : 0;
  const buyW = totPosOcf > 0 ? Math.min(100 - capW, (totBuy / totPosOcf) * 100) : 0;
  const divW = totPosOcf > 0 ? Math.min(100 - capW - buyW, (totDiv / totPosOcf) * 100) : 0;
  const retW = Math.max(0, 100 - capW - buyW - divW);

  $("#mobile-river-host").innerHTML = `
    <div class="mobile-dollar-box">
      <div class="mobile-dollar-head">
        <h2>Every $1 of ${esc(T("ocf"))} (${esc(yrText)})</h2>
        <p>${posRows.length} positive-cash companies · Total ${fmtUsd(totPosOcf)}</p>
      </div>
      <div class="mobile-stack-bar" aria-label="Dollar breakdown bar">
        <div style="width:${capW}%;background:#ef4444"></div>
        <div style="width:${buyW}%;background:#818cf8"></div>
        <div style="width:${divW}%;background:#14b8a6"></div>
        <div style="width:${retW}%;background:#475569"></div>
      </div>
      ${rightNodes.filter(r => r.val > 0).map(o => {
        const cents = totPosOcf > 0 ? Math.round((o.val / totPosOcf) * 100) : 0;
        return `<div class="mobile-flow-row">
          <div class="mobile-flow-left"><span class="mobile-flow-dot" style="background:${o.color}"></span><span>${esc(o.label)}</span></div>
          <div class="mobile-flow-right"><strong>${o.isDeficit ? "+" : ""}${cents}¢ / $1</strong><small>${fmtUsd(o.val)}</small></div>
        </div>`;
      }).join("")}
      <div class="mobile-flow-row">
        <div class="mobile-flow-left"><span class="mobile-flow-dot" style="background:#f59e0b"></span><span>${esc(T("sbc"))} (non-cash)</span></div>
        <div class="mobile-flow-right"><strong>${totPosOcf > 0 ? ((totSbc / totPosOcf) * 100).toFixed(1) : "0"}%</strong><small>${fmtUsd(totSbc)}</small></div>
      </div>
    </div>
  `;

  // Spotlight Top Company Dollar-Split Cards
  const topCards = posRows.slice(0, 12);
  $("#spotlight-title").textContent = `Top ${topCards.length} Cash Earners in This View (${yr === "TTM" ? "Latest 12M" : "FY " + yr})`;
  $("#spotlight-cards").innerHTML = topCards.map(({ c, m }) => {
    const capP = m.capex != null && m.ocf > 0 ? Math.min(100, Math.max(0, (m.capex / m.ocf) * 100)) : 0;
    const buyP = m.buybacks != null && m.ocf > 0 ? Math.min(100 - capP, Math.max(0, (m.buybacks / m.ocf) * 100)) : 0;
    const divP = m.dividends != null && m.ocf > 0 ? Math.min(100 - capP - buyP, Math.max(0, (m.dividends / m.ocf) * 100)) : 0;
    const over = m.capexToOcfPct != null && m.capexToOcfPct > 100;
    return `<button type="button" class="dollar-card ${over ? "over-100" : ""}" data-open-ticker="${esc(c.ticker)}">
      <div class="dc-top">
        <div>
          <span class="dc-ticker">${esc(c.ticker)}</span>
          <div class="dc-name">${esc(c.name)}</div>
        </div>
        <span class="dc-ocf">${fmtUsd(m.ocf)}</span>
      </div>
      <div class="dc-bar">
        <div style="width:${capP}%;background:#ef4444" title="Reinvested"></div>
        <div style="width:${buyP}%;background:#818cf8" title="Buybacks"></div>
        <div style="width:${divP}%;background:#14b8a6" title="Dividends"></div>
      </div>
      <div class="dc-stats">
        <span>${esc(T("capexShort"))}: <strong class="${over ? "neg" : ""}">${m.capexToOcfPct != null ? m.capexToOcfPct + "%" : "—"}</strong></span>
        <span>${esc(T("fcf"))}: <strong class="${m.fcf != null ? (m.fcf < 0 ? "neg" : "pos") : ""}">${fmtUsd(m.fcf)}</strong></span>
      </div>
    </button>`;
  }).join("");

  $$("#spotlight-cards [data-open-ticker]").forEach(btn => {
    btn.addEventListener("click", () => openDossier(btn.dataset.openTicker));
  });
}

/* ==================== TAB 2: CASH TERRITORY MAP (SQUARIFIED TREEMAP) ==================== */
function squarify(nodes, x, y, w, h) {
  const out = [];
  const total = nodes.reduce((s, n) => s + n.val, 0);
  if (!total || w <= 0 || h <= 0) return out;

  const scaled = nodes.map(n => ({ ...n, area: (n.val / total) * w * h }));
  let rx = x, ry = y, rw = w, rh = h;

  function worst(row, side) {
    const s = row.reduce((a, b) => a + b.area, 0);
    if (!s || !side) return Infinity;
    let mx = 0;
    for (const r of row) {
      const a = r.area;
      if (!a) continue;
      const ratio = Math.max((side * side * a) / (s * s), (s * s) / (side * side * a));
      if (ratio > mx) mx = ratio;
    }
    return mx;
  }

  let i = 0;
  while (i < scaled.length) {
    const horiz = rw >= rh;
    const side = horiz ? rh : rw;
    const row = [scaled[i++]];
    while (i < scaled.length) {
      const cand = [...row, scaled[i]];
      if (worst(cand, side) <= worst(row, side)) {
        row.push(scaled[i++]);
      } else break;
    }
    const rowSum = row.reduce((s, r) => s + r.area, 0);
    if (horiz) {
      const colW = side > 0 ? rowSum / side : 0;
      let cy = ry;
      for (const r of row) {
        const ch = colW > 0 ? r.area / colW : 0;
        out.push({ ...r, x: rx, y: cy, w: colW, h: ch });
        cy += ch;
      }
      rx += colW;
      rw -= colW;
    } else {
      const rowH = side > 0 ? rowSum / side : 0;
      let cx = rx;
      for (const r of row) {
        const cw = rowH > 0 ? r.area / rowH : 0;
        out.push({ ...r, x: cx, y: ry, w: cw, h: rowH });
        cx += cw;
      }
      ry += rowH;
      rh -= rowH;
    }
  }
  return out;
}

function colorForCapex(pct) {
  if (pct == null) return "#334155";
  if (pct >= 100) return "#dc2626";
  if (pct >= 75) return "#ea580c";
  if (pct >= 50) return "#d97706";
  if (pct >= 25) return "#0d9488";
  return "#059669";
}

function renderMapView() {
  const yr = state.mapYear === "TTM" ? "TTM" : Number(state.mapYear);
  const pool = state.data.companies.filter(c => state.mapIncludeFin || !c.isFinancial);
  const rows = [];
  for (const c of pool) {
    const m = getMetricsForYear(c, yr);
    if (m && m.ocf > 0 && c.currency === "USD") rows.push({ c, m });
  }
  rows.sort((a, b) => b.m.ocf - a.m.ocf);

  const bySec = new Map();
  for (const r of rows) {
    if (!bySec.has(r.c.sector)) bySec.set(r.c.sector, []);
    bySec.get(r.c.sector).push(r);
  }
  const secNodes = [...bySec.entries()].map(([sector, arr]) => ({
    sector,
    val: arr.reduce((s, r) => s + r.m.ocf, 0),
    arr: arr.sort((a, b) => b.m.ocf - a.m.ocf),
  })).sort((a, b) => b.val - a.val);

  const W = 1320, H = 580;
  const secRects = squarify(secNodes, 0, 0, W, H);

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cash Territory Map treemap">`;
  for (const sr of secRects) {
    svg += `<rect x="${sr.x + 1}" y="${sr.y + 1}" width="${Math.max(0, sr.w - 2)}" height="${Math.max(0, sr.h - 2)}" fill="#090d16" stroke="#334155" stroke-width="1.5"/>`;
    const hh = sr.h > 44 && sr.w > 100 ? 19 : 0;
    if (hh) {
      const lbl = sr.w > 180 ? `${sr.sector.toUpperCase()} (${fmtUsd(sr.val)})` : sr.sector.toUpperCase().slice(0, 14);
      svg += `<text x="${sr.x + 6}" y="${sr.y + 14}" fill="#cbd5e1" font-size="10.5" font-weight="700">${esc(lbl)}</text>`;
    }
    const cRects = squarify(
      sr.arr.map(r => ({ ...r, val: r.m.ocf })),
      sr.x + 2, sr.y + hh + 2, Math.max(0, sr.w - 4), Math.max(0, sr.h - hh - 4)
    );
    for (const cr of cRects) {
      const col = colorForCapex(cr.m.capexToOcfPct);
      svg += `<g class="map-tile" data-ticker="${esc(cr.c.ticker)}" data-tip="${esc(cr.c.ticker + " — " + cr.c.name + " | " + T("ocf") + ": " + fmtUsd(cr.m.ocf) + " | " + T("capexShort") + ": " + fmtUsd(cr.m.capex) + " (" + (cr.m.capexToOcfPct != null ? cr.m.capexToOcfPct + "%" : "n/a") + ")")}" style="cursor:pointer">`;
      svg += `<rect x="${cr.x + 0.8}" y="${cr.y + 0.8}" width="${Math.max(0, cr.w - 1.6)}" height="${Math.max(0, cr.h - 1.6)}" rx="3" fill="${col}" fill-opacity="0.88" stroke="#090d16" stroke-width="1"/>`;
      if (cr.w > 46 && cr.h > 24) {
        svg += `<text x="${cr.x + 5}" y="${cr.y + 15}" fill="#ffffff" font-size="${cr.w > 95 ? 12.5 : 10.5}" font-weight="800">${esc(cr.c.ticker)}</text>`;
        if (cr.w > 66 && cr.h > 38) {
          svg += `<text x="${cr.x + 5}" y="${cr.y + 29}" fill="rgba(255,255,255,0.88)" font-size="10">${fmtUsd(cr.m.ocf)} · ${cr.m.capexToOcfPct != null ? cr.m.capexToOcfPct + "%" : "—"}</text>`;
        }
      }
      svg += `</g>`;
    }
  }
  svg += `</svg>`;
  $("#map-svg-host").innerHTML = svg;

  const tip = $("#tooltip");
  $$("#map-svg-host .map-tile").forEach(el => {
    el.addEventListener("click", () => openDossier(el.dataset.ticker));
    el.addEventListener("mousemove", (e) => {
      tip.textContent = el.dataset.tip;
      tip.hidden = false;
      tip.style.left = Math.min(window.innerWidth - 290, e.clientX + 14) + "px";
      tip.style.top = Math.min(window.innerHeight - 80, e.clientY + 14) + "px";
    });
    el.addEventListener("mouseleave", () => { tip.hidden = true; });
  });

  // Purpose-built Mobile Sector List for Map Tab
  $("#mobile-map-host").innerHTML = secNodes.map(sn => `
    <div class="mobile-dollar-box" style="margin-bottom:12px">
      <div class="mobile-dollar-head">
        <h2>${esc(sn.sector)}</h2>
        <p>${sn.arr.length} companies · ${fmtUsd(sn.val)} ${esc(T("ocf").toLowerCase())}</p>
      </div>
      ${sn.arr.slice(0, 6).map(r => `
        <div class="mobile-flow-row" data-open-ticker="${esc(r.c.ticker)}" style="cursor:pointer">
          <div class="mobile-flow-left">
            <span class="mobile-flow-dot" style="background:${colorForCapex(r.m.capexToOcfPct)}"></span>
            <span><strong>${esc(r.c.ticker)}</strong> ${esc(r.c.name.slice(0, 22))}</span>
          </div>
          <div class="mobile-flow-right">
            <strong>${fmtUsd(r.m.ocf)}</strong>
            <small>${r.m.capexToOcfPct != null ? r.m.capexToOcfPct + "% capex" : "capex —"}</small>
          </div>
        </div>
      `).join("")}
    </div>
  `).join("");

  $$("#mobile-map-host [data-open-ticker]").forEach(el => {
    el.addEventListener("click", () => openDossier(el.dataset.openTicker));
  });
}

/* ==================== TAB 3: COMPANY LEDGER TABLE ==================== */
function renderTableView() {
  // Update headers according to Plain English vs Accounting toggle
  $$("#ledger-table th[data-term]").forEach(th => {
    const key = th.dataset.term;
    th.textContent = T(key === "capex" ? "capexShort" : key === "sbc" ? "sbcShort" : key === "buybacks" ? "buybacksShort" : key);
    th.title = T(key + "Def") || "";
  });

  let rows = state.data.companies.filter(c => c.ttm);
  if (state.tablePreset === "nonfin") rows = rows.filter(c => !c.isFinancial);
  else if (state.tablePreset === "financials") rows = rows.filter(c => c.isFinancial);
  else if (state.tablePreset === "over100") rows = rows.filter(c => !c.isFinancial && c.ttm.capexToOcfPct != null && c.ttm.capexToOcfPct > 100);
  else if (state.tablePreset === "flipneg") rows = rows.filter(c => !c.isFinancial && c.ttm.fcf != null && c.ttm.fcf > 0 && c.ttm.fcfExSbc != null && c.ttm.fcfExSbc < 0);
  else if (state.tablePreset === "foreign") rows = rows.filter(c => c.isForeign);
  else if (state.tablePreset === "lagging") rows = rows.filter(c => c.ttm.filingLag);

  if (state.tableSector) rows = rows.filter(c => c.sector === state.tableSector);
  if (state.tableQuery) {
    const q = state.tableQuery.toLowerCase();
    rows = rows.filter(c => c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
  }

  const { key, dir } = state.tableSort;
  const mult = dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    const va = key === "ticker" ? a.ticker : key === "sector" ? a.sector : key === "asOf" ? a.ttm.asOf : a.ttm[key];
    const vb = key === "ticker" ? b.ticker : key === "sector" ? b.sector : key === "asOf" ? b.ttm.asOf : b.ttm[key];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === "string") return va.localeCompare(vb) * mult;
    return (va - vb) * mult;
  });

  const ends = rows.map(r => r.ttm.asOf).sort();
  $("#table-meta-bar").textContent = `Showing ${rows.length} companies · Period ends ${ends[0] || "—"} to ${ends.at(-1) || "—"} · Click any row for full SEC filing receipts.`;

  $("#ledger-tbody").innerHTML = rows.map(c => {
    const t = c.ttm;
    const badges = [
      c.isFinancial ? '<span class="tag-badge tag-fin">FIN</span>' : "",
      c.isForeign ? '<span class="tag-badge tag-20f">20-F</span>' : "",
      t.filingLag ? `<span class="tag-badge tag-lag" title="Newer ${esc(t.filingLag.newerForm)} (${esc(t.filingLag.newerReportDate)}) not yet in SEC companyfacts">LAG</span>` : "",
    ].join("");
    return `<tr data-open-ticker="${esc(c.ticker)}">
      <td><strong>${esc(c.ticker)}</strong>${badges}<br><span style="color:#94a3b8;font-size:11.5px">${esc(c.name.slice(0, 32))}</span></td>
      <td>${esc(c.sector)}</td>
      <td>${esc(t.asOf)}<br><span style="color:#64748b;font-size:11px">${esc(t.latestForm)}${t.unaudited ? " · unaud." : ""}</span></td>
      <td class="num ${t.ocf < 0 ? "val-neg" : ""}">${fmtUsd(t.ocf)}</td>
      <td class="num ${t.capex == null ? "val-miss" : ""}">${fmtUsd(t.capex)}</td>
      <td class="num ${t.capexToOcfPct > 100 ? "val-neg" : t.capexToOcfPct == null ? "val-miss" : ""}">${fmtPct(t.capexToOcfPct)}</td>
      <td class="num ${t.fcf == null ? "val-miss" : t.fcf < 0 ? "val-neg" : "val-pos"}">${fmtUsd(t.fcf)}</td>
      <td class="num ${t.sbc == null ? "val-miss" : ""}">${fmtUsd(t.sbc)}</td>
      <td class="num ${t.fcfExSbc == null ? "val-miss" : t.fcfExSbc < 0 ? "val-neg" : "val-pos"}">${fmtUsd(t.fcfExSbc)}</td>
      <td class="num ${t.buybacks == null ? "val-miss" : ""}">${fmtUsd(t.buybacks)}</td>
      <td><a href="${esc(t.latestUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">SEC &nearr;</a></td>
    </tr>`;
  }).join("");

  $$("#ledger-tbody [data-open-ticker]").forEach(tr => {
    tr.addEventListener("click", () => openDossier(tr.dataset.openTicker));
  });

  // Mobile cards for Table Tab (<= 720px)
  $("#mobile-table-cards").innerHTML = rows.slice(0, 40).map(c => {
    const t = c.ttm;
    return `<button type="button" class="dollar-card" style="margin-bottom:9px" data-open-ticker="${esc(c.ticker)}">
      <div class="dc-top">
        <div><span class="dc-ticker">${esc(c.ticker)}</span> <span class="dc-name">${esc(c.name)}</span></div>
        <span class="dc-ocf">${fmtUsd(t.ocf)}</span>
      </div>
      <div class="dc-stats" style="margin-top:6px">
        <span>${esc(T("capexShort"))}: <strong>${fmtUsd(t.capex)}</strong> (${fmtPct(t.capexToOcfPct)})</span>
        <span>${esc(T("fcf"))}: <strong class="${t.fcf < 0 ? "neg" : "pos"}">${fmtUsd(t.fcf)}</strong></span>
      </div>
      <div class="dc-stats" style="margin-top:3px">
        <span>${esc(T("sbcShort"))}: <strong>${fmtUsd(t.sbc)}</strong></span>
        <span>Period: ${esc(t.asOf)}</span>
      </div>
    </button>`;
  }).join("") + (rows.length > 40 ? `<p style="text-align:center;color:#94a3b8;font-size:12px;padding:8px">Showing top 40 of ${rows.length} matches. Use search above to narrow.</p>` : "");

  $$("#mobile-table-cards [data-open-ticker]").forEach(btn => {
    btn.addEventListener("click", () => openDossier(btn.dataset.openTicker));
  });
}

/* ==================== TAB 4: BUYBACKS & SHARE COUNT ==================== */
function renderBuybacksView() {
  let list = state.data.companies.filter(c => c.buybackSummary && c.buybackSummary.cumBuybacks > 0);
  if (state.buybackFilter === "top") {
    list.sort((a, b) => b.buybackSummary.cumBuybacks - a.buybackSummary.cumBuybacks);
  } else if (state.buybackFilter === "grew") {
    list = list.filter(c => c.buybackSummary.shareChangePct != null && c.buybackSummary.shareChangePct > 0)
      .sort((a, b) => b.buybackSummary.cumBuybacks - a.buybackSummary.cumBuybacks);
  } else if (state.buybackFilter === "shrank") {
    list = list.filter(c => c.buybackSummary.shareChangePct != null && c.buybackSummary.shareChangePct < 0)
      .sort((a, b) => a.buybackSummary.shareChangePct - b.buybackSummary.shareChangePct);
  }

  $("#buybacks-host").innerHTML = list.slice(0, 30).map(c => {
    const b = c.buybackSummary;
    const chgClass = b.shareChangePct == null ? "val-miss" : b.shareChangePct > 0 ? "val-neg" : "val-pos";
    const chgTxt = b.shareChangePct == null ? "— (scale n/a)" : (b.shareChangePct > 0 ? "+" : "") + b.shareChangePct.toFixed(1) + "%";
    return `<div class="bb-card" data-open-ticker="${esc(c.ticker)}">
      <div class="bb-head">
        <div><strong>${esc(c.ticker)}</strong> <span style="color:#94a3b8;font-size:12px">${esc(c.name)}</span></div>
        <span style="font-size:11.5px;color:#64748b">${b.fromYear}&rarr;${b.toYear}${c.splitsCount ? " · " + c.splitsCount + " split(s)" : ""}</span>
      </div>
      <div class="bb-metrics">
        <div><span>Cumulative Buybacks</span><strong>${fmtUsd(b.cumBuybacks)}</strong></div>
        <div><span>Cumulative Stock Pay</span><strong>${fmtUsd(b.cumSbc)}</strong></div>
        <div><span>Split-Adj. Shares</span><strong class="${chgClass}">${chgTxt}</strong></div>
      </div>
    </div>`;
  }).join("");

  $$("#buybacks-host [data-open-ticker]").forEach(el => {
    el.addEventListener("click", () => openDossier(el.dataset.openTicker));
  });
}

/* ==================== TAB 5: METHOD, REVISIONS & DATA ==================== */
function renderMethodView() {
  const rule = state.data.selectionRule;
  const s = state.data.summary;
  const lagging = state.data.companies.filter(c => c.ttm?.filingLag);

  $("#method-host").innerHTML = `
    <div class="method-card">
      <h3>Universe Selection Rule (Reproducible)</h3>
      <p>Snapshot date: <strong>${esc(rule.snapshotDate)}</strong> · Evaluated <strong>${rule.qualifiedUsdCount.toLocaleString("en-US")}</strong> qualified NYSE/Nasdaq USD Large Accelerated Filers, selecting <strong>${s.totalCompanies}</strong> companies (${s.nonFinancialCount} non-financial, ${s.financialCount} banks/brokers/insurers).</p>
      <ul>
        ${rule.criteria.map(c => `<li>${esc(c)}</li>`).join("")}
      </ul>
      <p style="font-size:12px;color:#94a3b8">Cutoffs on ${esc(rule.snapshotDate)}: Top-300 FY Revenue &ge; ${fmtUsd(rule.topRevCutoffUsd)} · Top-250 FY OCF &ge; ${fmtUsd(rule.topOcfCutoffUsd)}.</p>
    </div>

    <div class="method-card">
      <h3>Audited vs. Unaudited &amp; Period-End Disclosure</h3>
      <p><strong>Annual figures (10-K / 20-F):</strong> Audited full fiscal year statements. Standardized annual views (2017–2025) align fiscal years ending in January to the prior calendar year.</p>
      <p><strong>Trailing 12 Months (Latest 12M):</strong> Combines audited annual 10-K figures with <strong>unaudited</strong> quarterly 10-Q figures via <code>FY + Current YTD &minus; Prior-Year YTD</code> (or a company's directly reported 12-month trailing 10-Q line, labeled <code>Direct 12M (10-Q, unaudited)</code>).</p>
      <p><strong>Mixed period ends:</strong> Public companies have different fiscal calendars. Every total on this site states its exact company count and period-end date range. Switch the year slider to <strong>FY 2025</strong> for standardized full-year totals.</p>
    </div>

    <div class="method-card full-span">
      <h3>Plain-English Glossary</h3>
      <div class="glossary-list">
        <div class="glossary-item"><strong>Cash Earned (Operating Cash Flow)</strong>${esc(TERMS.plain.ocfDef)}</div>
        <div class="glossary-item"><strong>Reinvested in Gear &amp; Buildings (Capex)</strong>${esc(TERMS.plain.capexDef)}</div>
        <div class="glossary-item"><strong>Cash Left Over (Free Cash Flow)</strong>${esc(TERMS.plain.fcfDef)}</div>
        <div class="glossary-item"><strong>Paid in Company Stock (SBC)</strong>${esc(TERMS.plain.sbcDef)}</div>
        <div class="glossary-item"><strong>Bought Back Own Stock (Buybacks)</strong>${esc(TERMS.plain.buybacksDef)}</div>
        <div class="glossary-item"><strong>Banks &amp; Insurers (SIC 6000–6499)</strong>Excluded from non-financial corporate totals by default because customer deposit, loan, and trading-book swings dominate bank operating cash flow.</div>
      </div>
    </div>

    <div class="method-card">
      <h3>SEC Filing-Ingestion Lags Detected (${lagging.length} filers)</h3>
      <p>When SEC EDGAR <code>submissions.zip</code> shows a newer 10-K/10-Q/20-F than SEC's <code>companyfacts.zip</code> has ingested, we flag the company instead of silently hiding the gap:</p>
      <ul>
        ${lagging.slice(0, 10).map(c => `<li><strong>${esc(c.ticker)}</strong>: data stops at ${esc(c.ttm.asOf)}, while newer ${esc(c.ttm.filingLag.newerForm)} (${esc(c.ttm.filingLag.newerReportDate)}) is on EDGAR.</li>`).join("")}
      </ul>
    </div>

    <div class="method-card">
      <h3>Documented Data Exports (MIT License)</h3>
      <p>Download the exact static files powering this site for your own verification or analysis:</p>
      <ul>
        <li><a href="./data/cash-ledger-ttm.csv" download><code>cash-ledger-ttm.csv</code></a> — All ${s.totalCompanies} companies, Latest 12M metrics, period ends, audit flags, and direct <code>sec.gov</code> URLs.</li>
        <li><a href="./data/cash-ledger-annual.csv" download><code>cash-ledger-annual.csv</code></a> — Audited annual 2017–2025 fiscal-year series for all ${s.totalCompanies} companies.</li>
        <li><a href="./data/index.json" download><code>index.json</code></a> — Compact machine-readable JSON index (per-company full provenance at <code>./data/companies/{TICKER}.json</code>).</li>
      </ul>
    </div>
  `;
}

/* ==================== COMPANY DOSSIER & SHARE CARD ==================== */
async function loadFullCompany(ticker) {
  const key = ticker.toUpperCase();
  if (state.companyCache.has(key)) return state.companyCache.get(key);
  const res = await fetch(`./data/companies/${encodeURIComponent(key)}.json`);
  if (!res.ok) throw new Error("Company data not found: " + key);
  const rec = await res.json();
  state.companyCache.set(key, rec);
  return rec;
}

async function openDossier(ticker) {
  state.activeTicker = ticker.toUpperCase();
  if (location.hash !== `#company/${state.activeTicker}`) {
    history.replaceState(null, "", `#company/${state.activeTicker}`);
  }
  $("#share-modal").hidden = true;
  $("#dossier-modal").hidden = false;
  $("#dossier-title").textContent = `Loading ${state.activeTicker}…`;
  $("#dossier-kicker").textContent = "";
  $("#dossier-body").innerHTML = "";

  try {
    const rec = await loadFullCompany(state.activeTicker);
    const t = rec.ttm;
    $("#dossier-kicker").textContent = `${rec.ticker} · CIK ${rec.cik} · ${rec.exchange || "US"} · ${rec.sector}${rec.isFinancial ? " (Financial Institution)" : ""}`;
    $("#dossier-title").textContent = rec.name;

    const capCents = (t.capex != null && t.ocf > 0) ? Math.round((t.capex / t.ocf) * 100) : null;
    const summarySentence = t.ocf > 0
      ? `In the 12 months ending <strong>${esc(t.asOf)}</strong>, ${esc(rec.name)} earned <strong>${fmtUsd(t.ocf)}</strong> in operating cash${capCents != null ? ` and reinvested <strong>${fmtUsd(t.capex)}</strong> (${capCents}¢ of every $1) into equipment, buildings, or infrastructure, leaving <strong>${fmtUsd(t.fcf)}</strong> in cash left over` : " (cash capital spending not reported under standard us-gaap/ifrs tags)"}${t.sbc != null ? `, alongside <strong>${fmtUsd(t.sbc)}</strong> paid to employees in company stock` : ""}.`
      : `In the 12 months ending <strong>${esc(t.asOf)}</strong>, ${esc(rec.name)} reported negative operating cash flow of <strong>${fmtUsd(t.ocf)}</strong>.`;

    const lagHtml = t.filingLagNote
      ? `<div class="notice-banner"><strong>SEC companyfacts lag:</strong> ${esc(t.filingLagNote.reason)} Newer <a href="${esc(t.filingLagNote.newerUrl)}" target="_blank" rel="noopener">${esc(t.filingLagNote.newerForm)} (period ${esc(t.filingLagNote.newerReportDate)}) &nearr;</a> is filed on EDGAR.</div>`
      : "";

    // Build compact 10-year annual SVG bar chart (OCF vs Capex)
    const ann = rec.annual.filter(a => a.year >= 2017);
    const maxA = Math.max(1, ...ann.map(a => Math.max(Math.abs(a.ocf || 0), Math.abs(a.capex || 0))));
    const cw = 860, ch = 190, pl = 58, pb = 26, pt = 14, bw = ann.length ? Math.min(24, ((cw - pl - 20) / ann.length) * 0.36) : 16;
    let chartSvg = `<svg viewBox="0 0 ${cw} ${ch}" style="width:100%;height:auto;background:#0b111e;border-radius:10px;border:1px solid #1e293b">`;
    ann.forEach((a, i) => {
      const gx = pl + (i + 0.5) * ((cw - pl - 20) / Math.max(1, ann.length));
      const hOcf = (Math.max(0, a.ocf || 0) / maxA) * (ch - pt - pb);
      const hCap = (Math.max(0, a.capex || 0) / maxA) * (ch - pt - pb);
      chartSvg += `<rect x="${gx - bw - 1}" y="${ch - pb - hOcf}" width="${bw}" height="${hOcf}" rx="2" fill="#38bdf8"/>`;
      if (a.capex != null) {
        chartSvg += `<rect x="${gx + 1}" y="${ch - pb - hCap}" width="${bw}" height="${hCap}" rx="2" fill="#ef4444"/>`;
      }
      chartSvg += `<text x="${gx}" y="${ch - 8}" fill="#94a3b8" font-size="11" text-anchor="middle">${a.year}</text>`;
    });
    chartSvg += `<text x="8" y="24" fill="#38bdf8" font-size="10.5" font-weight="700">${fmtUsd(maxA)}</text>`;
    chartSvg += `</svg>`;

    // Provenance receipt rows
    const provKeys = [
      ["ocf", T("ocf")],
      ["capex", T("capexShort")],
      ["sbc", T("sbcShort")],
      ["buybacks", T("buybacksShort")],
      ["dividends", T("dividends")],
      ["revenue", "Revenue"],
    ];
    const provRows = provKeys.map(([k, lbl]) => {
      const p = t.provenance?.[k];
      if (!p) return `<tr><td>${esc(lbl)}</td><td class="num val-miss">—</td><td>Not reported</td><td>—</td></tr>`;
      const src = p.sources?.[0];
      return `<tr>
        <td><strong>${esc(lbl)}</strong></td>
        <td class="num">${fmtUsd(t[k])}</td>
        <td><code>${esc(src?.tag || "")}</code><br><span style="color:#64748b;font-size:11px">Method: ${esc(p.method)}</span></td>
        <td>${p.sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.form)} (${esc(s.end)}) &nearr;</a>`).join("<br>")}</td>
      </tr>`;
    }).join("");

    const revHtml = rec.revisions?.length
      ? `<div class="dossier-section">
          <h3>Filing Revisions Detected (${rec.revisionCount} total, showing top ${Math.min(5, rec.revisions.length)})</h3>
          <div class="table-scroll"><table class="ledger-table">
            <thead><tr><th>Metric</th><th>Period End</th><th class="num">Original</th><th class="num">Revised</th><th class="num">Change</th><th>Filings</th></tr></thead>
            <tbody>${rec.revisions.slice(0, 5).map(r => `<tr>
              <td>${esc(r.metric)}</td><td>${esc(r.end)}</td>
              <td class="num">${fmtUsd(r.oldVal)}</td><td class="num">${fmtUsd(r.newVal)}</td>
              <td class="num">${r.pctDiff}%</td>
              <td><a href="${esc(r.oldUrl)}" target="_blank" rel="noopener">${esc(r.oldForm)} (${esc(r.oldFiled)})</a> &rarr; <a href="${esc(r.newUrl)}" target="_blank" rel="noopener">${esc(r.newForm)} (${esc(r.newFiled)})</a></td>
            </tr>`).join("")}</tbody>
          </table></div>
        </div>`
      : "";

    $("#dossier-body").innerHTML = `
      ${lagHtml}
      <div class="dossier-summary-sentence">${summarySentence}</div>
      <div class="dossier-kpis">
        <div class="dossier-kpi"><span>${esc(T("ocf"))}</span><strong>${fmtUsd(t.ocf)}</strong></div>
        <div class="dossier-kpi"><span>${esc(T("capexShort"))} (${fmtPct(t.capexToOcfPct)})</span><strong>${fmtUsd(t.capex)}</strong></div>
        <div class="dossier-kpi"><span>${esc(T("fcf"))}</span><strong class="${t.fcf < 0 ? "val-neg" : "val-pos"}">${fmtUsd(t.fcf)}</strong></div>
        <div class="dossier-kpi"><span>${esc(T("sbcShort"))}</span><strong>${fmtUsd(t.sbc)}</strong></div>
      </div>
      <p style="font-size:12px;color:#94a3b8;margin-bottom:14px">
        Latest period end: <strong>${esc(t.asOf)}</strong> · Form: <strong>${esc(t.latestForm)}</strong> (filed ${esc(t.latestFiled)}) · Method: <code>${esc(t.ocfMethod)}</code> · ${t.unaudited ? "Includes unaudited quarterly 10-Q figures" : "Audited annual filing"}
      </p>
      <div class="dossier-section">
        <h3>Audited Annual History (10-K / 20-F): <span style="color:#38bdf8">${esc(T("ocf"))}</span> vs. <span style="color:#ef4444">${esc(T("capexShort"))}</span></h3>
        ${chartSvg}
      </div>
      <div class="dossier-section">
        <h3>SEC XBRL Provenance Receipts</h3>
        <div class="table-scroll">
          <table class="ledger-table">
            <thead><tr><th>Measure</th><th class="num">Latest 12M</th><th>XBRL Tag &amp; Method</th><th>Primary SEC Filing(s)</th></tr></thead>
            <tbody>${provRows}</tbody>
          </table>
        </div>
      </div>
      ${revHtml}
    `;
  } catch (err) {
    $("#dossier-body").innerHTML = `<p style="color:#f87171">${esc(err.message)}</p>`;
  }
}

async function openShareCard(ticker) {
  state.activeTicker = ticker.toUpperCase();
  history.replaceState(null, "", `#share/${state.activeTicker}`);
  $("#dossier-modal").hidden = true;
  $("#share-modal").hidden = false;
  $("#share-card-host").innerHTML = "<p>Loading snapshot…</p>";

  try {
    const rec = await loadFullCompany(state.activeTicker);
    const t = rec.ttm;
    const capP = t.capex != null && t.ocf > 0 ? Math.min(100, (t.capex / t.ocf) * 100) : 0;
    const buyP = t.buybacks != null && t.ocf > 0 ? Math.min(100 - capP, (t.buybacks / t.ocf) * 100) : 0;
    const divP = t.dividends != null && t.ocf > 0 ? Math.min(100 - capP - buyP, (t.dividends / t.ocf) * 100) : 0;

    $("#share-card-host").innerHTML = `
      <div class="share-card-top">
        <div>
          <div class="modal-kicker">THE CASH LEDGER · SEC EDGAR SNAPSHOT</div>
          <div class="share-card-title" id="share-card-title">${esc(rec.ticker)} — ${esc(rec.name)}</div>
          <div class="share-card-sub">${esc(rec.sector)} · Period ending ${esc(t.asOf)} · ${esc(t.ocfMethod)}</div>
        </div>
      </div>
      <div class="share-bar-big">
        <div style="width:${capP}%;background:#ef4444" title="Reinvested"></div>
        <div style="width:${buyP}%;background:#818cf8" title="Buybacks"></div>
        <div style="width:${divP}%;background:#14b8a6" title="Dividends"></div>
      </div>
      <div class="share-rows">
        <div class="share-row"><span>${esc(T("ocf"))}</span><strong>${fmtUsd(t.ocf)}</strong></div>
        <div class="share-row"><span>${esc(T("capexShort"))} (${fmtPct(t.capexToOcfPct)})</span><strong class="${t.capexToOcfPct > 100 ? "val-neg" : ""}">${fmtUsd(t.capex)}</strong></div>
        <div class="share-row"><span>${esc(T("fcf"))}</span><strong class="${t.fcf < 0 ? "val-neg" : "val-pos"}">${fmtUsd(t.fcf)}</strong></div>
        <div class="share-row"><span>${esc(T("sbcShort"))}</span><strong>${fmtUsd(t.sbc)}</strong></div>
      </div>
      <div class="share-foot">
        <span>Source: <a href="${esc(t.latestUrl)}" target="_blank" rel="noopener">SEC ${esc(t.latestForm)} (filed ${esc(t.latestFiled)}) &nearr;</a></span>
        <span>Snapshot ${esc(state.data.selectionRule.snapshotDate)} · Not investment advice</span>
      </div>
    `;
  } catch (err) {
    $("#share-card-host").innerHTML = `<p style="color:#f87171">${esc(err.message)}</p>`;
  }
}

/* ==================== ROUTING & EVENTS ==================== */
function syncScopePills() {
  $$("#river-scopes .scope-pill").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.scope === state.scope);
  });
}

function setTab(tabName) {
  state.tab = tabName;
  $$(".tab-btn").forEach(b => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  $$(".panel").forEach(p => {
    const active = p.id === "panel-" + tabName;
    p.hidden = !active;
    p.classList.toggle("active", active);
  });
  if (tabName === "river") renderRiverView();
  else if (tabName === "map") renderMapView();
  else if (tabName === "table") renderTableView();
  else if (tabName === "buybacks") renderBuybacksView();
  else if (tabName === "method") renderMethodView();
}

function renderAll() {
  renderHeaderAndKpis();
  setTab(state.tab);
}

function handleHash() {
  const h = location.hash || "";
  if (h.startsWith("#company/")) {
    const t = h.slice("#company/".length).trim();
    if (t) openDossier(t);
  } else if (h.startsWith("#share/")) {
    const t = h.slice("#share/".length).trim();
    if (t) openShareCard(t);
  }
}

async function init() {
  const res = await fetch("./data/index.json");
  state.data = await res.json();

  // Populate sector filter dropdown & map year select
  const sectors = [...new Set(state.data.companies.map(c => c.sector))].sort();
  const secSel = $("#table-sector-filter");
  for (const s of sectors) {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    secSel.appendChild(opt);
  }

  const mapYrSel = $("#map-year-select");
  for (const yr of [...YEARS].reverse()) {
    const opt = document.createElement("option");
    opt.value = String(yr);
    opt.textContent = yr === "TTM" ? "Latest 12M (TTM)" : `FY ${yr} (Audited)`;
    mapYrSel.appendChild(opt);
  }

  // Label mode toggle
  $$(".mode-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.lang = btn.dataset.lang;
      $$(".mode-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderAll();
    });
  });

  // Tabs
  $$(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => setTab(btn.dataset.tab));
  });

  // River scopes
  $$("#river-scopes .scope-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      state.scope = btn.dataset.scope;
      syncScopePills();
      renderAll();
    });
  });

  // Year slider & Play animation
  $("#year-slider").addEventListener("input", (e) => {
    state.yearIdx = Number(e.target.value);
    renderHeaderAndKpis();
    renderRiverView();
  });

  $("#btn-play").addEventListener("click", () => {
    if (state.playing) {
      clearInterval(state.playTimer);
      state.playing = false;
      $("#btn-play").innerHTML = "&#9654; Play 2017 &rarr; Latest";
      return;
    }
    state.playing = true;
    $("#btn-play").textContent = "■ Stop";
    state.yearIdx = 0;
    $("#year-slider").value = "0";
    renderHeaderAndKpis();
    renderRiverView();
    state.playTimer = setInterval(() => {
      state.yearIdx++;
      if (state.yearIdx >= YEARS.length) {
        clearInterval(state.playTimer);
        state.playing = false;
        $("#btn-play").innerHTML = "&#9654; Play 2017 &rarr; Latest";
        return;
      }
      $("#year-slider").value = String(state.yearIdx);
      renderHeaderAndKpis();
      renderRiverView();
    }, 850);
  });

  // Map controls
  $("#map-include-fin").addEventListener("change", (e) => {
    state.mapIncludeFin = e.target.checked;
    renderMapView();
  });
  $("#map-year-select").addEventListener("change", (e) => {
    state.mapYear = e.target.value;
    renderMapView();
  });

  // Table controls
  $$("#table-presets .scope-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      state.tablePreset = btn.dataset.preset;
      $$("#table-presets .scope-pill").forEach(b => b.classList.toggle("active", b === btn));
      renderTableView();
    });
  });
  $("#table-sector-filter").addEventListener("change", (e) => {
    state.tableSector = e.target.value;
    renderTableView();
  });
  $("#table-filter-input").addEventListener("input", (e) => {
    state.tableQuery = e.target.value.trim();
    renderTableView();
  });
  $$("#ledger-table th[data-sort]").forEach(th => {
    th.addEventListener("click", () => {
      const k = th.dataset.sort;
      if (state.tableSort.key === k) {
        state.tableSort.dir = state.tableSort.dir === "desc" ? "asc" : "desc";
      } else {
        state.tableSort = { key: k, dir: k === "ticker" || k === "sector" ? "asc" : "desc" };
      }
      renderTableView();
    });
  });

  // Buyback filters
  $$("#buyback-filters .scope-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      state.buybackFilter = btn.dataset.bf;
      $$("#buyback-filters .scope-pill").forEach(b => b.classList.toggle("active", b === btn));
      renderBuybacksView();
    });
  });

  // Global search
  const searchInput = $("#company-search");
  const searchDrop = $("#search-results");
  searchInput.addEventListener("input", () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) { searchDrop.hidden = true; return; }
    const hits = state.data.companies
      .filter(c => c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      .slice(0, 8);
    if (!hits.length) {
      searchDrop.innerHTML = '<div class="search-item">No matching companies</div>';
    } else {
      searchDrop.innerHTML = hits.map(c => `
        <button type="button" class="search-item" data-pick="${esc(c.ticker)}">
          <div><strong>${esc(c.ticker)}</strong><small>${esc(c.name)}</small></div>
          <span style="font-family:var(--mono);font-size:12px;color:#38bdf8">${fmtUsd(c.ttm?.ocf)}</span>
        </button>
      `).join("");
      $$("#search-results [data-pick]").forEach(btn => {
        btn.addEventListener("click", () => {
          searchDrop.hidden = true;
          searchInput.value = "";
          openDossier(btn.dataset.pick);
        });
      });
    }
    searchDrop.hidden = false;
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".hero-search-wrap")) searchDrop.hidden = true;
  });

  // Modals
  const closeModals = () => {
    $("#dossier-modal").hidden = true;
    $("#share-modal").hidden = true;
    if (location.hash.startsWith("#company/") || location.hash.startsWith("#share/")) {
      history.replaceState(null, "", location.pathname + location.search);
    }
  };
  $("#btn-close-dossier").addEventListener("click", closeModals);
  $("#btn-close-share").addEventListener("click", closeModals);
  $("#dossier-modal").addEventListener("click", (e) => { if (e.target.id === "dossier-modal") closeModals(); });
  $("#share-modal").addEventListener("click", (e) => { if (e.target.id === "share-modal") closeModals(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModals(); });

  $("#btn-open-share").addEventListener("click", () => {
    if (state.activeTicker) openShareCard(state.activeTicker);
  });
  $("#btn-open-full-dossier").addEventListener("click", () => {
    if (state.activeTicker) openDossier(state.activeTicker);
  });
  $("#btn-copy-share").addEventListener("click", async () => {
    const url = location.href;
    try {
      await navigator.clipboard.writeText(url);
      $("#btn-copy-share").textContent = "Copied!";
      setTimeout(() => { $("#btn-copy-share").textContent = "Copy Link"; }, 1600);
    } catch {
      $("#btn-copy-share").textContent = "Link in URL bar";
    }
  });

  renderAll();
  handleHash();
  window.addEventListener("hashchange", handleHash);
}

init().catch(err => {
  console.error(err);
  $("#meta-asof").textContent = "Failed to load data: " + err.message;
});
