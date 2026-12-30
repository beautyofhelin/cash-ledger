// The Cash Ledger v3 — Pure client-side static explorer over SEC EDGAR XBRL data.
const qs = (sel, root = document) => root.querySelector(sel);
const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const BIG_FIVE = ["MSFT", "GOOGL", "AMZN", "META", "ORCL"];
const SU_LABELS = {
  ocf: "Operating Cash Flow",
  debtIssued: "Debt Issued",
  stockIssued: "Stock Issued",
  cashDrawdown: "Cash Balances Drawn Down",
  capex: "Capital Spending",
  acquisitions: "Acquisitions & Related Investments",
  buybacks: "Share Buybacks",
  dividends: "Dividends Paid",
  debtRepaid: "Debt Repaid",
  cashAdded: "Cash Added to Balance Sheet",
  ocfDeficit: "Operating Cash Deficit",
  other: "Other (reconciling residual)",
};
const SU_COLORS = {
  ocf: "var(--ocf)",
  debtIssued: "#0369a1",
  stockIssued: "#6d28d9",
  cashDrawdown: "#b45309",
  capex: "var(--capex)",
  acquisitions: "#9333ea",
  buybacks: "var(--buyback)",
  dividends: "#0d9488",
  debtRepaid: "#334155",
  cashAdded: "#15803d",
  ocfDeficit: "var(--deficit)",
  other: "#6b7280",
};

const YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

const state = {
  index: null,
  companyCache: new Map(),
  heroMode: "combined",
  scope: "nonfin-current",
  period: "ttm",
  activeTab: "sources-uses",
  search: "",
  sector: "ALL",
  sortKey: "ocf",
  sortDir: "desc",
  playTimer: null,
  modalTicker: null,
  modalShareMode: false,
};

