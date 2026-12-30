// The Cash Ledger — Interactive SEC EDGAR XBRL Cash-Flow, Capex & Dilution Atlas
// Zero external dependencies; renders purely from static dated data/ledger.json.

let LEDGER = null;
let state = {
  view: "atlas",
  company: null,
  year: 2026, // 2026 represents Latest TTM
  sector: "ALL",
  tableFilter: "all",
  sortKey: "capexToOcfPct",
  sortDir: "desc",
  playing: false,
  playTimer: null,
  chartMode: "annual", // "annual" | "quarterly"
  showTrails: true,
  fullY: false,
  hyperOnly: false,
};

const HYPERSCALERS = new Set(["MSFT", "AMZN", "GOOGL", "META", "ORCL"]);

const SECTOR_COLOR = {
  "Hyperscalers & AI": "#c43227",
  "Semiconductors": "#1e5282",
  "Enterprise Software": "#b46d00",
  "Digital Platforms": "#b46d00",
  "Consumer Tech": "#1e5282",
  "Auto & Hardware": "#b46d00",
  "Energy & Industrials": "#186646",
  "Healthcare": "#186646",
  "Consumer & Media": "#186646",
  "Payments": "#186646",
  "Foreign Filers (20-F)": "#6c3f8a",
};

function curSym(cur) {
  if (cur === "EUR") return "€";
  if (cur === "DKK") return "kr ";
  if (cur === "TWD") return "NT$";
  return "$";
}

function fmtMoney(val, cur = "USD", compact = true) {
  if (val == null || !Number.isFinite(val)) return "—";
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  const sym = curSym(cur);
  if (!compact) return `${sign}${sym}${Math.round(abs).toLocaleString("en-US")}`;
  if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(0)}M`;
  return `${sign}${sym}${Math.round(abs).toLocaleString("en-US")}`;
}

function fmtPct(val) {
  if (val == null || !Number.isFinite(val)) return "—";
  return `${val.toFixed(1)}%`;
}

function fmtShares(val) {
  if (val == null || !Number.isFinite(val)) return "—";
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M`;
  return Math.round(val).toLocaleString("en-US");
}

function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

async function init() {
  const res = await fetch("data/ledger.json");
  if (!res.ok) throw new Error("Failed to load data/ledger.json");
  LEDGER = await res.json();

  document.getElementById("asOfDate").textContent = `Filings through ${LEDGER.summary.dataAsOf}`;
  document.getElementById("footerAsOf").textContent = `Data as of ${LEDGER.summary.dataAsOf}`;

  renderKpiStrip();
  renderFindingsBar();
  initSearch();
  initControls();
  renderAtlasFilters();
  renderLedgerTable();
  renderMirage();
  renderRevisions();

  window.addEventListener("hashchange", syncFromHash);
  syncFromHash();
}

function renderKpiStrip() {
  const s = LEDGER.summary;
  const capexPct = ((s.totalTtmCapexUsd / s.totalTtmOcfUsd) * 100).toFixed(1);
  const sbcPct = ((s.totalTtmSbcUsd / s.totalTtmOcfUsd) * 100).toFixed(1);
  const flips = LEDGER.companies.filter(c => c.currency === "USD" && c.ttm?.fcf > 0 && c.ttm?.fcfExSbc < 0).length;

  document.getElementById("kpiStrip").innerHTML = `
    <div class="kpi-cell accent-green">
      <div class="kpi-cell-top"><span class="kpi-label">TTM Operating Cash (${s.usdCompanyCount} USD)</span><span class="kpi-value">${fmtMoney(s.totalTtmOcfUsd)}</span></div>
      <div class="kpi-sub">Audited 10-K &amp; 10-Q cash from operations</div>
    </div>
    <div class="kpi-cell accent-red">
      <div class="kpi-cell-top"><span class="kpi-label">TTM Capex (${capexPct}% OCF)</span><span class="kpi-value">${fmtMoney(s.totalTtmCapexUsd)}</span></div>
      <div class="kpi-sub">ORCL (184%) &amp; AMZN (128%) exceed 100%</div>
    </div>
    <div class="kpi-cell accent-amber">
      <div class="kpi-cell-top"><span class="kpi-label">TTM Stock-Based Comp</span><span class="kpi-value">${fmtMoney(s.totalTtmSbcUsd)}</span></div>
      <div class="kpi-sub">${sbcPct}% of OCF · ${flips} flip FCF-negative ex-SBC</div>
    </div>
    <div class="kpi-cell accent-blue">
      <div class="kpi-cell-top"><span class="kpi-label">TTM Buybacks (${s.companyCount} Filers)</span><span class="kpi-value">${fmtMoney(s.totalTtmBuybacksUsd)}</span></div>
      <div class="kpi-sub">${s.foreignFilerCount} foreign 20-F · ${s.totalRevisionsDetected} SEC revisions</div>
    </div>
  `;
}

function renderFindingsBar() {
  const pills = [
    { ticker: "ORCL", label: "ORCL: 184% Capex/OCF (-$43.2B FCF)" },
    { ticker: "AMZN", label: "AMZN: $215.2B Capex (-$66.8B FCF ex-SBC)" },
    { ticker: "GOOGL", label: "GOOGL: +$19.7B FCF → -$10.7B after SBC" },
    { ticker: "SNOW", label: "SNOW: 130% SBC/OCF" },
    { ticker: "MU", label: "MU: $129.5B TTM OCF surge" },
    { ticker: "NVDA", label: "NVDA: $158.9B OCF, 6.4% Capex" },
    { ticker: "SAP", label: "SAP: 20-F IFRS (EUR)" },
  ];
  const bar = document.getElementById("findingsBar");
  bar.innerHTML = `<span class="findings-label">Jump to filing:</span>` +
    pills.map(p => `<button class="finding-pill" data-open="${p.ticker}" type="button">${esc(p.label)}</button>`).join("");
  bar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-open]");
    if (btn) openCompany(btn.dataset.open);
  });
}

