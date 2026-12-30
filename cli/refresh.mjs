#!/usr/bin/env node
// Single documented refresh command: downloads SEC EDGAR bulk files to CASH_LEDGER_BULK
// (default /tmp/cash-ledger-bulk), rebuilds web/data/, and runs offline tests.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BULK_DIR = process.env.CASH_LEDGER_BULK || "/tmp/cash-ledger-bulk";
const UA = process.env.SEC_CONTACT_HEADER || "CashLedger/3.0 (beautyofhelin@gmail.com)";
fs.mkdirSync(BULK_DIR, { recursive: true });

const FILES = [
  ["company_tickers_exchange.json", "https://www.sec.gov/files/company_tickers_exchange.json"],
  ["companyfacts.zip", "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip"],
  ["submissions.zip", "https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip"],
];

for (const [name, url] of FILES) {
  const dest = path.join(BULK_DIR, name);
  console.log(`Downloading ${name} from SEC EDGAR...`);
  execFileSync("curl", ["-fsSL", "-H", `User-Agent: ${UA}`, "-o", dest, url], { stdio: "inherit" });
}

console.log("Rebuilding dataset...");
execFileSync("node", ["cli/build-data.mjs"], { stdio: "inherit" });
console.log("Running offline test suite...");
execFileSync("npm", ["test"], { stdio: "inherit" });
