# Seller Central Scraper

## Capture balances into Cashflow

The scoped statement mode imports Deferred transactions, All Accounts and Funds
Available into append-only snapshots. The dashboard labels their Seller Central
origin and observation time. Captures older than 24 hours are hidden; captures
older than 30 minutes are marked stale. Standard orders and Recent payout keep
their automatic API calculations.

Set `AI_CASHFLOW_BASIC_USER` and `AI_CASHFLOW_BASIC_PASSWORD` in the process
environment, or use the existing `AI_CASHFLOW_API_KEY`. Do not put credentials
in command arguments or source files. Then run:

```powershell
node scripts/seller_central_scraper.mjs --mode=statement --app-url=https://www.aicashflow.pro --source-id=5e20f821d2704cb788cb856ab6dd678d --marketplace-id=A2EUQ1WTGCTBG2 '--seller-name=Fast Media Ships From USA' --marketplace-name=Canada --interval=300
```

This uses the existing dedicated Chromium profile. Sign in when Amazon prompts
and select Fast Media Ships From USA / Canada. The scraper checks that selection
on every capture and stops on a mismatch or changed page layout. It reads only
the payments dashboard and never requests payment. Leave it running for automatic
five-minute captures; Amazon login or verification may need user attention.

The backend requires an administrator or the existing machine API credential
for imports, validates seller/marketplace/currency and totals, and records the
creator and evidence reference. A missing capture leaves the original API view
working. The selected country must be identifiable from the source's country
code or Amazon marketplace domain.

This is a browser-assisted fallback for demos and internal operations while
official Amazon SP-API access is under review.

It does not store Seller Central passwords, bypass OTP/CAPTCHA, or create
Seller Central requests unless you pass an explicit request flag.

## Commands

```bash
npm run scrape:seller:sales
npm run scrape:seller:statement
npm run scrape:seller:payments
npm run scrape:seller:payments:sync
npm run scrape:seller
npm run scrape:seller:loop
```

The first run opens a dedicated Chromium profile at `.sellercentral-profile`.
Log in manually when Amazon asks, then return to the terminal and press Enter.

## Modes

- `--mode=sales` reads visible Sales Dashboard snapshot metrics and writes
  `data/scraped/seller-central/sales-dashboard-latest.json`.
- `--mode=statement` reads Statement View balances and writes
  `data/scraped/seller-central/statement-view-latest.json`. It captures standard
  orders balance, deferred transactions balance, funds available, all accounts
  balance, recent payout date/amount, and whether Request Payment appears
  enabled.
- `--mode=payments` reads the Payments Reports Repository, downloads the newest
  report table, and writes
  `data/scraped/seller-central/payments-repository-latest.json`. By default it
  does not download CSVs or create report requests.
- `--mode=both` does both.

## Useful Flags

```bash
node scripts/seller_central_scraper.mjs --mode=payments --all-downloads
node scripts/seller_central_scraper.mjs --mode=payments --download-ready-csv
node scripts/seller_central_scraper.mjs --mode=payments --upload=false
node scripts/seller_central_scraper.mjs --mode=payments --request-payment-report
node scripts/seller_central_scraper.mjs --mode=both --interval=300 --keepOpen
```

`--download-ready-csv` downloads the newest not-yet-downloaded `Ready` CSV and
uploads it to the Cashflow app unless `--upload=false` is also passed.

`--request-payment-report` clicks Seller Central's Request report button. It
requires typing `YES` unless `--yes` is passed. Use it only when the client has
approved creating a new report request.

Polling intervals below 300 seconds are automatically raised to 300 seconds
unless `--allow-fast-polling` is passed.

## Safety Defaults

- No Amazon password or OTP is stored.
- No CAPTCHA, OTP, or login challenge is bypassed.
- No Request Payment button is clicked.
- No report request is created unless `--request-payment-report` is explicitly
  passed and confirmed.
- No CSV is downloaded unless `--download-ready-csv` is explicitly passed.
- Normal loop polling is capped at every 5 minutes by default.

## Reality Check

This is near real-time monitoring, not true streaming. It depends on Amazon page
availability, login state, and report generation timing. For production, replace
this with SP-API Reports/Payments access after Amazon developer review is
approved.
