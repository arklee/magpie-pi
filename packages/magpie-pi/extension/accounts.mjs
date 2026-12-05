// Account features of plugin providers: magpie's own `auth.usage` (plan, quota windows, resets, balance)
// and `auth.checkin` (daily check-in) hooks, which OpenCode ignores. Shared by the Pi extension
// (/magpie-account) and the embedding API (embed.mjs).

const PREFIX="magpie-";
const SLOT=/^[a-z0-9]{1,16}$/;

/** Base rows are always present; only valid extra host keys become Pi providers. */
export function accountEntries(rows){
 return rows.flatMap(row=>[{row,account:row.id},...(row.accounts||[])
  .filter(a=>a.key.startsWith(row.id+"#")&&SLOT.test(a.key.slice(row.id.length+1)))
  .map(a=>({row,account:a.key}))]);
}

export function providerTarget(rows,providerId){
 const row=rows.find(r=>providerId===PREFIX+r.id||providerId.startsWith(PREFIX+r.id+"@"));
 if(!row)throw new Error(`Unknown magpie provider: ${providerId}`);
 const slot=providerId.slice((PREFIX+row.id).length+1);
 const extra=providerId!==PREFIX+row.id;
 if(extra&&!SLOT.test(slot))throw new Error("Invalid magpie account slot");
 return {row,account:row.id+(extra?"#"+slot:"")};
}

/** Account hooks always target the provider's exact host key, ignoring legacy config.accounts. */
export function accountFeatures(bridge,config,rows){
 const target=(providerId,feature)=>{
  const {row,account}=providerTarget(rows,providerId);
  if(feature&&row[feature]!==true)throw new Error(`${row.name||row.id}'s plugin doesn't ${feature==="usage"?"report its usage":"check in"}`);
  return {provider:row.id,account};
 };
 return {
  accounts:()=>accountEntries(rows).map(({row:r,account})=>({providerId:PREFIX+account.replace("#","@"),name:r.name||r.id,usage:r.usage===true,checkin:r.checkin===true})),
  usage:async(providerId,{signal}={})=>bridge.call("usage",target(providerId,"usage"),signal),
  checkin:async(providerId,{signal}={})=>bridge.call("checkin",target(providerId,"checkin"),signal),
  signOut:async(providerId)=>bridge.call("signOut",target(providerId)),
 };
}

/** The account features with no plugin host running. */
export const noAccountFeatures={
 multiAccount:true,
 accounts:()=>[],
 listProviders:async()=>[],
 accountProvider:()=>{throw new Error("The magpie plugin host is not running")},
 signOut:async()=>{throw new Error("The magpie plugin host is not running")},
 usage:async()=>{throw new Error("The magpie plugin host is not running")},
 checkin:async()=>{throw new Error("The magpie plugin host is not running")},
};

/** "in 3d 4h" / "in 25m" from now until an ISO time (or `secs` seconds), "" when unknown or past. */
export function untilText(iso,secs=0,now=Date.now()){
 const t=iso?Date.parse(iso):secs>0?now+secs*1000:NaN;
 if(!Number.isFinite(t)||t<=now)return "";
 const m=Math.round((t-now)/60000),d=Math.floor(m/1440),h=Math.floor((m%1440)/60),min=m%60;
 return "in "+(d?`${d}d${h?` ${h}h`:""}`:h?`${h}h${min?` ${min}m`:""}`:`${Math.max(1,min)}m`);
}

/** Plain-text lines describing a usage read (the host's normalized `usage` result). */
export function formatUsage(u,now=Date.now()){
 const lines=[];
 const head=[u.plan&&`Plan: ${u.plan}`,u.user&&`Account: ${u.user}`,u.until&&`${u.renew==="auto"?"Renews":"Ends"} ${u.until.slice(0,10)}`].filter(Boolean);
 if(head.length)lines.push(head.join(" · "));
 for(const w of u.windows??[]){
  const amount=w.display||(w.used!=null?`${Math.round(w.used)}% used`:w.balance!=null?`${w.balance} ${w.unit||""} left`.trim():"");
  const reset=untilText(w.resetsAt,w.resetSecs,now);
  lines.push(`${w.name||"Usage"}: ${amount||"unknown"}${reset?` · resets ${reset}`:""}`);
 }
 if(u.balance)lines.push(`Balance: ${u.balance}`);
 if(u.resets?.count)lines.push(`Rate-limit resets available: ${u.resets.count}`);
 if(u.error)lines.push(`Error: ${u.error}`);
 return lines.length?lines:["The plugin reported no usage"];
}

/** A one-line description of a check-in result. */
export function formatCheckin(r){
 const extra=[r.credit?`+${r.credit} credits`:"",r.streak?`${r.streak}-day streak`:""].filter(Boolean).join(", ");
 const text={
  claimed:"Checked in",done:"Already checked in today",ineligible:"This account can't take part in check-in",
  inactive:"No check-in is running",captcha:"The vendor asks for a captcha; check in in its own app",failed:"Check-in failed",
 }[r.outcome]??"Check-in failed";
 return text+(extra?` (${extra})`:"")+(r.message?`: ${r.message}`:"");
}

/** Interactive /magpie-account: pick a signed-in provider, show its usage, offer a check-in. */
export async function accountMenu(features,ctx){
 const signedIn=id=>ctx.modelRegistry?.getProviderAuthStatus?.(id)?.configured===true;
 const list=features.accounts().filter(a=>(a.usage||a.checkin)&&signedIn(a.providerId));
 if(!list.length){ctx.ui.notify("No signed-in magpie plugin provider reports usage or checks in. Sign in with /login first.","info");return}
 let account=list[0];
 if(list.length>1){
  const name=await ctx.ui.select("Magpie account",list.map(a=>`${a.name} (${a.providerId})`));
  account=list.find(a=>`${a.name} (${a.providerId})`===name);
  if(!account)return;
 }
 if(account.usage){
  try {ctx.ui.notify(`${account.name}\n${formatUsage(await features.usage(account.providerId)).join("\n")}`,"info");}
  catch(e){ctx.ui.notify(`${account.name}: ${e instanceof Error?e.message:String(e)}`,"error");}
 }
 if(!account.checkin)return;
 if(!await ctx.ui.confirm(`Check in to ${account.name}?`,"Claims the vendor's daily check-in for this account."))return;
 try {ctx.ui.notify(formatCheckin(await features.checkin(account.providerId)),"info");}
 catch(e){ctx.ui.notify(`Check-in failed: ${e instanceof Error?e.message:String(e)}`,"error");}
}

/** Register /magpie-account; `features()` returns the running host's account features. */
export function registerAccounts(pi,features){
 pi.registerCommand("magpie-account",{
  description:"Show magpie plugin account usage and check in",
  handler:async(_args,ctx)=>{if(ctx.hasUI)await accountMenu(features(),ctx)},
 });
}
