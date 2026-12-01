export function validateAccountScope(target, source, selected) {
  const market=source?.marketplaces?.find(m=>m.id===target.marketplace_id);
  const countryLabels=({Mexico:['Mexico','México'],Brazil:['Brazil','Brasil']})[target.country] || [target.country];
  if (!source?.enabled || source.id!==target.source_id || source.seller_id!==target.seller_id
      || !market?.is_participating || market.currency!==target.currency
      || selected?.globalAccount?.id!==target.global_account_id
      || selected.globalAccount.label!==target.seller_label
      || !countryLabels.includes(selected?.regionalAccount?.label)
      || selected.regionalAccount.ids?.mons_sel_mkid!==`amzn1.mp.o.${target.marketplace_id}`) {
    const error=new Error('ACCOUNT_SELECTION_REQUIRED');
    error.scope={source_id:source?.id,seller_id:source?.seller_id,enabled:source?.enabled,market_currency:market?.currency,global_account_id:selected?.globalAccount?.id,seller_label:selected?.globalAccount?.label,country:selected?.regionalAccount?.label,marketplace:selected?.regionalAccount?.ids?.mons_sel_mkid};
    throw error;
  }
  return market;
}

export async function selectedAccount(page) {
  const response=await page.request.get(new URL('/account-switcher/global-and-regional-account/merchantMarketplace',page.url()).href);
  if (!response.ok()) throw new Error('ACCOUNT_SELECTION_REQUIRED');
  return response.json();
}

export async function selectAccount(page,target) {
  const current=await selectedAccount(page);
  if(!page.url().includes('/account-switcher/') && current.globalAccount?.id===target.global_account_id && current.regionalAccount?.label===target.country)return current;
  await page.goto(new URL('/account-switcher/default/merchantMarketplace',page.url()).href,{waitUntil:'domcontentloaded'});
  await page.waitForLoadState('networkidle',{timeout:15000});
  const root=page.getByRole('button',{name:'Ergode Ecommerce Pvt Ltd',exact:true});
  if(!await root.locator('.full-page-account-switcher-account-expander-icon-expanded').count())await root.click();
  await page.waitForFunction(label=>Array.from(document.querySelectorAll('button.full-page-account-switcher-account-details')).some(e=>e.textContent.trim()===label||e.textContent.trim()===label+' (current)'),target.seller_label,{timeout:15000});
  const buttons=page.locator('button.full-page-account-switcher-account-details');
  const labels=await buttons.allTextContents();
  const index=labels.findIndex(text=>text.trim()===target.seller_label||text.trim()===target.seller_label+' (current)');
  if(index<0)throw new Error('ACCOUNT_SELECTION_REQUIRED');
  const item=buttons.filter({has:page.locator('span.full-page-account-switcher-account-label').filter({hasText:new RegExp('^'+target.seller_label.replaceAll('.','[.]')+'(?: [(]current[)])?$')})});
  if(!await item.locator('.full-page-account-switcher-account-expander-icon-expanded').count())await item.click();
  const group=item.locator('..');
  await group.getByRole('button',{name:target.country,exact:true}).or(group.getByRole('button',{name:target.country+' (current)',exact:true})).click();
  await page.getByRole('button',{name:'Select account',exact:true}).click();
  await page.waitForFunction(({seller,country})=>document.querySelector('.dropdown-account-switcher-header-label-global')?.textContent.trim()===seller && document.querySelector('.dropdown-account-switcher-header-label-regional')?.textContent.trim()===country,{seller:target.seller_label,country:target.country},{timeout:30000});
  return selectedAccount(page);
}