function initSearch() {
  const input = document.getElementById("globalSearch");
  const dd = document.getElementById("searchDropdown");

  const renderMatches = (q) => {
    const query = q.trim().toLowerCase();
    if (!query) { dd.hidden = true; return; }
    const hits = LEDGER.companies.filter(c =>
      c.ticker.toLowerCase().includes(query) ||
      c.name.toLowerCase().includes(query) ||
      c.sector.toLowerCase().includes(query)
    ).slice(0, 8);
    if (!hits.length) {
      dd.innerHTML = `<div class="search-item"><span>No matching company in the 58-filer universe</span></div>`;
      dd.hidden = false;
      return;
    }
    dd.innerHTML = hits.map(c => `
      <button class="search-item" type="button" data-ticker="${c.ticker}">
        <span><span class="tk">${c.ticker}</span> ${esc(c.name)}</span>
        <span class="sec">${esc(c.sector)} · ${c.currency}</span>
      </button>
    `).join("");
    dd.hidden = false;
  };

  input.addEventListener("input", () => renderMatches(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const first = dd.querySelector("[data-ticker]");
      if (first) {
        openCompany(first.dataset.ticker);
        dd.hidden = true;
        input.blur();
      }
    } else if (e.key === "Escape") {
      dd.hidden = true;
    }
  });
  dd.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ticker]");
    if (btn) {
      openCompany(btn.dataset.ticker);
      dd.hidden = true;
      input.value = "";
    }
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) dd.hidden = true;
  });
}

function initControls() {
  document.querySelectorAll(".nav-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      stopPlayback();
      location.hash = `#view/${btn.dataset.view}`;
    });
  });

  document.getElementById("backBtn").addEventListener("click", () => {
    location.hash = "#view/atlas";
  });

  document.getElementById("copyLinkBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      const b = document.getElementById("copyLinkBtn");
      b.textContent = "Copied ✓";
      setTimeout(() => { b.textContent = "Copy Direct Link"; }, 1400);
    } catch {}
  });

  const slider = document.getElementById("yearSlider");
  const playBtn = document.getElementById("playBtn");
  slider.addEventListener("input", () => {
    stopPlayback();
    state.year = Number(slider.value);
    updateYearLabel();
    renderAtlas();
  });
  playBtn.addEventListener("click", () => {
    if (state.playing) {
      stopPlayback();
    } else {
      state.playing = true;
      playBtn.textContent = "⏸ Pause";
      if (state.year >= 2026) state.year = 2017;
      slider.value = String(state.year);
      updateYearLabel();
      renderAtlas();
      state.playTimer = setInterval(() => {
        if (state.year >= 2026) {
          stopPlayback();
          return;
        }
        state.year++;
        slider.value = String(state.year);
        updateYearLabel();
        renderAtlas();
      }, 650);
    }
  });

  // Table filter toggles
  document.getElementById("tableToggles").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-filter]");
    if (!chip) return;
    state.tableFilter = chip.dataset.filter;
    document.querySelectorAll("#tableToggles .chip").forEach(c => c.classList.toggle("active", c === chip));
    renderLedgerTable();
  });

  // Table header sorting
  document.querySelectorAll("#ledgerTable th[data-sort]").forEach(th => {
    th.addEventListener("click", () => {
      const k = th.dataset.sort;
      if (state.sortKey === k) {
        state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      } else {
        state.sortKey = k;
        state.sortDir = k === "ticker" ? "asc" : "desc";
      }
      renderLedgerTable();
    });
  });
}

function stopPlayback() {
  state.playing = false;
  if (state.playTimer) {
    clearInterval(state.playTimer);
    state.playTimer = null;
  }
  const btn = document.getElementById("playBtn");
  if (btn) btn.textContent = "▶ Play 2017 → TTM";
}

function updateYearLabel() {
  document.getElementById("yearLabel").textContent = state.year === 2026 ? "TTM (2026)" : `FY ${state.year}`;
}

