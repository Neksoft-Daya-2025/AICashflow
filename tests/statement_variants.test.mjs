import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStatementCards} from '../scripts/seller_central_statement.mjs';
const cards=(labels,totals,funds,payout=[])=>[{header:'',rows:labels},{header:'Total Balance',rows:totals},{header:'Funds Available',rows:funds},{header:'Recent Payouts',rows:payout}];
test('USA keeps invoiced orders separate',()=>{
 const p=parseStatementCards(cards(['Standard Orders','Invoiced Orders','Deferred Transactions Learn more.','All Accounts'],['$7,851.30','$180.27','$10,428.34','$18,459.91'],['$7,851.30','$180.27','$0.00','$8,031.57']),'USD');
 assert.equal(p.standard_orders,'7851.30');assert.equal(p.invoiced_orders,'180.27');assert.equal(p.deferred_transactions,'10428.34');assert.equal(p.all_accounts,'18459.91');assert.equal(p.funds_available,'8031.57');
});
test('Mexico handles title case, MX$, and US payout date',()=>{
 const p=parseStatementCards(cards(['Standard Orders','Deferred Transactions Learn more.','All Accounts'],['MX$6,152.72','MX$54,182.47','MX$60,335.19'],['MX$4,036.79','MX$0.00','MX$4,036.79'],['On 11/18/2026\nMX$33,351.44']),'MXN');
 assert.equal(p.deferred_transactions,'54182.47');assert.equal(p.all_accounts,'60335.19');assert.equal(p.recent_payout,'33351.44');assert.equal(p.invoiced_orders,null);
});
test('Brazil reconciles payment methods without inventing Standard orders',()=>{
 const labels=['Visa Credit','Mastercard Credit & Other','Amex','Elo','Diners Club','Visa Debit','Mastercard Debit','Boleto','Deferred Transactions Learn more.','All Accounts'];
 const totals=['R$0.00','-R$587.66',...Array(6).fill('R$0.00'),'R$8,791.92','R$8,204.26'];
 const p=parseStatementCards(cards(labels,totals,Array(10).fill('R$0.00')),'BRL');
 assert.equal(p.standard_orders,null);assert.equal(p.deferred_transactions,'8791.92');assert.equal(p.all_accounts,'8204.26');assert.equal(p.funds_available,'0.00');
 assert.throws(()=>parseStatementCards(cards(labels,[...totals.slice(0,9),'R$8,204.27'],Array(10).fill('R$0.00')),'BRL'));
});
