import assert from 'node:assert/strict';
import {parseStatementCards} from '../scripts/seller_central_statement.mjs';
const cards = [
  {header:'',rows:['Standard orders','Deferred transactions Learn more.','All Accounts']},
  {header:'Total Balance Info',rows:['$8,265.88','$47,949.30','$56,215.18']},
  {header:'Funds Available Info',rows:['$6,988.77','$0.00','$6,988.77']},
  {header:'Recent Payouts Info',rows:['On 2026-10-05 $15,721.53','','']},
];
assert.deepEqual(parseStatementCards(cards),{standard_orders:'8265.88',invoiced_orders:null,deferred_transactions:'47949.30',all_accounts:'56215.18',funds_available:'6988.77',recent_payout:'15721.53',scheduled_transfer_amount:null,scheduled_transfer_date:null});
const scheduled = structuredClone(cards);
scheduled[0].transfer_notice = 'Transfer of $6,580.57 scheduled to initiate on 2026-10-26';
assert.equal(parseStatementCards(scheduled).scheduled_transfer_amount,'6580.57');
assert.equal(parseStatementCards(scheduled).scheduled_transfer_date,'2026-10-26');
scheduled[0].transfer_notice = 'Transfer of $6,580.57 scheduled to initiate on 2026-02-30';
assert.throws(()=>parseStatementCards(scheduled),/Invalid scheduled/);
scheduled[0].transfer_notice = 'Transfer of $6,580.57 scheduled to initiate on 2026-10-26\nTransfer of $7,000.00 scheduled to initiate on 2026-10-27';
assert.throws(()=>parseStatementCards(scheduled),/Ambiguous/);
const changed = structuredClone(cards);
changed[2].rows[2] = '$0.00';
assert.equal(parseStatementCards(changed).funds_available,'0.00');
changed[1].rows[1] = '';
assert.throws(()=>parseStatementCards(changed),/exactly one/);
changed[0].rows.reverse();
assert.throws(()=>parseStatementCards(changed),/account rows changed/);
console.log('PASS: payment-card parsing and rejected ambiguous/missing rows');
