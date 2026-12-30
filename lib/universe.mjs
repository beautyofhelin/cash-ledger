// Curated universe of major US-listed public companies across sectors,
// including 4 foreign private issuers (20-F) to test and surface IFRS / non-USD reporting.
// Deposit-taking commercial banks are intentionally excluded because loan/deposit flows
// make standard operating cash flow non-comparable to industrial/tech cash generation.

export const UNIVERSE = [
  // Hyperscalers & AI Infrastructure
  { ticker: "MSFT",  cik: "0000789019", sector: "Hyperscalers & AI",    name: "Microsoft" },
  { ticker: "AMZN",  cik: "0001018724", sector: "Hyperscalers & AI",    name: "Amazon" },
  { ticker: "GOOGL", cik: "0001652044", sector: "Hyperscalers & AI",    name: "Alphabet" },
  { ticker: "META",  cik: "0001326801", sector: "Hyperscalers & AI",    name: "Meta Platforms" },
  { ticker: "ORCL",  cik: "0001341439", sector: "Hyperscalers & AI",    name: "Oracle" },
  { ticker: "NVDA",  cik: "0001045810", sector: "Semiconductors",       name: "Nvidia" },
  { ticker: "AVGO",  cik: "0001730168", sector: "Semiconductors",       name: "Broadcom" },
  { ticker: "AMD",   cik: "0000002488", sector: "Semiconductors",       name: "AMD" },

  // Big Tech, Software & High-SBC
  { ticker: "AAPL",  cik: "0000320193", sector: "Consumer Tech",        name: "Apple" },
  { ticker: "CRM",   cik: "0001108524", sector: "Enterprise Software",  name: "Salesforce" },
  { ticker: "PLTR",  cik: "0001321655", sector: "Enterprise Software",  name: "Palantir" },
  { ticker: "SNOW",  cik: "0001640147", sector: "Enterprise Software",  name: "Snowflake" },
  { ticker: "PANW",  cik: "0001327567", sector: "Enterprise Software",  name: "Palo Alto Networks" },
  { ticker: "CRWD",  cik: "0001535527", sector: "Enterprise Software",  name: "CrowdStrike" },
  { ticker: "ADBE",  cik: "0000796343", sector: "Enterprise Software",  name: "Adobe" },
  { ticker: "NOW",   cik: "0001373715", sector: "Enterprise Software",  name: "ServiceNow" },
  { ticker: "INTU",  cik: "0000896878", sector: "Enterprise Software",  name: "Intuit" },
  { ticker: "UBER",  cik: "0001543151", sector: "Digital Platforms",    name: "Uber" },
  { ticker: "ABNB",  cik: "0001559720", sector: "Digital Platforms",    name: "Airbnb" },
  { ticker: "COIN",  cik: "0001679788", sector: "Digital Platforms",    name: "Coinbase" },

  // Semiconductors, Hardware & Auto
  { ticker: "TSLA",  cik: "0001318605", sector: "Auto & Hardware",      name: "Tesla" },
  { ticker: "QCOM",  cik: "0000804328", sector: "Semiconductors",       name: "Qualcomm" },
  { ticker: "TXN",   cik: "0000097476", sector: "Semiconductors",       name: "Texas Instruments" },
  { ticker: "MU",    cik: "0000723125", sector: "Semiconductors",       name: "Micron Technology" },
  { ticker: "INTC",  cik: "0000050863", sector: "Semiconductors",       name: "Intel" },
  { ticker: "IBM",   cik: "0000051143", sector: "Enterprise Software",  name: "IBM" },
  { ticker: "ANET",  cik: "0001596532", sector: "Hyperscalers & AI",    name: "Arista Networks" },
  { ticker: "LRCX",  cik: "0000707549", sector: "Semiconductors",       name: "Lam Research" },

  // Energy, Industrials & Utilities
  { ticker: "XOM",   cik: "0000034088", sector: "Energy & Industrials", name: "Exxon Mobil" },
  { ticker: "CVX",   cik: "0000093410", sector: "Energy & Industrials", name: "Chevron" },
  { ticker: "CAT",   cik: "0000018230", sector: "Energy & Industrials", name: "Caterpillar" },
  { ticker: "GE",    cik: "0000040545", sector: "Energy & Industrials", name: "GE Aerospace" },
  { ticker: "HON",   cik: "0000773840", sector: "Energy & Industrials", name: "Honeywell" },
  { ticker: "UNP",   cik: "0000100885", sector: "Energy & Industrials", name: "Union Pacific" },
  { ticker: "LMT",   cik: "0000936468", sector: "Energy & Industrials", name: "Lockheed Martin" },
  { ticker: "DE",    cik: "0000315189", sector: "Energy & Industrials", name: "Deere & Co" },
  { ticker: "NEE",   cik: "0000753308", sector: "Energy & Industrials", name: "NextEra Energy" },

  // Healthcare & Pharma
  { ticker: "LLY",   cik: "0000059478", sector: "Healthcare",           name: "Eli Lilly" },
  { ticker: "UNH",   cik: "0000731766", sector: "Healthcare",           name: "UnitedHealth Group" },
  { ticker: "JNJ",   cik: "0000200406", sector: "Healthcare",           name: "Johnson & Johnson" },
  { ticker: "ABBV",  cik: "0001551152", sector: "Healthcare",           name: "AbbVie" },
  { ticker: "MRK",   cik: "0000310158", sector: "Healthcare",           name: "Merck & Co" },
  { ticker: "AMGN",  cik: "0000318154", sector: "Healthcare",           name: "Amgen" },
  { ticker: "TMO",   cik: "0000097745", sector: "Healthcare",           name: "Thermo Fisher" },
  { ticker: "ISRG",  cik: "0001035267", sector: "Healthcare",           name: "Intuitive Surgical" },

  // Consumer, Retail, Media & Payments
  { ticker: "WMT",   cik: "0000104169", sector: "Consumer & Media",     name: "Walmart" },
  { ticker: "COST",  cik: "0000909832", sector: "Consumer & Media",     name: "Costco" },
  { ticker: "HD",    cik: "0000354950", sector: "Consumer & Media",     name: "Home Depot" },
  { ticker: "PG",    cik: "0000080424", sector: "Consumer & Media",     name: "Procter & Gamble" },
  { ticker: "KO",    cik: "0000021344", sector: "Consumer & Media",     name: "Coca-Cola" },
  { ticker: "NFLX",  cik: "0001065280", sector: "Consumer & Media",     name: "Netflix" },
  { ticker: "DIS",   cik: "0001744489", sector: "Consumer & Media",     name: "Walt Disney" },
  { ticker: "V",     cik: "0001403161", sector: "Payments",             name: "Visa" },
  { ticker: "MA",    cik: "0001141391", sector: "Payments",             name: "Mastercard" },

  // Foreign Private Issuers (20-F / IFRS & non-USD)
  { ticker: "TSM",   cik: "0001046179", sector: "Foreign Filers (20-F)", name: "TSMC",          foreign: true },
  { ticker: "ASML",  cik: "0000937966", sector: "Foreign Filers (20-F)", name: "ASML Holding",  foreign: true },
  { ticker: "NVO",   cik: "0000353278", sector: "Foreign Filers (20-F)", name: "Novo Nordisk",  foreign: true },
  { ticker: "SAP",   cik: "0001000184", sector: "Foreign Filers (20-F)", name: "SAP SE",        foreign: true },
];
