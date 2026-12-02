import {readFile,writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {readStatementCards,parseStatementCards} from './seller_central_statement.mjs';
import {selectAccount,selectedAccount,validateAccountScope,regionalPaymentsPortal} from './account_rotation.mjs';

const sourceId='5e20f821d2704cb788cb856ab6dd678d';
const marketplaceId='A2EUQ1WTGCTBG2';
const portal='https://sellercentral.amazon.com/payments/dashboard/index.html';
const app='https://www.aicashflow.pro';

export function validateScope(source,seller,country) {
  const marketplace=source?.marketplaces?.find(row=>row.id===marketplaceId);
  if (source?.id!==sourceId || source?.seller_id!=='A2UNSMLO5W5JHM'
      || seller!=='Fast Media Ships From USA' || country!=='Canada' || marketplace?.currency!=='CAD') {
    throw new Error('ACCOUNT_SELECTION_REQUIRED');
  }
  return marketplace;
}

export function verifySnapshot(captured,saved) {
  for (const field of ['source_id','seller_id','marketplace_id','currency','standard_orders','invoiced_orders','deferred_transactions','all_accounts','funds_available','scheduled_transfer_amount','scheduled_transfer_date']) {
    if (saved?.[field]!==captured[field]) throw new Error('IMPORT_VERIFICATION_FAILED');
  }
  if (Date.parse(saved.observed_at)!==Date.parse(captured.observed_at)) throw new Error('IMPORT_VERIFICATION_FAILED');
}

export async function fetchWithGatewayRetry(url,options,{fetchFn=fetch,wait=delay}={}) {
  for(let attempt=0;attempt<4;attempt++) {
    const response=await fetchFn(url,{...options,signal:AbortSignal.timeout(45000)});
    if(![502,503,504].includes(response.status) || attempt===3)return response;
    await response.body?.cancel();
    await wait([2000,4000,8000][attempt]);
  }
}

async function main() {
  const {chromium}=await import('playwright');
  const state='/var/lib/aicashflow-seller';
  const credentialDir=process.env.CREDENTIALS_DIRECTORY;
  if (!credentialDir) throw new Error('Systemd credentials are required.');
  const basic=(await readFile(`${credentialDir}/app-basic`,'utf8')).trim();
  const auth=`Basic ${Buffer.from(basic).toString('base64')}`;
  let lastSuccess=null;
  const targets=JSON.parse(await readFile('/opt/aicashflow-seller/accounts.json','utf8'));
  if(!targets.length)throw new Error('No capture accounts configured.');
  const accounts={};
  let activeTarget;
  let capturePhase='startup';
  try { lastSuccess=JSON.parse(await readFile(`${state}/status.json`,'utf8')).last_success_at ?? null; } catch {}
  let watchdog;
  function armWatchdog() { clearTimeout(watchdog); watchdog=setTimeout(()=>process.exit(1),120000); }
  async function status(code) {
    if(activeTarget)accounts[activeTarget.source_id+':'+activeTarget.marketplace_id]={...accounts[activeTarget.source_id+':'+activeTarget.marketplace_id],status:code,phase:capturePhase,checked_at:new Date().toISOString(),...(code==='HEALTHY'?{last_success_at:lastSuccess}:{})};
    const data={status:code,checked_at:new Date().toISOString(),last_success_at:lastSuccess,accounts};
    await writeFile(`${state}/status.json.tmp`,JSON.stringify(data));
    await rename(`${state}/status.json.tmp`,`${state}/status.json`);
    console.log(code);
  }
  async function request(path,body) {
    const response=await fetchWithGatewayRetry(app+path,{method:body?'POST':'GET',redirect:'error',
      headers:{Authorization:auth,Origin:app,'X-AI-Cashflow-Request':'browser','Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})});
    if (!response.ok) throw new Error(`IMPORT_HTTP_${response.status}`);
    return response.json();
  }
  const context=await chromium.launchPersistentContext(`${state}/profile`,{
    headless:false,viewport:{width:1440,height:900},acceptDownloads:false,
  });
  context.setDefaultTimeout(20000);
  const page=context.pages()[0] || await context.newPage();
  await page.addLocatorHandler(page.locator('#modal .modal-close'),async button=>{
    if(/Discover the new selling experience|Explore the new Finance Workspace/.test(await page.locator('#modal').innerText()))await button.click();
  });
  process.on('SIGTERM',()=>{clearTimeout(watchdog);context.close().finally(()=>process.exit(0));});
  armWatchdog();
  await page.goto(portal,{waitUntil:'domcontentloaded'});
  while (true) {
    const cycleStarted=Date.now();
    for(const target of targets){
    activeTarget=target;
    try {
      armWatchdog();
      await page.goto('https://sellercentral.amazon.com/account-switcher/default/merchantMarketplace',{waitUntil:'domcontentloaded'});
      // Leave authentication challenges untouched so the operator can complete them.
      const challenge=await page.evaluate(()=>Boolean(document.querySelector('input[type="password"],input[name="email"],input[name="otpCode"],input[name="code"],input#captchacharacters'))
        || /two-step verification|enter verification code|authentication required|verify you are human/i.test(document.body.innerText));
      if (challenge || !page.url().startsWith('https://sellercentral.amazon.com/')) {
        await status('LOGIN_OR_VERIFICATION_REQUIRED');
        clearTimeout(watchdog); await delay(15000);
        continue;
      }
      capturePhase='account_selection';
      await selectAccount(page,target);
      const capturePortal=regionalPaymentsPortal(page.url());
      await page.goto(capturePortal,{waitUntil:'domcontentloaded'});
      if(await page.locator('input[type="password"],input[name="email"],input[name="otpCode"],input[name="code"],input#captchacharacters').count())throw new Error('LOGIN_OR_VERIFICATION_REQUIRED');
      capturePhase='payment_tiles';
      const tour=page.locator('#modal .modal-close');
      await tour.waitFor({state:'visible',timeout:2000}).catch(()=>{});
      if(await tour.isVisible() && /Discover the new selling experience|Explore the new Finance Workspace/.test(await page.locator('#modal').innerText()))await tour.click();
      const seller=(await page.locator('.dropdown-account-switcher-header-label-global').innerText()).trim();
      const country=(await page.locator('.dropdown-account-switcher-header-label-regional').innerText()).trim();
      const sources=await request('/admin/integrations/amazon/sources');
      const source=sources.find(row=>row.id===target.source_id);
      validateAccountScope(target,source,await selectedAccount(page));
      const mainTiles=page.locator('.payment-tiles-container');
      await mainTiles.waitFor({state:'visible',timeout:5000}).catch(()=>{});
      const tiles=await mainTiles.count()?mainTiles:page.frameLocator('iframe[name="seller-central-content"]').locator('.payment-tiles-container');
      await tiles.waitFor({state:'visible'});
      // The transfer notice can arrive after the balance tiles become visible.
      await tiles.evaluate(async () => {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          if (/Transfer of \$[\d,]+\.\d{2} scheduled to initiate on \d{4}-\d{2}-\d{2}/.test(document.body.innerText)) return;
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      });
      capturePhase='parsing';
      const amounts=parseStatementCards(await tiles.evaluate(readStatementCards),target.currency);
      validateAccountScope(target,source,await selectedAccount(page));
      const captured={...amounts,source_id:target.source_id,seller_id:source.seller_id,seller_display_name:seller,
        marketplace_id:target.marketplace_id,currency:target.currency,observed_at:new Date().toISOString(),capture_method:'BROWSER_CAPTURE',
        evidence_reference:capturePortal,notes:'Persistent server worker; selected marketplace '+country+(target.currency==='BRL'&&amounts.standard_orders===null?'; Seller Central balances grouped by payment method; Standard orders not reported':'')};
      capturePhase='import';
      await request('/admin/seller-central/statement-snapshots',captured);
      const latest=await request(`/phase0/seller-central/statement-snapshots/latest?source_id=${target.source_id}&marketplace_id=${target.marketplace_id}&currency=${target.currency}`);
      verifySnapshot(captured,latest.snapshot);
      lastSuccess=captured.observed_at;
      await status('HEALTHY');
      clearTimeout(watchdog);
    } catch (error) {
      const safe=/^(LOGIN_OR_VERIFICATION_REQUIRED|ACCOUNT_SELECTION_REQUIRED|IMPORT_VERIFICATION_FAILED|IMPORT_HTTP_\d+)$/.test(error.message)?error.message:'CAPTURE_FAILED';
      console.error(JSON.stringify({source_id:target.source_id,marketplace_id:target.marketplace_id,phase:capturePhase,error:error.name,...(error.scope?{scope:error.scope}:{})}));
      await page.screenshot({path:`${state}/failure.png`,timeout:10000}).catch(()=>{});
      await status(safe);
      clearTimeout(watchdog);
    }
    }
    activeTarget=null;
    const healthy=Object.values(accounts).every(row=>row.status==='HEALTHY');
    await status(healthy?'HEALTHY':'PARTIAL_CAPTURE_FAILED');
    await delay(Math.max(60000,15*60*1000-(Date.now()-cycleStarted)));
    armWatchdog();
    await page.reload({waitUntil:'domcontentloaded'});
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
