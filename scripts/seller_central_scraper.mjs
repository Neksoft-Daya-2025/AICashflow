import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readStatementCards, parseStatementCards } from "./seller_central_statement.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const profileDir = path.join(rootDir, ".sellercentral-profile");
const scrapeDir = path.join(rootDir, "data", "scraped", "seller-central");
const downloadDir = path.join(scrapeDir, "downloads");

const DEFAULT_APP_URL = "http://127.0.0.1:8000";
const SALES_URL =
  "https://sellercentral.amazon.com/business-reports/ref=xx_sitemetric_dnav_xx#/dashboard";
const PAYMENTS_URL =
  "https://sellercentral.amazon.com/payments/reports-repository/ref=xx_rrepo_favb_xx";
const STATEMENT_URL =
  "https://sellercentral.amazon.com/amazonsell/payments";

const args = parseArgs(process.argv.slice(2));
const mode = args.mode || "both";
const appUrl = stripTrailingSlash(args["app-url"] || DEFAULT_APP_URL);
if (!['https:', 'http:'].includes(new URL(appUrl).protocol)
    || (new URL(appUrl).protocol === 'http:' && !['localhost', '127.0.0.1'].includes(new URL(appUrl).hostname))) {
  throw new Error('Use HTTPS for a remote Cashflow server.');
}
const intervalSeconds = safeIntervalSeconds(Number(args.interval || 0));
const requestPaymentReport = Boolean(args["request-payment-report"]);
const downloadReadyCsv = Boolean(args["download-ready-csv"]);
const uploadDownloads = downloadReadyCsv && args.upload !== "false";
const downloadAllReady = Boolean(args["all-downloads"]);

await mkdir(scrapeDir, { recursive: true });
await mkdir(downloadDir, { recursive: true });

const context = await chromium.launchPersistentContext(profileDir, {
  acceptDownloads: true,
  headless: false,
  viewport: { width: 1440, height: 900 },
});

const page = context.pages()[0] || (await context.newPage());

try {
  do {
    const result = {};
    if (mode === "sales" || mode === "both") {
      result.sales = await scrapeSalesDashboard(page);
    }
    if (mode === "statement" || mode === "balances" || mode === "both") {
      result.statement = await scrapeStatementView(page);
    }
    if (mode === "payments" || mode === "both") {
      result.payments = await scrapePaymentsRepository(page, {
        requestPaymentReport,
        downloadReadyCsv,
        uploadDownloads,
      });
    }
    await writeJson("last-run.json", result);
    console.log(JSON.stringify(result, null, 2));
    if (!intervalSeconds) break;
    await delay(intervalSeconds * 1000);
  } while (true);
} finally {
  if (!args.keepOpen) {
    await context.close();
  }
}

async function scrapeSalesDashboard(activePage) {
  await activePage.goto(SALES_URL, { waitUntil: "domcontentloaded" });
  await ensureLoggedIn(activePage);
  await activePage.waitForLoadState("networkidle").catch(() => undefined);

  const snapshot = await activePage.evaluate(() => {
    const text = document.body.innerText.replace(/\u00a0/g, " ");
    const read = (label) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = text.match(new RegExp(`${escaped}\\s+([^\\n]+)`, "i"));
      return match ? match[1].trim() : "";
    };
    const takenMatch = text.match(/taken at\\s+([^\\n]+)/i);
    return {
      scraped_at: new Date().toISOString(),
      source_url: location.href,
      source_name: "Amazon Seller Central Sales Dashboard",
      taken_at: takenMatch ? takenMatch[1].trim() : "",
      total_order_items: read("Total order items"),
      units_ordered: read("Units ordered"),
      ordered_product_sales: read("Ordered product sales"),
      avg_units_per_order_item: read("Avg. units/order item"),
      avg_sales_per_order_item: read("Avg. sales/order item"),
    };
  });

  await writeJson("sales-dashboard-latest.json", snapshot);
  return snapshot;
}

