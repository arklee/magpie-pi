import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,rm,readFile,stat} from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import extension from "../extension/index";
import {normalizeContext} from "@earendil-works/pi-ai/utils/transcript";
// This suite runs under Bun. Use that executable for all fixture hosts.
const previousBun=process.env.MAGPIE_PI_BUN;
before(()=>{process.env.MAGPIE_PI_BUN=process.execPath});
after(()=>{if(previousBun===undefined)delete process.env.MAGPIE_PI_BUN;else process.env.MAGPIE_PI_BUN=previousBun});
test("first launch creates private config without starting a host",async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),"magpie-first-"));
 const state=path.join(root,"new-state");
 const previous=process.env.MAGPIE_PI_STATE;
 process.env.MAGPIE_PI_STATE=state;
 try{
  let start:any,command:any;
  const commands:Record<string,any>={};
  const api={registerCommand(name:string,definition:any){commands[name]=definition;if(name==="magpie-plugins")command=definition;},registerProvider(){assert.fail("no providers configured")},on(event:string,fn:any){assert.equal(event,"session_start");start=fn}};
  await extension(api as any);
  assert.deepEqual(Object.keys(commands).sort(),["magpie-account","magpie-plugins"]);
  assert.equal(typeof command.handler,"function");
  const file=path.join(state,"config.json");
  assert.deepEqual(JSON.parse(await readFile(file,"utf8")),{plugins:[],accounts:{},opencode:{}});
  if(process.platform!=="win32")assert.equal((await stat(file)).mode&0o777,0o600);
  let message="";
  await start({}, {hasUI:true,ui:{notify(text:string){message=text}}});
  assert.ok(message.includes(file));
  await start({}, {hasUI:false});
  const original=await readFile(file,"utf8");
  await extension(api as any);
  assert.equal(await readFile(file,"utf8"),original);
  await writeFile(file,"invalid json");
  await assert.rejects(()=>extension(api as any),SyntaxError);
  assert.equal(await readFile(file,"utf8"),"invalid json");
 }finally{
  if(previous===undefined)delete process.env.MAGPIE_PI_STATE;else process.env.MAGPIE_PI_STATE=previous;
  await rm(root,{recursive:true,force:true});
 }
});
test("Pi provider delivers text and tools through its native SDK",async()=>{
 const state=await mkdtemp(path.join(os.tmpdir(),"magpie-provider-"));
 process.env.MAGPIE_PI_STATE=state;
 await writeFile(path.join(state,"config.json"),JSON.stringify({plugins:[{spec:"fixture",target:path.resolve("tests/fixture.mjs")}]}));
 let provider:any,shutdown:any;
 try{
 await extension({registerCommand(){},registerProvider(p:any){provider=p},on(_e:any,f:any){shutdown=f}} as any);
 assert.equal(provider.id,"magpie-fixture");
 await provider.auth.apiKey.login({signal:new AbortController().signal,prompt:async(p:any)=>p.type==="select"?"0":"fixture-code",notify(){}});
 assert.equal(await provider.auth.apiKey.resolve({}),undefined);
 assert.deepEqual(await provider.auth.apiKey.resolve({credential:{type:"api_key",key:"plugin-owned"}}),{auth:{apiKey:"plugin-owned"}});
 assert.equal(await provider.auth.apiKey.resolve({credential:undefined}),undefined);
 const model=provider.getModels()[0];
 for(const content of ["hello","tool"]){
  const stream=provider.streamSimple(model,normalizeContext({messages:[{role:"user",content,timestamp:Date.now()}]}),{});
  const result=await stream.result();
  assert.notEqual(result.stopReason,"error",result.errorMessage);
  assert.equal(result.content[0].type,content==="tool"?"toolCall":"text");
 }
 }finally{await shutdown?.();delete process.env.MAGPIE_PI_STATE;await new Promise(r=>setTimeout(r,100));await rm(state,{recursive:true,force:true})}
});