function syncFromHash() {
  const hash = location.hash || "#view/atlas";
  if (hash.startsWith("#company/")) {
    const ticker = hash.slice("#company/".length).toUpperCase();
    const co = LEDGER.companies.find(c => c.ticker === ticker);
    if (co) {
      state.view = "company";
      state.company = co.ticker;
      showPanel("company");
      renderCompanyDossier(co);
      return;
    }
  }
  const viewMatch = hash.match(/^#view\/(atlas|ledger|mirage|revisions)$/);
  state.view = viewMatch ? viewMatch[1] : "atlas";
  state.company = null;
  showPanel(state.view);
  if (state.view === "atlas") renderAtlas();
}

function showPanel(name) {
  document.querySelectorAll(".view-panel").forEach(p => p.classList.toggle("active", p.id === `view-${name}`));
  document.querySelectorAll(".nav-tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
}

function openCompany(ticker) {
  stopPlayback();
  location.hash = `#company/${ticker}`;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ==================== VIEW 1: GRAVITY ATLAS ==================== */
function renderAtlasFilters() {
  const sectors = ["ALL", ...new Set(LEDGER.companies.map(c => c.sector))];
  const sel = document.getElementById("sectorSelect");
  sel.innerHTML = sectors.map(s => {
    const count = s === "ALL" ? LEDGER.companies.length : LEDGER.companies.filter(c => c.sector === s).length;
    return `<option value="${esc(s)}">${s === "ALL" ? `All Sectors (${count})` : `${esc(s)} (${count})`}</option>`;
  }).join("");
  sel.value = state.sector;
  sel.addEventListener("change", () => {
    state.sector = sel.value;
    renderAtlas();
  });
  const trail = document.getElementById("trailToggle");
  trail.addEventListener("change", () => {
    state.showTrails = trail.checked;
    renderAtlas();
  });
  const fullY = document.getElementById("fullYToggle");
  fullY.addEventListener("change", () => {
    state.fullY = fullY.checked;
    renderAtlas();
  });
  const hyperBtn = document.getElementById("hyperOnlyBtn");
  hyperBtn.addEventListener("click", () => {
    state.hyperOnly = !state.hyperOnly;
    hyperBtn.classList.toggle("active", state.hyperOnly);
    if (state.hyperOnly) {
      state.sector = "ALL";
      sel.value = "ALL";
    }
    renderAtlas();
  });
}

function getMetricsForYear(co, year) {
  if (year === 2026) return co.ttm;
  return co.annual.find(a => a.year === year) || null;
}

function renderAtlas() {
  const svg = document.getElementById("atlasSvg");
  const W = 960, H = 375;
  const pad = { top: 32, right: 28, bottom: 44, left: 62 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  // X: Capex / OCF % (0 .. 200%)
  // Y: Focused 0..68% by default (outliers pinned cleanly at top with ↑value badge), or 0..145% when Full Y-axis is checked
  const xMax = 200, yMax = state.fullY ? 145 : 68;
  const sx = (v) => pad.left + (Math.max(0, Math.min(xMax, v)) / xMax) * plotW;
  const sy = (v) => pad.top + plotH - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH;

  let out = "";

  // Background danger zones
  const x100 = sx(100);
  out += `<rect x="${x100}" y="${pad.top}" width="${W - pad.right - x100}" height="${plotH}" fill="#fbe8e6" opacity="0.65"/>`;
  const y25 = sy(25);
  out += `<rect x="${pad.left}" y="${pad.top}" width="${x100 - pad.left}" height="${y25 - pad.top}" fill="#fbf0db" opacity="0.45"/>`;

  // Grid lines
  for (const xv of [0, 25, 50, 75, 100, 125, 150, 175]) {
    const x = sx(xv);
    const is100 = xv === 100;
    out += `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${H - pad.bottom}" stroke="${is100 ? "#c43227" : "#ded7c8"}" stroke-width="${is100 ? 1.8 : 1}" ${is100 ? 'stroke-dasharray="5,4"' : ""}/>`;
    out += `<text x="${x}" y="${H - pad.bottom + 18}" text-anchor="middle" font-size="11" fill="${is100 ? "#c43227" : "#5a554c"}" font-family="ui-monospace,monospace" font-weight="${is100 ? 700 : 400}">${xv}%</text>`;
  }
  const yTicks = state.fullY ? [0, 25, 50, 75, 100, 125] : [0, 15, 30, 45, 60];
  for (const yv of yTicks) {
    const y = sy(yv);
    out += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#ded7c8" stroke-width="1"/>`;
    out += `<text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" font-size="11" fill="#5a554c" font-family="ui-monospace,monospace">${yv}%</text>`;
  }

  // Zone banners positioned cleanly in the top margin strip (zero overlap with data points like SNOW)
  out += `<text x="${pad.left + 4}" y="20" font-size="10.5" font-weight="700" fill="#b46d00" font-family="system-ui,sans-serif">▲ HIGH SBC ZONE (SBC &gt; 25% OF OCF)</text>`;
  out += `<text x="${x100 + 6}" y="20" font-size="10.5" font-weight="700" fill="#c43227" font-family="system-ui,sans-serif">▶ CAPEX &gt; 100% OF OCF (NEGATIVE FREE CASH FLOW)</text>`;

  // Axis titles
  out += `<text x="${pad.left + plotW / 2}" y="${H - 12}" text-anchor="middle" font-size="12" font-weight="700" fill="#161513">Capex as % of Operating Cash Flow →</text>`;
  out += `<text transform="translate(18, ${pad.top + plotH / 2}) rotate(-90)" text-anchor="middle" font-size="12" font-weight="700" fill="#161513">Stock-Based Comp as % of OCF →</text>`;

  // Draw motion trails for the 5 hyperscalers from 2021 up to current selected year
  if (state.showTrails && state.year >= 2022 && (state.sector === "ALL" || state.sector === "Hyperscalers & AI")) {
    for (const ticker of HYPERSCALERS) {
      const co = LEDGER.companies.find(c => c.ticker === ticker);
      if (!co) continue;
      const pts = [];
      for (let yr = 2021; yr <= state.year; yr++) {
        const m = getMetricsForYear(co, yr);
        if (m && m.capexToOcfPct != null) {
          pts.push([sx(m.capexToOcfPct), sy(m.sbcToOcfPct ?? 0)]);
        }
      }
      if (pts.length >= 2) {
        const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
        out += `<path d="${d}" fill="none" stroke="#c43227" stroke-width="1.5" stroke-dasharray="3,3" opacity="0.5"/>`;
      }
    }
  }

  // Plot companies
  const points = [];
  for (const co of LEDGER.companies) {
    if (state.hyperOnly && !HYPERSCALERS.has(co.ticker)) continue;
    if (!state.hyperOnly && state.sector !== "ALL" && co.sector !== state.sector) continue;
    const m = getMetricsForYear(co, state.year);
    if (!m || m.capexToOcfPct == null || m.ocf <= 0) continue;
    const ocfBillions = co.currency === "DKK" ? m.ocf / 7e9 : m.ocf / 1e9; // rough visual radius normalization for DKK only
    const r = Math.max(5.5, Math.min(24, 4.5 + Math.sqrt(Math.max(1, ocfBillions)) * 1.35));
    points.push({
      co, m,
      cx: sx(m.capexToOcfPct),
      cy: (m.sbcToOcfPct ?? 0) > yMax ? pad.top + 10 : sy(m.sbcToOcfPct ?? 0),
      yPinned: (m.sbcToOcfPct ?? 0) > yMax,
      r,
      color: SECTOR_COLOR[co.sector] || "#161513",
    });
  }

  // Sort larger bubbles first so smaller bubbles remain clickable on top
  points.sort((a, b) => b.r - a.r);

  // Render bubbles first, then place non-overlapping ticker labels with 2D collision avoidance
  const priorityTickers = ["ORCL", "AMZN", "GOOGL", "META", "MSFT", "SNOW", "NVDA", "AAPL", "MU", "TSLA", "CRWD", "NOW", "PANW", "PLTR", "INTC", "WMT", "XOM", "TSM", "SAP", "NVO", "AVGO", "NFLX"];
  for (const p of points) {
    const isHighlight = HYPERSCALERS.has(p.co.ticker) || p.m.capexToOcfPct >= 80 || (p.m.sbcToOcfPct ?? 0) >= 35;
    out += `<g class="atlas-node" data-ticker="${p.co.ticker}" style="cursor:pointer">`;
    out += `<circle cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="${p.r.toFixed(1)}" fill="${p.color}" fill-opacity="${isHighlight ? 0.85 : 0.62}" stroke="#fbf9f4" stroke-width="1.5"/>`;
    out += `</g>`;
  }

  // 2D bounding-box label placement
  const placedBoxes = [];
  const overlaps = (b) => placedBoxes.some(o => !(b.x2 < o.x1 || b.x1 > o.x2 || b.y2 < o.y1 || b.y1 > o.y2));
  const labelCandidates = points
    .filter(p => priorityTickers.includes(p.co.ticker) || points.length <= 16)
    .sort((a, b) => {
      const ia = priorityTickers.indexOf(a.co.ticker);
      const ib = priorityTickers.indexOf(b.co.ticker);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  for (const p of labelCandidates) {
    const lblText = p.yPinned ? `${p.co.ticker} ↑${Math.round(p.m.sbcToOcfPct)}%` : p.co.ticker;
    const w = lblText.length * 6.8 + 6;
    const h = 13;
    const offsets = [
      { dx: 0, dy: -(p.r + 5), anchor: "middle" },
      { dx: 0, dy: p.r + 12, anchor: "middle" },
      { dx: p.r + 5, dy: 4, anchor: "start" },
      { dx: -(p.r + 5), dy: 4, anchor: "end" },
    ];
    for (const off of offsets) {
      const tx = p.cx + off.dx;
      const ty = p.cy + off.dy;
      const x1 = off.anchor === "middle" ? tx - w / 2 : off.anchor === "start" ? tx : tx - w;
      const box = { x1, y1: ty - h + 2, x2: x1 + w, y2: ty + 2 };
      if (box.x1 < pad.left || box.x2 > W - pad.right || box.y1 < pad.top + 2 || box.y2 > H - pad.bottom - 2) continue;
      if (!overlaps(box)) {
        placedBoxes.push(box);
        const lbl = p.yPinned ? `${p.co.ticker} ↑${Math.round(p.m.sbcToOcfPct)}%` : p.co.ticker;
        out += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${off.anchor}" font-size="10.5" font-weight="700" fill="#161513" font-family="ui-monospace,monospace" pointer-events="none">${lbl}</text>`;
        break;
      }
    }
  }

  // Watermark year in corner
  out += `<text x="${W - pad.right - 6}" y="${H - pad.bottom - 12}" text-anchor="end" font-size="38" font-weight="700" fill="#161513" opacity="0.09" font-family="Georgia,serif">${state.year === 2026 ? "TTM 2026" : state.year}</text>`;

  svg.innerHTML = out;

  // Bind hover & click
  const tip = document.getElementById("atlasTooltip");
  const stage = svg.parentElement;
  svg.querySelectorAll(".atlas-node").forEach(node => {
    const co = LEDGER.companies.find(c => c.ticker === node.dataset.ticker);
    const m = getMetricsForYear(co, state.year);
    node.addEventListener("mouseenter", (e) => {
      tip.innerHTML = `
        <strong>${co.ticker} — ${esc(co.name)}</strong> (${co.currency})<br/>
        <span style="opacity:0.75">${esc(co.sector)} · ${state.year === 2026 ? `TTM as of ${m.asOf}` : `FY ${state.year}`}</span>
        <div style="margin-top:6px">
          <div class="t-row"><span>Operating Cash Flow</span><span>${fmtMoney(m.ocf, co.currency)}</span></div>
          <div class="t-row"><span>Capex</span><span>${fmtMoney(m.capex, co.currency)} (${fmtPct(m.capexToOcfPct)})</span></div>
          <div class="t-row"><span>Traditional FCF</span><span>${fmtMoney(m.fcf, co.currency)}</span></div>
          <div class="t-row"><span>Stock-Based Comp</span><span>${fmtMoney(m.sbc, co.currency)} (${fmtPct(m.sbcToOcfPct)})</span></div>
          <div class="t-row"><span>FCF ex-SBC</span><span>${fmtMoney(m.fcfExSbc, co.currency)}</span></div>
        </div>
        <div style="margin-top:5px;font-size:11px;opacity:0.7">Click for full SEC filing dossier →</div>
      `;
      tip.hidden = false;
      positionTooltip(e, stage, tip);
    });
    node.addEventListener("mousemove", (e) => positionTooltip(e, stage, tip));
    node.addEventListener("mouseleave", () => { tip.hidden = true; });
    node.addEventListener("click", () => openCompany(co.ticker));
  });
}

function positionTooltip(e, container, tip) {
  const rect = container.getBoundingClientRect();
  let x = e.clientX - rect.left + 14;
  let y = e.clientY - rect.top - 10;
  if (x + 280 > rect.width) x = Math.max(8, x - 300);
  if (y + 180 > rect.height) y = Math.max(8, rect.height - 190);
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}

/* ==================== VIEW 2: LEDGER TABLE ==================== */
function renderLedgerTable() {
  let rows = LEDGER.companies.filter(c => c.ttm);
  if (state.tableFilter === "capex75") rows = rows.filter(c => (c.ttm.capexToOcfPct ?? 0) >= 75);
  else if (state.tableFilter === "flipNeg") rows = rows.filter(c => c.ttm.fcf > 0 && c.ttm.fcfExSbc != null && c.ttm.fcfExSbc < 0);
  else if (state.tableFilter === "sbc25") rows = rows.filter(c => (c.ttm.sbcToOcfPct ?? 0) >= 25);
  else if (state.tableFilter === "foreign") rows = rows.filter(c => c.isForeign);

  const getVal = (c, k) => {
    if (k === "ticker") return c.ticker;
    if (k === "asOf") return c.ttm.asOf;
    return c.ttm[k] ?? -Infinity;
  };
  rows.sort((a, b) => {
    const va = getVal(a, state.sortKey);
    const vb = getVal(b, state.sortKey);
    const cmp = typeof va === "string" ? va.localeCompare(vb) : va - vb;
    return state.sortDir === "asc" ? cmp : -cmp;
  });

  const tbody = document.getElementById("ledgerTbody");
  tbody.innerHTML = rows.map(c => {
    const t = c.ttm;
    const flipped = t.fcf > 0 && t.fcfExSbc != null && t.fcfExSbc < 0;
    const capexCls = (t.capexToOcfPct ?? 0) >= 100 ? "val-neg" : (t.capexToOcfPct ?? 0) >= 70 ? "val-warn" : "";
    const fcfCls = t.fcf < 0 ? "val-neg" : t.fcf > 0 ? "val-pos" : "";
    const fcfSbcCls = t.fcfExSbc < 0 ? "val-neg" : t.fcfExSbc > 0 ? "val-pos" : "";
    return `
      <tr data-open="${c.ticker}">
        <td>
          <div class="ticker-cell">
            <span class="ticker-code">${c.ticker}</span>
            <span class="co-name">${esc(c.name)}</span>
            ${c.isForeign ? `<span class="cur-tag">${c.currency} · 20-F</span>` : ""}
            ${flipped ? `<span class="pill-flip">FLIPS NEG</span>` : ""}
          </div>
        </td>
        <td class="mono">${t.asOf}</td>
        <td class="num">${fmtMoney(t.ocf, c.currency)}</td>
        <td class="num">${fmtMoney(t.capex, c.currency)}</td>
        <td class="num ${capexCls}">${fmtPct(t.capexToOcfPct)}</td>
        <td class="num ${fcfCls}">${fmtMoney(t.fcf, c.currency)}</td>
        <td class="num">${fmtMoney(t.sbc, c.currency)}</td>
        <td class="num ${fcfSbcCls}">${fmtMoney(t.fcfExSbc, c.currency)}</td>
        <td class="num">${t.capexToDaRatio != null ? t.capexToDaRatio.toFixed(2) + "×" : "—"}</td>
        <td><a href="${esc(t.latestUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(t.latestForm)} ↗</a></td>
      </tr>
    `;
  }).join("");

  tbody.onclick = (e) => {
    const tr = e.target.closest("tr[data-open]");
    if (tr && !e.target.closest("a")) openCompany(tr.dataset.open);
  };
}

/* ==================== VIEW 3: BUYBACK MIRAGE ==================== */
function renderMirage() {
  const items = LEDGER.companies
    .filter(c => c.currency === "USD" && c.buybackSummary && c.buybackSummary.shareChangePct != null && (c.buybackSummary.cumBuybacks > 2e9 || c.buybackSummary.cumSbc > 2e9))
    .sort((a, b) => b.buybackSummary.shareChangePct - a.buybackSummary.shareChangePct);

  const container = document.getElementById("mirageContainer");
  container.innerHTML = items.map(c => {
    const b = c.buybackSummary;
    const pct = b.shareChangePct;
    const capped = Math.max(-35, Math.min(35, pct));
    const widthPct = (Math.abs(capped) / 35) * 50;
    const leftPct = capped >= 0 ? 50 : 50 - widthPct;
    const color = pct > 0 ? "var(--red)" : "var(--green)";
    const splitNote = c.splits.length ? ` · Splits: ${c.splits.map(s => s.label).join(", ")}` : "";
    return `
      <article class="mirage-card" data-open="${c.ticker}">
        <div class="mirage-head">
          <h3><span class="mono">${c.ticker}</span> · ${esc(c.name)}</h3>
          <span class="mirage-pct" style="color:${color}">${pct > 0 ? "+" : ""}${pct.toFixed(1)}%</span>
        </div>
        <div style="font-size:11.5px;color:var(--ink-muted)">Diluted shares ${b.fromYear} → latest${esc(splitNote)}</div>
        <div class="mirage-bar-wrap">
          <div class="mirage-zero"></div>
          <div class="mirage-bar" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;background:${color}"></div>
        </div>
        <div class="mirage-stats">
          <div>Buybacks<strong>${fmtMoney(b.cumBuybacks)}</strong></div>
          <div>SBC Grants<strong>${fmtMoney(b.cumSbc)}</strong></div>
          <div>Shares Now<strong>${fmtShares(b.endShares)}</strong></div>
        </div>
      </article>
    `;
  }).join("");

  container.onclick = (e) => {
    const card = e.target.closest("[data-open]");
    if (card) openCompany(card.dataset.open);
  };
}

/* ==================== VIEW 4: REVISIONS ==================== */
function renderRevisions() {
  const all = [];
  for (const c of LEDGER.companies) {
    for (const r of (c.revisions || [])) {
      all.push({ ticker: c.ticker, name: c.name, currency: c.currency, ...r });
    }
  }
  // Prefer USD/EUR & sort by abs diff, limit 40
  all.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const top = all.slice(0, 40);

  const tbody = document.getElementById("revisionsTbody");
  tbody.innerHTML = top.map(r => `
    <tr data-open="${r.ticker}">
      <td><span class="ticker-code">${r.ticker}</span> <span class="co-name">${esc(r.name)}</span></td>
      <td class="mono">${esc(r.metric)}</td>
      <td class="mono">${r.start} → ${r.end}</td>
      <td class="num">${fmtMoney(r.oldVal, r.currency)}</td>
      <td class="num">${fmtMoney(r.newVal, r.currency)}</td>
      <td class="num ${r.diff < 0 ? "val-neg" : "val-pos"}">${r.diff > 0 ? "+" : ""}${fmtMoney(r.diff, r.currency)} (${r.pctDiff}%)</td>
      <td>
        <a href="${esc(r.oldUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(r.oldForm)} (${r.oldFiled})</a>
        →
        <a href="${esc(r.newUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(r.newForm)} (${r.newFiled})</a>
      </td>
    </tr>
  `).join("");

  tbody.onclick = (e) => {
    const tr = e.target.closest("tr[data-open]");
    if (tr && !e.target.closest("a")) openCompany(tr.dataset.open);
  };
}

/* ==================== COMPANY DOSSIER ==================== */
function renderCompanyDossier(co) {
  const t = co.ttm;
  const latestLink = document.getElementById("dossierLatestSec");
  latestLink.href = t.latestUrl;
  latestLink.textContent = `Open ${t.latestForm} (${t.latestFiled}) ↗`;

  const flipped = t.fcf > 0 && t.fcfExSbc != null && t.fcfExSbc < 0;
  const el = document.getElementById("dossierContent");

  el.innerHTML = `
    <div class="dossier-hero">
      <div class="dossier-title-row">
        <h2><span class="mono">${co.ticker}</span> · ${esc(co.name)} ${co.isForeign ? `<span class="cur-tag">20-F · ${co.currency}</span>` : ""}</h2>
        <span class="mono" style="font-size:12.5px;color:var(--ink-muted)">CIK ${co.cik} · ${esc(co.sector)}</span>
      </div>
      <div class="dossier-meta">
        SEC Entity: <strong>${esc(co.entityName)}</strong> · TTM period ending <strong>${t.asOf}</strong> (filed ${t.latestFiled} on Form ${esc(t.latestForm)})
        ${flipped ? ` · <span class="pill-flip">POSITIVE FCF FLIPS NEGATIVE AFTER SBC</span>` : ""}
      </div>
      <div class="dossier-kpis">
        <div class="dkpi">
          <div class="lbl">TTM Operating Cash Flow</div>
          <div class="val" style="color:var(--green)">${fmtMoney(t.ocf, co.currency)}</div>
          <div class="sub">Method: ${esc(t.provenance.ocf?.method || "FY")}</div>
        </div>
        <div class="dkpi">
          <div class="lbl">TTM Capex</div>
          <div class="val" style="color:var(--red)">${fmtMoney(t.capex, co.currency)}</div>
          <div class="sub">${fmtPct(t.capexToOcfPct)} of OCF · ${t.capexToDaRatio != null ? t.capexToDaRatio + "× D&amp;A" : "D&amp;A n/a"}</div>
        </div>
        <div class="dkpi">
          <div class="lbl">Traditional FCF</div>
          <div class="val ${t.fcf < 0 ? "val-neg" : "val-pos"}">${fmtMoney(t.fcf, co.currency)}</div>
          <div class="sub">OCF minus Capex</div>
        </div>
        <div class="dkpi">
          <div class="lbl">Stock-Based Comp (SBC)</div>
          <div class="val" style="color:var(--amber)">${fmtMoney(t.sbc, co.currency)}</div>
          <div class="sub">${fmtPct(t.sbcToOcfPct)} of OCF${t.sbcTax ? ` · Tax withheld: ${fmtMoney(t.sbcTax, co.currency)}` : ""}</div>
        </div>
        <div class="dkpi">
          <div class="lbl">FCF ex-SBC</div>
          <div class="val ${t.fcfExSbc < 0 ? "val-neg" : "val-pos"}">${fmtMoney(t.fcfExSbc, co.currency)}</div>
          <div class="sub">Traditional FCF minus SBC</div>
        </div>
        <div class="dkpi">
          <div class="lbl">Cash vs Long-Term Debt</div>
          <div class="val">${fmtMoney(t.cash, co.currency)}</div>
          <div class="sub">LT Debt: ${fmtMoney(t.longTermDebt, co.currency)}</div>
        </div>
      </div>
      ${co.splits.length ? `
        <div class="split-badges">
          <span style="font-size:12px;color:var(--ink-muted);align-self:center">SEC-detected stock splits:</span>
          ${co.splits.map(s => `<span class="split-badge">${s.label} (between ${s.oldFiled} &amp; ${s.newFiled})</span>`).join("")}
        </div>
      ` : ""}
    </div>

    <div class="dossier-grid">
      <article class="dossier-card">
        <div class="dossier-card-head">
          <h3>TTM Cash-Flow Bridge</h3>
          <span class="mono" style="font-size:11.5px;color:var(--ink-muted)">${co.currency} · Trailing 12M</span>
        </div>
        <svg id="waterfallSvg" class="dossier-svg" viewBox="0 0 540 270"></svg>
      </article>

      <article class="dossier-card">
        <div class="dossier-card-head">
          <h3>OCF vs. Capex &amp; Depreciation</h3>
          <div class="quick-toggles" style="margin:0">
            <button class="chip ${state.chartMode === "annual" ? "active" : ""}" data-cmode="annual" type="button">Annual</button>
            <button class="chip ${state.chartMode === "quarterly" ? "active" : ""}" data-cmode="quarterly" type="button">Quarterly</button>
          </div>
        </div>
        <svg id="historySvg" class="dossier-svg" viewBox="0 0 540 270"></svg>
      </article>
    </div>

    <article class="dossier-card" style="margin-bottom:16px">
      <div class="dossier-card-head">
        <h3>SEC Filing Provenance &amp; Exact XBRL Receipts (TTM)</h3>
        <span style="font-size:12px;color:var(--ink-muted)">Every link opens the official filing on sec.gov</span>
      </div>
      <div class="table-scroll">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>Line Item</th>
              <th class="num">TTM Value</th>
              <th>Calculation</th>
              <th>XBRL Tag</th>
              <th>Source SEC Filings</th>
            </tr>
          </thead>
          <tbody>
            ${renderProvenanceRows(co)}
          </tbody>
        </table>
      </div>
    </article>

    ${co.revisions.length ? `
      <article class="dossier-card">
        <div class="dossier-card-head">
          <h3>Detected Same-Tag Filing Revisions (${co.revisionCount})</h3>
          <span style="font-size:12px;color:var(--ink-muted)">Prior periods revised in later SEC filings</span>
        </div>
        <div class="table-scroll">
          <table class="ledger-table">
            <thead>
              <tr><th>Metric</th><th>Period</th><th class="num">Original</th><th class="num">Revised</th><th class="num">Diff</th><th>Filings</th></tr>
            </thead>
            <tbody>
              ${co.revisions.slice(0, 8).map(r => `
                <tr>
                  <td class="mono">${esc(r.metric)}</td>
                  <td class="mono">${r.start} → ${r.end}</td>
                  <td class="num">${fmtMoney(r.oldVal, co.currency)}</td>
                  <td class="num">${fmtMoney(r.newVal, co.currency)}</td>
                  <td class="num ${r.diff < 0 ? "val-neg" : "val-pos"}">${r.diff > 0 ? "+" : ""}${fmtMoney(r.diff, co.currency)} (${r.pctDiff}%)</td>
                  <td>
                    <a href="${esc(r.oldUrl)}" target="_blank" rel="noopener">${esc(r.oldForm)} (${r.oldFiled})</a> →
                    <a href="${esc(r.newUrl)}" target="_blank" rel="noopener">${esc(r.newForm)} (${r.newFiled})</a>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </article>
    ` : ""}
  `;

  renderWaterfallSvg(co);
  renderHistorySvg(co);

  el.querySelectorAll("[data-cmode]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.chartMode = btn.dataset.cmode;
      el.querySelectorAll("[data-cmode]").forEach(b => b.classList.toggle("active", b === btn));
      renderHistorySvg(co);
    });
  });
}

function renderProvenanceRows(co) {
  const t = co.ttm;
  const rows = [
    ["Operating Cash Flow", t.ocf, t.provenance.ocf],
    ["Capital Expenditures", t.capex, t.provenance.capex],
    ["Stock-Based Comp", t.sbc, t.provenance.sbc],
    ["SBC Tax Withholding", t.sbcTax, t.provenance.sbcTax],
    ["Depreciation & Amort.", t.da, t.provenance.da],
    ["Share Buybacks", t.buybacks, t.provenance.buybacks],
    ["Dividends Paid", t.dividends, t.provenance.dividends],
    ["Revenue", t.revenue, t.provenance.revenue],
    ["Net Income", t.netIncome, t.provenance.netIncome],
    ["Cash &amp; Equivalents", t.cash, t.provenance.cash],
    ["Long-Term Debt", t.longTermDebt, t.provenance.longTermDebt],
  ];
  return rows.map(([label, val, prov]) => {
    if (!prov) {
      return `<tr><td>${label}</td><td class="num">—</td><td style="color:var(--ink-muted)">Not separately filed</td><td>—</td><td>—</td></tr>`;
    }
    const tags = [...new Set(prov.sources.map(s => s.tag))].join(", ");
    const links = prov.sources.map(s =>
      `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.form)} (${s.end})</a>`
    ).join(" · ");
    return `
      <tr>
        <td><strong>${label}</strong></td>
        <td class="num">${fmtMoney(val, co.currency)}</td>
        <td class="mono" style="font-size:11.5px">${esc(prov.method)}</td>
        <td class="mono" style="font-size:11px;color:var(--ink-muted)">${esc(tags)}</td>
        <td>${links}</td>
      </tr>
    `;
  }).join("");
}

function renderWaterfallSvg(co) {
  const svg = document.getElementById("waterfallSvg");
  const t = co.ttm;
  const bars = [
    { label: "OCF", val: t.ocf ?? 0, color: "#186646" },
    { label: "−Capex", val: -(t.capex ?? 0), color: "#c43227" },
    { label: "FCF", val: t.fcf ?? 0, color: (t.fcf ?? 0) >= 0 ? "#186646" : "#c43227" },
    { label: "−SBC", val: -(t.sbc ?? 0), color: "#b46d00" },
    { label: "FCF ex-SBC", val: t.fcfExSbc ?? (t.fcf ?? 0), color: (t.fcfExSbc ?? 0) >= 0 ? "#1e5282" : "#c43227" },
    ...(t.buybacks != null && t.buybacks > 0
      ? [{ label: "Buybacks", val: -t.buybacks, color: "#1e5282" }]
      : t.dividends != null && t.dividends > 0
        ? [{ label: "Dividends", val: -t.dividends, color: "#1e5282" }]
        : []),
  ];

  const W = 540, H = 270;
  const pad = { top: 28, right: 16, bottom: 40, left: 64 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const vals = bars.map(b => b.val);
  const maxV = Math.max(1, ...vals, 0) * 1.15;
  const minV = Math.min(0, ...vals) * 1.15;
  const span = maxV - minV || 1;
  const sy = (v) => pad.top + ((maxV - v) / span) * plotH;
  const y0 = sy(0);

  let out = `<line x1="${pad.left}" y1="${y0}" x2="${W - pad.right}" y2="${y0}" stroke="#161513" stroke-width="1.2"/>`;
  const step = plotW / bars.length;
  const bw = step * 0.58;

  bars.forEach((b, i) => {
    const x = pad.left + i * step + (step - bw) / 2;
    const y = b.val >= 0 ? sy(b.val) : y0;
    const h = Math.max(2, Math.abs(sy(b.val) - y0));
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${b.color}" rx="2" opacity="0.88"/>`;
    const ly = b.val >= 0 ? y - 5 : y + h + 13;
    out += `<text x="${(x + bw / 2).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#161513" font-family="ui-monospace,monospace">${fmtMoney(b.val, co.currency)}</text>`;
    out += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="11" fill="#5a554c" font-weight="600">${b.label}</text>`;
  });

  svg.innerHTML = out;
}

function renderHistorySvg(co) {
  const svg = document.getElementById("historySvg");
  const W = 540, H = 270;
  const pad = { top: 24, right: 18, bottom: 40, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const series = state.chartMode === "quarterly" && co.quarters.length >= 4
    ? co.quarters.slice(-12).map(q => ({ label: q.end.slice(2, 7), ocf: q.ocf, capex: q.capex ?? 0, da: null }))
    : co.annual.slice(-10).map(a => ({ label: String(a.year), ocf: a.ocf, capex: a.capex ?? 0, da: a.da ?? null }));

  if (!series.length) {
    svg.innerHTML = `<text x="270" y="135" text-anchor="middle" fill="#5a554c">No historical series available</text>`;
    return;
  }

  const allV = series.flatMap(s => [s.ocf ?? 0, s.capex ?? 0, s.da ?? 0]);
  const maxV = Math.max(1, ...allV) * 1.12;
  const minV = Math.min(0, ...allV) * 1.12;
  const span = maxV - minV || 1;
  const sy = (v) => pad.top + ((maxV - v) / span) * plotH;
  const y0 = sy(0);

  let out = `<line x1="${pad.left}" y1="${y0}" x2="${W - pad.right}" y2="${y0}" stroke="#161513" stroke-width="1"/>`;
  for (const frac of [0.25, 0.5, 0.75, 1]) {
    const v = minV + span * frac;
    const y = sy(v);
    out += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#e4ddd0" stroke-width="1"/>`;
    out += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="#5a554c" font-family="ui-monospace,monospace">${fmtMoney(v, co.currency)}</text>`;
  }

  const step = plotW / series.length;
  const bw = Math.min(26, step * 0.55);
  const capexPts = [];
  const daPts = [];

  series.forEach((s, i) => {
    const cx = pad.left + i * step + step / 2;
    const y = s.ocf >= 0 ? sy(s.ocf) : y0;
    const h = Math.max(1, Math.abs(sy(s.ocf) - y0));
    out += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="#186646" opacity="0.32" rx="1"/>`;
    capexPts.push([cx, sy(s.capex)]);
    if (s.da != null) daPts.push([cx, sy(s.da)]);
    if (series.length <= 10 || i % 2 === 0) {
      out += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="#5a554c" font-family="ui-monospace,monospace">${s.label}</text>`;
    }
  });

  if (capexPts.length >= 2) {
    out += `<path d="${capexPts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")}" fill="none" stroke="#c43227" stroke-width="2.4"/>`;
    for (const p of capexPts) out += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.2" fill="#c43227"/>`;
  }
  if (daPts.length >= 2) {
    out += `<path d="${daPts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")}" fill="none" stroke="#b46d00" stroke-width="2" stroke-dasharray="4,3"/>`;
  }

  // Mini legend
  out += `<text x="${pad.left}" y="14" font-size="10.5" fill="#186646" font-weight="700">■ OCF</text>`;
  out += `<text x="${pad.left + 48}" y="14" font-size="10.5" fill="#c43227" font-weight="700">● Capex</text>`;
  if (daPts.length >= 2) {
    out += `<text x="${pad.left + 108}" y="14" font-size="10.5" fill="#b46d00" font-weight="700">-- D&amp;A</text>`;
  }

  svg.innerHTML = out;
}

init().catch(err => {
  console.error(err);
  document.getElementById("asOfDate").textContent = "Error loading ledger data";
});