async function scrapePaymentsRepository(activePage, options) {
  await activePage.goto(PAYMENTS_URL, { waitUntil: "domcontentloaded" });
  await ensureLoggedIn(activePage);
  await activePage.waitForLoadState("networkidle").catch(() => undefined);

  if (options.requestPaymentReport) {
    await confirmRiskySellerCentralAction(
      "Request a new payment report in Seller Central. This creates a report request in the Amazon account."
    );
    await requestVisiblePaymentReport(activePage);
  }

  const reportRows = await activePage.evaluate(() => {
    const table = [...document.querySelectorAll("table")].find((candidate) =>
      candidate.innerText.includes("Download CSV")
    );
    if (!table) return [];
    return [...table.querySelectorAll("tbody tr")].slice(0, 20).map((row) => {
      const cells = [...row.querySelectorAll("th,td")].map((cell) =>
        cell.innerText.trim().replace(/\s+/g, " ")
      );
      return {
        request_date: cells[0] || "",
        reporting_start_date: cells[1] || "",
        reporting_end_date: cells[2] || "",
        account_type: cells[3] || "",
        report_type: cells[4] || "",
        report_tag: cells[5] || "",
        status: cells[6] || "",
        action: cells[7] || "",
      };
    });
  });

  await writeJson("payments-repository-latest.json", {
    scraped_at: new Date().toISOString(),
    source_url: activePage.url(),
    rows: reportRows,
  });

  const downloads = options.downloadReadyCsv
    ? await downloadReadyCsvs(activePage, reportRows)
    : [];
  const uploads = [];
  if (options.uploadDownloads) {
    for (const filePath of downloads) {
      uploads.push(await uploadCsvToCashflow(filePath, "marketplaces/portal_reports"));
    }
    if (uploads.length) {
      await fetchJson(`${appUrl}/phase0/run-report`, { method: "POST" }).catch(() => null);
    }
  }

  return { rows: reportRows, downloads, uploads };
}

