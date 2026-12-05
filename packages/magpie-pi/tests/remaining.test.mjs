import {test} from "node:test";
import assert from "node:assert/strict";
import {remaining} from "../extension/embed.mjs";
const usage=(...windows)=>({windows,error:"",signIn:""});
const empty={fraction:null,balance:null,unit:"",onCredits:false,exhausted:false};
test("unknown, clamp, minimum and immutability",()=>{
 assert.deepEqual(remaining(usage({used:null}),"m"),empty);
 const input=usage(Object.freeze({used:-10}),Object.freeze({used:60}));
 Object.freeze(input.windows);Object.freeze(input);
 assert.deepEqual(remaining(input,"m"),{...empty,fraction:0.4});
 assert.equal(remaining(usage({used:120}),"m").fraction,0);
});
test("only windows counting this model, aside excluded",()=>{
 assert.deepEqual(remaining(usage({used:100,aside:true},{used:100,model:"claude"},{used:100,models:["other"]},{used:100,notModels:["m"]}),"m"),empty);
 assert.equal(remaining(usage({used:50,models:["M@256k"]}),"m").fraction,0.5);
 assert.equal(remaining(usage({used:50,models:["M"]}),"m@256k").fraction,0.5);
 assert.equal(remaining(usage({used:50,models:["m@500k"]}),"m@256k").fraction,null);
 assert.equal(remaining(usage({used:50,models:["m"],notModels:["m"]}),"m").fraction,0.5);
});
test("credits continue but another hard limit still exhausts",()=>{
 assert.deepEqual(remaining(usage({used:100,credits:true}),"m"),{...empty,fraction:0,onCredits:true});
 assert.equal(remaining(usage({used:100,credits:true},{used:100}),"m").exhausted,true);
});
test("wallet minimum carries unit; zero stops; expiry is display only",()=>{
 assert.deepEqual(remaining(usage({balance:20,unit:"USD"},{balance:5,unit:"points",outlasts:3,runsOut:2}),"m"),{...empty,balance:5,unit:"points"});
 assert.equal(remaining(usage({balance:0}),"m").exhausted,true);
 assert.deepEqual(remaining(usage({balance:0,aside:true}),"m"),empty);
});
test("usage errors and expired sign-in stop the account",()=>{
 assert.equal(remaining({...usage(),error:"failed"},"m").exhausted,true);
 assert.equal(remaining({...usage(),signIn:"expired"},"m").exhausted,true);
});
