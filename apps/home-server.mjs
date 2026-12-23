import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPlatform, loadEnv, publicUrls, rewritePublicUrls, injectPlatformScripts } from "./shared/platform.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const env = loadEnv(ROOT);
const PORT = Number(env.PORT_HOME || 3100);
const PORTS = { "short-trip": Number(env.PORT_SHORT || 3101), "long-trip": Number(env.PORT_LONG || 3102) };
const PUBLIC = publicUrls(env);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };
const platform = await createPlatform({ root: ROOT, env, moduleName: "home" });
await platform.init();

async function readBody(req) { const chunks = []; for await (const c of req) chunks.push(c); if (!chunks.length) return {}; return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
function json(res, status, data) { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(data)); }
async function moduleApi(module, pathname, options = {}, authHeaders = {}) {
  const r = await fetch(`http://127.0.0.1:${PORTS[module]}${pathname}`, { ...options, headers: { "content-type": "application/json", ...authHeaders, ...(options.headers || {}) } });
  const data = await r.json(); if (!r.ok) throw new Error(data.error || `模块请求失败 ${r.status}`); return data;
}
async function items(module, prefix, authHeaders = {}) { return (await moduleApi(module, `/api/items?prefix=${encodeURIComponent(prefix)}`, {}, authHeaders)).items.map((x) => ({ ...x, module, id: x.key.slice(prefix.length) })); }
async function allItems(prefix, authHeaders = {}) {
  const results = await Promise.all(Object.keys(PORTS).map((m) => items(m, prefix, authHeaders).catch(() => [])));
  return results.flat().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
async function activePlans(authHeaders = {}) {
  const [plans, deleted, records, shortCity, longCity] = await Promise.all([
    allItems("plan:", authHeaders),
    allItems("plan-deleted:", authHeaders),
    allItems("record:", authHeaders),
    currentCityForModule("short-trip", authHeaders),
    currentCityForModule("long-trip", authHeaders)
  ]);
  const deletedKeys = new Set(deleted.map((item) => `${item.module}:${item.id}`));
  const fallbackCities = { "short-trip": shortCity, "long-trip": longCity };
  return Promise.all(plans
    .filter((item) => !deletedKeys.has(`${item.module}:${item.id}`))
    .map(async (item) => {
      const normalized = normalizePlanValue(item.value, item.module, fallbackCities[item.module]);
      const value = await decoratePlanItinerary(item.module, normalized, item.id, authHeaders);
      return {
        ...item,
        value: { ...value, recordCompleted: hasCompletedRecord(value, records) }
      };
    }));
}
async function planTombstone(module, id, authHeaders = {}) {
  const result = await moduleApi(module, `/api/state/${encodeURIComponent(`plan-deleted:${id}`)}`, {}, authHeaders).catch(() => ({ value: null }));
  return result.value || null;
}
async function deletePlan(module, id, authHeaders = {}) {
  const deletedAt = new Date().toISOString();
  await moduleApi(module, `/api/state/${encodeURIComponent(`plan-deleted:${id}`)}`, {
    method: "PUT",
    body: JSON.stringify({ value: { id, module, deletedAt } })
  }, authHeaders);
  await moduleApi(module, `/api/state/${encodeURIComponent(`plan:${id}`)}`, { method: "DELETE" }, authHeaders);
  return { ok: true, id, module, deleted: true, deletedAt };
}
async function moveRecordToTrash(module,id,authHeaders={}){
  const recordKey=`/api/state/${encodeURIComponent(`record:${id}`)}`,trashKey=`/api/state/${encodeURIComponent(`trash-record:${id}`)}`;
  const current=await moduleApi(module,recordKey,{},authHeaders);
  if(!current.value)return {ok:true,id,module,trashed:false,missing:true};
  const trashed={...current.value,deletedAt:new Date().toISOString()};
  await moduleApi(module,trashKey,{method:"PUT",body:JSON.stringify({value:trashed})},authHeaders);
  await moduleApi(module,recordKey,{method:"DELETE"},authHeaders);
  return {ok:true,id,module,trashed:true};
}
async function restoreRecordFromTrash(module,id,authHeaders={}){
  const recordKey=`/api/state/${encodeURIComponent(`record:${id}`)}`,trashKey=`/api/state/${encodeURIComponent(`trash-record:${id}`)}`;
  const trashed=await moduleApi(module,trashKey,{},authHeaders);
  if(!trashed.value)throw new Error("垃圾桶中未找到这条记录");
  const {deletedAt,...value}=trashed.value;
  await moduleApi(module,recordKey,{method:"PUT",body:JSON.stringify({value:{...value,module,restoredAt:new Date().toISOString()}})},authHeaders);
  await moduleApi(module,trashKey,{method:"DELETE"},authHeaders);
  return {ok:true,id,module,restored:true};
}
const coords = { "三亚": [109.51,18.25], "海南": [109.51,18.25], "成都": [104.07,30.57], "四川": [104.07,30.57], "苏州": [120.58,31.30], "江苏": [120.58,31.30], "西安": [108.94,34.34], "陕西": [108.94,34.34], "杭州": [120.15,30.27], "浙江": [120.15,30.27], "上海": [121.47,31.23], "厦门": [118.09,24.48], "福建": [118.09,24.48], "北京": [116.40,39.90] };
const memoryCoordCache = new Map();
function geoText(value) { return Array.isArray(value) ? "" : String(value || "").trim(); }
function normalizedRecordValue(value = {}) {
  const city = geoText(value.city);
  const days = Array.isArray(value.dayItems) ? value.dayItems : [];
  const hasContent = Boolean(
    value.thoughts || value.feelings || value.photos?.length || value.places?.length || value.activities?.length || value.expenses?.length
    || days.some((day) => day?.thoughts || day?.feelings || day?.photos?.length || day?.places?.length || day?.activities?.length || day?.expenses?.length)
  );
  const defaultTitle = !value.title || value.title === "新的旅行记录" || value.title === "未命名旅行";
  const effectiveCity = city && value.citySource !== "manual" && defaultTitle && !hasContent ? "" : city;
  const explicitPlaces = [...new Set([
    ...(Array.isArray(value.places) ? value.places : []),
    ...days.flatMap((day) => Array.isArray(day?.places) ? day.places : [])
  ].map(geoText).filter(Boolean))];
  const visitedPlaces = explicitPlaces.length ? explicitPlaces : (effectiveCity ? [effectiveCity] : []);
  return {
    ...value,
    title: effectiveCity && defaultTitle ? `${effectiveCity} · 旅行记录` : value.title,
    city: effectiveCity,
    citySource: effectiveCity ? value.citySource : "",
    visitedPlaces
  };
}
async function currentCityForModule(module, authHeaders) {
  try {
    const data = await moduleApi(module, `/api/state/${encodeURIComponent(`${module}:weather`)}`, {}, authHeaders);
    const value = data.value || {};
    return geoText(value.snapshot?.geo?.district)
      || geoText(value.snapshot?.search?.city)
      || geoText(value.city)
      || geoText(value.snapshot?.geo?.name)
      || geoText(value.snapshot?.search?.city)
      || "";
  } catch {
    return "";
  }
}
const PLAN_STEPS = ["天气", "穿搭", "行程", "交通", "美食", "清单", "预算"];
function cleanPlanCity(value) {
  return String(value || "")
    .replace(/^.*?(省|自治区)/, "")
    .replace(/[省市]$/, "")
    .trim();
}
function cityFromPlan(value = {}) {
  for (const candidate of [value.city, value.cityName, value.destination, value.location]) {
    const city = cleanPlanCity(candidate);
    if (city && city !== "未设置" && city !== "未填写地点") return city;
  }
  const title = geoText(value.title);
  if (title.includes("·")) {
    const prefix = cleanPlanCity(title.split("·")[0]);
    if (prefix && !/^(新旅程|未命名|一日|多日)/.test(prefix)) return prefix;
  }
  return "";
}
function planDate(value) {
  const match = String(value || "").match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : "";
}
function normalizePlanValue(value = {}, module = "short-trip", fallbackCity = "") {
  const city = cityFromPlan(value)
    || cleanPlanCity(fallbackCity)
    || (module === "long-trip" ? "成都" : "杭州");
  const rawTitle = geoText(value.title);
  const suffix = rawTitle.includes("·")
    ? rawTitle.split("·").slice(1).join("·").trim()
    : "";
  const defaultSuffix = module === "long-trip" ? "多日远行" : "一日短途";
  const title = !rawTitle || rawTitle.startsWith("·") || rawTitle === "未命名旅程" || rawTitle === "新旅程规划"
    ? `${city} · ${suffix || defaultSuffix}`
    : rawTitle;
  const features = Array.isArray(value.features)
    ? [...new Set(value.features.filter((item) => PLAN_STEPS.includes(item)))]
    : [];
  const storedProgress = Math.max(0, Math.min(100, Math.round(Number(value.progress) || 0)));
  const progress = Array.isArray(value.features)
    ? Math.round(features.length / PLAN_STEPS.length * 100)
    : storedProgress;
  return {
    ...value,
    title,
    city,
    features,
    progress
  };
}
function samePlanCity(left, right) {
  const clean = (value) => String(value || "").replace(/[·\s]/g, "").replace(/^.*?(省|自治区)/, "").replace(/[省市]$/, "");
  const a = clean(left), b = clean(right);
  return Boolean(a && b && (a === b || a.includes(b) || b.includes(a)));
}
function hasCompletedRecord(plan, records) {
  const start = planDate(plan.startDate);
  return records.some((record) => {
    const value = record.value || {};
    const recordStart = planDate(value.startDate) || planDate(value.dateRange);
    return record.module === plan.module
      && value.complete === true
      && samePlanCity(plan.city, value.city)
      && (!start || !recordStart || start === recordStart);
  });
}
function hasUsableItinerary(value) {
  const days = value?.plan?.days;
  if (!Array.isArray(days)) return false;
  return days.some((day) =>
    (Array.isArray(day?.items) && day.items.length > 0)
    || (Array.isArray(day?.rows) && day.rows.some((row) => row?.type === "attraction" || row?.type === "food"))
  );
}
function itineraryRowsFromState(value) {
  const days = value?.plan?.days;
  if (!Array.isArray(days) || !days.length) return [];
  return days.map((day) => {
    const rowTitles = (Array.isArray(day?.rows) ? day.rows : [])
      .filter((row) => row && row.type !== "transport" && row.type !== "free")
      .map((row) => geoText(row.title || row.placeName))
      .filter(Boolean);
    if (rowTitles.length) return rowTitles.join(" → ");
    const names = (Array.isArray(day?.items) ? day.items : [])
      .map((item) => geoText(item?.name))
      .filter(Boolean);
    return names.join(" → ") || "自由活动";
  });
}
async function moduleStateValue(module, key, authHeaders) {
  try {
    return (await moduleApi(module, `/api/state/${encodeURIComponent(key)}`, {}, authHeaders)).value || null;
  } catch {
    return null;
  }
}
async function planItineraryState(module, id, value, authHeaders) {
  if (id) {
    const scoped = await moduleStateValue(module, `${module}:itinerary-planner:${id}`, authHeaders);
    if (hasUsableItinerary(scoped)) return scoped;
  }
  if (hasUsableItinerary(value?.itinerary)) return value.itinerary;
  if ((Array.isArray(value?.itineraryRows) ? value.itineraryRows : []).some((row) => String(row || "").trim())) return null;
  const current = await moduleStateValue(module, `${module}:itinerary-planner`, authHeaders);
  if (hasUsableItinerary(current) && samePlanCity(current.plan?.city || current.city, value?.city)) return current;
  return null;
}
async function decoratePlanItinerary(module, value, id, authHeaders, { allowLookup = true } = {}) {
  const itinerary = allowLookup
    ? await planItineraryState(module, id, value, authHeaders)
    : (hasUsableItinerary(value?.itinerary) ? value.itinerary : null);
  const generatedRows = itineraryRowsFromState(itinerary);
  const manualRows = (Array.isArray(value.itineraryRows) ? value.itineraryRows : [])
    .map((row) => String(row || "").trim())
    .filter(Boolean);
  const itineraryRows = generatedRows.length ? generatedRows : manualRows;
  const hasItinerary = Boolean(itinerary || itineraryRows.length);
  const features = (Array.isArray(value.features) ? value.features : [])
    .filter((step) => PLAN_STEPS.includes(step) && step !== "行程");
  if (hasItinerary) features.push("行程");
  const progress = Math.round(features.length / PLAN_STEPS.length * 100);
  const result = { ...value, features, progress };
  if (itinerary) result.itinerary = itinerary;
  else delete result.itinerary;
  if (itineraryRows.length) result.itineraryRows = itineraryRows;
  else delete result.itineraryRows;
  return result;
}
async function normalizedPlan(module, value, authHeaders = {}) {
  const fallbackCity = cityFromPlan(value) ? "" : await currentCityForModule(module, authHeaders);
  return normalizePlanValue(value, module, fallbackCity);
}
async function geocodeMemoryPlace(query) {
  const keyword = String(query || "").trim();
  if (!keyword) throw new Error("missing place");
  if (env.AMAP_WEB_KEY) {
    try {
      const url = new URL("https://restapi.amap.com/v3/geocode/geo");
      url.searchParams.set("address", keyword);
      url.searchParams.set("key", env.AMAP_WEB_KEY);
      const data = await (await fetch(url, { signal: AbortSignal.timeout(8000) })).json();
      const location = data.geocodes?.[0]?.location;
      if (location) {
        const [lon, lat] = location.split(",").map(Number);
        if (Number.isFinite(lon) && Number.isFinite(lat)) return { lon, lat };
      }
    } catch {}
    try {
      const url = new URL("https://restapi.amap.com/v3/place/text");
      url.searchParams.set("keywords", keyword);
      url.searchParams.set("offset", "3");
      url.searchParams.set("page", "1");
      url.searchParams.set("extensions", "base");
      url.searchParams.set("key", env.AMAP_WEB_KEY);
      const data = await (await fetch(url, { signal: AbortSignal.timeout(8000) })).json();
      const location = (data.pois || []).map((poi) => poi.location).find((value) => typeof value === "string" && value.includes(","));
      if (location) {
        const [lon, lat] = location.split(",").map(Number);
        if (Number.isFinite(lon) && Number.isFinite(lat)) return { lon, lat };
      }
    } catch {}
  }
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", keyword.replace(/市$/, ""));
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "zh");
  url.searchParams.set("format", "json");
  const data = await (await fetch(url, { signal: AbortSignal.timeout(8000) })).json();
  const item = data.results?.[0];
  if (!item) throw new Error("place not found");
  return { lon: item.longitude, lat: item.latitude };
}
async function memoryCoordinate(v, places, city, title, fallbackCity = "") {
  if (Array.isArray(v.coords) && v.coords.length === 2 && v.coords.every(Number.isFinite)) return v.coords;
  const candidates = [city, ...places, fallbackCity, String(title || "").split("·")[0]]
    .map((value) => String(value || "").trim())
    .filter((value) => value && value !== "未填写地点" && !/^新的?旅行记录$/.test(value));
  for (const candidate of candidates) {
    const quick = Object.entries(coords).find(([key]) => candidate.includes(key))?.[1];
    if (quick) return quick;
    if (memoryCoordCache.has(candidate)) return memoryCoordCache.get(candidate);
    try {
      const geo = await geocodeMemoryPlace(candidate);
      if (Number.isFinite(geo.lon) && Number.isFinite(geo.lat)) {
        const point = [geo.lon, geo.lat];
        memoryCoordCache.set(candidate, point);
        return point;
      }
    } catch {}
  }
  return null;
}
async function recordMemory(item, fallbackCity = "") {
  const v = normalizedRecordValue(item.value || {}), title = v.title || "未命名旅行", day = v.dayItems?.[0] || v.days?.[0] || {};
  const dayItems = Array.isArray(v.dayItems) ? v.dayItems : [];
  const photos = [...new Set([...(Array.isArray(v.photos) ? v.photos : []), ...dayItems.flatMap((entry) => Array.isArray(entry.photos) ? entry.photos : [])])].filter(Boolean);
  const places = [...new Set([...(Array.isArray(v.places) ? v.places : []), ...(Array.isArray(v.visitedPlaces) ? v.visitedPlaces : []), ...dayItems.flatMap((entry) => Array.isArray(entry.places) ? entry.places : [])])].filter(Boolean);
  const city = geoText(v.city) || places[0] || geoText(fallbackCity) || "未填写地点";
  const point = await memoryCoordinate(v, places, city, title, fallbackCity);
  return { id:item.id, module:item.module, name:title, city, coord:point, date:v.dateRange || v.startDate || day.date || "", mood:v.mood || day.mood || "😊 开心", quote:v.thoughts || v.feelings || day.thoughts || day.feelings || "这一段旅程还没有写下感受。", places, photos, count:`${photos.length || v.photoCount || 0} 张照片`, spend:`旅行消费 ${v.totalSpend || v.totalCost || "¥0.00"}` };
}

