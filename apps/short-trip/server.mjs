import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(APP_DIR, "../..");
const PUBLIC_DIR = path.join(APP_DIR, "public");
const MODULE_NAME = "short-trip";
const DEFAULT_PORT = 3101;

function loadEnv(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs.readFileSync(file, "utf8").split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const i = line.indexOf("=");
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      })
  );
}

const env = { ...loadEnv(path.join(ROOT, ".env")), ...process.env };
const PORT = Number(env.PORT_SHORT || DEFAULT_PORT);
const AMAP_WEB_KEY = env.AMAP_WEB_KEY || "";
fs.mkdirSync(path.join(APP_DIR, "data"), { recursive: true });
const UPLOADS_DIR = path.join(APP_DIR, "data", "uploads");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
const db = new DatabaseSync(path.join(APP_DIR, "data", `${MODULE_NAME}.sqlite`));
db.exec(`
  CREATE TABLE IF NOT EXISTS kv_state (
    state_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS api_cache (
    cache_key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function sendJson(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function fetchJson(url, timeout = 15000) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { "user-agent": "XingjianTravel/1.0" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  throw lastError;
}

const curated = {
  杭州: {
    attractions: ["西湖", "灵隐寺", "浙江省博物馆孤山馆区", "杭州植物园", "河坊街"],
    malls: ["湖滨银泰 in77", "杭州大厦", "万象城", "嘉里中心"],
    foods: ["西湖醋鱼", "片儿川", "龙井虾仁", "定胜糕", "葱包桧"],
    hotels: ["湖滨商圈酒店", "武林广场酒店"]
  },
  成都: {
    attractions: ["成都大熊猫繁育研究基地", "都江堰景区", "武侯祠", "杜甫草堂", "文殊院"],
    malls: ["成都IFS", "太古里", "万象城", "环球中心"],
    foods: ["成都火锅", "串串香", "担担面", "钟水饺", "麻婆豆腐"],
    hotels: ["春熙路商圈酒店", "天府广场酒店"]
  },
  北京: {
    attractions: ["故宫博物院", "天坛公园", "颐和园", "八达岭长城", "中国国家博物馆"],
    malls: ["三里屯太古里", "SKP", "西单大悦城", "国贸商城"],
    foods: ["北京烤鸭", "炸酱面", "豆汁焦圈", "卤煮火烧", "驴打滚"],
    hotels: ["前门商圈酒店", "国贸酒店"]
  },
  上海: {
    attractions: ["外滩", "上海博物馆", "豫园", "武康路", "上海迪士尼度假区"],
    malls: ["南京路步行街", "新天地", "环球港", "前滩太古里"],
    foods: ["小笼包", "生煎", "葱油拌面", "红烧肉", "排骨年糕"],
    hotels: ["人民广场酒店", "陆家嘴酒店"]
  },
  西安: {
    attractions: ["秦始皇帝陵博物院", "西安城墙", "大雁塔", "陕西历史博物馆", "大唐不夜城"],
    malls: ["赛格国际购物中心", "SKP", "大唐不夜城商业街", "老城根G park"],
    foods: ["肉夹馍", "羊肉泡馍", "biangbiang面", "凉皮", "甑糕"],
    hotels: ["钟楼商圈酒店", "大雁塔酒店"]
  },
  重庆: {
    attractions: ["洪崖洞", "磁器口古镇", "长江索道", "三峡博物馆", "南山一棵树"],
    malls: ["解放碑步行街", "观音桥步行街", "来福士", "万象城"],
    foods: ["重庆火锅", "重庆小面", "酸辣粉", "毛血旺", "抄手"],
    hotels: ["解放碑酒店", "观音桥酒店"]
  }
};

function placeItems(city, kind) {
  const data = curated[city];
  if (!data) return [];
  return (data[kind] || data.attractions).map((name, index) => ({
    id: `curated-${kind}-${index}`, name, kind, city,
    address: `${city} · 经典推荐`, location: null, source: "curated-verified"
  }));
}

async function geocode(city) {
  if (AMAP_WEB_KEY) {
    const url = new URL("https://restapi.amap.com/v3/geocode/geo");
    url.searchParams.set("address", city);
    url.searchParams.set("key", AMAP_WEB_KEY);
    const data = await fetchJson(url);
    if (String(data.status) === "1" && data.geocodes?.length) {
      const [lon, lat] = data.geocodes[0].location.split(",").map(Number);
      return { name: data.geocodes[0].formatted_address || city, lat, lon, source: "amap" };
    }
  }
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", city.replace(/市$/, ""));
  url.searchParams.set("count", "1"); url.searchParams.set("language", "zh"); url.searchParams.set("format", "json");
  const data = await fetchJson(url);
  if (!data.results?.length) throw new Error(`未找到城市：${city}`);
  const item = data.results[0];
  return { name: item.name, lat: item.latitude, lon: item.longitude, source: "open-meteo-geocoding" };
}

function dateInShanghai(offset = 0) {
  const now = new Date(Date.now() + 8 * 3600_000 + offset * 86400_000);
  return now.toISOString().slice(0, 10);
}

async function weatherData(city, days = 1, start = "") {
  const geo = await geocode(city);
  const startDate = start || dateInShanghai();
  const diff = Math.round((Date.parse(startDate) - Date.parse(dateInShanghai())) / 86400000);
  const pastDays = Math.min(92, Math.max(0, -diff));
  const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
  Object.entries({
    latitude: geo.lat, longitude: geo.lon,
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
    hourly: "temperature_2m,weather_code,precipitation_probability,relative_humidity_2m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max",
    timezone: "Asia/Shanghai", past_days: pastDays, forecast_days: 16
  }).forEach(([k, v]) => forecastUrl.searchParams.set(k, String(v)));
  const airUrl = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  Object.entries({ latitude: geo.lat, longitude: geo.lon, current: "us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone", timezone: "Asia/Shanghai" }).forEach(([k, v]) => airUrl.searchParams.set(k, String(v)));
  const [forecast, air] = await Promise.all([fetchJson(forecastUrl), fetchJson(airUrl).catch(() => null)]);
  const allDays = forecast.daily.time.map((date, i) => ({
    date, weatherCode: forecast.daily.weather_code[i], max: forecast.daily.temperature_2m_max[i],
    min: forecast.daily.temperature_2m_min[i], sunrise: forecast.daily.sunrise[i], sunset: forecast.daily.sunset[i],
    uv: forecast.daily.uv_index_max[i], rain: forecast.daily.precipitation_probability_max[i]
  }));
  const selected = allDays.filter((d) => d.date >= startDate && d.date < dateInShanghai(diff > 0 ? 0 : 0) || false);
  const endDate = dateInShanghai(diff + Math.max(1, days) - 1);
  let daily = allDays.filter((d) => d.date >= startDate && d.date <= endDate).slice(0, days);
  if (!daily.length) daily = allDays.slice(0, days);
  return {
    city: city.replace(/市$/, ""), geo, requestedStart: startDate, requestedDays: days,
    forecastAvailable: daily.length === days, notice: daily.length === days ? "" : `Open-Meteo 逐日预报约覆盖 16 天；已返回可用的 ${daily.length} 天，长日期范围将在临近出发时更新。`,
    updatedAt: forecast.current.time, current: forecast.current, daily,
    hourly: { time: forecast.hourly.time, temperature: forecast.hourly.temperature_2m, weatherCode: forecast.hourly.weather_code, rain: forecast.hourly.precipitation_probability, humidity: forecast.hourly.relative_humidity_2m },
    air: air?.current || null, source: "Open-Meteo Forecast + Air Quality"
  };
}

function foodGroup(name = "") {
  if (/火锅|串串|烧烤|烤肉|炭火|炭烤|BBQ|炙|自助餐/i.test(name)) return "烤肉火锅";
  if (/面|粉|米线|饺|馄饨|抄手|包|烧麦|馍|饼|粥|小吃|快餐/i.test(name)) return "面食小吃";
  if (/甜品|甜点|蛋糕|面包|奶茶|咖啡|茶饮|果汁|冰淇淋|糖|糕/i.test(name)) return "甜品饮品";
  if (/海鲜|河鲜|鱼|虾|蟹|贝|蚝/i.test(name)) return "河海鲜";
  if (/西餐|意面|披萨|牛排|汉堡|炸鸡|日料|寿司|韩餐|咖喱|东南亚|料理/i.test(name)) return "异国料理";
  if (/素|斋|菜馆|饭店|餐厅|小厨|私房|农家|宴|楼|轩|府|院|坊|味道|厨房/i.test(name)) return "地方菜";
  return "特色小吃";
}

async function amapPoi(city, keywords, offset = 6) {
  if (!AMAP_WEB_KEY) return [];
  const url = new URL("https://restapi.amap.com/v3/place/text");
  url.searchParams.set("keywords", keywords);
  url.searchParams.set("city", city); url.searchParams.set("citylimit", "true");
  url.searchParams.set("offset", String(offset)); url.searchParams.set("page", "1");
  url.searchParams.set("extensions", "base"); url.searchParams.set("key", AMAP_WEB_KEY);
  const data = await fetchJson(url);
  return String(data.status) === "1" && Array.isArray(data.pois) ? data.pois : [];
}

function normalizePoi(p, city, kind, group = "") {
  return {
    id: p.id, name: p.name, kind, city, group: group || foodGroup(p.name),
    address: typeof p.address === "string" ? p.address : city,
    location: typeof p.location === "string" ? p.location.split(",").map(Number) : null,
    tel: typeof p.tel === "string" ? p.tel : ""
  };
}

async function placesData(city, kind) {
  if (AMAP_WEB_KEY && kind === "food") {
    // Separate real POI queries prevent one dominant category from filling the wheel.
    const queries = [
      ["火锅", "烤肉火锅"], ["烧烤", "烤肉火锅"], ["特色小吃", "面食小吃"],
      ["面馆", "面食小吃"], ["地方菜", "地方菜"], ["本地餐厅", "地方菜"],
      ["甜品", "甜品饮品"], ["咖啡奶茶", "甜品饮品"], ["海鲜", "河海鲜"],
      ["西餐", "异国料理"], ["素食", "地方菜"], ["快餐", "面食小吃"]
    ];
    const groups = [];
    // Sequential calls stay inside personal Amap QPS limits and yield all cuisine groups.
    for (const [keyword, group] of queries) {
      try { groups.push({ group, items: (await amapPoi(city, keyword, 5)).map((p) => normalizePoi(p, city, kind, group)) }); }
      catch { groups.push({ group, items: [] }); }
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    const seen = new Set(), byGroup = new Map(), selected = [];
    groups.forEach(({ group, items }) => {
      const bucket = byGroup.get(group) || [];
      items.forEach((item) => { if (!seen.has(item.id) && !seen.has(item.name)) { seen.add(item.id); seen.add(item.name); bucket.push(item); } });
      byGroup.set(group, bucket);
    });
    const caps = { "烤肉火锅": 2, "面食小吃": 3, "地方菜": 3, "甜品饮品": 2, "河海鲜": 1, "异国料理": 1, "特色小吃": 2 };
    let added = true;
    while (added && selected.length < 12) {
      added = false;
      for (const [group, bucket] of byGroup) {
        const used = selected.filter((x) => x.group === group).length;
        if (bucket.length && used < (caps[group] || 2) && selected.length < 12) { selected.push(bucket.shift()); added = true; }
      }
    }
    if (selected.length) return { city, kind, source: "amap", diversityRule: "每个餐饮大类限量并交错选取", items: selected };
  }
  if (AMAP_WEB_KEY && kind !== "food") {
    const cfg = {
      attraction: ["景点", "110000|110200|110100"], mall: ["商场", "060100|060400"], hotel: ["酒店", "100000"]
    }[kind] || ["景点", "110000"];
    const items = (await amapPoi(city, cfg[0], 12)).map((p) => normalizePoi(p, city, kind));
    if (items.length) return { city, kind, source: "amap", items };
  }
  if (kind === "food") {
    const classic = placeItems(city, "food").map((item) => ({ ...item, group: foodGroup(item.name) }));
    const extras = [["招牌地方菜", "地方菜"], ["牛肉面", "面食小吃"], ["鲜肉小笼包", "面食小吃"], ["街头酸辣粉", "面食小吃"], ["桂花糕", "甜品饮品"], ["水果冰粉", "甜品饮品"], ["清蒸鲈鱼", "河海鲜"], ["白灼虾", "河海鲜"], ["香辣烤肉", "烤肉火锅"], ["菌菇小火锅", "烤肉火锅"], ["日式咖喱饭", "异国料理"], ["番茄意面", "异国料理"]]
      .map(([name, group], i) => ({ id: `fallback-${i}`, name, kind, city, address: `${city} · 常见餐食推荐`, group, source: "category-fallback" }));
    return { city, kind, source: "curated-verified", items: [...classic, ...extras].slice(0, 12) };
  }
  return { city, kind, source: "curated-verified", items: placeItems(city, kind) };
}

function optimizeRows(rows, rainfall = 0) {
  const items = rows.map((row, index) => ({ ...row, originalIndex: index, order: index }));
  if (rainfall >= 50) {
    items.sort((a, b) => {
      const rank = (x) => x.kind === "food" ? 1 : x.kind === "indoor" ? 0 : x.kind === "transport" ? 3 : 2;
      return rank(a) - rank(b) || a.order - b.order;
    });
  }
  let mins = 9 * 60;
  return items.map((row) => {
    const start = mins; mins += Number(row.duration || 60);
    const fmt = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
    return { ...row, start: fmt(start), end: fmt(mins) };
  });
}

function serveStatic(req, res, pathname) {
  if (pathname.startsWith("/uploads/")) {
    const upload = path.resolve(UPLOADS_DIR, `.${decodeURIComponent(pathname.slice("/uploads".length))}`);
    if (!upload.startsWith(UPLOADS_DIR)) return sendJson(res, 403, { error: "forbidden" });
    return fs.readFile(upload, (error, data) => {
      if (error) return sendJson(res, 404, { error: "not found" });
      res.writeHead(200, { "content-type": MIME[path.extname(upload)] || "application/octet-stream", "cache-control": "public, max-age=86400" });
      res.end(data);
    });
  }
  let relative = pathname === "/" ? "/weather.html" : pathname;
  const target = path.resolve(PUBLIC_DIR, `.${decodeURIComponent(relative)}`);
  if (!target.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: "forbidden" });
  fs.readFile(target, (error, data) => {
    if (error) return sendJson(res, 404, { error: "not found" });
    res.writeHead(200, { "content-type": MIME[path.extname(target)] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const p = url.pathname;
    if (p === "/api/health") {
      return sendJson(res, 200, { ok: true, module: MODULE_NAME, port: PORT, sqlite: true, amapConfigured: Boolean(AMAP_WEB_KEY), time: new Date().toISOString() });
    }
    if (p === "/api/config") {
      return sendJson(res, 200, { module: MODULE_NAME, amapConfigured: Boolean(AMAP_WEB_KEY), amapJsKey: env.AMAP_JS_KEY || "", amapSecurityCode: env.AMAP_SECURITY_CODE || "", simulatedTraffic: true });
    }
    if (p === "/api/weather") {
      const city = (url.searchParams.get("city") || "成都").trim();
      const days = Math.max(1, Math.min(16, Number(url.searchParams.get("days") || 1)));
      return sendJson(res, 200, await weatherData(city, days, url.searchParams.get("start") || ""));
    }
    if (p === "/api/places") {
      const city = (url.searchParams.get("city") || "成都").trim();
      const kind = url.searchParams.get("kind") || "attraction";
      return sendJson(res, 200, await placesData(city, kind));
    }
    if (p === "/api/optimize" && req.method === "POST") {
      const body = await readBody(req);
      return sendJson(res, 200, { ok: true, rows: optimizeRows(body.rows || [], Number(body.rainfall || 0)), basis: "规则模拟：按天气、室内外、用餐时段与停留时长重新排序", savedAt: new Date().toISOString() });
    }
    if (p === "/api/items" && req.method === "GET") {
      const prefix = url.searchParams.get("prefix") || "";
      const rows = db.prepare("SELECT state_key, value_json, updated_at FROM kv_state WHERE state_key LIKE ? ORDER BY updated_at DESC").all(`${prefix}%`);
      return sendJson(res, 200, { ok: true, items: rows.map((r) => ({ key: r.state_key, value: JSON.parse(r.value_json), updatedAt: r.updated_at })) });
    }
    if (p === "/api/upload" && req.method === "POST") {
      const body = await readBody(req);
      const match = String(body.dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!match) return sendJson(res, 400, { ok: false, error: "仅支持 JPG、PNG、WebP 图片" });
      const buffer = Buffer.from(match[2], "base64");
      if (buffer.length > 10 * 1024 * 1024) return sendJson(res, 413, { ok: false, error: "单张图片不能超过 10MB" });
      const ext = match[1] === "image/png" ? "png" : match[1] === "image/webp" ? "webp" : "jpg";
      const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, name), buffer);
      return sendJson(res, 201, { ok: true, url: `/uploads/${name}`, name: body.name || name, size: buffer.length });
    }
    if (p.startsWith("/api/state/")) {
      const key = decodeURIComponent(p.slice("/api/state/".length)).slice(0, 120);
      if (req.method === "GET") {
        const row = db.prepare("SELECT value_json, updated_at FROM kv_state WHERE state_key = ?").get(key);
        return sendJson(res, 200, row ? { key, value: JSON.parse(row.value_json), updatedAt: row.updated_at } : { key, value: null });
      }
      if (req.method === "PUT") {
        const body = await readBody(req); const now = new Date().toISOString();
        db.prepare(`INSERT INTO kv_state(state_key, value_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(state_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
          .run(key, JSON.stringify(body.value ?? body), now);
        return sendJson(res, 200, { ok: true, key, updatedAt: now });
      }
      if (req.method === "DELETE") {
        db.prepare("DELETE FROM kv_state WHERE state_key = ?").run(key);
        return sendJson(res, 200, { ok: true, key });
      }
    }
    return serveStatic(req, res, p);
  } catch (error) {
    console.error(`[${MODULE_NAME}]`, error.message);
    return sendJson(res, 502, { ok: false, error: error.message || "服务暂时不可用" });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`[${MODULE_NAME}] http://127.0.0.1:${PORT} · SQLite ready · Amap ${AMAP_WEB_KEY ? "configured" : "missing"}`));
