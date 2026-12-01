import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMoney} from '../scripts/seller_central_statement.mjs';
for(const [currency,text,result] of [['CAD','$11,963.84','11963.84'],['USD','$42.50','42.50'],['GBP','£1,234.56','1234.56'],['EUR','€1,234.56','1234.56'],['JPY','¥1,234','1234.00'],['INR','₹1,23,456.78','123456.78'],['BRL','R$1,234.56','1234.56'],['MXN','MX$1,234.56','1234.56']])test(currency,()=>assert.equal(parseMoney(text,currency),result));
test('rejects another currency symbol',()=>assert.throws(()=>parseMoney('£12.50','CAD')));
test('rejects decimal-comma ambiguity',()=>assert.throws(()=>parseMoney('€1.234,56','EUR')));
test('rejects a combined pair of amounts',()=>assert.throws(()=>parseMoney('$12.00 $15.00','CAD')));
test('negative native amount',()=>assert.equal(parseMoney('-$12.34','CAD'),'-12.34'));
