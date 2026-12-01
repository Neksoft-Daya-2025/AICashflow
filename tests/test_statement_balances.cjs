const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../src/ai_cashflow/web/app.js'), 'utf8');
const start = code.indexOf('function renderAccountBalanceSummary(');
const end = code.indexOf('\nfunction renderTransactionVisibility(', start);
const elements = {};
const now = Date.parse('2026-10-09T12:00:00Z');
const context = vm.createContext({
  state: {filters:{sourceId:'source-ca',currency:'CAD'},amazonSources:[{id:'source-ca',seller_id:'seller-ca'}]},
  document: {getElementById:id => elements[id] ||= {textContent:'',hidden:true}},
  Date: class extends Date {static now(){return now;}},
  nativeOpenBalances: () => [{currency:'CAD',amount:'8265.88'}],
  financialValues: position => position.financial_values || [],
  formatNativeAmount: (currency,amount) => `${currency} ${amount}`,
  formatUtcCoverage: value => value,
});
vm.runInContext(code.slice(start,end),context);
const snapshot = {source_id:'source-ca',seller_id:'seller-ca',currency:'CAD',observed_at:'2026-10-09T11:59:00Z',deferred_transactions:'47949.30',all_accounts:'56215.18',funds_available:'6988.77',scheduled_transfer_amount:'6580.57',scheduled_transfer_date:'2026-10-26'};
const render = statement => context.renderAccountBalanceSummary({status:'ready',source_id:'source-ca',snapshot_id:'api-snapshot',currency_scope:'CAD',seller_central_statement_snapshot:statement});
render(snapshot);
assert.equal(elements['account-balance-standard'].textContent,'CAD 8265.88');
assert.equal(elements['account-balance-deferred'].textContent,'CAD 47949.30');
assert.equal(elements['account-balance-all-accounts'].textContent,'CAD 56215.18');
assert.equal(elements['account-balance-funds'].textContent,'CAD 6988.77');
assert.match(elements['account-balance-deferred-note'].textContent,/Seller Central captured.*Fresh/);
assert.equal(elements['account-balance-transfer'].hidden,false);
assert.match(elements['account-balance-transfer-value'].textContent,/CAD 6580.57.*initiates 2026-10-26/);
assert.match(elements['account-balance-transfer-note'].textContent,/3–5 business days/);
for (const changed of [{source_id:'another'},{seller_id:'another'},{currency:'USD'},{observed_at:'2026-10-07T12:00:00Z'}]) {
  render({...snapshot,...changed});
  assert.equal(elements['account-balance-deferred'].textContent,'Unavailable');
  assert.equal(elements['account-balance-funds'].textContent,'Unavailable');
  assert.equal(elements['account-balance-transfer'].hidden,true);
}
render({...snapshot,scheduled_transfer_date:null,scheduled_transfer_amount:null});
assert.equal(elements['account-balance-transfer'].hidden,true);
render({...snapshot,funds_available:'0.00',observed_at:'2026-10-09T10:00:00Z'});
assert.equal(elements['account-balance-funds'].textContent,'CAD 0.00');
assert.match(elements['account-balance-funds-note'].textContent,/Stale/);
console.log('PASS: captured balances, source isolation, expiry, zero and stale labeling');