async function scrapeStatementView(activePage) {
  await activePage.goto(STATEMENT_URL, { waitUntil: "domcontentloaded" });
  await ensureLoggedIn(activePage);
  await activePage.waitForLoadState("networkidle").catch(() => undefined);

  if (args['source-id']) {
    const sellerName = (await activePage.locator('.dropdown-account-switcher-header-label-global').innerText()).trim();
    const marketplaceName = (await activePage.locator('.dropdown-account-switcher-header-label-regional').innerText()).trim();
    if (!args['seller-name'] || !args['marketplace-name'] || sellerName !== args['seller-name'] || marketplaceName !== args['marketplace-name']) {
      throw new Error('Selected Seller Central account does not match --seller-name and --marketplace-name.');
    }
    const sources = await fetchJson(`${appUrl}/admin/integrations/amazon/sources`);
    const source = sources.find(row => row.id === args['source-id']);
    const countries = new Intl.DisplayNames(['en'], {type:'region'});
    const marketplaces = (source?.marketplaces || []).filter(row => {
      const country = row.country_code || row.name?.match(/\.([a-z]{2})$/i)?.[1]?.toUpperCase();
      return /^[A-Z]{2}$/.test(country || '') && countries.of(country) === marketplaceName;
    });
    const marketplace = args['marketplace-id']
      ? marketplaces.find(row => row.id === args['marketplace-id'])
      : (marketplaces.length === 1 ? marketplaces[0] : null);
    if (!source?.seller_id || !marketplace?.currency || !marketplace?.id) throw new Error('Specify a valid source and marketplace ID.');
    const frame = activePage.frameLocator('iframe[name="seller-central-content"]');
    await frame.locator('.payment-tiles-container').waitFor({state:'visible'});
    const cards = await frame.locator('.payment-tiles-container').evaluate(readStatementCards);
    const statement = {
      ...parseStatementCards(cards), source_id: source.id, seller_id: source.seller_id,
      seller_display_name: sellerName, marketplace_id: marketplace.id, currency: marketplace.currency,
      observed_at: new Date().toISOString(), capture_method: 'BROWSER_CAPTURE',
      evidence_reference: STATEMENT_URL, notes: `Selected marketplace: ${marketplaceName}`,
    };
    const saved = await fetchJson(`${appUrl}/admin/seller-central/statement-snapshots`, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(statement),
    });
    await writeJson(`statement-${source.id}-${marketplace.currency}-latest.json`, saved);
    return {snapshot_id:saved.id, source_id:source.id, currency:marketplace.currency, observed_at:saved.observed_at};
  }

  const snapshot = await activePage.evaluate(() => {
    const clean = (value) => (value || "").replace(/\s+/g, " ").trim();
    const money = (value) => {
      const match = clean(value).match(/-?\$?[\d,]+(?:\.\d{2})?/);
      return match ? match[0] : "";
    };
    const text = clean(document.body.innerText.replace(/\u00a0/g, " "));
    const rowValue = (rowLabel, columnLabel) => {
      const rowPattern = `${rowLabel}\\s+([^\\n]+)`;
      const rowMatch = document.body.innerText.match(new RegExp(rowPattern, "i"));
      if (rowMatch) {
        const values = rowMatch[1].match(/-?\$?[\d,]+(?:\.\d{2})?/g) || [];
        if (/total balance/i.test(columnLabel)) return values[0] || "";
        if (/funds available/i.test(columnLabel)) return values[1] || values[0] || "";
      }
      return "";
    };
    const read = (label) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = text.match(new RegExp(`${escaped}\\s+(-?\\$?[\\d,]+(?:\\.\\d{2})?)`, "i"));
      return match ? match[1] : "";
    };
    const recentPayoutMatch = text.match(/Recent Payouts\s+On\s+([0-9-]+)\s+(-?\$?[\d,]+(?:\.\d{2})?)/i);
    const transferMatch = text.match(/Transfer of\s+(-?\$?[\d,]+(?:\.\d{2})?)\s+scheduled to initiate on\s+([0-9-]+)/i);
    const settlementMatch = text.match(/Settlement Period\s+([0-9-]+\s*[–-]\s*(?:Present|[0-9-]+)(?:\s*\(Open\))?)/i);
    const requestPaymentEnabled = [...document.querySelectorAll("button,input[type='button']")]
      .some((node) => /request payment/i.test(node.innerText || node.value || "") && !node.disabled);

    return {
      scraped_at: new Date().toISOString(),
      source_url: location.href,
      source_name: "Amazon Seller Central Statement View",
      standard_orders_total_balance: rowValue("Standard orders", "Total Balance"),
      standard_orders_funds_available: rowValue("Standard orders", "Funds Available"),
      deferred_transactions_total_balance: rowValue("Deferred transactions", "Total Balance"),
      deferred_transactions_funds_available: rowValue("Deferred transactions", "Funds Available"),
      all_accounts_total_balance: rowValue("All Accounts", "Total Balance"),
      all_accounts_funds_available: rowValue("All Accounts", "Funds Available"),
      recent_payout_date: recentPayoutMatch ? recentPayoutMatch[1] : "",
      recent_payout_amount: recentPayoutMatch ? recentPayoutMatch[2] : "",
      settlement_period: settlementMatch ? settlementMatch[1] : "",
      net_proceeds: read("Net Proceeds"),
      scheduled_transfer_amount: transferMatch ? transferMatch[1] : "",
      scheduled_transfer_initiation_date: transferMatch ? transferMatch[2] : "",
      beginning_balance: read("Beginning Balance"),
      sales: read("Sales"),
      refunds: read("Refunds"),
      expenses: read("Expenses"),
      account_level_reserve: read("Account Level Reserve"),
      product_charges: read("Product charges"),
      tax: read("Tax"),
      refunded_expenses: read("Refunded expenses"),
      refunded_sales: read("Refunded sales"),
      fba_inventory_fees: read("FBA inventory fees"),
      cost_of_advertising: read("Cost of Advertising"),
      amazon_fees: read("Amazon fees"),
      request_payment_enabled: requestPaymentEnabled,
      raw_balance_text: text.match(/Standard orders.+?Recent Payouts.+?(?:Request Payment|$)/i)?.[0] || "",
    };
  });

  await writeJson("statement-view-latest.json", snapshot);
  return snapshot;
}

async function ensureLoggedIn(activePage) {
  if (!/sellercentral\.amazon\.com/.test(activePage.url())) return;
  const needsLogin = await activePage.evaluate(() => {
    const text = document.body.innerText || "";
    return Boolean(
      document.querySelector("input[type='password'], input[name='email']") ||
        /sign in|two-step verification|enter verification code/i.test(text)
    );
  });
  if (!needsLogin) return;

  const rl = createInterface({ input, output });
  console.log(
    "\nSeller Central needs login or verification. Complete it in the browser window, then press Enter here."
  );
  await rl.question("");
  rl.close();
}

