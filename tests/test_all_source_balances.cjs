const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('src/ai_cashflow/web/app.js', 'utf8');
const context = vm.createContext({});
for (const [start,end] of [['function financialValues(', 'function sourceStatusHtml('], ['function nativeDecimalParts(', 'function formatNativeAmount('], ['function aggregateAmazonOpenBalances(', 'function renderTreasuryOverview(']]) {
 vm.runInContext(code.slice(code.indexOf(start),code.indexOf(end,code.indexOf(start))),context);
}
const sources = ['a','b','c'].map(id=>({id}));
const positions = {
 a:{status:'ready',source_id:'a',currency_scope:'ALL',mode:'amazon_open_balances',totals_by_currency:{CAD:'10.10',USD:'3.00'}},
 b:{status:'ready',source_id:'b',mode:'amazon_open_balances',totals_by_currency:{CAD:'-0.20'}},
 c:{status:'unavailable',source_id:'c'}
};
let result=context.aggregateAmazonOpenBalances(sources,positions);
assert.equal(result.totals.CAD,'9.90');
assert.equal(result.totals.USD,'3.00');
assert.equal(result.loaded,2);assert.equal(result.total,3);
result=context.aggregateAmazonOpenBalances(sources,positions,'CAD');
assert.equal(result.totals.CAD,'9.90');assert.equal(result.totals.USD,undefined);
positions.b.currency_scope='CAD';
assert.equal(context.aggregateAmazonOpenBalances(sources,positions).loaded,1);
positions.a.source_id='wrong-account';
assert.equal(context.aggregateAmazonOpenBalances(sources,positions).loaded,0);
assert.match(code,/if \(!state.filters.sourceId\) renderSafely\("Treasury totals", renderTreasuryOverview\)/);
console.log('PASS: all-source currency totals, negative balances, partial coverage, scope isolation and progressive rendering');

vm.runInContext(code.slice(code.indexOf('function aggregateAccountBalances('),code.indexOf('function renderAccountBalanceSummary(')),context);
const observed_at = new Date().toISOString();
const accountSources = [{id:'a',seller_id:'seller-a',marketplaces:[{id:'ca',currency:'CAD'}]}, {id:'b',seller_id:'seller-b',marketplaces:[{id:'ca',currency:'CAD'},{id:'us',currency:'USD'}]}];
const snapshot = (source,seller,marketplace,currency,value) => ({source_id:source,seller_id:seller,marketplace_id:marketplace,currency,observed_at,standard_orders:value,deferred_transactions:'2.50',all_accounts:value==='10.10'?'12.60':'2.30',funds_available:'0.00'});
const accountPositions = {
 a:{source_id:'a',status:'ready',seller_central_statement_snapshots:[snapshot('a','seller-a','ca','CAD','10.10')]},
 b:{source_id:'b',status:'ready',seller_central_statement_snapshots:[snapshot('b','seller-b','ca','CAD','-0.20'),snapshot('b','seller-b','us','USD','10.10')]}
};
let balances=context.aggregateAccountBalances(accountSources,accountPositions);
assert.equal(balances.totals.standard_orders.CAD,'9.90');
assert.equal(balances.totals.standard_orders.USD,'10.10');
assert.equal(balances.totals.funds_available.CAD,'0.00');
assert.equal(balances.expected,3);
assert.equal(balances.coverage.all_accounts,3);
balances=context.aggregateAccountBalances(accountSources,accountPositions,'CAD');
assert.equal(balances.expected,2);assert.equal(balances.totals.standard_orders.USD,undefined);
accountPositions.b.seller_central_statement_snapshots[0].seller_id='wrong';
accountPositions.b.seller_central_statement_snapshots[1].observed_at='2000-01-01T00:00:00Z';
balances=context.aggregateAccountBalances(accountSources,accountPositions);
assert.equal(balances.coverage.all_accounts,1);
assert.equal(balances.totals.standard_orders.CAD,'10.10');
assert.equal(balances.totals.standard_orders.USD,undefined);
console.log('PASS: captured account subtotals, currency scope, zero, seller isolation and freshness');
