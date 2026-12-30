
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = p => fs.readFileSync(path.join(ROOT, p), "utf8");
const idx = JSON.parse(read("web/data/index.json"));
const co = t => JSON.parse(read("web/data/companies/" + t + ".json"));
const byTicker = new Map(idx.companies.map(c => [c.ticker, c]));
const five = ["MSFT", "GOOGL", "AMZN", "META", "ORCL"].map(t => byTicker.get(t));
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const B = v => "$" + (v / 1e9).toFixed(1) + "B";
const B0 = v => "$" + (v / 1e9).toFixed(0) + "B";
const T = v => "$" + (v / 1e12).toFixed(2) + "T";
const P = v => v.toFixed(1) + "%";
const ann = (c, y) => c.annual.find(a => a.y === y);
const cur = idx.companies.filter(c => !c.isFinancial && c.ttm.isCurrent && c.currency === "USD");

function capStats(list) {
  const matched = list.filter(c => c.ttm.capex != null && c.ttm.ocf != null);
  const cap = sum(matched, c => c.ttm.capex), ocf = sum(matched, c => c.ttm.ocf);
  return { n: String(matched.length), cap: T(cap), pct: P(100 * cap / ocf) };
}

const numbers = text => text.match(/\d+(?:[.,:/-]\d+)*/g) || [];

