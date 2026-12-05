// Embedding API for hosts that run Pi through its SDK with one shared model runtime across
// sessions (for example a GUI backend). The Pi extension starts one plugin host per Pi process
// and registers providers per session; an embedder instead starts the host once, registers the
// returned providers in its own runtime, and restarts the host to apply plugin changes.
//
//   import {startMagpie, PluginManager} from "magpie-pi/embed";
//   const magpie = await startMagpie();
//   for (const provider of magpie.providers) modelRuntime.registerProvider(provider.id, provider);
//   ...
//   await magpie.close();
import {accountFeatures,noAccountFeatures,providerTarget} from "./accounts.mjs";
import {bunReady as ready,ensureBun} from "./bun.mjs";
import {PluginManager} from "./plugins.mjs";
import {createAccountProvider,createProviders,defaultState,initPlugins,loadConfig,startBridge} from "./providers.mjs";

export {formatCheckin,formatUsage,untilText} from "./accounts.mjs";
export {PluginManager,parse} from "./plugins.mjs";
export {BUN_VERSION,MIN_SYSTEM_BUN,findBun,bunDownloadBase,bunMirrors} from "./bun.mjs";

export function prepareBun({state=defaultState(),mirror,onProgress}={}){
 return ensureBun(state,{mirror,onProgress});
}

export function bunReady({state=defaultState()}={}){
 return ready(state);
}

export {defaultState} from "./providers.mjs";

/**
 * Start magpie: mark the process as embedding (MAGPIE_PI_EMBEDDED=1, which keeps the Pi extension
 * inactive in it), clean up deferred plugin deletions, read the config, start the plugin host and build
 * Pi provider definitions. Never throws for configuration or plugin problems: they are returned in
 * `errors` (with no providers) so the embedder keeps working; `close()` is always safe to call.
 *
 * @param {{state?: string, bun?: string, mirror?: string}} [options] The bun option overrides the downloaded Bun executable.
 * @returns {Promise<import("./embed.d.ts").MagpieHost>}
 */
export async function startMagpie(options={}){
 // The Pi extension, if also installed (any source), stays inactive in this process.
 process.env.MAGPIE_PI_EMBEDDED="1";
 const state=options.state||defaultState();
 const none=async()=>{};
 const empty=(configPath,errors)=>(
  {state,configPath,providers:[],...noAccountFeatures,errors,close:none}
 );
 await new PluginManager(state).cleanup();
 let loaded;
 try {loaded=await loadConfig(state);}
 catch(e){return empty("",[String(e)]);}
 const {config,configPath}=loaded;
 if(config.plugins.length===0)return empty(configPath,[]);
 let bridge;
 try {bridge=await startBridge(state,options.bun,options.mirror);}
 catch(e){return empty(configPath,[String(e)]);}
 const close=()=>bridge.close().then(()=>undefined);
 try {
  let rows=await initPlugins(bridge,config,state);
  return {state,configPath,providers:await createProviders(bridge,config,state,rows),multiAccount:true,
   usage:(id,options)=>accountFeatures(bridge,config,rows).usage(id,options),
   checkin:(id,options)=>accountFeatures(bridge,config,rows).checkin(id,options),
   signOut:id=>accountFeatures(bridge,config,rows).signOut(id),
   accounts:()=>accountFeatures(bridge,config,rows).accounts(),
   accountProvider:providerId=>{
    const {row,account}=providerTarget(rows,providerId);
    if(row.single===true)throw new Error("This plugin supports only a single account");
    if(account===row.id)throw new Error("An extra account provider id is required");
    return createAccountProvider(bridge,row,account);
   },
   listProviders:async()=>{
    rows=await bridge.call("providers");
    return createProviders(bridge,config,state,rows);
   },errors:[],close};
 }catch(e){
  await close();
  return empty(configPath,[String(e)]);
 }
}

export {remaining} from "./remaining.mjs";
