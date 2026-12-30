import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "data", "index.json"), "utf8"));
const co = t => JSON.parse(fs.readFileSync(path.join(ROOT, "web", "data", "companies", t + ".json"), "utf8"));
const annual = (t, y) => co(t).annual.find(a => a.year === y)?.capex ?? null;
const M = 1e6;

test("REITs use one definition that includes property acquisitions, in every year", () => {
  const reits = idx.companies.filter(c => c.isReit).map(c => c.ticker).sort();
  assert.deepEqual(reits, ["AMT", "EQIX", "O", "PLD", "SPG"]);
  for (const t of reits) {
    const d = idx.companies.find(c => c.ticker === t).capitalSpendingDefinition;
    assert.ok(d && d.reit && d.includesAcquisitions, t + " must carry the REIT definition");
    const rec = co(t);
    for (const a of rec.annual.filter(a => a.year >= 2016 && a.year <= 2025)) {
      assert.ok(a.capex != null, t + " " + a.year + " capex missing");
      assert.equal(a.provenance?.capex?.tag, "MappedCapitalSpending", t + " " + a.year + " must use the mapped REIT definition");
    }
  }
  // Realty Income: the old value was only 'Improvements to real estate'.
  assert.equal(annual("O", 2025), 4779673000);
  assert.equal(annual("PLD", 2025), 5471339000);
});

test("Headline capital spending leaves REITs out and both aggregates are stored", () => {
  const s = idx.summary.reitCapitalSpendingCurrent;
  assert.equal(s.headline, "excludingReits");
  assert.equal(s.excludingReits.companyCount, 267);
  assert.equal(s.includingReits.companyCount, 272);
  assert.equal(s.excludingReits.capex + s.reitsOnly.capex, s.includingReits.capex);
  const cur = idx.companies.filter(c => !c.isFinancial && c.ttm.isCurrent && c.currency === "USD" && !c.isReit);
  assert.equal(cur.reduce((a, c) => a + c.ttm.capex, 0), s.excludingReits.capex);
});

test("Valero capital spending includes turnaround and catalyst costs and consolidated ventures, all years", () => {
  const expect = { 2016: 1996, 2017: 1902, 2018: 2667, 2019: 2774, 2020: 2436, 2021: 2458, 2022: 2737, 2023: 1916, 2024: 2057, 2025: 1885 };
  for (const [y, v] of Object.entries(expect)) assert.equal(annual("VLO", Number(y)), v * M, "VLO " + y);
  const review = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "filing-supplements.json"), "utf8")).capitalSpendingReview.VLO;
  for (const f of review.filter(f => f.end >= "2017-12-31" && f.start.endsWith("-01-01"))) {
    assert.equal(f.components.length, 5, "VLO " + f.end + " must sum the five consolidated lines");
    assert.ok(f.components.some(c => /turnaround/i.test(c.line)));
    assert.ok(f.components.some(c => /DGD/.test(c.line)));
    assert.equal(f.components.reduce((a, c) => a + c.val, 0), f.val);
  }
});

test("Previously missing capital spending is recovered for the nine companies", () => {
  for (const t of ["VLO", "NEE", "FCX", "ABNB", "APP", "CNH", "JLL", "PPC", "ABG"]) {
    const c = idx.companies.find(x => x.ticker === t);
    assert.ok(c.ttm.capex > 0, t + " latest 12M capex");
  }
  const fdx = idx.companies.find(x => x.ticker === "FDX");
  assert.equal(fdx.ttm.asOf, "2026-09-30");
  assert.equal(fdx.ttm.ocf, 8933000000);
  assert.equal(fdx.ttm.isCurrent, true);
});

test("Big Five 2017 ratio is 31.5%, matching the README", () => {
  let cap = 0, ocf = 0;
  for (const t of ["MSFT", "GOOGL", "AMZN", "META", "ORCL"]) {
    const a = idx.companies.find(c => c.ticker === t).annual.find(a => a.y === 2017);
    cap += a.cap; ocf += a.ocf;
  }
  const pct = (100 * cap / ocf).toFixed(1);
  assert.equal(pct, "31.5");
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.ok(readme.includes("**" + pct + "%** of operating cash"));
  assert.ok(!readme.includes("31.6%"));
  assert.ok(readme.includes("127.0.0.1:4189"));
  assert.ok(!readme.includes("4173"));
  assert.ok(fs.existsSync(path.join(ROOT, "docs", "screenshot-hero.png")));
});
