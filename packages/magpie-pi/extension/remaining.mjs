// Interpret routing allowance only; expiry/outlasts describe when credits lapse, not how much is left.
const bare=id=>id.includes("@")?id.slice(0,id.lastIndexOf("@")):id;
function listed(list,model){
 model=model.toLowerCase();
 return list.some(value=>{
  const id=value.toLowerCase();
  return id===model || (bare(model)!==model?id===bare(model):bare(id)===model);
 });
}

/** @param {import("./embed.d.ts").MagpieAccountUsage} usage
 * @param {string} modelId
 * @returns {import("./embed.d.ts").MagpieRemaining} */
export function remaining(usage,modelId){
 let fraction=null,balance=null,unit="",onCredits=false;
 let exhausted=Boolean(usage.error)||usage.signIn==="expired";
 for(const window of usage.windows){
  if(window.aside)continue;
  if(window.model&&!modelId.includes(window.model))continue;
  if(window.models?.length ? !listed(window.models,modelId) : window.notModels?.length&&listed(window.notModels,modelId))continue;
  if(typeof window.used==="number"&&Number.isFinite(window.used)){
   const left=Math.max(0,Math.min(1,1-window.used/100));
   fraction=fraction===null?left:Math.min(fraction,left);
   if(window.used>=100){
    if(window.credits)onCredits=true;
    else exhausted=true;
   }
  }
  if(typeof window.balance==="number"&&Number.isFinite(window.balance)){
   if(balance===null||window.balance<balance){balance=window.balance;unit=window.unit||"";}
   if(window.balance<=0)exhausted=true;
  }
 }
 return {fraction,balance,unit,onCredits,exhausted};
}