async function requestVisiblePaymentReport(activePage) {
  const requestButton = activePage.getByRole("button", { name: "Request report" });
  const count = await requestButton.count();
  if (count !== 1) {
    throw new Error("Could not find a unique Request report button.");
  }
  await requestButton.click();
  await activePage.waitForLoadState("networkidle").catch(() => undefined);
}

async function downloadReadyCsvs(activePage, reportRows) {
  const manifest = await readJson("downloaded-reports.json", {});
  const buttons = activePage.getByRole("button", { name: "Download CSV" });
  const count = await buttons.count();
  const saved = [];

  for (let index = 0; index < count; index += 1) {
    if (!downloadAllReady && saved.length >= 1) break;
    const row = reportRows[index] || {};
    const reportKey = [
      row.request_date,
      row.reporting_start_date,
      row.reporting_end_date,
      row.account_type,
      row.report_type,
      row.report_tag,
    ].join("|");
    if (reportKey && manifest[reportKey]) continue;

    const button = buttons.nth(index);
    if (!(await button.isVisible().catch(() => false))) continue;
    const download = await Promise.all([
      activePage.waitForEvent("download", { timeout: 15000 }),
      button.click(),
    ])
      .then(([item]) => item)
      .catch(() => null);
    if (!download) continue;

    const suggested = sanitizeFileName(download.suggestedFilename() || `report-${index}.csv`);
    const target = path.join(downloadDir, `${timestamp()}-${suggested}`);
    await download.saveAs(target);
    saved.push(target);
    if (reportKey) {
      manifest[reportKey] = {
        downloaded_at: new Date().toISOString(),
        file: target,
      };
    }
  }

  await writeJson("downloaded-reports.json", manifest);
  return saved;
}

async function uploadCsvToCashflow(filePath, category) {
  const fileBytes = await readFile(filePath);
  const form = new FormData();
  form.append("category", category);
  form.append("file", new Blob([fileBytes], { type: "text/csv" }), path.basename(filePath));
  return fetchJson(`${appUrl}/phase0/uploads`, {
    method: "POST",
    body: form,
    headers: {},
  });
}

async function fetchJson(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (process.env.AI_CASHFLOW_BASIC_USER && process.env.AI_CASHFLOW_BASIC_PASSWORD) {
    headers.set('Authorization', `Basic ${Buffer.from(`${process.env.AI_CASHFLOW_BASIC_USER}:${process.env.AI_CASHFLOW_BASIC_PASSWORD}`).toString('base64')}`);
    if (!['GET','HEAD'].includes((options.method || 'GET').toUpperCase())) {
      headers.set('Origin',new URL(appUrl).origin);
      headers.set('X-AI-Cashflow-Request','browser');
    }
  } else if (process.env.AI_CASHFLOW_API_KEY) {
    headers.set('X-API-Key', process.env.AI_CASHFLOW_API_KEY);
  }
  options = {...options, headers, redirect:'error', signal:AbortSignal.timeout(45000)};
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}: ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function writeJson(name, value) {
  const target = path.join(scrapeDir, name);
  await writeFile(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readJson(name, fallback) {
  try {
    return JSON.parse(await readFile(path.join(scrapeDir, name), "utf8"));
  } catch {
    return fallback;
  }
}

function parseArgs(values) {
  return values.reduce((acc, arg) => {
    if (!arg.startsWith("--")) return acc;
    const [key, rawValue] = arg.slice(2).split("=");
    acc[key] = rawValue ?? true;
    return acc;
  }, {});
}

function sanitizeFileName(value) {
  return value.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").slice(0, 180);
}

function timestamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
}

function stripTrailingSlash(value) {
  return value.replace(/\/$/, "");
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeIntervalSeconds(value) {
  if (!value) return 0;
  if (value >= 300 || args["allow-fast-polling"]) return value;
  console.log("Polling interval raised to 300 seconds for Seller Central account safety.");
  return 300;
}

async function confirmRiskySellerCentralAction(description) {
  if (args.yes) return;
  const rl = createInterface({ input, output });
  const answer = await rl.question(
    `\nConfirm Amazon account action:\n${description}\nType YES to continue: `
  );
  rl.close();
  if (answer !== "YES") {
    throw new Error("Amazon account action cancelled.");
  }
}