function fmtUsd(v, digits = 1) {
  if (v == null || !Number.isFinite(v)) return null;
  const sign = v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(digits)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(0)}M`;
  return `${sign}$${Math.round(a).toLocaleString("en-US")}`;
}

function fmtUsdOrMissing(v, digits = 1) {
  const s = fmtUsd(v, digits);
  return s != null ? s : '<span class="badge-missing">Not found in our data</span>';
}

function fmtPct(v, digits = 1) {
  if (v == null || !Number.isFinite(v)) return '<span class="badge-missing">Not found in our data</span>';
  return `${v.toFixed(digits)}%`;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

// Matched-set ratio helper — NEVER divides partial numerator by full denominator
function matchedRatio(rows, numFn, denFn) {
  let num = 0, den = 0, matched = 0, missing = 0;
  for (const r of rows) {
    const n = numFn(r);
    const d = denFn(r);
    if (n != null && Number.isFinite(n) && d != null && Number.isFinite(d)) {
      num += n;
      den += d;
      matched++;
    } else {
      missing++;
    }
  }
  return {
    matched,
    missing,
    total: rows.length,
    num,
    den,
    pct: den > 0 ? (num / den) * 100 : null,
  };
}

function getScopedCompanies() {
  const all = state.index.companies;
  if (state.scope === "nonfin-current") return all.filter(c => !c.isFinancial && c.ttm.isCurrent);
  if (state.scope === "nonfin-domestic") return all.filter(c => !c.isFinancial && c.isDomestic && c.ttm.isCurrent);
  if (state.scope === "nonfin-older") return all.filter(c => !c.isFinancial && !c.ttm.isCurrent);
  if (state.scope === "financial-current") return all.filter(c => c.isFinancial && c.ttm.isCurrent);
  return all;
}

function getPeriodMetrics(company, period) {
  if (period === "ttm") {
    const t = company.ttm;
    return {
      ocf: t.ocf, capex: t.capex, sbc: t.sbc, buybacks: t.buybacks,
      dividends: t.dividends, revenue: t.revenue, fcf: t.fcf,
      capexPct: t.capexToOcfPct, sbcPct: t.sbcToOcfPct,
      asOf: t.asOf, sourcesAndUses: t.sourcesAndUses,
    };
  }
  const yr = Number(period);
  const a = company.annual.find(x => x.y === yr);
  if (!a) return null;
  return {
    ocf: a.ocf, capex: a.cap ?? null, sbc: a.sbc ?? null, buybacks: a.buy ?? null,
    dividends: a.div ?? null, revenue: a.rev ?? null, fcf: a.fcf ?? null,
    capexPct: a.cp ?? null, sbcPct: a.sp ?? null, asOf: a.e, sourcesAndUses: null,
  };
}

function getActiveRows() {
  const cos = getScopedCompanies();
  const rows = [];
  for (const c of cos) {
    const m = getPeriodMetrics(c, state.period);
    if (m && m.ocf != null) rows.push({ c, m });
  }
  return rows;
}

// ======================== HERO STORY (FIRST SCREEN) ========================
function renderHero() {
  const byT = new Map(state.index.companies.map(c => [c.ticker, c]));
  const big5 = BIG_FIVE.map(t => byT.get(t)).filter(Boolean);

  // Build 2017..2025 + Latest 12M series
  const series = YEARS.map(yr => {
    let ocf = 0, capex = 0;
    for (const c of big5) {
      const a = c.annual.find(x => x.y === yr);
      if (a) { ocf += a.ocf || 0; capex += a.cap || 0; }
    }
    return { label: String(yr), ocf, capex, pct: ocf > 0 ? (capex / ocf) * 100 : 0 };
  });
  const latestOcf = big5.reduce((s, c) => s + c.ttm.ocf, 0);
  const latestCapex = big5.reduce((s, c) => s + (c.ttm.capex || 0), 0);
  const latestPct = (latestCapex / latestOcf) * 100;
  series.push({ label: "Latest 12M", ocf: latestOcf, capex: latestCapex, pct: latestPct });

  const s17 = series[0];
  qs("#hero-title").textContent =
    `Five tech giants grew operating cash from ${fmtUsd(s17.ocf, 0)} to ${fmtUsd(latestOcf, 0)} — and now spend ${fmtUsd(latestCapex, 0)} a year on capital projects.`;
  qs("#hero-subtitle").textContent =
    `From 2017 to the latest 12 months, Microsoft, Alphabet, Amazon, Meta, and Oracle shifted from spending ${s17.pct.toFixed(1)}% of operating cash on capital spending to ${latestPct.toFixed(1)}%. Amazon (${byT.get("AMZN").ttm.capexToOcfPct}%) and Oracle (${byT.get("ORCL").ttm.capexToOcfPct}%) now spend more than they earn in cash, bridging the gap with debt, stock issuance, and cash balances.`;

  // Desktop SVG
  const desktopEl = qs("#hero-chart-desktop");
  if (state.heroMode === "combined") {
    desktopEl.innerHTML = buildCombinedHeroSvg(series);
  } else {
    desktopEl.innerHTML = buildFiveCompaniesHeroSvg(big5);
    qsa("[data-open-ticker]", desktopEl).forEach(el => {
      el.addEventListener("click", () => openCompanyModal(el.dataset.openTicker, false));
    });
  }

  // Dedicated Phone Story Visual (supports BOTH Combined 2017->Latest SVG and Each-of-the-Five paired bars)
  const phoneEl = qs("#hero-chart-phone");
  if (state.heroMode === "combined") {
    phoneEl.innerHTML = buildPhoneCombinedSvg(series);
  } else {
  const maxVal = Math.max(...big5.map(c => Math.max(c.ttm.ocf, c.ttm.capex || 0)));
  phoneEl.innerHTML = big5.map(c => {
    const ocfW = Math.max(4, (c.ttm.ocf / maxVal) * 100);
    const capW = Math.max(4, ((c.ttm.capex || 0) / maxVal) * 100);
    const over = (c.ttm.capex || 0) > c.ttm.ocf;
    const a17 = c.annual.find(x => x.y === 2017);
    const p17 = a17 && a17.ocf > 0 && a17.cap != null ? ((a17.cap / a17.ocf) * 100).toFixed(0) : "—";
    return `
      <div class="phone-co-row" tabindex="0" role="button" data-open-ticker="${c.ticker}">
        <div class="phone-co-head">
          <span>${c.ticker} <span style="font-weight:400;color:var(--ink-muted)">${esc(c.name.split(" ")[0])}</span></span>
          <span class="num ${over ? "badge-deficit badge-tag" : ""}">${p17}% → ${c.ttm.capexToOcfPct}% of OCF</span>
        </div>
        <div class="phone-bar-line">
          <span>Cash</span>
          <div class="phone-track"><div class="phone-fill" style="width:${ocfW.toFixed(1)}%;background:var(--ocf)"></div></div>
          <span style="text-align:right">${fmtUsd(c.ttm.ocf, 1)}</span>
        </div>
        <div class="phone-bar-line">
          <span>Capex</span>
          <div class="phone-track"><div class="phone-fill" style="width:${capW.toFixed(1)}%;background:${over ? "var(--deficit)" : "var(--capex)"}"></div></div>
          <span style="text-align:right">${fmtUsd(c.ttm.capex, 1)}</span>
        </div>
      </div>
    `;
  }).join("");
  }
  qsa("[data-open-ticker]", phoneEl).forEach(el => {
    el.addEventListener("click", () => openCompanyModal(el.dataset.openTicker, false));
  });

  qs("#hero-caveats").innerHTML =
    `<strong>How to read this:</strong> Not all capital spending is AI — Amazon includes retail warehouses and fulfillment, and all five include maintenance. Cross-company totals are also affected by <strong>finance leases</strong> (e.g., Microsoft data-center leases) and <strong>customer prepayments</strong> (e.g., Oracle cloud commitments). Click any company to inspect its exact <code>FY + YTD − Prior YTD</code> SEC filing arithmetic. ${CHART_PERIOD_NOTE}`;
}

// Points 2017..2025 are fiscal years; the last point is the latest 12 months, which overlaps FY2025.
// Draw that last segment dashed so the two kinds of period are not read as one evenly spaced series.
function splitLastSegment(series, xAt, yAt, key) {
  const n = series.length;
  const solid = series.slice(0, n - 1).map((d, i) => `${xAt(i).toFixed(1)},${yAt(d[key]).toFixed(1)}`).join(" ");
  const dash = `${xAt(n - 2).toFixed(1)},${yAt(series[n - 2][key]).toFixed(1)} ${xAt(n - 1).toFixed(1)},${yAt(series[n - 1][key]).toFixed(1)}`;
  return { solid, dash };
}
const CHART_PERIOD_NOTE = "2017-2025 are fiscal years; the dashed last segment leads to the latest 12 months, which overlaps fiscal 2025. The five companies close their fiscal years on different dates.";

// Use the actual rendered width so one SVG unit equals one CSS pixel.
function chartWidth(selector, fallback) {
  const el = qs(selector);
  const w = el ? el.getBoundingClientRect().width : 0;
  return w > 0 ? Math.floor(w) : fallback;
}

function buildPhoneCombinedSvg(series) {
  const W = chartWidth("#hero-chart-phone", 340), H = 220;
  const pad = { l: 44, r: 12, t: 28, b: 30 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const maxY = 800e9;
  const xAt = i => pad.l + (i / (series.length - 1)) * plotW;
  const yAt = v => pad.t + plotH - (v / maxY) * plotH;
  const grid = [0, 400e9, 800e9].map(v => `<line x1="${pad.l}" y1="${yAt(v)}" x2="${W - pad.r}" y2="${yAt(v)}" stroke="#e7e1d5" /><text x="${pad.l - 6}" y="${yAt(v) + 4}" text-anchor="end" font-size="12" fill="#525960">${v/1e9}B</text>`).join("");
  const ocfSeg = splitLastSegment(series, xAt, yAt, "ocf");
  const capSeg = splitLastSegment(series, xAt, yAt, "capex");
  const last = series.at(-1);
  return `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Big Five combined 2017 to Latest 12M chart">
      ${grid}
      <polyline fill="none" stroke="#0f766e" stroke-width="2.8" points="${ocfSeg.solid}" />
      <polyline fill="none" stroke="#c2410c" stroke-width="2.8" points="${capSeg.solid}" />
      <polyline fill="none" stroke="#0f766e" stroke-width="2.8" stroke-dasharray="5,4" points="${ocfSeg.dash}" />
      <polyline fill="none" stroke="#c2410c" stroke-width="2.8" stroke-dasharray="5,4" points="${capSeg.dash}" />
      <circle cx="${xAt(series.length - 1)}" cy="${yAt(last.ocf)}" r="4.5" fill="#0f766e" />
      <circle cx="${xAt(series.length - 1)}" cy="${yAt(last.capex)}" r="4.5" fill="#c2410c" />
      <text x="${xAt(0)}" y="${H - 8}" font-size="12" fill="#525960">2017</text>
      <text x="${xAt(6)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#525960">2023</text>
      <text x="${W - pad.r}" y="${H - 8}" text-anchor="end" font-size="12" font-weight="700" fill="#14171a">Latest 12M</text>
      <text x="${pad.l + 4}" y="15" font-size="12" font-weight="700" fill="#0f766e">OCF ${fmtUsd(last.ocf, 0)}</text>
      <text x="${W - pad.r}" y="15" text-anchor="end" font-size="12" font-weight="700" fill="#c2410c">Capex ${fmtUsd(last.capex, 0)} (${last.pct.toFixed(1)}%)</text>
    </svg>
    <div style="font-size:11.5px;color:var(--ink-muted);margin-top:6px;text-align:center">Tap <strong>Each of the Five</strong> above to inspect individual companies.</div>
  `;
}

function buildCombinedHeroSvg(series) {
  const W = chartWidth("#hero-chart-desktop", 1120), H = W < 900 ? 340 : 310;
  const pad = { l: 64, r: W < 900 ? 122 : 132, t: 26, b: 36 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const maxY = 800e9;
  const xAt = i => pad.l + (i / (series.length - 1)) * plotW;
  const yAt = v => pad.t + plotH - (v / maxY) * plotH;

  const gridLines = [0, 200e9, 400e9, 600e9, 800e9].map(v => {
    const y = yAt(v);
    return `<line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="#e7e1d5" stroke-width="1" />
            <text x="${pad.l - 10}" y="${y + 4}" text-anchor="end" font-size="12" fill="#525960">$${v / 1e9}B</text>`;
  }).join("");

  const ocfSeg = splitLastSegment(series, xAt, yAt, "ocf");
  const capSeg = splitLastSegment(series, xAt, yAt, "capex");

  // Shaded gap between OCF and Capex
  const gapPoly = [
    ...series.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.ocf).toFixed(1)}`),
    ...series.slice().reverse().map((d, ri) => {
      const i = series.length - 1 - ri;
      return `${xAt(i).toFixed(1)},${yAt(d.capex).toFixed(1)}`;
    }),
  ].join(" ");

  const xLabels = series.map((d, i) => {
    const x = xAt(i);
    const isLast = i === series.length - 1;
    return `
      <text x="${x}" y="${H - 16}" text-anchor="middle" font-size="${12}" font-weight="${isLast ? 700 : 500}" fill="${isLast ? "#14171a" : "#525960"}">${d.label}</text>
      <circle cx="${x}" cy="${yAt(d.ocf)}" r="${isLast ? 5.5 : 3.5}" fill="#0f766e" />
      <circle cx="${x}" cy="${yAt(d.capex)}" r="${isLast ? 5.5 : 3.5}" fill="#c2410c" />
    `;
  }).join("");

  const last = series.at(-1);
  const first = series[0];
  const lx = xAt(series.length - 1);

  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Big Five Cloud and Tech Operating Cash Flow versus Capital Spending from 2017 to Latest 12 Months">
      ${gridLines}
      <polygon points="${gapPoly}" fill="#0f766e" fill-opacity="0.09" />
      <polyline fill="none" stroke="#0f766e" stroke-width="3.2" points="${ocfSeg.solid}" />
      <polyline fill="none" stroke="#c2410c" stroke-width="3.2" points="${capSeg.solid}" />
      <polyline fill="none" stroke="#0f766e" stroke-width="3.2" stroke-dasharray="7,5" points="${ocfSeg.dash}" />
      <polyline fill="none" stroke="#c2410c" stroke-width="3.2" stroke-dasharray="7,5" points="${capSeg.dash}" />
      ${xLabels}
      <!-- 2023->Latest inflection annotation -->
      <line x1="${xAt(6)}" y1="${yAt(series[6].capex) + 5}" x2="${xAt(6)}" y2="${yAt(series[6].capex) + 26}" stroke="#c2410c" stroke-dasharray="3,3" stroke-width="1.2" />
      <text x="${xAt(6)}" y="${yAt(series[6].capex) + 40}" text-anchor="middle" font-size="12" font-weight="700" fill="#991b1b">2023 inflection: ${fmtUsd(series[6].capex, 0)} → ${fmtUsd(last.capex, 0)}</text>
      <!-- 2017 callout -->
      <text x="${xAt(0) + 8}" y="${yAt(first.ocf) - 58}" font-size="12" font-weight="700" fill="#0f766e">${fmtUsd(first.ocf, 0)} cash</text>
      <text x="${xAt(0) + 8}" y="${yAt(first.ocf) - 40}" font-size="12" font-weight="700" fill="#c2410c">${fmtUsd(first.capex, 0)} capex (${first.pct.toFixed(0)}%)</text>
      <!-- Latest 12M end labels -->
      <text x="${lx + 10}" y="${yAt(last.ocf) - 2}" font-size="13" font-weight="700" fill="#0f766e">${fmtUsd(last.ocf, 0)} OCF</text>
      <text x="${lx + 10}" y="${yAt(last.capex) + 17}" font-size="13" font-weight="700" fill="#c2410c">${fmtUsd(last.capex, 0)} Capex</text>
      <text x="${lx + 10}" y="${yAt(last.capex) + 36}" font-size="12" font-weight="600" fill="#991b1b">(${last.pct.toFixed(1)}% of OCF)</text>
    </svg>
  `;
}

function buildFiveCompaniesHeroSvg(big5) {
  const W = chartWidth("#hero-chart-desktop", 1120);
  const H = W < 900 ? 336 : 310;
  const pad = { l: 104, r: 258, t: 26, b: W < 900 ? 4 : 22 };
  const plotW = W - pad.l - pad.r;
  const rowH = (H - pad.t - pad.b) / big5.length;
  const maxV = 230e9;
  const wOf = v => Math.max(2, (v / maxV) * plotW);

  const rowsSvg = big5.map((c, idx) => {
    const y = pad.t + idx * rowH;
    const ocfW = wOf(c.ttm.ocf);
    const capW = wOf(c.ttm.capex || 0);
    const over = (c.ttm.capex || 0) > c.ttm.ocf;
    const a17 = c.annual.find(x => x.y === 2017);
    const p17 = a17 && a17.ocf > 0 && a17.cap != null ? ((a17.cap / a17.ocf) * 100).toFixed(0) : "—";
    return `
      <g class="map-tile" data-open-ticker="${c.ticker}" tabindex="0" role="button" aria-label="${esc(c.name)}: open company filing details">
        <rect x="0" y="${y}" width="${W}" height="${rowH - 4}" fill="transparent" />
        <text x="${pad.l - 12}" y="${y + 22}" text-anchor="end" font-size="14" font-weight="700" fill="#14171a">${c.ticker}</text>
        <text x="${pad.l - 12}" y="${y + 38}" text-anchor="end" font-size="11" fill="#525960">${c.ttm.asOf}</text>
        <rect x="${pad.l}" y="${y + 8}" width="${ocfW.toFixed(1)}" height="16" rx="3" fill="#0f766e" />
        <text x="${Math.min(pad.l + ocfW + 7, W - pad.r + 8)}" y="${y + 20}" font-size="12" font-weight="600" fill="#0f766e">${fmtUsd(c.ttm.ocf, 1)} OCF</text>
        <rect x="${pad.l}" y="${y + 28}" width="${capW.toFixed(1)}" height="16" rx="3" fill="${over ? "#991b1b" : "#c2410c"}" />
        <text x="${Math.min(pad.l + capW + 7, W - pad.r + 8)}" y="${y + 40}" font-size="12" font-weight="700" fill="${over ? "#991b1b" : "#c2410c"}">${fmtUsd(c.ttm.capex, 1)} Capex</text>
        <text x="${W - 10}" y="${y + 30}" text-anchor="end" font-size="12.5" font-weight="700" fill="${over ? "#991b1b" : "#14171a"}">${p17}% → ${c.ttm.capexToOcfPct}% of OCF</text>
      </g>
    `;
  }).join("");

  return `
    <svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Each of the Big Five Cloud and Tech companies Operating Cash Flow versus Capital Spending">
      <text x="${W - 10}" y="15" text-anchor="end" font-size="12" font-weight="700" fill="#525960">2017 → Latest Capex / OCF (select a row for filing math)</text>
      ${rowsSvg}
    </svg>
  `;
}

// ======================== WORKSPACE RENDER ========================
function renderWorkspace() {
  const rows = getActiveRows();
  const scopeLabels = {
    "nonfin-current": `Current non-financial large US-listed companies (period end ≥ ${state.index.maxLatestAgeCutoff}; excludes banks &amp; insurers)`,
    "nonfin-domestic": `US domestic non-financial filers (10-K / 10-Q only; period end ≥ ${state.index.maxLatestAgeCutoff})`,
    "nonfin-older": `Annual-only &amp; older non-financial filers (period end &lt; ${state.index.maxLatestAgeCutoff}; mostly 20-F foreign filers, kept separate from Latest 12M total)`,
    "financial-current": `Current banks, brokers &amp; insurers (SIC 6000–6499; operating cash flow includes loan &amp; trading books)`,
  };
  const dates = rows.map(r => r.m.asOf).filter(Boolean).sort();
  qs("#scope-caption").innerHTML = `${scopeLabels[state.scope]} · <strong>${rows.length} companies</strong>${dates.length ? ` · Period ends ${dates[0]} to ${dates.at(-1)}` : ""}`;

  // Matched-set KPIs
  const totalOcf = rows.reduce((s, r) => s + (r.m.ocf || 0), 0);
  const negOcf = rows.filter(r => (r.m.ocf || 0) < 0);
  const posOcf = totalOcf - negOcf.reduce((s, r) => s + r.m.ocf, 0);
  const reitRows = rows.filter(r => r.c.isReit);
  const capRows = reitRows.length ? rows.filter(r => !r.c.isReit) : rows;
  const capM = matchedRatio(capRows, r => r.m.capex, r => r.m.ocf);
  const capAll = matchedRatio(rows, r => r.m.capex, r => r.m.ocf);
  const sbcM = matchedRatio(rows, r => r.m.sbc, r => r.m.ocf);
  const buyM = matchedRatio(rows, r => r.m.buybacks, r => r.m.ocf);

  qs("#kpi-strip").innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Operating Cash Flow</div>
      <div class="kpi-val" style="color:var(--ocf)">${fmtUsd(totalOcf)}</div>
      <div class="kpi-sub">${rows.length} companies in selected cohort · net of ${negOcf.length} compan${negOcf.length === 1 ? "y" : "ies"} with negative operating cash${negOcf.length ? ` (${fmtUsd(posOcf)} counting only positive values, as in Sources &amp; Uses)` : ""}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Capital Spending (Matched${reitRows.length ? ", excl. REITs" : ""})</div>
      <div class="kpi-val" style="color:var(--capex)">${fmtUsd(capM.num)}</div>
      <div class="kpi-sub"><strong>${capM.pct != null ? capM.pct.toFixed(1) + "%" : "—"}</strong> of matched OCF (${capM.matched}/${capM.total} found${capM.missing ? "; Not found in our data: " + capM.missing : ""})${reitRows.length ? `<br/>Including ${reitRows.length} REITs (${reitRows.map(r => esc(r.c.ticker)).sort().join(", ")}): ${fmtUsd(capAll.num)}, ${capAll.pct.toFixed(1)}% of matched OCF. REIT capital spending includes property acquisitions.` : ""}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Stock-Based Pay (Matched)</div>
      <div class="kpi-val" style="color:var(--sbc)">${fmtUsd(sbcM.num)}</div>
      <div class="kpi-sub"><strong>${sbcM.pct != null ? sbcM.pct.toFixed(1) + "%" : "—"}</strong> of matched OCF (${sbcM.matched}/${sbcM.total} found${sbcM.missing ? "; Not found in our data: " + sbcM.missing : ""})</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Share Buybacks (Matched)</div>
      <div class="kpi-val" style="color:var(--buyback)">${fmtUsd(buyM.num)}</div>
      <div class="kpi-sub"><strong>${buyM.pct != null ? buyM.pct.toFixed(1) + "%" : "—"}</strong> of matched OCF (${buyM.matched}/${buyM.total} found${buyM.missing ? "; Not found in our data: " + buyM.missing : ""})</div>
    </div>
  `;

  if (state.activeTab === "sources-uses") renderSourcesUses(rows);
  else if (state.activeTab === "map") renderCashMap(rows);
  else if (state.activeTab === "ledger") renderLedger(rows);
  else if (state.activeTab === "buybacks") renderBuybacks(rows);
  else if (state.activeTab === "method") renderMethod();
}

