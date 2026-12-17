import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const PORT = Number(env.PORT_HOME || 3100);
const PORTS = { "short-trip": Number(env.PORT_SHORT || 3101), "long-trip": Number(env.PORT_LONG || 3102) };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml" };

async function readBody(req) { const chunks = []; for await (const c of req) chunks.push(c); if (!chunks.length) return {}; return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
function json(res, status, data) { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(data)); }
async function moduleApi(module, pathname, options = {}) {
  const r = await fetch(`http://127.0.0.1:${PORTS[module]}${pathname}`, { headers: { "content-type": "application/json" }, ...options });
  const data = await r.json(); if (!r.ok) throw new Error(data.error || `模块请求失败 ${r.status}`); return data;
}
async function items(module, prefix) { return (await moduleApi(module, `/api/items?prefix=${encodeURIComponent(prefix)}`)).items.map((x) => ({ ...x, module, id: x.key.slice(prefix.length) })); }
async function allItems(prefix) {
  const results = await Promise.all(Object.keys(PORTS).map((m) => items(m, prefix).catch(() => [])));
  return results.flat().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
const coords = { "三亚": [109.51,18.25], "海南": [109.51,18.25], "成都": [104.07,30.57], "四川": [104.07,30.57], "苏州": [120.58,31.30], "江苏": [120.58,31.30], "西安": [108.94,34.34], "陕西": [108.94,34.34], "杭州": [120.15,30.27], "浙江": [120.15,30.27], "上海": [121.47,31.23], "厦门": [118.09,24.48], "福建": [118.09,24.48], "北京": [116.40,39.90] };
function recordMemory(item) {
  const v = item.value || {}, title = v.title || "未命名旅行", city = v.city || title, day = v.days?.[0] || {};
  const point = Object.entries(coords).find(([key]) => city.includes(key) || title.includes(key))?.[1] || v.coords || null;
  return { id:item.id, module:item.module, name:title, city:v.city || title.split("·")[0].trim(), coord:point, date:v.dateRange || v.startDate || day.date || "", mood:v.mood || day.mood || "😊 开心", quote:v.thoughts || v.feelings || day.feelings || "这一段旅程还没有写下感受。", places:v.places || day.places || [city], photos:v.photos || day.photos || [], count:`${(v.photos || day.photos || []).length || v.photoCount || 0} 张照片`, spend:`旅行消费 ${v.totalSpend || v.totalCost || "¥0.00"}` };
}

async function seedDemo() {
  const date = new Date().toISOString(), shortBase = "http://localhost:3101/assets/", longBase = "http://localhost:3102/assets/";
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
  for (const [module,id,value] of plans) { const exists=await moduleApi(module,`/api/state/plan:${id}`).catch(()=>({value:null})); if(!exists.value) await moduleApi(module,`/api/state/plan:${id}`,{method:"PUT",body:JSON.stringify({value})}); }
  for (const [module,id,value] of records) { const exists=await moduleApi(module,`/api/state/record:${id}`).catch(()=>({value:null})); if(!exists.value) await moduleApi(module,`/api/state/record:${id}`,{method:"PUT",body:JSON.stringify({value})}); }
}

http.createServer(async (req,res)=>{
  try {
    const url=new URL(req.url,"http://localhost"),p=url.pathname;
    if(p==="/api/health") return json(res,200,{ok:true,module:"home",port:PORT,plans:(await allItems("plan:")).length,records:(await allItems("record:")).length});
    if(p==="/api/plans"&&req.method==="GET") return json(res,200,{ok:true,items:await allItems("plan:")});
    if(p==="/api/plans"&&req.method==="POST"){const body=await readBody(req),module=body.module==="long-trip"?"long-trip":"short-trip",id=body.id||`plan-${Date.now()}`,value={...body.value,module,updatedAt:new Date().toISOString()};await moduleApi(module,`/api/state/plan:${id}`,{method:"PUT",body:JSON.stringify({value})});return json(res,200,{ok:true,id,module,value});}
    if(/^\/api\/plans\/(short-trip|long-trip)\/[^/]+$/.test(p)){const[, , ,module,id]=p.split("/"),key=`/api/state/${encodeURIComponent(`plan:${decodeURIComponent(id)}`)}`;if(req.method==="GET"){const d=await moduleApi(module,key);return json(res,200,{ok:true,id:decodeURIComponent(id),module,value:d.value,updatedAt:d.updatedAt});}if(req.method==="PUT"){const body=await readBody(req),value={...body.value,module,updatedAt:new Date().toISOString()},d=await moduleApi(module,key,{method:"PUT",body:JSON.stringify({value})});return json(res,200,{ok:true,...d,value});}if(req.method==="DELETE"){const d=await moduleApi(module,key,{method:"DELETE"});return json(res,200,d);}}
    if(p==="/api/records"&&req.method==="GET") return json(res,200,{ok:true,items:await allItems("record:")});
    if(p==="/api/records"&&req.method==="POST"){const body=await readBody(req),module=body.module==="long-trip"?"long-trip":"short-trip",id=body.id||`record-${Date.now()}`,value={...body.value,module,updatedAt:new Date().toISOString()};await moduleApi(module,`/api/state/record:${id}`,{method:"PUT",body:JSON.stringify({value})});return json(res,200,{ok:true,id,module,value});}
    if(/^\/api\/records\/(short-trip|long-trip)\/[^/]+$/.test(p)){const[, , ,module,id]=p.split("/"),key=`/api/state/${encodeURIComponent(`record:${decodeURIComponent(id)}`)}`;if(req.method==="GET"){const d=await moduleApi(module,key);return json(res,200,{ok:true,id:decodeURIComponent(id),module,value:d.value,updatedAt:d.updatedAt});}if(req.method==="PUT"){const body=await readBody(req),value={...body.value,module,updatedAt:new Date().toISOString()},d=await moduleApi(module,key,{method:"PUT",body:JSON.stringify({value})});return json(res,200,{ok:true,...d,value});}if(req.method==="DELETE"){const d=await moduleApi(module,key,{method:"DELETE"});return json(res,200,d);}}
    if(p==="/api/memories") return json(res,200,{ok:true,items:(await allItems("record:")).map(recordMemory).filter((m)=>m.coord)});
    const target=path.join(SITE,p==="/"?"index.html":decodeURIComponent(p.slice(1)));
    if(!target.startsWith(SITE))return json(res,403,{error:"forbidden"});
    fs.readFile(target,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found");}res.writeHead(200,{"content-type":MIME[path.extname(target)]||"application/octet-stream","cache-control":"no-cache"});res.end(data);});
  } catch(e){console.error("[home]",e.message);json(res,502,{ok:false,error:e.message});}
}).listen(PORT,"127.0.0.1",()=>console.log(`[home] http://127.0.0.1:${PORT}`));
setTimeout(()=>seedDemo().catch((e)=>console.warn("[seed]",e.message)),900);