async function seedDemo() {
  const date = new Date().toISOString(), shortBase = `${PUBLIC.short}/assets/`, longBase = `${PUBLIC.long}/assets/`;
  const plans = [
    ["short-trip","demo-hainan",{title:"海南 · 一日海岛短途",module:"short-trip",type:"short",city:"海南 · 三亚",startDate:"2026-12-18",days:1,people:1,progress:86,features:["天气","穿搭","交通","美食","行程","清单","预算"],updatedAt:date}],
    ["short-trip","demo-suzhou",{title:"苏州 · 雨夜漫步计划",module:"short-trip",type:"short",city:"苏州",startDate:"2026-12-19",days:1,people:1,progress:43,features:["天气","穿搭"],updatedAt:date}],
    ["long-trip","demo-chengdu",{title:"成都 · 5 天 4 晚慢旅行",module:"long-trip",type:"long",city:"成都",startDate:"2026-12-20",endDate:"2026-12-24",days:5,people:2,progress:57,features:["天气","穿搭","交通","美食"],updatedAt:date}],
    ["long-trip","demo-xian",{title:"西安 · 三日文化行",module:"long-trip",type:"long",city:"西安",startDate:"2027-01-06",endDate:"2027-01-08",days:3,people:2,progress:29,features:["天气","穿搭"],updatedAt:date}]
  ];
  const records = [
    ["short-trip","demo-rec-hainan",{title:"海南 · 一日海岛短途",city:"海南 · 三亚",dateRange:"2026-12-18",startDate:"2026-12-18",days:1,module:"short-trip",mood:"😊 开心 · 放松",places:["亚龙湾海滩","骑楼老街","第一市场","鹿回头"],thoughts:"第一次一个人出发，海风比想象中更舒服。没有赶很多景点，却记住了清补凉的甜味、路边的小猫，还有日落时突然安静下来的海面。",photos:[shortBase+"summer-w-01.jpg",shortBase+"summer-w-03.jpg",shortBase+"summer-w-04.jpg"],totalSpend:"¥628.50",updatedAt:date}],
    ["short-trip","demo-rec-suzhou",{title:"苏州 · 雨夜漫步",city:"苏州",dateRange:"2026-12-19",startDate:"2026-12-19",days:1,module:"short-trip",mood:"😌 平静 · 治愈",places:["平江路","双塔市集","金鸡湖"],thoughts:"雨里的平江路很安静，河面和灯光都很温柔。只想慢慢走，把这一晚的声音也留在记录里。",photos:[shortBase+"summer-w-02.jpg",shortBase+"summer-w-04.jpg",shortBase+"summer-w-03.jpg"],totalSpend:"¥286.00",updatedAt:date}],
    ["long-trip","demo-rec-chengdu",{title:"成都 · 5 天 4 晚慢旅行",city:"成都",dateRange:"2026-12-20—12-24",startDate:"2026-12-20",endDate:"2026-12-24",days:5,module:"long-trip",mood:"🤩 兴奋 · 满足",places:["成都大熊猫繁育研究基地","文殊院","宽窄巷子","都江堰"],thoughts:"和朋友从熊猫基地一路走到老城，在文殊院喝茶，晚上吃火锅聊到很晚。旅行的意义，大概就是这些被认真记住的普通瞬间。",photos:[longBase+"outfit-w-05.jpg",longBase+"outfit-w-04.jpg",longBase+"outfit-w-01.jpg"],totalSpend:"¥1286.00",updatedAt:date}],
    ["long-trip","demo-rec-xian",{title:"西安 · 三日文化行",city:"西安",dateRange:"2027-01-06—01-08",startDate:"2027-01-06",endDate:"2027-01-08",days:3,module:"long-trip",mood:"😮 惊喜 · 敬佩",places:["西安城墙","陕西历史博物馆","兵马俑"],thoughts:"从城墙到兵马俑，历史不再只是课本上的文字。站在城墙上吹风的时候，觉得这趟远行值得。",photos:[longBase+"outfit-m-05.jpg",longBase+"outfit-m-01.jpg",longBase+"outfit-m-04.jpg"],totalSpend:"¥1920.00",updatedAt:date}]
  ];
  const headers = platform.internalHeaders("guest");
  for (const [module,id,value] of plans) { const exists=await moduleApi(module,`/api/state/plan:${id}`,{},headers).catch(()=>({value:null})); if(!exists.value) await moduleApi(module,`/api/state/plan:${id}`,{method:"PUT",body:JSON.stringify({value})},headers); }
  for (const [module,id,value] of records) { const exists=await moduleApi(module,`/api/state/record:${id}`,{},headers).catch(()=>({value:null})); if(!exists.value) await moduleApi(module,`/api/state/record:${id}`,{method:"PUT",body:JSON.stringify({value})},headers); }
}

