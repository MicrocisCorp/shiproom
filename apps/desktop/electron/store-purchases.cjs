const product="com.microcis.shiproom.team.monthly";
function storePurchases(iap,billing,open){
 const awaiting=new Map();let draining=false;
 async function drain(){
  if(draining)return;draining=true;
  try{for(const [id,t] of awaiting){
   try{await billing.apple("apple-bind",{transaction:id});iap.finishTransactionByDate(t.transactionDate);awaiting.delete(id);}
   catch{/* Signed out, offline, or different account. Leave the transaction pending for redelivery. */}
  }}finally{draining=false;}
 }
 iap.on("transactions-updated",(_event,transactions)=>{
  for(const t of transactions){
   if(t.payment?.productIdentifier!==product)continue;
   if(t.transactionState==="failed"){iap.finishTransactionByDate(t.transactionDate);continue;}
   if(["purchased","restored"].includes(t.transactionState)){
    const id=t.originalTransactionIdentifier||t.transactionIdentifier;
    if(id)awaiting.set(id,t);
   }
  }
  void drain();
 });
 return async function action(op,input){
  if(op==="portal"){await open("https://apps.apple.com/account/subscriptions");}
  else if(op==="restore"){await billing.apple("apple-token");iap.restoreCompletedTransactions();}
  else if(op==="buy"){
   const account=await billing.apple("apple-token");
   if(!iap.canMakePayments())throw Error("Purchases are unavailable on this Mac.");
   const products=await iap.getProducts([product]);if(!products.some(p=>p.productIdentifier===product))throw Error("This subscription is unavailable in your storefront.");
   if(!await iap.purchaseProduct(product,{quantity:1,username:account.token}))throw Error("Apple could not start the purchase.");
  }else{const result=await billing.action(op,input);if(op==="verify"||op==="status")await drain();return result;}
  await drain();return billing.action("status");
 };
}
module.exports={storePurchases};
