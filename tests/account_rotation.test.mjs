import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAccountScope,selectAccount} from '../scripts/account_rotation.mjs';
const target={source_id:'books',seller_id:'SELLER_EXAMPLE',seller_label:'FastMediaMX',global_account_id:'global-books',marketplace_id:'A2EUQ1WTGCTBG2',country:'Canada',currency:'CAD'};
const source={id:'books',seller_id:target.seller_id,enabled:true,marketplaces:[{id:target.marketplace_id,currency:'CAD',is_participating:true}]};
const selected={globalAccount:{id:'global-books',label:'FastMediaMX'},regionalAccount:{label:'Canada',ids:{mons_sel_mkid:'amzn1.mp.o.A2EUQ1WTGCTBG2'}}};
test('imports a verified second account',()=>assert.equal(validateAccountScope(target,source,selected).currency,'CAD'));
for(const [name,change] of [['seller',s=>s.seller_id='wrong'],['marketplace',s=>s.marketplaces[0].currency='USD'],['disabled',s=>s.enabled=false]])test('rejects '+name,()=>{const s=structuredClone(source);change(s);assert.throws(()=>validateAccountScope(target,s,selected));});
test('rejects a similarly named different global account',()=>{const s=structuredClone(selected);s.globalAccount.id='other';assert.throws(()=>validateAccountScope(target,source,s));});
test('rejects a different country',()=>{const s=structuredClone(selected);s.regionalAccount.label='Mexico';assert.throws(()=>validateAccountScope(target,source,s));});
test('recovers from account switcher even if the selected-account API has stale selection',async()=>{
 const page={url:()=> 'https://sellercentral.amazon.com/account-switcher/default/merchantMarketplace',request:{get:async()=>({ok:()=>true,json:async()=>selected})},goto:async()=>{throw new Error('SELECTION_ATTEMPTED');}};
 await assert.rejects(selectAccount(page,target),/SELECTION_ATTEMPTED/);
});
