export function readStatementCards() {
  const region = document.querySelector('.payment-tiles-container');
  if (!region) throw new Error('Seller Central payment tiles were not found.');
  if (region.querySelector('.available-balance-header kat-dropdown')?.getAttribute('value') !== 'AvailableNow') {
    throw new Error('Select Now under Funds Available before capturing.');
  }
  return Array.from(region.querySelectorAll('kat-card')).map(card => ({
    header: card.querySelector('.linkable-multi-row-card-header')?.textContent || '',
    transfer_notice: document.body.innerText.replace(/\s+/g,' ').match(/Transfer of .{1,60}? scheduled to initiate on \d{4}-\d{2}-\d{2}/g)?.join('\n') || '',
    rows: Array.from(card.querySelectorAll('.linkable-multi-row-card-row')).map(row =>
      [row.innerText, ...Array.from(row.querySelectorAll('kat-link')).map(link => link.getAttribute('label') || '')].join(' ').trim()),
  }));
}

export function parseMoney(text,currency='CAD') {
  const symbols={CAD:['CA$','C$','$'],USD:['US$','$'],AUD:['A$','AU$','$'],MXN:['MX$','$'],GBP:['£'],EUR:['€'],JPY:['JP¥','¥','￥'],INR:['₹','INR'],BRL:['R$'],AED:['AED'],SAR:['SAR'],SEK:['kr','SEK'],PLN:['zł','PLN']};
  if(!symbols[currency])throw new Error('Unsupported capture currency.');
  let value=text.replace(/Request Payment/g,'').trim();
  const sign=value.startsWith('-')?'-':'';
  if(sign)value=value.slice(1).trim();
  for(const prefix of [...symbols[currency],currency])if(value.startsWith(prefix)){value=value.slice(prefix.length).trim();break;}
  for(const suffix of [...symbols[currency],currency])if(value.endsWith(suffix)){value=value.slice(0,-suffix.length).trim();break;}
  const integer=currency==='INR'?'(?:[0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)':'(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)';
  if(!new RegExp('^'+integer+(currency==='JPY'?'(?:[.][0-9]{2})?':'[.][0-9]{2}')+'$').test(value))throw new Error('A statement row must contain exactly one money value.');
  value=value.replace(/,/g,'');
  return sign+(value.includes('.')?value:value+'.00');
}

export function parseStatementCards(cards,currency='CAD') {
  const notices = [...new Set(cards.map(card => card.transfer_notice || '').filter(Boolean))];
  const transfers = notices.join('\n').match(/Transfer of .{1,60}? scheduled to initiate on \d{4}-\d{2}-\d{2}/g) || [];
  if (transfers.length > 1) throw new Error('Ambiguous scheduled transfer notice.');
  const transfer = transfers[0]?.match(/Transfer of (.{1,60}?) scheduled to initiate on (\d{4}-\d{2}-\d{2})/);
  if (transfer && (!Number.isFinite(Date.parse(transfer[2])) || new Date(transfer[2]).toISOString().slice(0,10) !== transfer[2])) {
    throw new Error('Invalid scheduled transfer date.');
  }
  const labels = cards.find(card => !card.header.trim());
  const names=(labels?.rows || []).map(row=>row.trim().toLowerCase());
  const methodNames=['visa credit','mastercard credit & other','amex','elo','diners club','visa debit','mastercard debit','boleto'];
  const hasPaymentMethods=currency==='BRL' && names.length===10 && methodNames.every((name,index)=>names[index]===name);
  const hasInvoiced=names.length===4 && names[1].startsWith('invoiced orders');
  const deferredIndex=hasPaymentMethods?8:hasInvoiced?2:1;
  const allIndex=hasPaymentMethods?9:hasInvoiced?3:2;
  if (!labels || names.length!==(hasPaymentMethods?10:hasInvoiced?4:3) || (!hasPaymentMethods && !names[0].startsWith('standard orders'))
      || !names[deferredIndex].startsWith('deferred transactions') || names[allIndex]!=='all accounts') {
    throw new Error('The Seller Central account rows changed; no values were imported.');
  }
  const totals = cards.find(card => card.header.trim().startsWith('Total Balance'));
  const funds = cards.find(card => card.header.trim().startsWith('Funds Available'));
  if (totals?.rows.length !== names.length || funds?.rows.length !== names.length) throw new Error('Incomplete payment columns.');
  const amount = text => parseMoney(text,currency);
  if(hasPaymentMethods) {
    const cents=text=>BigInt(amount(text).replace('.',''));
    const total=totals.rows.slice(0,8).reduce((sum,text)=>sum+cents(text),0n)+cents(totals.rows[deferredIndex]);
    if(total!==cents(totals.rows[allIndex]))throw new Error('Brazil payment-method balances do not reconcile.');
  }
  const payout = cards.find(card => card.header.trim().startsWith('Recent Payouts'));
  let recentPayout=null;
  if(payout?.rows[0]?.trim()) {
    try { recentPayout=amount(payout.rows[0].replace(/^On\s+(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\s*/,'')); } catch {}
  }
  return {
    standard_orders: hasPaymentMethods?null:amount(totals.rows[0]),
    invoiced_orders: hasInvoiced?amount(totals.rows[1]):null,
    deferred_transactions: amount(totals.rows[deferredIndex]),
    all_accounts: amount(totals.rows[allIndex]),
    funds_available: amount(funds.rows[allIndex]),
    recent_payout: hasPaymentMethods?null:recentPayout,
    scheduled_transfer_amount: transfer ? parseMoney(transfer[1],currency) : null,
    scheduled_transfer_date: transfer?.[2] || null,
  };
}