http.createServer(async (req,res)=>{
  try {
    const url=new URL(req.url,"http://localhost"),p=url.pathname;
    if(await platform.handleAuthRoute(req,res,url))return;
    const auth=await platform.authForRequest(req);
    const authHeaders=platform.internalHeaders(auth.userId);
    const protectedApi=/^\/api\/(plans|records|records-trash|upload|memories)/.test(p);
    if(protectedApi&&auth.required&&!auth.user)return json(res,401,{ok:false,error:"请先登录"});
    const isPageRequest=req.method==="GET"||req.method==="HEAD";
    if(platform.authRequired&&isPageRequest&&p!=="/login.html"){
      const isHomeEntry=p==="/"||p==="/index.html";
      if(isHomeEntry&&url.searchParams.get("enter")!=="1"){
        res.writeHead(302,{location:"/login.html","cache-control":"no-store"});
        return res.end();
      }
      if(!auth.user&&(p==="/"||p.endsWith(".html"))){
        const location=p==="/"?"/login.html":`/login.html?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`;
        res.writeHead(302,{location,"cache-control":"no-store"});
        return res.end();
      }
    }
    if(p==="/api/health") return json(res,200,{ok:true,module:"home",port:PORT,database:platform.driver,authRequired:platform.authRequired,storage:platform.storageDriver,plans:(await activePlans(authHeaders)).length,records:(await allItems("record:",authHeaders)).length});
    if(p==="/api/plans"&&req.method==="GET") return json(res,200,{ok:true,items:await activePlans(authHeaders)});
    if(p==="/api/plans"&&req.method==="POST"){
      const body=await readBody(req),module=body.module==="long-trip"?"long-trip":"short-trip",id=body.id||`plan-${Date.now()}`;
      if(body.id&&await planTombstone(module,id,authHeaders))return json(res,410,{ok:false,deleted:true,id,module,error:"该规划已删除"});
      const normalized={...await normalizedPlan(module,body.value,authHeaders),module};
      const value={...await decoratePlanItinerary(module,normalized,id,authHeaders),updatedAt:new Date().toISOString()};
      await moduleApi(module,`/api/state/${encodeURIComponent(`plan:${id}`)}`,{method:"PUT",body:JSON.stringify({value})},authHeaders);
      return json(res,200,{ok:true,id,module,value});
    }
    if(/^\/api\/plans\/(short-trip|long-trip)\/[^/]+$/.test(p)){
      const[, , ,module,encodedId]=p.split("/"),id=decodeURIComponent(encodedId),key=`/api/state/${encodeURIComponent(`plan:${id}`)}`;
      if(req.method==="GET"){
        if(await planTombstone(module,id,authHeaders))return json(res,410,{ok:false,deleted:true,id,module,error:"该规划已删除"});
        const d=await moduleApi(module,key,{},authHeaders);
        if(!d.value)return json(res,404,{ok:false,id,module,value:null,error:"未找到这条旅程规划"});
        const normalized={...await normalizedPlan(module,d.value,authHeaders),module};
        const value=await decoratePlanItinerary(module,normalized,id,authHeaders);
        return json(res,200,{ok:true,id,module,value,updatedAt:d.updatedAt});
      }
      if(req.method==="PUT"){
        if(await planTombstone(module,id,authHeaders))return json(res,410,{ok:false,deleted:true,id,module,error:"该规划已删除"});
        const [body,current]=await Promise.all([readBody(req),moduleApi(module,key,{},authHeaders)]);
        const currentValue=current.value||{};
        const fixedCity=cityFromPlan(currentValue)||cityFromPlan(body.value||{});
        const candidate={...(body.value||{}),...(fixedCity?{city:fixedCity}:{}),...(currentValue.title?{title:currentValue.title}:{})};
        const normalized={...await normalizedPlan(module,candidate,authHeaders),module};
        const manualEdit=body.value&&!Object.prototype.hasOwnProperty.call(body.value,"itinerary")&&Array.isArray(body.value.itineraryRows);
        const value={...await decoratePlanItinerary(module,normalized,id,authHeaders,{allowLookup:!manualEdit}),updatedAt:new Date().toISOString()};
        const d=await moduleApi(module,key,{method:"PUT",body:JSON.stringify({value})},authHeaders);
        return json(res,200,{ok:true,...d,value});
      }
      if(req.method==="DELETE")return json(res,200,await deletePlan(module,id,authHeaders));
    }
    if(p==="/api/records"&&req.method==="GET"){
      const rows=await allItems("record:",authHeaders);
      return json(res,200,{ok:true,items:rows.map((item)=>({...item,value:normalizedRecordValue(item.value||{})}))});
    }
    if(p==="/api/records"&&req.method==="POST"){
      const body=await readBody(req),module=body.module==="long-trip"?"long-trip":"short-trip",id=body.id||`record-${Date.now()}`;
      const city=geoText(body.value?.city);
      const value={...normalizedRecordValue({...body.value,city}),module,updatedAt:new Date().toISOString()};
      await moduleApi(module,`/api/state/${encodeURIComponent(`record:${id}`)}`,{method:"PUT",body:JSON.stringify({value})},authHeaders);
      return json(res,200,{ok:true,id,module,value});
    }
    if(/^\/api\/records\/(short-trip|long-trip)\/[^/]+$/.test(p)){
      const[, , ,module,encodedId]=p.split("/"),id=decodeURIComponent(encodedId),key=`/api/state/${encodeURIComponent(`record:${id}`)}`;
      if(req.method==="GET"){
        const d=await moduleApi(module,key,{},authHeaders);
        return json(res,200,{ok:true,id,module,value:d.value?normalizedRecordValue(d.value):d.value,updatedAt:d.updatedAt});
      }
      if(req.method==="PUT"){
        const body=await readBody(req),city=geoText(body.value?.city);
        const value={...normalizedRecordValue({...body.value,city}),module,updatedAt:new Date().toISOString()};
        const d=await moduleApi(module,key,{method:"PUT",body:JSON.stringify({value})},authHeaders);
        return json(res,200,{ok:true,...d,value});
      }
      if(req.method==="DELETE")return json(res,200,await moveRecordToTrash(module,id,authHeaders));
    }
    if(p==="/api/records-trash"&&req.method==="GET")return json(res,200,{ok:true,items:await allItems("trash-record:",authHeaders)});
    if(/^\/api\/records-trash\/(short-trip|long-trip)\/[^/]+\/restore$/.test(p)&&req.method==="POST"){
      const[, , ,module,encodedId]=p.split("/"),id=decodeURIComponent(encodedId);
      return json(res,200,await restoreRecordFromTrash(module,id,authHeaders));
    }
    if(/^\/api\/records-trash\/(short-trip|long-trip)\/[^/]+$/.test(p)&&req.method==="DELETE"){
      const[, , ,module,encodedId]=p.split("/"),id=decodeURIComponent(encodedId),key=`/api/state/${encodeURIComponent(`trash-record:${id}`)}`;
      return json(res,200,await moduleApi(module,key,{method:"DELETE"},authHeaders));
    }
    if(p==="/api/upload"&&req.method==="POST"){
      const body=await readBody(req);
      const module=url.searchParams.get("module")==="long-trip"?"long-trip":"short-trip";
      const uploaded=await moduleApi(module,"/api/upload",{method:"POST",body:JSON.stringify(body)},authHeaders);
      return json(res,201,{...uploaded,url:`${module==="long-trip"?PUBLIC.long:PUBLIC.short}${uploaded.url}`,module});
    }
    if(p==="/api/memories"){
      const rows=await allItems("record:",authHeaders);
      return json(res,200,{ok:true,items:await Promise.all(rows.map(item=>recordMemory(item)))});
    }
    const target=path.join(SITE,p==="/"?"index.html":decodeURIComponent(p.slice(1)));
    if(!target.startsWith(SITE))return json(res,403,{error:"forbidden"});
    fs.readFile(target,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found");}const ext=path.extname(target).toLowerCase();if(ext===".html"||ext===".js"||ext===".css"){let text=rewritePublicUrls(data.toString("utf8"),env);if(ext===".html")text=injectPlatformScripts(text,env,"home");data=Buffer.from(text);}res.writeHead(200,{"content-type":MIME[path.extname(target)]||"application/octet-stream","cache-control":"no-cache"});res.end(data);});
  } catch(e){console.error("[home]",e.message);json(res,502,{ok:false,error:e.message});}
}).listen(PORT,"127.0.0.1",()=>console.log(`[home] http://127.0.0.1:${PORT} · ${platform.driver} · auth ${platform.authRequired?"required":"demo"}`));
if(!platform.authRequired)setTimeout(()=>seedDemo().catch((e)=>console.warn("[seed]",e.message)),900);