test("failed plugin initialization leaves manager accessible and notifies on session start",async()=>{
 const state=await mkdtemp(path.join(os.tmpdir(),"magpie-broken-"));
 const previous=process.env.MAGPIE_PI_STATE;
 process.env.MAGPIE_PI_STATE=state;
 try{
  await writeFile(path.join(state,"config.json"),JSON.stringify({plugins:[{spec:"broken",target:path.join(state,"missing.mjs")}]}));
  let command:any;const events:Record<string,any>={};
  await extension({registerCommand(name:any,c:any){if(name==="magpie-plugins")command=c},registerProvider(){assert.fail("broken provider")},on(event:any,fn:any){events[event]=fn}} as any);
  assert.equal(typeof command.handler,"function");
  let notice="";
  const ctx={hasUI:true,ui:{notify(text:string){notice=text}}};
  await events.session_start({},ctx);
  assert.ok(notice.includes("/magpie-plugins"));
  await command.handler("list",ctx);
  assert.ok(notice.includes("broken"));
  await events.session_shutdown();
 }finally{
  if(previous===undefined)delete process.env.MAGPIE_PI_STATE;else process.env.MAGPIE_PI_STATE=previous;
  await rm(state,{recursive:true,force:true});
 }
});

test("embedding API starts the host once and returns working providers",async()=>{
 const {startMagpie}=await import("../extension/embed.mjs");
 const root=await mkdtemp(path.join(os.tmpdir(),"magpie-embed-"));
 try{
  const empty=await startMagpie({state:path.join(root,"empty")});
  assert.deepEqual([empty.providers,empty.errors],[[],[]]);
  assert.deepEqual(JSON.parse(await readFile(path.join(root,"empty","config.json"),"utf8")).plugins,[]);
  assert.equal(empty.multiAccount,true);
  assert.deepEqual(await empty.listProviders(),[]);
  assert.throws(()=>empty.accountProvider("magpie-fixture@work"),/not running/);
  await assert.rejects(()=>empty.signOut("magpie-fixture"),/not running/);
  await empty.close();

  const badState=path.join(root,"bad");
  await import("node:fs/promises").then(fs=>fs.mkdir(badState));
  await writeFile(path.join(badState,"config.json"),JSON.stringify({plugins:[{spec:"broken",target:path.join(badState,"missing.mjs")}]}));
  const bad=await startMagpie({state:badState});
  assert.equal(bad.providers.length,0);
  assert.equal(bad.errors.length,1);
  await bad.close();
  await bad.close();

  const state=path.join(root,"fixture");
  await import("node:fs/promises").then(fs=>fs.mkdir(state));
  await writeFile(path.join(state,"config.json"),JSON.stringify({plugins:[{spec:"fixture",target:path.resolve("tests/fixture.mjs")}]}));
  const host=await startMagpie({state});
  try{
   assert.deepEqual(host.errors,[]);
   assert.deepEqual(host.accounts(),[{providerId:"magpie-fixture",name:"Fixture",usage:true,checkin:true}]);
   const provider:any=host.providers[0];
   assert.equal(provider.id,"magpie-fixture");
   await provider.auth.apiKey.login({signal:new AbortController().signal,prompt:async(p:any)=>p.type==="select"?"0":"fixture-code",notify(){}});
   assert.equal(host.multiAccount,true);
   for(const id of ["magpie-missing@work","magpie-fixture@BAD","magpie-fixture@","magpie-fixture@toolong12345678901","magpie-fixture"])
    assert.throws(()=>host.accountProvider(id));
   const extra:any=host.accountProvider("magpie-fixture@work");
   assert.equal(await extra.auth.apiKey.resolve({}),undefined);
   await extra.auth.apiKey.login({signal:new AbortController().signal,prompt:async(p:any)=>p.type==="select"?"2":"extra-session-token",notify(){}});
   assert.deepEqual(await extra.auth.apiKey.resolve({}),{auth:{apiKey:"plugin-owned"}});
   const current=await host.listProviders();
   assert.deepEqual(current.map(p=>p.id),["magpie-fixture","magpie-fixture@work"]);
   assert.deepEqual(host.accounts().map(p=>p.providerId),current.map(p=>p.id));
   assert.equal((await host.usage(extra.id)).plan,"Pro");
   assert.equal((await host.checkin(extra.id)).outcome,"claimed");
   await host.signOut(extra.id);
   assert.deepEqual((await host.listProviders()).map(p=>p.id),["magpie-fixture"]);
   const usage=await host.usage("magpie-fixture");
   assert.equal(usage.plan,"Pro");
   assert.equal(usage.balance,"380 credits");
   assert.equal(usage.windows[0]?.display,"120 / 500 credits");
   const checkin=await host.checkin("magpie-fixture");
   assert.deepEqual({outcome:checkin.outcome,credit:checkin.credit,streak:checkin.streak},{outcome:"claimed",credit:50,streak:3});
   const stream=provider.streamSimple(provider.getModels()[0],normalizeContext({messages:[{role:"user",content:"hello",timestamp:Date.now()}]}),{});
   const result=await stream.result();
   assert.notEqual(result.stopReason,"error",result.errorMessage);
  }finally{await host.close();}
  const singleState=path.join(root,"single");
  await import("node:fs/promises").then(fs=>fs.mkdir(singleState));
  const singlePlugin=path.join(singleState,"single.mjs");
  await writeFile(singlePlugin,`import fixture from ${JSON.stringify(new URL("./fixture.mjs",import.meta.url).href)}; export default async input=>{const p=await fixture(input);p.auth.single=true;return p}`);
  await writeFile(path.join(singleState,"config.json"),JSON.stringify({plugins:[{spec:"single-fixture",target:singlePlugin}]}));
  const singleHost=await startMagpie({state:singleState});
  try {
   assert.deepEqual(singleHost.errors,[]);
   assert.equal(singleHost.providers[0].magpie.multiAccount,false);
   assert.throws(()=>singleHost.accountProvider("magpie-fixture@work"),/single account/);
  }finally{await singleHost.close();}
  assert.equal(process.env.MAGPIE_PI_EMBEDDED,"1");
 }finally{delete process.env.MAGPIE_PI_EMBEDDED;await new Promise(r=>setTimeout(r,100));await rm(root,{recursive:true,force:true})}
});

