# The Cash Ledger

**[Open it live](https://beautyofhelin.github.io/cash-ledger/)** · [Source code](https://github.com/beautyofhelin/cash-ledger)

![The Cash Ledger: five tech giants, operating cash versus capital spending, 2017 to the latest 12 months](docs/screenshot-hero.png)

Ever wonder where all that cash from big companies actually goes? The Cash Ledger digs through SEC filings for 366 large companies listed in the US and shows what they bring in from operations, what they spend on buildings and equipment, and how they pay for it.

*For learning, not investment advice.*

## What you can look up

- **The big five:** Microsoft, Alphabet, Amazon, Meta and Oracle, back to 2017. Switch between the combined chart and a company-by-company view.
- **Where the cash comes from and where it goes:** borrowing, selling shares, acquisitions, dividends, buybacks and changes in cash on hand.
- **Individual companies:** search the ledger, click a tile on the Cash Map, or compare buybacks with stock-based pay. Each company page links straight to the SEC filings behind its numbers.
- **The raw data:** download CSV and JSON files from the Method & Exports tab.

## A few things that stood out

**Almost all the cash is going into capital projects now.** In 2017 the big five spent 31.5% of operating cash on capital projects ($42.0B out of $133.3B). Over their latest 12 months that jumped to 97.5% ($709.8B out of $728.1B). They brought in about 5.5 times as much operating cash as in 2017, but only $18.3B was left after capital spending. In 2017 they had $91.3B left.

**Amazon and Oracle are spending more than their operations bring in.** Amazon spent 127.9% of its operating cash, leaving it $46.9B short, and Oracle spent 184.2%, leaving it $43.2B short.

**Everyone else looks pretty different.** Take the big five out, and the other 262 current non-financial companies spent $809.7B on capital projects, or 33.5% of their operating cash. With the big five back in, it's $1.52T, or 48.3% across 267 companies. Both leave out real estate investment trusts; with those included it's $1.54T, or 48.6% across 272 companies. Apple, meanwhile, put $86.4B into buying back its own shares and only $9.0B into capital spending.

## Run it

You need Node.js 22 or newer. The data is already in the repo, so there is nothing to install.

```bash
npm run serve
```

Open [http://127.0.0.1:4189](http://127.0.0.1:4189). Run `npm test` to check the data and the published numbers. To pull fresh filings from the SEC and rebuild everything, run `npm run refresh`.

## How the numbers are made

The figures come from the SEC's machine-readable filings. When that data was missing something, we went to the filing itself and kept a link. The latest 12 months is the last full fiscal year, plus this year so far, minus the same stretch of last year.

When we add companies together, each ratio only includes companies where we have both numbers. If we couldn't find a value, the site says **Not found in our data** (that doesn't mean the company hid it). If a company reported zero, you'll see $0. The default view covers companies whose latest period ended on or after 2026-06-30. Banks, insurers and older filings are in separate views. More detail is in [docs/method.md](docs/method.md).

## What it can't tell you

- It can't tell you how much went to AI. Capital spending also covers warehouses, stores and routine upkeep.
- It doesn't put every company on the same accounting footing. Leases and customer prepayments affect the numbers, so two companies may not be directly comparable.
- It can't match a specific dollar of borrowing to a specific project. Cash goes into one pot.
- It's a snapshot, taken on 2026-12-22, and it isn't a forecast. Not investment advice.

## License

[MIT](LICENSE)
