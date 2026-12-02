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

vm.runInContext(code.slice(code.indexOf('function overviewUsdTotal('),code.indexOf('function aggregateAccountBalances(')),context);
const fx={usd_exchange_rates:{CAD:'0.75',EUR:'1.10',MXN:'0.05'},usd_exchange_rates_as_of:new Date().toISOString().slice(0,10),usd_exchange_rates_max_age_days:7};
assert.equal(context.overviewUsdTotal({CAD:'100.00',USD:'20.00',EUR:'10.00'},fx).amount,'106.00');
assert.equal(context.overviewUsdTotal({CAD:'-10.00',USD:'7.50'},fx).amount,'0.00');
assert.equal(context.overviewUsdTotal({USD:'-1.005'},fx).amount,'-1.01');
assert.equal(context.overviewUsdTotal({CAD:'0.01',EUR:'0.01'},fx).amount,'0.02');
assert.equal(context.overviewUsdTotal({USD:'9007199254740993.01'},fx).amount,'9007199254740993.01');
assert.equal(context.overviewUsdTotal({CAD:'0.00'},fx).amount,'0.00');
assert.equal(context.overviewUsdTotal({},fx).amount,null);
assert.equal(context.overviewUsdTotal({JPY:'100',USD:'20'},fx).amount,null);
assert.equal(context.overviewUsdTotal({CAD:'100'},{...fx,usd_exchange_rates:{CAD:'0'}}).amount,null);
assert.equal(context.overviewUsdTotal({CAD:'100'},{...fx,usd_exchange_rates_as_of:'2000-01-01'}).status,'stale');
assert.equal(context.overviewUsdTotal({CAD:'100'},{...fx,usd_exchange_rates_as_of:'bad'}).status,'unknown');
console.log('PASS: USD consolidation, exact decimal rounding, negative/zero balances and missing/stale FX');

const rendered={};
context.document={getElementById:id=>rendered[id] ||= {textContent:'',hidden:false}};
context.state={filters:{sourceId:'',currency:''},tenant:{reconciliation:fx},amazonFinancialPositions:accountPositions};
context.filteredSources=()=>accountSources;
vm.runInContext(code.slice(code.indexOf('function formatNativeAmount('),code.indexOf('function overviewUsdTotal(')),context);
vm.runInContext(code.slice(code.indexOf('function renderAccountBalanceSummary('),code.indexOf('function renderTransactionVisibility(')),context);
context.renderAccountBalanceSummary(null);
assert.equal(rendered['account-balance-standard'].textContent,'USD 7.58 (subtotal)');
assert.equal(rendered['account-balance-deferred'].textContent,'USD 1.88 (subtotal)');
assert.equal(rendered['account-balance-funds'].textContent,'USD 0.00 (subtotal)');
assert.match(rendered['account-balance-all-accounts-note'].textContent,/1 of 3.*USD/);
console.log('PASS: Overview renders consolidated USD with partial coverage');

const euSources=[{id:'eu',name:'EU Account',seller_id:'seller-eu',marketplaces:[{id:'de',currency:'EUR'},{id:'fr',currency:'EUR'},{id:'inactive',currency:'GBP',is_participating:false}]}];
const euPositions={eu:{source_id:'eu',status:'ready',seller_central_statement_snapshots:[snapshot('eu','seller-eu','de','EUR','10.10'),snapshot('eu','seller-eu','fr','EUR','10.10')]}};
const eu=context.aggregateAccountBalances(euSources,euPositions);
assert.equal(eu.expected,1);assert.equal(eu.coverage.all_accounts,1);
assert.equal(eu.totals.standard_orders.EUR,'10.10');
assert.equal(context.aggregateAccountBalances(euSources,{}).missing[0],'EU Account (EUR)');
console.log('PASS: shared EU balances counted once, inactive markets excluded, missing account names exposed');

euPositions.eu.status='unavailable';
assert.equal(context.aggregateAccountBalances(euSources,euPositions).totals.standard_orders.EUR,'10.10');

console.log('PASS: a failed financial-position API does not discard verified captured balances');

(async()=>{
 context.state={filters:{sourceId:'',currency:''},amazonSources:euSources,amazonFinancialSnapshotIds:{},amazonFinancialPositions:{}};
 context._financialPositionRequests=new Map();
 context.fetchJson=async url=>{
  if(url.startsWith('/phase0/amazon/financial-position'))throw new Error('Temporary gateway failure');
  return {snapshot:euPositions.eu.seller_central_statement_snapshots[0]};
 };
 vm.runInContext(code.slice(code.indexOf('async function loadAmazonFinancialPosition('),code.indexOf('async function loadAmazonFinancialPositions(')),context);
 const loaded=await context.loadAmazonFinancialPosition('eu');
 assert.equal(loaded.status,'unavailable');
 assert.equal(loaded.seller_central_statement_snapshots.length,2);
 assert.equal(context.aggregateAccountBalances(euSources,context.state.amazonFinancialPositions).totals.standard_orders.EUR,'10.10');
 console.log('PASS: loader fetches captured balances independently after API errors');
 const requested=[];
 context.state.amazonSources=[{id:'connected',enabled:true,status:'Connected'},{id:'failed',enabled:true,status:'Sync failed'},{id:'disabled',enabled:false,status:'Connected'}];
 context.loadAmazonFinancialPosition=async id=>requested.push(id);
 context.renderSafely=()=>{};
 context.renderSourceOverview=()=>{};
 context.renderTreasuryOverview=()=>{};
 vm.runInContext(code.slice(code.indexOf('async function loadAmazonFinancialPositions('),code.indexOf('window.addEventListener("hashchange"')),context);
 await context.loadAmazonFinancialPositions();
 assert.deepEqual(requested,['connected','failed']);
 console.log('PASS: enabled accounts retain captured balance loading despite failed API sync');

})().catch(error=>{console.error(error);process.exitCode=1});