test("the Pi extension stays inactive in a process that embeds magpie",async()=>{
 const previous=process.env.MAGPIE_PI_EMBEDDED;
 process.env.MAGPIE_PI_EMBEDDED="1";
 try{
  await extension({registerCommand(){assert.fail("no command")},registerProvider(){assert.fail("no provider")},on(){assert.fail("no handlers")}} as any);
 }finally{if(previous===undefined)delete process.env.MAGPIE_PI_EMBEDDED;else process.env.MAGPIE_PI_EMBEDDED=previous;}
});

test("API sign-in keeps separate API key prompt for non-secret prompts and skips it for password prompts",async()=>{
 const state=await mkdtemp(path.join(os.tmpdir(),"magpie-api-prompts-"));
 const previous=process.env.MAGPIE_PI_STATE;
 process.env.MAGPIE_PI_STATE=state;
 let provider:any,shutdown:any;
 try{
  await writeFile(path.join(state,"config.json"),JSON.stringify({plugins:[{spec:"fixture",target:path.resolve("tests/fixture.mjs")}]}));
  await extension({registerCommand(){},registerProvider(p:any){provider=p},on(_e:any,f:any){shutdown=f}} as any);

  const askedNonSecret:string[]=[];
  await provider.auth.apiKey.login({
   signal:new AbortController().signal,
   notify(){},
   prompt:async(p:any)=>{
    askedNonSecret.push(p.message);
    if(p.message==="Sign-in method")return "1";
    if(p.message==="Endpoint")return "default";
    if(p.message==="User ID")return "u-42";
    if(p.message==="API key")return "sk-separate";
    throw new Error("unexpected prompt: "+p.message);
   }
  });
  assert.deepEqual(askedNonSecret,["Sign-in method","Endpoint","User ID","API key"]);

  const askedSecret:string[]=[];
  await provider.auth.apiKey.login({
   signal:new AbortController().signal,
   notify(){},
   prompt:async(p:any)=>{
    askedSecret.push(p.message);
    if(p.message==="Sign-in method")return "2";
    if(p.message==="Session token")return "tok-inline";
    throw new Error("unexpected prompt: "+p.message);
   }
  });
  assert.deepEqual(askedSecret,["Sign-in method","Session token"]);

  const stored=JSON.parse(await readFile(path.join(state,"plugin-auth.json"),"utf8"));
  const accounts=Object.values(stored) as any[];
  assert.deepEqual(accounts.map(a=>({key:a.key,metadata:a.metadata})),[
   {key:"tok-inline",metadata:undefined}
  ]);
 }finally{
  await shutdown?.();
  if(previous===undefined)delete process.env.MAGPIE_PI_STATE;else process.env.MAGPIE_PI_STATE=previous;
  await new Promise(r=>setTimeout(r,100));
  await rm(state,{recursive:true,force:true});
 }
});


