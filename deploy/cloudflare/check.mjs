import test from "node:test";
import assert from "node:assert/strict";
import worker, { SwarmProbe } from "./worker.mjs";
const call = (path, method, env) => worker.fetch(new Request("https://example.org/swarm-home/" + path, {
  method, headers: {Authorization: "Bearer sentinel"}
}), env);
const bind = stub => ({ PROBE: { idFromName: name => name, get: () => stub } });
test("health requires a storage read and disclaims admission", async () => {
  let reads = 0;
  const env = bind(new SwarmProbe({storage:{get:async key=>{
    assert.equal(key,"preflight"); reads++;
  }}}));
  const r = await call("health","GET",env);
  assert.equal(r.status,200);
  assert.equal(reads,1);
  assert.deepEqual(await r.json(),{ok:true,mode:"preflight",acceptingWork:false});
  assert.equal(r.headers.get("cache-control"),"no-store");
});
for (const [label,env] of [
  ["no binding",{}],
  ["storage failure",bind(new SwarmProbe({storage:{get:async()=>{throw Error("sentinel")}}}))],
  ["unexpected status",bind({fetch:async()=>new Response("sentinel")})]
]) test(label,async()=>{
  const r=await call("health","GET",env);
  assert.equal(r.status,503); assert.doesNotMatch(await r.text(),/sentinel/);
});
for (const [path,method,status] of [["events","POST",503],["events","GET",404],
 ["health","POST",404],["health/extra","GET",404],["events","OPTIONS",404]])
  test(method+" "+path,async()=>{
    const r=await call(path,method,{});
    assert.equal(r.status,status); assert.doesNotMatch(await r.text(),/sentinel/);
  });