test("Every number in the README is computed from web/data", () => {
  const readme = read("README.md");
  const o17 = sum(five, c => ann(c, 2017).ocf), c17 = sum(five, c => ann(c, 2017).cap);
  const o = sum(five, c => c.ttm.ocf), c = sum(five, c => c.ttm.capex);
  const amzn = byTicker.get("AMZN").ttm, orcl = byTicker.get("ORCL").ttm, aapl = byTicker.get("AAPL").ttm;
  const ex = capStats(cur.filter(x => !x.isReit)), inc = capStats(cur);
  const rest5 = cur.filter(x => !x.isReit && !five.includes(x) && x.ttm.capex != null);
  const server = read("cli/serve.mjs");
  const port = server.match(/process\.env\.PORT \|\| (\d+)/)[1];

  const sections = [
    ["The Cash Ledger digs through SEC filings for " + idx.companies.length + " large companies"],
    ["**The big five:**", "back to " + String(Math.min(...five[0].annual.map(a => a.y).filter(y => y >= 2017))) + "."],
    ["In 2017 the big five spent " + P(100 * c17 / o17) + " of operating cash on capital projects (" + B(c17) + " out of " + B(o17) + ")."],
    ["Over their latest 12 months that jumped to " + P(100 * c / o) + " (" + B(c) + " out of " + B(o) + ")."],
    ["They brought in about " + (o / o17).toFixed(1) + " times as much operating cash as in 2017, but only " + B(o - c) + " was left after capital spending. In 2017 they had " + B(o17 - c17) + " left."],
    ["Amazon spent " + P(100 * amzn.capex / amzn.ocf) + " of its operating cash, leaving it " + B(amzn.capex - amzn.ocf) + " short, and Oracle spent " + P(100 * orcl.capex / orcl.ocf) + ", leaving it " + B(orcl.capex - orcl.ocf) + " short."],
    ["Take the big five out, and the other " + rest5.length + " current non-financial companies spent " + B(sum(rest5, x => x.ttm.capex)) + " on capital projects, or " + capStats(rest5).pct + " of their operating cash. With the big five back in, it's " + ex.cap + ", or " + ex.pct + " across " + ex.n + " companies. Both leave out real estate investment trusts; with those included it's " + inc.cap + ", or " + inc.pct + " across " + inc.n + " companies."],
    ["Apple, meanwhile, put " + B(aapl.buybacks) + " into buying back its own shares and only " + B(aapl.capex) + " into capital spending."],
    ["If a company reported zero, you'll see $0."],
    ["The default view covers companies whose latest period ended on or after " + idx.maxLatestAgeCutoff + "."],
    ["taken on " + idx.dataAsOf + ","],
    ["Open [http://127.0.0.1:" + port + "](http://127.0.0.1:" + port + ")."]
  ].flat();
  for (const s of sections) assert.ok(readme.includes(s), "README should contain: " + s);

  // Remove each verified phrase. Anything numeric left over must fail unless listed here.
  let rest = readme;
  for (const s of sections) rest = rest.replace(s, "");
  rest = rest.replace("![The Cash Ledger: five tech giants, operating cash versus capital spending, 2017 to the latest 12 months]", "");
  rest = rest.replaceAll("12 months", "");
  rest = rest.replace("You need Node.js 22 or newer.", "");
  assert.deepEqual(numbers(rest), [], "README contains a numeric value that this test does not verify");
  assert.ok(!readme.includes("4173"));
  assert.ok(readme.includes("127.0.0.1:" + port));
  assert.ok(fs.existsSync(path.join(ROOT, "docs", "screenshot-hero.png")));
  assert.ok(fs.existsSync(path.join(ROOT, "docs", "method.md")));
  assert.doesNotMatch(readme, /^#+ .*\b(Honest|Strict|Everywhere)\b/mi);
});

test("Every number in the rendered hero is computed from web/data", () => {
  const app = read("web/app.js");
  const elements = new Map();
  const el = sel => {
    if (!elements.has(sel)) elements.set(sel, {
      innerHTML: "", textContent: "", dataset: {},
      getBoundingClientRect: () => ({ width: sel === "#hero-chart-phone" ? 360 : 1200 }),
      querySelectorAll: () => [], addEventListener() {}
    });
    return elements.get(sel);
  };
  const context = vm.createContext({
    document: {
      querySelector: el,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    window: { innerWidth: 1421, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout, clearTimeout, console
  });
  assert.ok(app.trimEnd().endsWith("init();"));
  vm.runInContext(app.trimEnd().slice(0, -"init();".length) + "\nglobalThis.api = { state, renderHero };", context);
  context.api.state.index = idx;

  const records = five.map(c => co(c.ticker));
  const year = (y, k) => sum(records, c => {
    const a = c.annual.find(x => x.year === y);
    return k === "ocf" ? a.ocf : a.capex;
  });
  const o = sum(records, c => c.ttm.ocf), c = sum(records, c => c.ttm.capex);
  const amzn = co("AMZN").ttm, orcl = co("ORCL").ttm;

  for (const mode of ["combined", "companies"]) {
    context.api.state.heroMode = mode;
    context.api.renderHero();
    const title = "Five tech giants grew operating cash from " + B0(year(2017, "ocf")) + " to " + B0(o) + " — and now spend " + B0(c) + " a year on capital projects.";
    assert.equal(el("#hero-title").textContent, title);
    const subtitle = "From 2017 to the latest 12 months, Microsoft, Alphabet, Amazon, Meta, and Oracle shifted from spending " + P(100 * year(2017, "cap") / year(2017, "ocf")) + " of operating cash on capital spending to " + P(100 * c / o) + ". Amazon (" + P(100 * amzn.capex / amzn.ocf)  + ") and Oracle (" + P(100 * orcl.capex / orcl.ocf)  + ") now spend more than they earn in cash, bridging the gap with debt, stock issuance, and cash balances.";
    assert.equal(el("#hero-subtitle").textContent, subtitle);

    const labels = sel => [...el(sel).innerHTML.matchAll(/<text\b[^>]*>(.*?)<\/text>/g)].map(m => m[1]);
    if (mode === "combined") {
      const d = [
        "$0B", "$200B", "$400B", "$600B", "$800B",
        "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "Latest 12M",
        "2023 inflection: " + B0(year(2023, "cap")) + " → " + B0(c),
        B0(year(2017, "ocf")) + " cash",
        B0(year(2017, "cap")) + " capex (" + (100 * year(2017, "cap") / year(2017, "ocf")).toFixed(0) + "%)",
        B0(o) + " OCF", B0(c) + " Capex", "(" + P(100 * c / o) + " of OCF)"
      ];
      assert.deepEqual(labels("#hero-chart-desktop"), d);
      assert.deepEqual(labels("#hero-chart-phone"), [
        "0B", "400B", "800B", "2017", "2023", "Latest 12M",
        "OCF " + B0(o), "Capex " + B0(c) + " (" + P(100 * c / o) + ")"
      ]);
    } else {
      const d = ["2017 → Latest Capex / OCF (select a row for filing math)"];
      const phoneText = el("#hero-chart-phone").innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const p = [];
      for (const r of records) {
        const a = r.annual.find(x => x.year === 2017);
        const ratio = (100 * a.capex / a.ocf).toFixed(0) + "% → " + String(Number((100 * r.ttm.capex / r.ttm.ocf).toFixed(1))) + "%" + " of OCF";
        d.push(r.ticker, r.ttm.asOf, B(r.ttm.ocf) + " OCF", B(r.ttm.capex) + " Capex", ratio);
        p.push(r.ticker, r.name.split(" ")[0], ratio, "Cash", B(r.ttm.ocf), "Capex", B(r.ttm.capex));
      }
      assert.deepEqual(labels("#hero-chart-desktop"), d);
      assert.equal(phoneText, p.join(" "));
    }
    assert.equal(
      el("#hero-caveats").innerHTML.replace(/<[^>]+>/g, ""),
      "How to read this: Not all capital spending is AI — Amazon includes retail warehouses and fulfillment, and all five include maintenance. Cross-company totals are also affected by finance leases (e.g., Microsoft data-center leases) and customer prepayments (e.g., Oracle cloud commitments). Click any company to inspect its exact FY + YTD − Prior YTD SEC filing arithmetic. 2017-2025 are fiscal years; the dashed last segment leads to the latest 12 months, which overlaps fiscal 2025. The five companies close their fiscal years on different dates."
    );
  }

  const html = read("web/index.html");
  const hero = html.slice(html.indexOf('<section id="story"'), html.indexOf('<section id="explore"'));
  const staticText = hero.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ");
  assert.deepEqual(numbers(staticText), ["2017", "12", "2017", String(idx.companies.length)]);
});

test("Missing values use one label and reported zeros remain zero", () => {
  const app = read("web/app.js");
  for (const [name, text] of [["app", app], ["html", read("web/index.html")], ["readme", read("README.md")], ["method", read("docs/method.md")]]) {
    assert.doesNotMatch(text, /not reported|not extracted|"N\/R"/i, name);
  }
  const ctx = vm.createContext({ document: { querySelector() {}, querySelectorAll() {}, addEventListener() {} }, window: { addEventListener() {} } });
  vm.runInContext(app.trimEnd().slice(0, -"init();".length) + "\nglobalThis.api={fmtUsdOrMissing,fmtPct};", ctx);
  assert.equal(ctx.api.fmtUsdOrMissing(0), "$0");
  assert.ok(ctx.api.fmtUsdOrMissing(null).includes("Not found in our data"));
  assert.ok(ctx.api.fmtPct(null).includes("Not found in our data"));
  assert.equal(ctx.api.fmtPct(0), "0.0%");

  // Simple CSV parser supporting quoted fields.
  const parse = text => {
    const rows = []; let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    return rows;
  };
  for (const file of ["cash-ledger-ttm.csv", "cash-ledger-annual.csv"]) {
    const [head, ...rows] = parse(read("web/data/" + file));
    assert.equal(head.at(-1), "missing_value_notes");
    for (const r of rows) {
      const expected = head.map((h, i) => /_usd$|_adj$|_pct_/.test(h) && r[i] === "" ? h + ": Not found in our data" : null).filter(Boolean).join("; ");
      assert.equal(r.at(-1), expected, file + " " + r[0]);
    }
    if (file === "cash-ledger-ttm.csv") {
      for (const [t, v] of [["AMZN", "0"], ["ORCL", "0"], ["VZ", "4000000000"]]) {
        const r = rows.find(x => x[0] === t);
        assert.equal(r[head.indexOf("buybacks_usd")], v);
        assert.ok(!r.at(-1).includes("buybacks_usd"));
      }
    }
  }
  for (const [t, v] of [["AMZN", 0], ["ORCL", 0], ["VZ", 4000000000]]) {
    const r = co(t).ttm;
    assert.equal(r.buybacks, v);
    const sources = r.provenance.buybacks.sources;
    assert.ok(sources.length > 0);
    for (const s of sources) assert.match(s.url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/.+\.htm$/);
    const calc = sources.length === 3 ? sources[0].val + sources[1].val - sources[2].val : sources[0].val;
    assert.equal(calc, v);
  }
});

test("Method table names actual filing lines and links every row to an SEC filing", () => {
  const map = idx.supplementsSummary.customCapexMapping;
  assert.equal(Object.keys(map).length, 23);
  for (const [t, info] of Object.entries(map)) {
    assert.ok(info.filingLines?.length, t);
    for (const line of info.filingLines) assert.doesNotMatch(line, /ledger:|MappedCapitalSpending|us-gaap:|ifrs-full:/, t);
    assert.match(info.url || "", /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[^/]+\.html?$/, t);
  }
  assert.ok(!read("web/app.js").includes("ledger:MappedCapitalSpending"));
});