test("providers pin auth and fetch, filter account models and refresh their own account",async()=>{
 const {createProviders}=await import("../extension/providers.mjs");
 const model=(id:string)=>({id,npm:"@ai-sdk/openai-compatible",url:"https://fixture.invalid/v1"});
 let row:any={id:"x",name:"X",single:false,signedIn:true,methods:[{type:"api",label:"Key"}],models:[model("a"),model("b")],accounts:[{key:"x#work",hint:"work",models:["b"]},{key:"x#all",accountId:"All"}]};
 const calls:any[]=[];
 const bridge={call:async(method:string,params:any)=>{
  calls.push({method,params});
  if(method==="providers")return [row];
  if(method==="apiKey"){row={...row,accounts:[...row.accounts.filter((a:any)=>a.key!==params.account),{key:params.account,accountId:"New"}]};return {ok:true}}
  return {};
 },fetch:(...args:any[])=>{calls.push({method:"fetch",args});return async()=>new Response("data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}})}};
 const providers=await createProviders(bridge,{accounts:{x:"x#work"}},"unused",[row,{...row,id:"single",single:true,accounts:[]}]);
 const [base,extra,all,single]=providers;
 assert.deepEqual(providers.map(p=>p.id),["magpie-x","magpie-x@work","magpie-x@all","magpie-single"]);
 assert.equal(single.magpie.multiAccount,false);
 assert.deepEqual(base.magpie,{base:"magpie-x",account:"x",label:"",multiAccount:true});
 assert.equal(await base.auth.apiKey.resolve({credential:{key:"plugin-owned"}}),undefined);
 assert.deepEqual(await extra.auth.apiKey.resolve({}),{auth:{apiKey:"plugin-owned"}});
 assert.deepEqual(extra.getModels().map(m=>[m.id,m.provider]),[["b","magpie-x@work"]]);
 assert.deepEqual(all.getModels().map(m=>m.id),["a","b"]);
 await base.auth.apiKey.login({prompt:async(p:any)=>p.type==="select"?"0":"secret",notify(){}});
 assert.equal(calls.find(c=>c.method==="apiKey").params.account,"x");
 assert.deepEqual(await base.auth.apiKey.resolve({credential:{key:"plugin-owned"}}),{auth:{apiKey:"plugin-owned"}});
 assert.equal(await base.auth.apiKey.resolve({}),undefined);
 await extra.streamSimple(extra.getModels()[0],normalizeContext({messages:[]}),{}).result();
 assert.deepEqual(calls.find(c=>c.method==="fetch").args,["x","x#work","@ai-sdk/openai-compatible","b"]);
 row={...row,accounts:[{key:"x#work",accountId:"Changed",models:["a"]}]};
 await extra.refreshModels({allowNetwork:true,publish:async({update}:any)=>update()});
 assert.equal(extra.magpie.label,"Changed");
 assert.deepEqual(extra.getModels().map(m=>m.id),["a"]);
 row={...row,accounts:[]};
 await extra.refreshModels({allowNetwork:true,publish:async({update}:any)=>update()});
 assert.equal(await extra.auth.apiKey.resolve({}),undefined);
});

test("extra OAuth sign-in pins authorize to its slot",async()=>{
 const {createProviders}=await import("../extension/providers.mjs");
 const row={id:"x",methods:[{type:"oauth",label:"OAuth"}],models:[],accounts:[{key:"x#work"}]};
 const calls:any[]=[];
 const bridge={call:async(method:string,params:any)=>{
  calls.push({method,params});
  if(method==="providers")return [row];
  if(method==="authorize")return {ok:true,session:42,method:"code"};
  if(method==="callback")return {ok:true};
  return {};
 }};
 const [,extra]=await createProviders(bridge,{},"unused",[row]);
 assert.deepEqual(await extra.auth.apiKey.login({prompt:async(p:any)=>p.type==="select"?"0":"code",notify(){}}),{type:"api_key",key:"plugin-owned"});
 assert.deepEqual(calls.find(c=>c.method==="authorize").params,{provider:"x",account:"x#work",method:0,inputs:{}});
 assert.deepEqual(calls.find(c=>c.method==="callback").params,{session:42,code:"code"});
});
