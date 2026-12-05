import {test} from "node:test";
import assert from "node:assert/strict";
import {accountEntries,providerTarget,accountFeatures,accountMenu,formatCheckin,formatUsage,noAccountFeatures,registerAccounts,untilText} from "../extension/accounts.mjs";

test("accountFeatures forwards usage and checkin for configured plugin accounts",async()=>{
 const calls=[];
 const bridge={call:async(method,params,signal)=>{calls.push({method,params,aborted:Boolean(signal?.aborted)});return {ok:method}}};
 const features=accountFeatures(bridge,{accounts:{workbuddy:"workbuddy#2"}},[
  {id:"workbuddy",name:"WorkBuddy",usage:true,checkin:true},
  {id:"plain",name:"Plain",usage:false,checkin:false},
 ]);
 assert.deepEqual(features.accounts(),[
  {providerId:"magpie-workbuddy",name:"WorkBuddy",usage:true,checkin:true},
  {providerId:"magpie-plain",name:"Plain",usage:false,checkin:false},
 ]);
 await features.usage("magpie-workbuddy");
 await features.checkin("magpie-workbuddy");
 assert.deepEqual(calls,[
  {method:"usage",params:{provider:"workbuddy",account:"workbuddy"},aborted:false},
  {method:"checkin",params:{provider:"workbuddy",account:"workbuddy"},aborted:false},
 ]);
 await assert.rejects(()=>features.usage("magpie-missing"),/Unknown magpie provider/);
 await assert.rejects(()=>features.usage("magpie-plain"),/doesn't report its usage/);
 await assert.rejects(()=>features.checkin("magpie-plain"),/doesn't check in/);
 assert.deepEqual(noAccountFeatures.accounts(),[]);
 await assert.rejects(()=>noAccountFeatures.usage("magpie-workbuddy"),/not running/);
});

test("formatUsage, untilText and formatCheckin render normalized plugin responses",()=>{
 const now=Date.parse("2026-01-01T00:00:00Z");
 assert.equal(untilText("2026-01-04T05:00:00Z",0,now),"in 3d 5h");
 assert.equal(untilText("",1500,now),"in 25m");
 assert.equal(untilText("2025-12-31T00:00:00Z",0,now),"");
 const lines=formatUsage({
  plan:"Pro",user:"alice",until:"2026-02-01T00:00:00Z",renew:"auto",balance:"380 credits",error:"",signIn:"kept",
  resets:{count:2,until:"",byWindow:false,fiveHour:0,weekly:0,team:false,each:[]},
  windows:[{name:"Monthly",used:24,display:"120 / 500 credits",resetsAt:"2026-01-04T05:00:00Z",resetSecs:0}],
 },now);
 assert.deepEqual(lines,[
  "Plan: Pro · Account: alice · Renews 2026-02-01",
  "Monthly: 120 / 500 credits · resets in 3d 5h",
  "Balance: 380 credits",
  "Rate-limit resets available: 2",
 ]);
 assert.equal(formatCheckin({outcome:"claimed",credit:50,streak:3,message:"Bonus",until:""}),"Checked in (+50 credits, 3-day streak): Bonus");
 assert.equal(formatCheckin({outcome:"done",credit:0,streak:4,message:"",until:""}),"Already checked in today (4-day streak)");
 assert.equal(formatCheckin({outcome:"captcha",credit:0,streak:0,message:"",until:""}),"The vendor asks for a captcha; check in in its own app");
});

test("accountMenu respects Pi auth status, cancellation and check-in confirmation",async()=>{
 const notes=[];
 let checkedIn=0;
 const features={
  accounts:()=>[
   {providerId:"magpie-out",name:"Signed Out",usage:true,checkin:true},
   {providerId:"magpie-a",name:"Alpha",usage:true,checkin:false},
   {providerId:"magpie-b",name:"Beta",usage:true,checkin:true},
  ],
  usage:async id=>({plan:id,until:"",renew:"",balance:"",error:"",user:"",signIn:"",resets:null,windows:[]}),
  checkin:async()=>{checkedIn++;return {outcome:"claimed",credit:10,streak:1,message:"",until:""}},
 };
 const modelRegistry={getProviderAuthStatus:id=>({configured:id!=="magpie-out"})};
 await accountMenu(features,{hasUI:true,modelRegistry:{getProviderAuthStatus:()=>({configured:false})},ui:{notify:m=>notes.push(m)}});
 assert.match(notes.pop(),/No signed-in magpie/);

 await accountMenu(features,{hasUI:true,modelRegistry,ui:{select:async()=>undefined,notify:m=>notes.push(m)}});
 assert.equal(notes.length,0);

 await accountMenu(features,{hasUI:true,modelRegistry,ui:{select:async(_t,o)=>{assert.deepEqual(o,["Alpha (magpie-a)","Beta (magpie-b)"]);return "Beta (magpie-b)"},confirm:async()=>false,notify:m=>notes.push(m)}});
 assert.equal(checkedIn,0);
 assert.match(notes.pop(),/Plan: magpie-b/);

 let registered;
 registerAccounts({registerCommand:(n,d)=>{registered={n,d}}},()=>features);
 assert.equal(registered.n,"magpie-account");
 await registered.d.handler("",{hasUI:true,modelRegistry,ui:{select:async()=>"Beta (magpie-b)",confirm:async()=>true,notify:m=>notes.push(m)}});
 assert.equal(checkedIn,1);
 assert.match(notes.pop(),/Checked in \(\+10 credits/);
});


test("account id mapping, slot validation and exact account hooks",async()=>{
 const rows=[{id:"x",name:"X",usage:true,checkin:true,accounts:[{key:"x#abc12"},{key:"x#INVALID"},{key:"other#abc"}]},{id:"single",single:true}];
 assert.deepEqual(accountEntries(rows).map(e=>e.account),["x","x#abc12","single"]);
 for(const slot of ["a","0123456789abcdef"])
  assert.equal(providerTarget(rows,"magpie-x@"+slot).account,"x#"+slot);
 for(const slot of ["","A","a-b","a#b","a@b","0123456789abcdefg"])
  assert.throws(()=>providerTarget(rows,"magpie-x@"+slot),/Invalid/);
 assert.throws(()=>providerTarget(rows,"magpie-missing@a"),/Unknown/);
 assert.equal(providerTarget(rows,"magpie-single@a").account,"single#a");
 const calls=[];
 const features=accountFeatures({call:async(...args)=>calls.push(args)},{accounts:{x:"x#ignored"}},rows);
 assert.deepEqual(features.accounts().map(a=>a.providerId),["magpie-x","magpie-x@abc12","magpie-single"]);
 await features.usage("magpie-x@abc12");
 await features.checkin("magpie-x@abc12");
 await features.signOut("magpie-x@abc12");
 assert.deepEqual(calls.map(([method,target])=>({method,...target})),[
  {method:"usage",provider:"x",account:"x#abc12"},
  {method:"checkin",provider:"x",account:"x#abc12"},
  {method:"signOut",provider:"x",account:"x#abc12"},
 ]);
 assert.deepEqual(await noAccountFeatures.listProviders(),[]);
 assert.throws(()=>noAccountFeatures.accountProvider("magpie-x@a"),/not running/);
 await assert.rejects(()=>noAccountFeatures.signOut("magpie-x"),/not running/);
});
