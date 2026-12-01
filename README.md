# AI Cashflow

Cashflow consolidation and reconciliation with Amazon SP-API collection, native-currency account balances, historical backfills, and verified Seller Central statement captures.

This source import includes the live application's balance, invoiced-order, pagination-recovery, FX, and loading fixes through December 1, 2026. Production credentials, account mappings, databases, browser sessions, uploads, and generated reports are deliberately excluded.

## Requirements

- Python 3.11 or newer (production uses 3.12).
- Node.js 22 or newer for Seller Central automation.
- Playwright Chromium for browser captures.
- SQLite storage with sufficient free space.
- Linux/systemd, Xvfb, and optional loopback-only noVNC for the persistent production worker.

## Python setup

```sh
python -m venv .venv
# Activate .venv using the command for your shell.
python -m pip install --require-hashes -r requirements.lock
```

Run the API locally with `PYTHONPATH=src`, `AI_CASHFLOW_ENV=development`, and `AI_CASHFLOW_DEV_AUTH_BYPASS=true` in the process environment:

```sh
python -m uvicorn ai_cashflow.api.app:app --host 127.0.0.1 --port 8000
```

PowerShell example:

```powershell
$env:PYTHONPATH = 'src'
$env:AI_CASHFLOW_ENV = 'development'
$env:AI_CASHFLOW_DEV_AUTH_BYPASS = 'true'
.\.venv\Scripts\python.exe -m uvicorn ai_cashflow.api.app:app --host 127.0.0.1 --port 8000
```

Development bypass is restricted to development. Production requires the trusted reverse proxy, administrator allowlist, machine key, encryption key, and public-origin settings described in [.env.example](.env.example) and [the runbook](docs/runbook.md). The application does not automatically load `.env` files; load configuration through the process environment or systemd `EnvironmentFile`.

Copy `config/tenant.example.json` to the ignored `config/tenant.local.json` and configure your organization, data paths, and approved current FX rates. No live financial data is bundled.

## Seller Central worker

```sh
npm ci
npx playwright install chromium
```

The always-on worker rotates explicitly verified seller/marketplace mappings, captures native balances every 15 minutes, and reads each saved snapshot back before reporting success. It supports invoiced-order statements and Brazil payment-method balances without relabeling them as Standard orders. It never requests payments or handles OTPs.

Use [the example account map](config/seller-accounts.example.json) and [the server-worker guide](docs/seller-central-server-worker.md). Keep the real map, authentication material, and browser profile outside Git. Production unit templates are under [scripts/systemd](scripts/systemd).

## Checks

With the Python environment active and `PYTHONPATH=src`:

```sh
python -m unittest discover -s tests
npm run test:worker
```

Tests use synthetic fixtures. Browser-priority verification against an authenticated deployment is an operator check, separate from unit tests.

## Source layout

| Path | Purpose |
| --- | --- |
| `src/ai_cashflow/api` | API, authorization, and scheduling |
| `src/ai_cashflow/web` | Dashboard source and assets |
| `src/ai_cashflow/integrations.py` | Source registry, captures, and resumable backfills |
| `src/ai_cashflow/amazon_sp_api.py` | Amazon API client and safe error classification |
| `src/ai_cashflow/fx_rates.py` | Approved FX refresh, including the SAMA SAR peg |
| `scripts` | Worker, migration, reporting, and service templates |
| `tests` | Unit, API, parser, and regression tests |
| `docs` | Architecture and operating guides |

Deployment and rollback helpers are provided in `deploy.sh`, `verify-production.sh`, `rollback.sh`, and `nginx_vhost.conf`. Review their host paths and domain configuration before using them on another server. Uploading this repository does not itself deploy or alter a server.

## External dependencies

API access requires valid seller authorization and the required Amazon roles. Seller Central captures also require a valid browser session for each region; the account owner must complete login and verification. Historical coverage remains partial until backfills complete. Expired pagination tokens restart only the unfinished slice, while throttling, disk, growth, and freshness guards remain enforced.