// ======================== TAB 1: RECONCILED SOURCES & USES ========================
function renderSourcesUses(rows) {
  const el = qs("#panel-sources-uses");
  const suRows = rows.filter(r => r.m.sourcesAndUses);
  if (!suRows.length) {
    el.innerHTML = `<div class="card"><h3>Reconciled Sources &amp; Uses of Cash</h3><p class="card-sub">Full Sources &amp; Uses reconciliation (including debt issuance, stock issuance, and net cash change) is computed for <strong>Latest 12M</strong>. Switch Period to <strong>Latest 12M</strong> to inspect the reconciled balance, or explore the Cash Map and Ledger for FY ${esc(state.period)}.</p></div>`;
    return;
  }

  const aggSrc = { ocf: 0, debtIssued: 0, stockIssued: 0, cashDrawdown: 0, other: 0 };
  const aggUse = { capex: 0, acquisitions: 0, buybacks: 0, dividends: 0, debtRepaid: 0, cashAdded: 0, ocfDeficit: 0, other: 0 };
  for (const { m } of suRows) {
    const su = m.sourcesAndUses;
    for (const k of Object.keys(aggSrc)) aggSrc[k] += su.sources[k] || 0;
    for (const k of Object.keys(aggUse)) aggUse[k] += su.uses[k] || 0;
  }
  const totalSources = Object.values(aggSrc).reduce((a, b) => a + b, 0);
  const totalUses = Object.values(aggUse).reduce((a, b) => a + b, 0);

  const srcItems = [
    ["Operating Cash Flow (positive)", aggSrc.ocf, "var(--ocf)"],
    ["Debt Issued", aggSrc.debtIssued, "#0369a1"],
    ["Stock Issued", aggSrc.stockIssued, "#6d28d9"],
    ["Cash Balances Drawn Down", aggSrc.cashDrawdown, "#b45309"],
    ["Other Sources (investing / FX / working items)", aggSrc.other, "#6b7280"],
  ];
  const useItems = [
    [suRows.some(r => r.c.isReit) ? "Capital Spending (maintenance + growth, incl. REIT property acquisitions)" : "Capital Spending (maintenance + growth)", aggUse.capex, "var(--capex)"],
    ["Share Buybacks", aggUse.buybacks, "var(--buyback)"],
    ["Debt Repaid", aggUse.debtRepaid, "#334155"],
    ["Dividends Paid", aggUse.dividends, "#0d9488"],
    ["Acquisitions & Related Investments", aggUse.acquisitions, "#9333ea"],
    ["Cash Added to Balance Sheets", aggUse.cashAdded, "#15803d"],
    ["Operating Cash Deficits", aggUse.ocfDeficit, "var(--deficit)"],
    ["Other Uses (reconciling residual)", aggUse.other, "#6b7280"],
  ].filter(([, v]) => v > 0);

  const renderBars = (items, total) => items.map(([label, val, color]) => {
    const pct = total > 0 ? (val / total) * 100 : 0;
    return `
      <div class="su-row">
        <div class="su-row-head">
          <span>${label}</span>
          <span class="num"><strong>${fmtUsd(val)}</strong> (${pct.toFixed(1)}%)</span>
        </div>
        <div class="su-bar-track"><div class="su-bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div>
      </div>
    `;
  }).join("");

  // Companies where Capital Spending exceeded Operating Cash Flow
  const shortfalls = suRows
    .filter(r => r.m.capex != null && r.m.capex > r.m.ocf)
    .sort((a, b) => (b.m.capex - b.m.ocf) - (a.m.capex - a.m.ocf))
    .slice(0, 6);

  el.innerHTML = `
    <div class="card">
      <h3>Reconciled Sources &amp; Uses of Cash (${suRows.length} companies)</h3>
      <p class="card-sub">Cash is fungible: companies do not fund capital spending solely out of operating cash flow. Every company below is reconciled to its SEC-reported net change in cash, with an explicit <strong>Other</strong> residual so <strong>Total Sources (${fmtUsd(totalSources)}) = Total Uses (${fmtUsd(totalUses)})</strong>.</p>
      <div class="su-grid">
        <div class="su-col">
          <h4><span>Cash Sources</span><span class="num">${fmtUsd(totalSources)}</span></h4>
          ${renderBars(srcItems, totalSources)}
        </div>
        <div class="su-col">
          <h4><span>Cash Uses</span><span class="num">${fmtUsd(totalUses)}</span></h4>
          ${renderBars(useItems, totalUses)}
        </div>
      </div>
      <div class="callout-warn">
        <strong>Why totals hide shortfalls:</strong> Aggregating ${suRows.length} companies offsets cash deficits at heavy spenders against surpluses at asset-light firms. Below are the largest individual companies in this cohort where capital spending exceeded operating cash flow — funded instead by borrowing, share issuance, or cash on hand.
        <div class="shortfall-grid">
          ${shortfalls.map(({ c, m }) => `
            <div class="shortfall-item" data-open-ticker="${c.ticker}">
              <div class="shortfall-top">
                <span>${c.ticker} · ${esc(c.name.slice(0, 22))}</span>
                <span class="badge-tag badge-deficit">−${fmtUsd(m.capex - m.ocf)} gap</span>
              </div>
              <div style="font-size:12.5px;color:var(--ink-muted)" class="num">
                OCF ${fmtUsd(m.ocf)} vs. Capex ${fmtUsd(m.capex)}<br/>
                Debt issued: ${fmtUsd(m.sourcesAndUses.sources.debtIssued) || "$0"} · Stock issued: ${fmtUsd(m.sourcesAndUses.sources.stockIssued) || "$0"}
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    </div>
  `;
  qsa("[data-open-ticker]", el).forEach(node => {
    node.addEventListener("click", () => openCompanyModal(node.dataset.openTicker, false));
  });
}

// ======================== TAB 2: CASH MAP ========================
// Squarified treemap. Tile area stays proportional to operating cash flow.
function squarifyMap(items, W, H) {
  const total = items.reduce((sum, r) => sum + r.m.ocf, 0) || 1;
  const nodes = items.map(r => ({ r, area: r.m.ocf / total * W * H }));
  const out = [];
  let x = 0, y = 0, w = W, h = H, i = 0;
  while (i < nodes.length) {
    const side = Math.min(w, h);
    const row = [nodes[i++]];
    const worst = arr => {
      const sum = arr.reduce((a, n) => a + n.area, 0);
      const areas = arr.map(n => n.area);
      return Math.max(side * side * Math.max(...areas) / (sum * sum), sum * sum / (side * side * Math.min(...areas)));
    };
    while (i < nodes.length && worst([...row, nodes[i]]) <= worst(row)) row.push(nodes[i++]);
    const sum = row.reduce((a, n) => a + n.area, 0);
    if (w >= h) {
      const cw = i === nodes.length ? w : sum / h;
      let cy = y;
      row.forEach((n, k) => {
        const ch = k === row.length - 1 ? y + h - cy : n.area / cw;
        out.push({ ...n.r, x, y: cy, w: cw, h: ch });
        cy += ch;
      });
      x += cw; w -= cw;
    } else {
      const ch = i === nodes.length ? h : sum / w;
      let cx = x;
      row.forEach((n, k) => {
        const cw = k === row.length - 1 ? x + w - cx : n.area / ch;
        out.push({ ...n.r, x: cx, y, w: cw, h: ch });
        cx += cw;
      });
      y += ch; h -= ch;
    }
  }
  return out;
}

function renderCashMap(rows) {
  const el = qs("#panel-map");
  const top = rows.filter(r => r.m.ocf > 0).sort((a, b) => b.m.ocf - a.m.ocf).slice(0, 80);
  const phone = window.innerWidth <= 640;
  const W = Math.max(240, Math.floor((el.getBoundingClientRect().width || Math.min(window.innerWidth, 1280)) - 42));

  function tileColor(capPct) {
    if (capPct == null) return "#d6d3cb";
    if (capPct >= 100) return "#991b1b";
    if (capPct >= 60) return "#c2410c";
    if (capPct >= 30) return "#d97706";
    return "#0f766e";
  }

  const measure = document.createElement("canvas").getContext("2d");
  measure.font = "700 12px " + getComputedStyle(document.body).fontFamily;
  const widths = new Map(top.map(r => [r.c.ticker, Math.ceil(measure.measureText(r.c.ticker).width) + 14]));
  const fits = ts => ts.every(t => t.w >= widths.get(t.c.ticker) && t.h >= 24);

  let count = Math.min(phone ? 30 : 80, top.length);
  let H = phone ? 600 : W < 900 ? 760 : 650;
  const maxH = phone ? 1000 : 1600;
  let tiles = [];
  while (count > 0) {
    let found = false;
    for (let h = H; h <= maxH; h += 50) {
      tiles = squarifyMap(top.slice(0, count), W, h);
      if (fits(tiles)) { H = h; found = true; break; }
    }
    if (found) break;
    count--;
  }
  if (!count) tiles = [];

  el.innerHTML = '<div class="card"><h3></h3><p class="card-sub"></p><div class="map-svg" role="group" aria-label="Cash Territory Map"></div></div>';
  qs("h3", el).textContent = "Cash Territory Map (Top " + count + " by Operating Cash Flow)";
  const legend = [
    ["#0f766e", "<30%"], ["#d97706", "30–60%"], ["#c2410c", "60–100%"],
    ["#991b1b", "≥100% (deficit)"], ["#d6d3cb", "Not found in our data"]
  ].map(([color, label]) => '<span class="map-legend-item"><span class="swatch" style="background:' + color + '"></span>' + label + "</span>").join("");
  qs(".card-sub", el).innerHTML =
    (count < top.length ? "Showing " + count + " of the top " + top.length + " companies so every ticker stays readable on this screen. Find the others in the Company Ledger.<br/>" : "") +
    "Area = Operating Cash Flow. Color = Capital Spending as % of OCF: " + legend;

  const map = qs(".map-svg", el);
  map.style.height = H + "px";
  tiles.forEach(t => {
    const btn = document.createElement("button");
    const dark = t.m.capexPct == null || (t.m.capexPct >= 30 && t.m.capexPct < 60);
    const ratio = t.m.capexPct != null ? t.m.capexPct.toFixed(0) + "%" : "—";
    const detail = "OCF " + fmtUsd(t.m.ocf, 0) + " · Capex / OCF: " + (t.m.capexPct != null ? ratio : "Not found in our data");
    btn.type = "button";
    btn.className = "map-cell" + (t.w >= 150 && t.h >= 110 ? " map-cell-large" : "");
    btn.dataset.openTicker = t.c.ticker;
    Object.assign(btn.style, {
      left: (t.x / W * 100) + "%", top: (t.y / H * 100) + "%",
      width: (t.w / W * 100) + "%", height: (t.h / H * 100) + "%",
      background: tileColor(t.m.capexPct), color: dark ? "#14171a" : "#fff"
    });
    btn.title = t.c.ticker + " — " + t.c.name + " · " + detail;
    btn.setAttribute("aria-label", t.c.ticker + ", " + t.c.name + ". " + detail + ". Open company.");
    const ticker = document.createElement("strong");
    ticker.textContent = t.c.ticker;
    btn.appendChild(ticker);
    if (t.w >= 100 && t.h > 50) {
      const val = document.createElement("span");
      val.textContent = fmtUsd(t.m.ocf, 0) + " · " + ratio;
      btn.appendChild(val);
    }
    btn.addEventListener("click", () => openCompanyModal(t.c.ticker, false));
    map.appendChild(btn);
  });
}

// ======================== TAB 3: COMPANY LEDGER ========================
function renderLedger(rows) {
  const el = qs("#panel-ledger");
  const sectors = ["ALL", ...Array.from(new Set(rows.map(r => r.c.sector))).sort()];

  const filtered = rows.filter(({ c }) => {
    if (state.sector !== "ALL" && c.sector !== state.sector) return false;
    if (state.search) {
      const q = state.search.toLowerCase();
      return c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.sector.toLowerCase().includes(q);
    }
    return true;
  });

  const valForSort = ({ c, m }) => {
    if (state.sortKey === "ticker") return c.ticker;
    if (state.sortKey === "asOf") return m.asOf || "";
    return m[state.sortKey] ?? -Infinity;
  };
  filtered.sort((a, b) => {
    const va = valForSort(a), vb = valForSort(b);
    if (typeof va === "string") return state.sortDir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
    return state.sortDir === "asc" ? va - vb : vb - va;
  });

  el.innerHTML = `
    <div class="table-toolbar">
      <input id="ledger-search" class="input-search" type="search" placeholder="Search ticker or company…" value="${esc(state.search)}" />
      <select id="ledger-sector" class="input-search" aria-label="Filter by sector">
        ${sectors.map(s => `<option value="${esc(s)}" ${s === state.sector ? "selected" : ""}>${s === "ALL" ? "All Sectors" : esc(s)}</option>`).join("")}
      </select>
      <span style="font-size:12.5px;color:var(--ink-muted)">Showing ${filtered.length} companies · Click any row for SEC filing math</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th data-sort="ticker">Company</th>
            <th>Sector</th>
            <th data-sort="asOf">Period End</th>
            <th class="num-col" data-sort="ocf">Operating Cash</th>
            <th class="num-col" data-sort="capex">Capital Spending</th>
            <th class="num-col" data-sort="capexPct">Capex / OCF</th>
            <th class="num-col" data-sort="sbc">Stock Pay</th>
            <th class="num-col" data-sort="buybacks">Buybacks</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(({ c, m }) => `
            <tr data-open-ticker="${c.ticker}">
              <td><strong>${c.ticker}</strong> <span style="color:var(--ink-muted)">${esc(c.name.slice(0, 28))}</span> ${c.isForeign ? '<span class="badge-tag">20-F</span>' : ""}</td>
              <td>${esc(c.sector)}</td>
              <td class="num">${esc(m.asOf)}</td>
              <td class="num-col">${fmtUsdOrMissing(m.ocf)}</td>
              <td class="num-col">${m.capex != null ? fmtUsd(m.capex) : '<span class="badge-missing">Not found in our data</span>'}</td>
              <td class="num-col">${m.capexPct != null ? `<span class="${m.capexPct > 100 ? "badge-tag badge-deficit" : ""}">${m.capexPct.toFixed(1)}%</span>` : '<span class="badge-missing">Not found in our data</span>'}</td>
              <td class="num-col">${fmtUsdOrMissing(m.sbc)}</td>
              <td class="num-col">${fmtUsdOrMissing(m.buybacks)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  qs("#ledger-search", el).addEventListener("input", e => {
    state.search = e.target.value;
    renderLedger(rows);
    const inp = qs("#ledger-search", el);
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  });
  qs("#ledger-sector", el).addEventListener("change", e => {
    state.sector = e.target.value;
    renderLedger(rows);
  });
  qsa("th[data-sort]", el).forEach(th => {
    th.addEventListener("click", () => {
      const k = th.dataset.sort;
      if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      else { state.sortKey = k; state.sortDir = "desc"; }
      renderLedger(rows);
    });
  });
  qsa("tr[data-open-ticker]", el).forEach(tr => {
    tr.addEventListener("click", () => openCompanyModal(tr.dataset.openTicker, false));
  });
}

// ======================== TAB 4: BUYBACKS & SHARES ========================
function renderBuybacks(rows) {
  const el = qs("#panel-buybacks");
  const withBuy = rows
    .filter(r => r.m.buybacks != null && r.m.buybacks > 0)
    .sort((a, b) => b.m.buybacks - a.m.buybacks)
    .slice(0, 30);

  el.innerHTML = `
    <div class="card">
      <h3>Top Share Buybacks vs. Stock-Based Pay</h3>
      <p class="card-sub">Comparing cash spent on buybacks against stock-based compensation and split-adjusted diluted share count change since 2017. Missing values are marked <em>Not found in our data</em>, never treated as zero.</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Company</th>
              <th class="num-col">Buybacks</th>
              <th class="num-col">Stock Pay (SBC)</th>
              <th class="num-col">Net Buybacks − SBC</th>
              <th class="num-col">Diluted Shares Δ (since 2017)</th>
            </tr>
          </thead>
          <tbody>
            ${withBuy.map(({ c, m }) => {
              const net = m.sbc != null ? m.buybacks - m.sbc : null;
              const shDelta = c.buybackSummary?.shareChangePct;
              return `
                <tr data-open-ticker="${c.ticker}">
                  <td><strong>${c.ticker}</strong> <span style="color:var(--ink-muted)">${esc(c.name.slice(0, 28))}</span></td>
                  <td class="num-col">${fmtUsdOrMissing(m.buybacks)}</td>
                  <td class="num-col">${fmtUsdOrMissing(m.sbc)}</td>
                  <td class="num-col">${fmtUsdOrMissing(net)}</td>
                  <td class="num-col">${shDelta != null ? `${shDelta > 0 ? "+" : ""}${shDelta.toFixed(1)}%` : '<span class="badge-missing">Not found in our data</span>'}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
  qsa("tr[data-open-ticker]", el).forEach(tr => {
    tr.addEventListener("click", () => openCompanyModal(tr.dataset.openTicker, false));
  });
}

// ======================== TAB 5: METHOD & EXPORTS ========================
function renderMethod() {
  const el = qs("#panel-method");
  const idx = state.index;
  const customMap = idx.supplementsSummary?.customCapexMapping || {};
  const lagging = idx.supplementsSummary?.laggingFilingsRecovered || [];

  el.innerHTML = `
    <div class="card">
      <h3>Data Downloads</h3>
      <p class="card-sub">Every figure on this site is built offline from SEC EDGAR bulk XBRL filings and documented Inline XBRL supplements. In both CSV files, blank numeric fields are listed as <em>Not found in our data</em> in the <code>missing_value_notes</code> column.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <a class="btn-outline" href="data/cash-ledger-ttm.csv" download>Download Latest 12M CSV</a>
        <a class="btn-outline" href="data/cash-ledger-annual.csv" download>Download Annual 2017–2025 CSV</a>
        <a class="btn-outline" href="data/index.json" download>Download Index JSON</a>
      </div>
    </div>

    <div class="card">
      <h3>Methodology &amp; Accounting Rules</h3>
      <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.6">
        <li><strong>Universe:</strong> Large US-listed public companies (NYSE &amp; Nasdaq Large Accelerated Filers, top 300 by annual revenue union top 250 by operating cash flow, excluding non-operating trusts/vehicles such as GBTC, BIPH, and BBUC). Use the <em>US Domestic</em> cohort filter to view 10-K/10-Q filers only.</li>
        <li><strong>Matched-Set Ratios:</strong> Every aggregate ratio (Capital Spending / OCF, Stock Pay / OCF, Buybacks / OCF) uses only companies for which our data contains <em>both</em> metrics.</li>
        <li><strong>Missing Values:</strong> For every metric, <em>Not found in our data</em> means our extraction did not recover a value for that period. The company may still disclose it in its filing. A reported zero is shown as $0.</li>
        <li><strong>REITs:</strong> For American Tower, Prologis, Simon Property Group, Equinix and Realty Income, capital spending includes cash paid to buy, develop and improve real estate, including property acquisitions shown on the cash-flow statement. The headline capital-spending total and ratio leave these five out; the card also shows the total with them included.</li>
        <li><strong>Two Operating Cash Totals:</strong> The Operating Cash Flow card shows the net total, after companies with negative operating cash. Sources &amp; Uses shows positive operating cash only and lists negative operating cash separately as deficits.</li>
        <li><strong>Maximum Age Cutoff (${idx.maxLatestAgeCutoff}):</strong> The default Latest 12M total includes only filings with period end on or after <strong>${idx.maxLatestAgeCutoff}</strong>. Older annual-only filers (primarily foreign 20-F issuers) are shown in their own separate cohort.</li>
        <li><strong>Sources &amp; Uses Reconciliation:</strong> Every company's Sources &amp; Uses balance reconciles to its SEC-reported net change in cash, with an explicit <em>Other</em> residual.</li>
        <li><strong>Banks &amp; Insurers (SIC 6000–6499):</strong> Separated from non-financials because operating cash flow includes customer deposits, loans, and trading inventories.</li>
        <li><strong>Code and detailed notes:</strong> The <a href="https://github.com/beautyofhelin/cash-ledger/blob/main/docs/method.md" target="_blank" rel="noopener">full method</a> and the <a href="https://github.com/beautyofhelin/cash-ledger" target="_blank" rel="noopener">source code</a> are on GitHub. Share this explorer with its <a href="https://beautyofhelin.github.io/cash-ledger/">live link</a>.</li>
      </ul>
    </div>

    <div class="card">
      <h3>Capital Spending Lines Used (${Object.keys(customMap).length} companies)</h3>
      <p class="card-sub">Some companies report capital spending under their own names or split it across several lines. These are the line names printed in the linked SEC filings.</p>
      <div class="table-wrap">
        <table class="method-table">
          <thead><tr><th>Ticker</th><th>Filing Line(s)</th><th>SEC Filing Link</th></tr></thead>
          <tbody>
            ${Object.entries(customMap).map(([ticker, info]) => `
              <tr>
                <td><strong>${esc(ticker)}</strong></td>
                <td>${(info.filingLines || []).map((line, i) => '<span class="method-line">' + (i ? '+ ' : '') + esc(line) + '</span>').join('')}</td>
                <td>${info.url ? `<a href="${esc(info.url)}" target="_blank" rel="noopener">Open SEC Filing ↗</a>` : "—"}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h3>Lagging 10-Q Filings Recovered Directly from SEC HTML (${lagging.length} filings)</h3>
      <p class="card-sub">When SEC <code>companyfacts.zip</code> lagged behind EDGAR submissions, these newer 10-Q filings were parsed directly from official Inline XBRL HTML.</p>
      <p style="font-size:13px;color:var(--ink-muted)">${lagging.map(x => `<strong>${esc(x.ticker)}</strong> (${esc(x.reportDate)})`).join(" · ") || "None"}</p>
    </div>
  `;
}

// ======================== COMPANY DOSSIER & SHARE CARD ========================
async function openCompanyModal(ticker, shareMode = false) {
  ticker = ticker.toUpperCase();
  state.modalTicker = ticker;
  state.modalShareMode = shareMode;
  const targetHash = shareMode ? `#share/${ticker}` : `#company/${ticker}`;
  if (location.hash !== targetHash) history.replaceState(null, "", targetHash);

  qs("#modal-backdrop").classList.remove("hidden");
  { const active=document.activeElement; if(active && active.matches && active.matches("[data-open-ticker]")){ lastFocusedOpener=active; qs("#modal-close").focus({preventScroll:true}); } }
  qs("#modal-title").textContent = `${ticker} — Loading filing dossier…`;
  qs("#modal-sub").textContent = "";
  qs("#modal-body").innerHTML = "";
  qs("#modal-share-toggle").textContent = shareMode ? "Full Dossier" : "Share Card";

  let rec = state.companyCache.get(ticker);
  if (!rec) {
    const resp = await fetch(`data/companies/${ticker}.json`);
    if (!resp.ok) {
      qs("#modal-title").textContent = `Company ${ticker} not found`;
      return;
    }
    rec = await resp.json();
    state.companyCache.set(ticker, rec);
  }

  qs("#modal-title").textContent = `${rec.ticker} · ${rec.name}`;
  qs("#modal-sub").innerHTML = `${esc(rec.sector)} · ${esc(rec.exchange)} · CIK ${esc(rec.cik)} · Period end <strong>${esc(rec.ttm.asOf)}</strong> (${esc(rec.ttm.latestForm)})`;

  if (shareMode) {
    renderShareCard(rec);
  } else {
    renderFullDossier(rec);
  }
}

function renderShareCard(rec) {
  const t = rec.ttm;
  const over = t.capex != null && t.capex > t.ocf;
  qs("#modal-body").innerHTML = `
    <div class="share-card-box">
      <div class="kicker">THE CASH LEDGER · SEC EDGAR FILING SNAPSHOT · ${esc(t.asOf)}</div>
      <h3 style="margin:4px 0 8px;font-family:var(--serif);font-size:24px">${esc(rec.ticker)} — ${esc(rec.name)}</h3>
      <div class="share-card-grid">
        <div class="kpi-card">
          <div class="kpi-label">Operating Cash (12M)</div>
          <div class="kpi-val" style="color:var(--ocf)">${fmtUsdOrMissing(t.ocf)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Capital Spending (12M)</div>
          <div class="kpi-val" style="color:${over ? "var(--deficit)" : "var(--capex)"}">${t.capex != null ? fmtUsd(t.capex) : '<span class="badge-missing">Not found in our data</span>'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Capex / Operating Cash</div>
          <div class="kpi-val">${t.capexToOcfPct != null ? t.capexToOcfPct + "%" : '<span class="badge-missing">Not found in our data</span>'}</div>
        </div>
      </div>
      <div style="font-size:12.5px;color:var(--ink-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <span>Source: SEC EDGAR ${esc(t.latestForm)} filed ${esc(t.latestFiled)}</span>
        <span><strong>Not investment advice</strong></span>
      </div>
    </div>
  `;
}

function renderFullDossier(rec) {
  const t = rec.ttm;
  const capDef = rec.capitalSpendingDefinition;
  const note = state.index.supplementsSummary?.buybackRecoveryNotes?.[rec.ticker];
  const buyNote = note ? '<div class="arith-row" style="font-size:13px"><strong>Buyback notes:</strong> ' + esc(note) + "</div>" : "";
  const capDefHtml = capDef ? `<div class="arith-row" style="font-size:13px"><strong>What capital spending covers${rec.isReit ? " (REIT)" : ""}:</strong> ${esc(capDef.definition)}</div>` : (rec.isReit ? `<div class="arith-row" style="font-size:13px"><strong>REIT:</strong> capital spending includes property acquisitions and is left out of the headline capital-spending total.</div>` : "");
  const arithHtml = ["ocf", "capex", "sbc", "buybacks"].map(m => {
    const prov = t.provenance?.[m];
    const label = { ocf: "Operating Cash Flow", capex: "Capital Spending", sbc: "Stock Pay", buybacks: "Share Buybacks" }[m];
    if (!prov || !prov.sources?.length) {
      return `<div class="arith-row"><strong>${label}:</strong> <span class="badge-missing">Not found in our data</span></div>`;
    }
    if (prov.sources.length === 3) {
      const [fy, cur, pri] = prov.sources;
      return `
        <div class="arith-row">
          <strong>${label} (TTM):</strong>
          <a class="arith-pill" href="${esc(fy.url)}" target="_blank" rel="noopener">FY ${fmtUsd(fy.val, 2)} (${fy.end})</a>
          <span>+</span>
          <a class="arith-pill" href="${esc(cur.url)}" target="_blank" rel="noopener">YTD ${fmtUsd(cur.val, 2)} (${cur.end})</a>
          <span>−</span>
          <a class="arith-pill" href="${esc(pri.url)}" target="_blank" rel="noopener">Prior YTD ${fmtUsd(pri.val, 2)} (${pri.end})</a>
          <span>=</span>
          <strong>${fmtUsd(t[m], 2)}</strong>
        </div>
      `;
    }
    const s = prov.sources[0];
    return `
      <div class="arith-row">
        <strong>${label} (Direct 12M):</strong>
        <a class="arith-pill" href="${esc(s.url)}" target="_blank" rel="noopener">${s.form} ${fmtUsd(s.val, 2)} (${s.start}.. ${s.end})</a>
        <span>=</span>
        <strong>${fmtUsd(t[m], 2)}</strong>
      </div>
    `;
  }).join("");

  const su = t.sourcesAndUses;
  const renderSuMini = (obj, total) => Object.entries(obj).filter(([, v]) => v > 0).map(([k, v]) => {
    const pct = total > 0 ? (v / total) * 100 : 0;
    return `
      <div class="su-row" style="margin-bottom:7px">
        <div class="su-row-head" style="font-size:12.5px">
          <span>${esc(SU_LABELS[k] || k)}</span>
          <strong class="num">${fmtUsd(v, 2)} (${pct.toFixed(0)}%)</strong>
        </div>
        <div class="su-bar-track" style="height:8px"><div class="su-bar-fill" style="width:${pct.toFixed(1)}%;background:${SU_COLORS[k] || "#6b7280"}"></div></div>
      </div>
    `;
  }).join("");
  const suHtml = su ? `
    <div class="su-grid" style="margin-top:10px">
      <div class="su-col">
        <h4><span>Sources</span><span class="num">${fmtUsd(su.total, 2)}</span></h4>
        ${renderSuMini(su.sources, su.total)}
      </div>
      <div class="su-col">
        <h4><span>Uses</span><span class="num">${fmtUsd(su.total, 2)}</span></h4>
        ${renderSuMini(su.uses, su.total)}
      </div>
    </div>
    <p style="font-size:12px;color:var(--ink-muted);margin:8px 0 0">Reconciled to SEC-reported net change in cash: <strong>${fmtUsd(su.reportedCashChange, 2) || "$0"}</strong>. Debt lines may cover long-term debt only; short-term borrowing then falls under Other.${su.uses.acquisitions > 0 ? " Some companies combine acquisitions with other investments in one filing line." : ""}${rec.ticker === "AMZN" ? " Amazon's line is called \u201cAcquisitions, net of cash acquired, non-marketable investments, and other, net\u201d, so it is not all company purchases." : ""}</p>
  ` : "";

  const annRows = rec.annual.filter(a => a.year >= 2017).slice().reverse();
  qs("#modal-body").innerHTML = `
    <div class="arith-box">
      <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-muted);margin-bottom:4px">
        SEC Filing Arithmetic (Click any pill to open the official filing)
      </div>
      ${arithHtml}
      ${capDefHtml}
      ${buyNote}
    </div>
    <div class="card" style="margin-bottom:14px">
      <h3 style="font-size:16px">Reconciled Sources &amp; Uses (Latest 12M)</h3>
      ${suHtml}
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Fiscal Year</th>
            <th>FY End</th>
            <th class="num-col">Operating Cash</th>
            <th class="num-col">Capital Spending</th>
            <th class="num-col">Capex / OCF</th>
            <th class="num-col">Stock Pay</th>
            <th class="num-col">Buybacks</th>
          </tr>
        </thead>
        <tbody>
          ${annRows.map(a => `
            <tr>
              <td><strong>FY ${a.year}</strong></td>
              <td class="num">${esc(a.fyEnd)}</td>
              <td class="num-col">${fmtUsdOrMissing(a.ocf)}</td>
              <td class="num-col">${a.capex != null ? fmtUsd(a.capex) : '<span class="badge-missing">Not found in our data</span>'}</td>
              <td class="num-col">${fmtPct(a.capexToOcfPct)}</td>
              <td class="num-col">${fmtUsdOrMissing(a.sbc)}</td>
              <td class="num-col">${fmtUsdOrMissing(a.buybacks)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function closeModal() {
  const returnFocus = lastFocusedOpener; lastFocusedOpener = null;
  setTimeout(() => { if (returnFocus && returnFocus.isConnected && !state.modalTicker) returnFocus.focus({preventScroll:true}); }, 0);
  qs("#modal-backdrop").classList.add("hidden");
  state.modalTicker = null;
  if (location.hash.startsWith("#company/") || location.hash.startsWith("#share/")) {
    history.replaceState(null, "", "#top");
  }
}

function handleHash() {
  const h = location.hash;
  if (h.startsWith("#company/")) {
    openCompanyModal(h.slice("#company/".length), false);
  } else if (h.startsWith("#share/")) {
    openCompanyModal(h.slice("#share/".length), true);
  }
}

// ======================== BOOT ========================
async function init() {
  try {
    const resp = await fetch("data/index.json");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.index = await resp.json();

    qs("#footer-meta").textContent =
      `Snapshot as of ${state.index.dataAsOf} · ${state.index.summary.totalCompanies} large US-listed companies · Max Latest 12M cutoff: ${state.index.maxLatestAgeCutoff}`;

    renderHero();
    renderWorkspace();
    handleHash();

    // Wire controls
    qsa("[data-hero-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.heroMode = btn.dataset.heroMode;
        qsa("[data-hero-mode]").forEach(b => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", String(b === btn));
        });
        renderHero();
      });
    });

    qsa("[data-jump-tab]").forEach(link => {
      link.addEventListener("click", () => {
        const t = link.dataset.jumpTab;
        activateTab(t);
      });
    });

    qsa(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => activateTab(btn.dataset.tab));
    });

    qs("#scope-select").addEventListener("change", e => {
      state.scope = e.target.value;
      renderWorkspace();
    });

    qs("#year-select").addEventListener("change", e => {
      state.period = e.target.value;
      renderWorkspace();
    });

    qs("#play-years-btn").addEventListener("click", () => {
      if (state.playTimer) {
        clearInterval(state.playTimer);
        state.playTimer = null;
        qs("#play-years-btn").textContent = "▶ Play";
        return;
      }
      const seq = [...YEARS.map(String), "ttm"];
      let idx = 0;
      qs("#play-years-btn").textContent = "■ Stop";
      state.period = seq[0];
      qs("#year-select").value = seq[0];
      renderWorkspace();
      state.playTimer = setInterval(() => {
        idx++;
        if (idx >= seq.length) {
          clearInterval(state.playTimer);
          state.playTimer = null;
          qs("#play-years-btn").textContent = "▶ Play";
          return;
        }
        state.period = seq[idx];
        qs("#year-select").value = seq[idx];
        renderWorkspace();
      }, 950);
    });

    qs("#modal-close").addEventListener("click", closeModal);
    qs("#modal-backdrop").addEventListener("click", e => {
      if (e.target === qs("#modal-backdrop")) closeModal();
    });
    qs("#modal-share-toggle").addEventListener("click", () => {
      if (state.modalTicker) openCompanyModal(state.modalTicker, !state.modalShareMode);
    });
    window.addEventListener("hashchange", handleHash);
    window.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
  } catch (err) {
    qs("#hero-title").textContent = "Failed to load SEC filing data";
    qs("#hero-subtitle").textContent = String(err?.message || err);
  }
}

function activateTab(tabName) {
  state.activeTab = tabName;
  qsa(".tab-btn").forEach(b => {
    const on = b.dataset.tab === tabName;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  qsa(".tab-panel").forEach(p => {
    p.classList.toggle("active", p.id === `panel-${tabName}`);
  });
  renderWorkspace();
}


// Keyboard access for chart rows and return focus after closing a company.
let lastFocusedOpener = null;
document.addEventListener("click", e => {
  const node = e.target.closest?.("[data-open-ticker]");
  if (node) lastFocusedOpener = node;
}, true);
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const node = e.target;
  if (node instanceof Element && node.matches('[data-open-ticker][role="button"]')) {
    e.preventDefault();
    lastFocusedOpener = node;
    openCompanyModal(node.getAttribute("data-open-ticker"), false);
  }
});

let chartResizeTimer = null;
let lastChartWidth = window.innerWidth;
window.addEventListener("resize", () => {
  clearTimeout(chartResizeTimer);
  chartResizeTimer = setTimeout(() => {
    if (!state.index || window.innerWidth === lastChartWidth) return;
    lastChartWidth = window.innerWidth;
    renderHero();
    if (state.activeTab === "map") renderCashMap(getActiveRows());
  }, 120);
});

init();
