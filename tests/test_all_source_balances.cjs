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
 a:{status:'ready',source_id:'a',mode:'amazon_open_balances',totals_by_currency:{CAD:'10.10',USD:'3.00'}},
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
