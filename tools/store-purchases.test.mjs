import {EventEmitter} from "node:events";import {test} from "vitest";import assert from "node:assert/strict";import {createRequire} from "node:module";
const {storePurchases}=createRequire(import.meta.url)("../apps/desktop/electron/store-purchases.cjs");
test("Store purchase binds the authenticated account and finishes only after server verification",async()=>{
 const iap=new EventEmitter(),product="com.microcis.shiproom.team.monthly",finished=[];let ok=false,username;
 Object.assign(iap,{canMakePayments:()=>true,getProducts:async()=>[{productIdentifier:product}],purchaseProduct:async(_id,o)=>{username=o.username;return true;},finishTransactionByDate:d=>finished.push(d)});
 const action=storePurchases(iap,{apple:async r=>{if(r==="apple-token")return {token:"account-uuid"};if(!ok)throw Error("offline");},action:async()=>({})},()=>{});
 await action("buy");assert.equal(username,"account-uuid");iap.emit("transactions-updated",{},[{payment:{productIdentifier:product},transactionIdentifier:"123",transactionDate:"date",transactionState:"purchased"}]);
 await new Promise(r=>setImmediate(r));assert.deepEqual(finished,[]);ok=true;await action("status");assert.deepEqual(finished,["date"]);
});
