const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ORIGIN = "https://example.github.io";
const SCOPE = ORIGIN + "/TrainingIQ/";

function response(marker) {
  return { ok: true, type: "basic", marker, clone() { return response(marker); } };
}

function setup(fetchImpl) {
  const handlers = {};
  const storage = new Map();
  const cacheKey = (request) => new URL(typeof request === "string" ? request : request.url, SCOPE).href;
  const cacheMap = (name) => {
    if (!storage.has(name)) storage.set(name, new Map());
    return storage.get(name);
  };
  const caches = {
    async open(name) {
      const entries = cacheMap(name);
      return {
        async addAll(paths) {
          for (const item of paths) entries.set(cacheKey(item), response("precache"));
        },
        async put(request, value) { entries.set(cacheKey(request), value); },
        async match(request) { return entries.get(cacheKey(request)); },
      };
    },
    async match(request) {
      const key = cacheKey(request);
      for (const entries of storage.values()) {
        if (entries.has(key)) return entries.get(key);
      }
      return undefined;
    },
    async keys() { return [...storage.keys()]; },
    async delete(name) { return storage.delete(name); },
  };
  const self = {
    location: { origin: ORIGIN },
    registration: { scope: SCOPE },
    clients: { claim: async () => {} },
    skipWaiting() {},
    addEventListener(type, handler) { handlers[type] = handler; },
  };
  const code = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
  vm.runInNewContext(code, { self, caches, fetch: fetchImpl, URL, Response });

  function dispatch(type, request) {
    const pending = [];
    let responsePromise;
    handlers[type]({
      request,
      respondWith(value) { responsePromise = value; },
      waitUntil(value) { pending.push(value); },
    });
    return { responsePromise, done: () => Promise.all(pending) };
  }
  return { caches, dispatch, storage };
}

test("online requests refresh cached app assets", async () => {
  const env = setup(async () => response("fresh"));
  const url = SCOPE + "app.js";
  await (await env.caches.open("trainiq-privacy-v6")).put(url, response("stale"));
  const event = env.dispatch("fetch", { method: "GET", url, mode: "cors" });
  assert.equal((await event.responsePromise).marker, "fresh");
  await event.done();
  assert.equal((await env.caches.match(url)).marker, "fresh");
});

test("offline requests fall back to cached assets", async () => {
  const env = setup(async () => { throw new Error("offline"); });
  const url = SCOPE + "app.js";
  await (await env.caches.open("trainiq-privacy-v6")).put(url, response("cached"));
  const event = env.dispatch("fetch", { method: "GET", url, mode: "cors" });
  assert.equal((await event.responsePromise).marker, "cached");
});

test("offline navigation falls back to cached app shell", async () => {
  const env = setup(async () => { throw new Error("offline"); });
  await (await env.caches.open("trainiq-privacy-v6")).put("./index.html", response("shell"));
  const event = env.dispatch("fetch", { method: "GET", url: SCOPE + "another-path", mode: "navigate" });
  assert.equal((await event.responsePromise).marker, "shell");
});

test("activation deletes only older TrainingIQ caches", async () => {
  const env = setup(async () => response("ok"));
  await env.caches.open("trainiq-privacy-v2");
  await env.caches.open("trainiq-v74");
  await env.caches.open("trainiq-v2-84");
  await env.caches.open("trainiq-privacy-v4");
  await env.caches.open("trainiq-privacy-v5");
  await env.caches.open("trainiq-privacy-v6");
  await env.caches.open("another-app-v1");
  const event = env.dispatch("activate");
  await event.done();
  assert.deepEqual(await env.caches.keys(), ["trainiq-privacy-v6", "another-app-v1"]);
});

test("requests outside the TrainingIQ scope are not intercepted", () => {
  const env = setup(async () => response("ok"));
  const event = env.dispatch("fetch", { method: "GET", url: ORIGIN + "/another-app/app.js", mode: "cors" });
  assert.equal(event.responsePromise, undefined);
});

test("failed HTTP responses do not replace cached assets", async () => {
  const env = setup(async () => ({ ok: false, type: "basic", marker: "404" }));
  const url = SCOPE + "app.js";
  const event = env.dispatch("fetch", { method: "GET", url, mode: "cors" });
  assert.equal((await event.responsePromise).marker, "404");
  await event.done();
  assert.equal(await env.caches.match(url), undefined);
});

test("authentication callback query is not intercepted",()=>{const env=setup(async()=>response("ok"));const event=env.dispatch("fetch",{method:"GET",url:SCOPE+"?code=private",mode:"navigate"});assert.equal(event.responsePromise,undefined);});

test("query-bearing non-navigation requests are not intercepted",()=>{const env=setup(async()=>response("ok"));const event=env.dispatch("fetch",{method:"GET",url:SCOPE+"app.js?token=private",mode:"cors"});assert.equal(event.responsePromise,undefined);});

test("versioned public entrypoint is precached and remains available offline",async()=>{
 const env=setup(async()=>{throw Error("offline")});
 await env.dispatch("install").done();
 for(const path of ["app.js?v=pages-release-v2","styles.css?v=pages-release-v2","data/hyroxStationHistory.js","app.js?v=icu-hover-9","styles.css?v=icu-hover-9","data/v2Dashboard.js?v=icu-hover-9","app.js?v=analysis-overview-1","styles.css?v=strength-logbook-2","data/strengthLiveLog.js?v=completed-delete-1"]){
  const event=env.dispatch("fetch",{method:"GET",url:SCOPE+path,mode:"cors"});
  assert.equal((await event.responsePromise).marker,"precache");
 }
});
test("no OAuth routes, private query variants or arbitrary files are cached",async()=>{
 const env=setup(async()=>response("ok"));
 for(const path of ["oauth.html","app.js?v=pages-release-v2&token=private","unknown.json"]){
  assert.equal(env.dispatch("fetch",{method:"GET",url:SCOPE+path,mode:"cors"}).responsePromise,undefined);
 }
 const event=env.dispatch("fetch",{method:"GET",url:SCOPE+"unknown-path",mode:"navigate"});
 await event.responsePromise;await event.done();
 assert.equal(await env.caches.match(SCOPE+"unknown-path"),undefined);
});
test("offline assets never fall back to another app's cache",async()=>{
 const env=setup(async()=>{throw Error("offline")});
 const url=SCOPE+"app.js";
 await (await env.caches.open("another-app")).put(url,response("foreign"));
 const event=env.dispatch("fetch",{method:"GET",url,mode:"cors"});
 assert.equal((await event.responsePromise).type,"error");
});
test("every local app module, HTML entrypoint and versioned static import is precached",async()=>{
 const env=setup(async()=>{throw Error("offline")});
 await env.dispatch("install").done();
 for(const dir of ["data","lib"]){
  for(const name of fs.readdirSync(path.join(__dirname,"..",dir)).filter(x=>x.endsWith(".js"))){
   assert.ok(await env.caches.match(SCOPE+dir+"/"+name),dir+"/"+name);
  }
 }
 const html=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
 for(const match of html.matchAll(/(?:src|href)="\.\/(app\.js\?[^"]+|styles\.css\?[^"]+)"/g)){
  assert.ok(await env.caches.match(SCOPE+match[1]),match[1]);
 }
 const entrypoint=fs.readFileSync(path.join(__dirname,"..","app.js"),"utf8");
 for(const match of entrypoint.matchAll(/from "\.\/([^"]+\?[^"]+)"/g)){
  assert.ok(await env.caches.match(SCOPE+match[1]),match[1]);
 }
});
