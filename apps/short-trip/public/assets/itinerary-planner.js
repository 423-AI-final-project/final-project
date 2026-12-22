(function () {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const toast = $(".toast");
  let toastTimer;
  function notify(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2600);
  }

  const isLong = document.body.dataset.itineraryMode === "long" || location.port === "3102";
  const moduleKey = isLong ? "long-trip" : "short-trip";
  const planStorageKey = `xj-plan-id-${moduleKey}`;
  const PLAN_STEPS = ["天气", "穿搭", "行程", "交通", "美食", "清单", "预算"];
  const defaultCity = document.body.dataset.defaultCity || (isLong ? "成都" : "杭州");
  const scheduleList = $("#schedule-list");
  const tabs = $("#trip-day-tabs");
  const placeInput = $("#itinerary-place-input");
  const placeForm = $("#itinerary-place-form");
  const chips = $("#itinerary-place-chips");
  const recommendations = $("#itinerary-recommendations");
  const generateButton = $("#generate-itinerary");
  const startInput = $("#itinerary-start");
  const endInput = $("#itinerary-end");
  const optimizeButton = $("#optimize-button, #auto-plan-button");
  const INVALID_PLACE_NAME = /^(垃圾|测试|test|123|1234|aaa|啊啊啊|无|没有|随便|随便逛逛|哪里|去哪|景点|地方|公园|商场|酒店|餐厅|吃饭|逛街|玩玩|旅游|旅游景点|未知)$/i;
  const placeValidationCache = new Map();

  function isObviousInvalidPlace(name) {
    const value = String(name || "").replace(/\s+/g, " ").trim();
    return value.length < 2 || value.length > 48 || INVALID_PLACE_NAME.test(value) || !/[\p{L}\p{N}]/u.test(value);
  }

  const state = {
    city: defaultCity,
    loadedCity: null,
    weather: null,
    ctx: null,
    places: [],
    recommendations: [],
    recommendationsCity: "",
    start: "09:00",
    end: "21:00",
    plan: null,
    activeDay: 0,
    optimized: false,
    busy: false,
    generationToken: 0,
    saveTimer: null
  };

  async function api(url, options = {}) {
    const response = await fetch(url, { headers: { "content-type": "application/json" }, ...options });
    const data = await response.json();
    if (!response.ok || data.ok === false) throw new Error(data.error || `请求失败 (${response.status})`);
    return data;
  }
  function activePlanId() {
    try { return localStorage.getItem(planStorageKey) || ""; } catch { return ""; }
  }
  async function loadLinkedPlan(planId) {
    if (!planId) return null;
    try {
      return (await api(`/api/state/${encodeURIComponent(`plan:${planId}`)}`)).value || null;
    } catch {
      return null;
    }
  }
  function hasUsableItinerary(value) {
    const days = value?.plan?.days;
    return Array.isArray(days) && days.some((day) =>
      (Array.isArray(day?.items) && day.items.length > 0)
      || (Array.isArray(day?.rows) && day.rows.some((row) => row?.type === "attraction" || row?.type === "food"))
    );
  }
  function itineraryRowsFromState(value) {
    const days = value?.plan?.days;
    if (!Array.isArray(days) || !days.length) return [];
    return days.map((day) => {
      const titles = (Array.isArray(day?.rows) ? day.rows : [])
        .filter((row) => row && row.type !== "transport" && row.type !== "free")
        .map((row) => String(row.title || row.placeName || "").trim())
        .filter(Boolean);
      if (titles.length) return titles.join(" → ");
      const names = (Array.isArray(day?.items) ? day.items : []).map((item) => String(item?.name || "").trim()).filter(Boolean);
      return names.join(" → ") || "自由活动";
    });
  }
  async function validatePlaceName(name) {
    const key = `${state.city}|${name}`;
    if (placeValidationCache.has(key)) return placeValidationCache.get(key);
    const data = await api(`/api/place-validate?city=${encodeURIComponent(state.city)}&name=${encodeURIComponent(name)}`);
    placeValidationCache.set(key, data);
    return data;
  }
  async function loadPlannerState(planId = "") {
    try {
      const key = `${moduleKey}:itinerary-planner${planId ? `:${planId}` : ""}`;
      const data = await api(`/api/state/${encodeURIComponent(key)}`);
      return data.value || null;
    } catch {
      return null;
    }
  }
  function plannerSnapshot() {
    return {
      city: state.city,
      places: state.places,
      start: state.start,
      end: state.end,
      plan: state.plan,
      optimized: state.optimized,
      savedAt: new Date().toISOString()
    };
  }
  async function syncLinkedPlan(planId, snapshot) {
    if (!planId) return;
    try {
      const key = encodeURIComponent(`plan:${planId}`);
      const current = (await api(`/api/state/${key}`)).value;
      if (!current) return;
      const usable = hasUsableItinerary(snapshot);
      const features = (Array.isArray(current.features) ? current.features : []).filter((item) => item !== "行程");
      if (usable) features.push("行程");
      const value = {
        ...current,
        features: [...new Set(features)],
        progress: Math.round(new Set(features.filter((item) => PLAN_STEPS.includes(item))).size / PLAN_STEPS.length * 100),
        updatedAt: new Date().toISOString()
      };
      if (usable) {
        value.itinerary = snapshot;
        value.itineraryRows = itineraryRowsFromState(snapshot);
      } else {
        delete value.itinerary;
        delete value.itineraryRows;
      }
      await api(`/api/state/${key}`, { method: "PUT", body: JSON.stringify({ value }) });
      try { localStorage.setItem(`${planStorageKey}-meta`, JSON.stringify(value)); } catch {}
    } catch (error) {
      console.warn("itinerary plan sync:", error.message);
    }
  }
  async function savePlannerState() {
    try {
      const snapshot = plannerSnapshot();
      const planId = activePlanId();
      const writes = [api(`/api/state/${encodeURIComponent(moduleKey + ":itinerary-planner")}`, {
        method: "PUT",
        body: JSON.stringify({ value: snapshot })
      })];
      if (planId) writes.push(api(`/api/state/${encodeURIComponent(`${moduleKey}:itinerary-planner:${planId}`)}`, {
        method: "PUT",
        body: JSON.stringify({ value: snapshot })
      }));
      await Promise.all(writes);
      await syncLinkedPlan(planId, snapshot);
      const status = $("#schedule-save-state");
      if (status) status.innerHTML = "<i></i>已保存到 SQLite";
    } catch (error) {
      console.warn("itinerary save:", error.message);
    }
  }
  function queueSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(savePlannerState, 550);
  }

  function toMinutes(value) {
    const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return 540;
    return Math.max(0, Math.min(23 * 60 + 59, Number(match[1]) * 60 + Number(match[2])));
  }
  function fromMinutes(value) {
    const minutes = Math.max(0, Math.min(23 * 60 + 59, Math.round(value)));
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  function humanDuration(value) {
    const minutes = Math.max(0, Math.round(Number(value) || 0));
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `${rest} 分钟`;
    return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
  }
  function compactDuration(value) {
    const minutes = Math.max(0, Math.round(Number(value) || 0));
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `${rest}m`;
    return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
  }
  function cleanCity(value = "") {
    return String(value).replace(/^.*?(省|自治区)/, "").replace(/[省市]$/, "").trim();
  }
  function cityFromWeather(weather = {}) {
    for (const candidate of [weather.geo?.name, weather.search?.city, weather.city]) {
      const cleaned = cleanCity(candidate || "");
      if (cleaned) return cleaned;
    }
    return state.city || defaultCity;
  }
  function weatherText(code) {
    if (code === 0) return "晴";
    if (code <= 2) return "多云";
    if (code === 3) return "阴";
    if (code <= 55) return "小雨 / 雾";
    if (code <= 67) return "雨";
    if (code <= 77) return "雪";
    return "阵雨";
  }
  function dateAfter(dateString, offset) {
    const date = new Date(`${dateString}T12:00:00+08:00`);
    date.setDate(date.getDate() + offset);
    return date.toISOString().slice(0, 10);
  }
  function weekdayOf(dateString) {
    if (!dateString) return "当天";
    const day = new Date(`${dateString}T12:00:00+08:00`).getDay();
    return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][day] || "当天";
  }
  function tripDays() {
    if (!isLong) return 1;
    return Math.max(1, Number(state.weather?.search?.days || state.weather?.daily?.length || 5));
  }
  function dayContext(index) {
    const fallbackDate = (() => {
      const base = state.weather?.search?.start || state.weather?.daily?.[0]?.date || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      return dateAfter(base, index);
    })();
    const day = state.weather?.daily?.[index] || {};
    const temp = day.max !== undefined && day.min !== undefined
      ? Math.round(((Number(day.max) + Number(day.min)) / 2) * 10) / 10
      : Number(state.ctx?.temp ?? 15);
    return {
      date: day.date || fallbackDate,
      weatherCode: day.weatherCode ?? 1,
      max: day.max ?? Math.round(temp + 3),
      min: day.min ?? Math.round(temp - 3),
      rain: Number(day.rain ?? state.ctx?.rain ?? 0),
      temp
    };
  }
  function routeParts(value) {
    return String(value || "")
      .split(/\s*(?:→|->|—|－)\s*/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  function manualScheduleRows(parts, startMin, endMin, city) {
    if (!parts.length) return [];
    const span = Math.max(parts.length, endMin - startMin);
    const slot = Math.max(1, Math.floor(span / parts.length));
    return parts.map((title, index) => {
      const start = Math.min(endMin, startMin + index * slot);
      const end = Math.min(endMin, start + slot);
      return {
        type: "attraction", indoor: false, start, end, node: String(index + 1), title,
        desc: `来自旅程规划的手动行程 · ${city}`,
        meta: { text: "手动安排", pill: true, tone: "mint" },
        placeName: title
      };
    });
  }
  function manualDayFromParts(parts, options) {
    const { date, label, city, startMin, endMin, weatherDay } = options;
    const rows = parts.length
      ? manualScheduleRows(parts, startMin, endMin, city)
      : [{
          type: "free", start: startMin, end: endMin, node: "闲", title: "自由活动",
          desc: "这一天还没有具体安排，可在行程页继续补充地点",
          meta: { text: "尚未安排", pill: false, tone: "" }
        }];
    const items = rows.filter((row) => row.type === "attraction").map((row, index) => ({
      name: row.title, indoor: false, big: false, famous: false, heat: 45, level: "手动安排", tone: "mint",
      queueMin: 0, queueMax: 0, queueText: "—", duration: row.end - row.start,
      reason: "来自旅程规划的手动行程", start: row.start, end: row.end, order: index + 1
    }));
    const visitMin = rows.filter((row) => row.type === "attraction").reduce((sum, row) => sum + row.end - row.start, 0);
    return {
      date, weatherDay, label, rows, items, overflow: [],
      stats: { totalMin: endMin - startMin, scheduledMin: visitMin, freeMin: Math.max(0, endMin - startMin - visitMin), visitMin, mealMin: 0, transportMin: 0 }
    };
  }
  function manualPlanFromRows(plan) {
    const texts = (Array.isArray(plan?.itineraryRows) ? plan.itineraryRows : [])
      .map((row) => String(row || "").trim())
      .filter(Boolean);
    if (!texts.length) return null;
    const city = cleanCity(String(plan.city || "").split("·").at(-1) || defaultCity) || defaultCity;
    const startDateMatch = String(plan.startDate || "").match(/\d{4}-\d{2}-\d{2}/);
    const startDate = startDateMatch?.[0] || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const startMin = toMinutes("09:00"), endMin = toMinutes("21:00");
    const dayCount = isLong ? Math.max(1, Number(plan.days) || texts.length) : 1;
    const days = isLong
      ? Array.from({ length: dayCount }, (_, index) => {
          const date = dateAfter(startDate, index);
          const weatherDay = { date, weatherCode: 1, max: 20, min: 12, rain: 0, temp: 16 };
          return manualDayFromParts(routeParts(texts[index] || ""), { date, label: `Day ${index + 1}`, city, startMin, endMin, weatherDay });
        })
      : [manualDayFromParts(routeParts(texts.join(" → ")), {
          date: startDate, label: "当天", city, startMin, endMin,
          weatherDay: { date: startDate, weatherCode: 1, max: 20, min: 12, rain: 0, temp: 16 }
        })];
    const placeNames = [...new Set(texts.flatMap(routeParts))];
    return {
      city,
      places: placeNames.map((name) => ({ name, source: "plan" })),
      plan: { mode: isLong ? "long" : "short", city, days, overflow: [], generatedAt: plan.updatedAt || new Date().toISOString(), manual: true }
    };
  }
  function targetPlacesForLong() {
    const days = tripDays();
    return days <= 2 ? days * 2 : Math.max(4, (days - 2) * 2 + 2);
  }

  const BIG_PLACE = /博物院|博物馆|美术馆|纪念馆|科技馆|海洋馆|水族馆|大熊猫|熊猫基地|基地|风景区|景区|度假区|乐园|迪士尼|环球影城|长城|故宫|颐和园|天坛|都江堰|乐山大佛|大佛|长江索道|城墙|山|湖|古镇|动物园|植物园|世博园/;
  const INDOOR_PLACE = /博物馆|博物院|美术馆|纪念馆|展览|科技馆|海洋馆|水族馆|图书馆|美术馆|商场|购物中心|古城|寺院|文殊院|大慈寺|寺|宫|馆/;
  const FAMOUS_PLACE = /故宫|迪士尼|环球影城|长城|西湖|兵马俑|秦始皇帝陵|大熊猫|熊猫基地|都江堰|乐山大佛|灵隐寺|布达拉宫|黄山|泰山|峨眉山|九寨沟|黄鹤楼|橘子洲|外滩|天安门|颐和园|天坛|三星堆|莫高窟|鼓浪屿|张家界|漓江|趵突泉|长隆|洪崖洞|宽窄巷子|文殊院/;

  function estimatePlace(name, dateString, weatherDay, order = 0) {
    const indoor = INDOOR_PLACE.test(name);
    const big = BIG_PLACE.test(name);
    const famous = FAMOUS_PLACE.test(name);
    const weekend = [0, 6].includes(new Date(`${dateString}T12:00:00+08:00`).getDay());
    const month = Number(String(dateString).slice(5, 7)) || 1;
    let heat = 38 + (famous ? 38 : 0) + (big ? 9 : 0) + (order === 0 ? 7 : 0) + (weekend ? 10 : 0);
    if (weatherDay.rain >= 45 && indoor) heat += 12;
    if ([7, 8, 10].includes(month)) heat += 7;
    if (/商场|步行街/.test(name)) heat -= 14;
    heat = Math.max(24, Math.min(96, heat));
    let level = "热度中低";
    let tone = "mint";
    if (heat >= 82) { level = "热门景点"; tone = "coral"; }
    else if (heat >= 66) { level = "热度高"; tone = "coral"; }
    else if (heat >= 48) { level = "热度中"; tone = "amber"; }
    const queueMin = heat >= 82 ? 40 : heat >= 66 ? 25 : heat >= 48 ? 15 : 8;
    const queueMax = heat >= 82 ? 60 : heat >= 66 ? 40 : heat >= 48 ? 25 : 15;
    const duration = infamousDuration(name, big);
    const reason = `${weekend ? "周末" : "工作日"} · ${indoor ? "室内" : "户外"}${weatherDay.rain >= 45 && indoor ? " · 雨天更热门" : ""}`;
    return {
      name, indoor, big, famous, heat, level, tone,
      queueMin, queueMax, queueText: queueMin ? `${queueMin}–${queueMax} 分` : "无需排队",
      duration, reason
    };
  }
  function infamousDuration(name, big) {
    if (/商场|步行街/.test(name)) return 90;
    if (big || FAMOUS_PLACE.test(name)) return 120;
    if (/公园|古镇|街区|巷子|广场|寺|庙/.test(name)) return 75;
    return 60;
  }

  const legCache = new Map();
  async function getLeg(origin, destination, city) {
    const key = `${origin}|${destination}|${city}`;
    if (legCache.has(key)) return legCache.get(key);
    try {
      const data = await api(`/api/route-info?origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&city=${encodeURIComponent(city)}`);
      const driving = data.driving || {};
      const distanceKm = Math.max(0.5, Math.round((Number(driving.distanceMeters || data.straightKm * 1220) || 3000) / 100) / 10);
      let minutes = Math.max(8, Math.round(Number(driving.durationSeconds || 900) / 60));
      const rain = Number(state.ctx?.rain || 0);
      if (rain >= 50) minutes += 5;
      else if (rain >= 30) minutes += 3;
      const result = { minutes, distanceKm, source: driving.source || "rule" };
      legCache.set(key, result);
      return result;
    } catch {
      const fallback = { minutes: 15, distanceKm: 3.2, source: "fallback" };
      legCache.set(key, fallback);
      return fallback;
    }
  }
  function travelMode(distanceKm) {
    if (distanceKm <= 1.2) return "步行 / 骑行";
    if (distanceKm <= 5) return "打车 / 公交";
    return "轨道交通 / 打车";
  }

  function pushMeal(rows, cursor, mealName, city, weatherDay) {
    const label = mealName === "lunch" ? "午餐" : "晚餐";
    rows.push({
      type: "food", start: cursor, end: cursor + 60, node: "食",
      title: `${label} · ${city}附近`,
      desc: `用餐 60 分钟 · ${weatherText(weatherDay.weatherCode)} ${weatherDay.temp}°C，就近选择`,
      meta: { text: "已留足 60 分钟", pill: false, tone: "" }
    });
    return cursor + 60;
  }

  async function buildDayPlan({ places, date, weatherDay, startMin, endMin, city }) {
    const rows = [];
    const items = [];
    const overflow = [];
    let cursor = startMin;
    let lunchDone = false;
    let dinnerDone = false;
    let previousPlace = "";
    let attractionIndex = 0;
    let scheduledSinceBuffer = 0;

    for (let order = 0; order < places.length; order++) {
      const place = places[order];
      if (!lunchDone && cursor >= 11 * 60 + 30 && cursor < 14 * 60) {
        cursor = pushMeal(rows, cursor, "lunch", city, weatherDay);
        lunchDone = true;
      }
      if (!dinnerDone && cursor >= 17 * 60 + 30 && cursor < 20 * 60 + 30) {
        cursor = pushMeal(rows, cursor, "dinner", city, weatherDay);
        dinnerDone = true;
      }
      const info = estimatePlace(place.name, date, weatherDay, order);
      const leg = previousPlace
        ? await getLeg(previousPlace, place.name, city)
        : { minutes: 15, distanceKm: 3.2, source: "city-start" };
      const visitTotal = info.duration + info.queueMin;
      const visitEnd = cursor + leg.minutes + visitTotal;
      if (visitEnd > endMin) {
        overflow.push({ name: place.name, neededMin: leg.minutes + visitTotal, overBy: visitEnd - endMin });
        continue;
      }
      rows.push({
        type: "transport", start: cursor, end: cursor + leg.minutes, node: "车",
        title: `前往${place.name}`,
        desc: `${travelMode(leg.distanceKm)} · 约 ${leg.distanceKm} km · ${leg.source === "amap-driving" ? "参考高德路线" : "交通耗时估算"}`,
        meta: { text: `约 ${leg.minutes} 分钟`, pill: false, tone: "" }
      });
      cursor += leg.minutes;
      attractionIndex += 1;
      rows.push({
        type: "attraction", indoor: info.indoor, start: cursor, end: cursor + visitTotal, node: String(attractionIndex),
        title: place.name,
        desc: `${info.big ? "大景点" : "小景点"} · 停留 ${humanDuration(info.duration)} · 预估排队 ${info.queueMin} 分钟`,
        meta: { text: `${info.level} · 排队 ${info.queueText}`, pill: true, tone: info.tone },
        placeName: place.name
      });
      items.push({ ...info, start: cursor, end: cursor + visitTotal, order: attractionIndex });
      cursor += visitTotal;
      previousPlace = place.name;
      scheduledSinceBuffer += 1;
      if (scheduledSinceBuffer >= 2 && cursor + 30 <= endMin - 15) {
        rows.push({
          type: "free", start: cursor, end: cursor + 30, node: "闲",
          title: "空闲缓冲 · 喝口水或附近休息",
          desc: "30 分钟留白，不把时间排满",
          meta: { text: "自由时间", pill: false, tone: "" }
        });
        cursor += 30;
        scheduledSinceBuffer = 0;
      }
      if (!lunchDone && cursor >= 11 * 60 + 30 && cursor < 14 * 60) {
        cursor = pushMeal(rows, cursor, "lunch", city, weatherDay);
        lunchDone = true;
      }
      if (!dinnerDone && cursor >= 17 * 60 + 30 && cursor < 20 * 60 + 30) {
        cursor = pushMeal(rows, cursor, "dinner", city, weatherDay);
        dinnerDone = true;
      }
    }

    if (items.length && cursor < endMin) {
      rows.push({
        type: "free", start: cursor, end: endMin, node: "闲",
        title: "自由活动 / 提前休息",
        desc: `${humanDuration(endMin - cursor)} 留白，可随时回住处或继续闲逛`,
        meta: { text: `${humanDuration(endMin - cursor)} 缓冲`, pill: false, tone: "" }
      });
    }

    const visitMin = items.reduce((sum, item) => sum + item.duration + item.queueMin, 0);
    const mealMin = rows.filter((row) => row.type === "food").reduce((sum, row) => sum + row.end - row.start, 0);
    const transportMin = rows.filter((row) => row.type === "transport").reduce((sum, row) => sum + row.end - row.start, 0);
    const totalMin = Math.max(0, endMin - startMin);
    const scheduledMin = Math.min(totalMin, visitMin + mealMin + transportMin);
    const freeMin = Math.max(0, totalMin - scheduledMin);
    return {
      date, weatherDay, startMin, endMin, rows, items, overflow,
      stats: { totalMin, scheduledMin, freeMin, visitMin, mealMin, transportMin }
    };
  }

  async function buildShortPlan() {
    const startMin = toMinutes(state.start), endMin = toMinutes(state.end);
    const weatherDay = dayContext(0);
    const day = await buildDayPlan({ places: state.places, date: weatherDay.date, weatherDay, startMin, endMin, city: state.city });
    if (!day.items.length) {
      day.rows = [{
        type: "free", start: startMin, end: endMin, node: "!",
        title: "当前时间范围放不下已选地点",
        desc: "请延长结束时间，或先从上方移除部分地点后再生成",
        meta: { text: "未生成有效日程", pill: true, tone: "coral" }
      }];
      day.stats = { totalMin: endMin - startMin, scheduledMin: 0, freeMin: endMin - startMin, visitMin: 0, mealMin: 0, transportMin: 0 };
    }
    return { mode: "short", city: state.city, days: [{ ...day, label: "今天" }], overflow: day.overflow, generatedAt: new Date().toISOString() };
  }

  async function buildLongPlan() {
    const daysCount = tripDays();
    const startMin = toMinutes(state.start), endMin = toMinutes(state.end);
    let pending = [...state.places];
    const days = [];
    const weights = daysCount <= 2
      ? Array(daysCount).fill(1)
      : [1, ...Array(daysCount - 2).fill(2), 1];
    for (let index = 0; index < daysCount; index++) {
      const weatherDay = dayContext(index);
      if (!pending.length) {
        const totalMin = endMin - startMin;
        days.push({
          date: weatherDay.date, weatherDay, label: `Day ${index + 1}`,
          rows: [{
            type: "free", start: startMin, end: endMin, node: "闲",
            title: "自由活动 / 休息日",
            desc: "这一天还没有安排景点，可从右侧推荐中继续选择",
            meta: { text: "尚未安排景点", pill: false, tone: "" }
          }],
          items: [], overflow: [], stats: { totalMin, scheduledMin: 0, freeMin: totalMin, visitMin: 0, mealMin: 0, transportMin: 0 }
        });
        continue;
      }
      const remainingDays = daysCount - index;
      const remainingWeight = weights.slice(index).reduce((sum, value) => sum + value, 0) || 1;
      let desired = Math.max(1, Math.round(pending.length * weights[index] / remainingWeight));
      if (pending.length > remainingDays) desired = Math.min(desired, pending.length - (remainingDays - 1));
      desired = Math.min(pending.length, Math.max(1, desired));
      const attempted = pending.slice(0, desired);
      const day = await buildDayPlan({ places: attempted, date: weatherDay.date, weatherDay, startMin, endMin, city: state.city });
      const scheduledNames = new Set(day.items.map((item) => item.name));
      const carried = attempted.filter((place) => !scheduledNames.has(place.name));
      pending = [...carried, ...pending.slice(desired)];
      days.push({ ...day, label: `Day ${index + 1}` });
    }
    return {
      mode: "long", city: state.city, days: days.map((day, index) => ({ ...day, label: `Day ${index + 1}` })),
      overflow: pending, generatedAt: new Date().toISOString()
    };
  }

  function setBusy(busy) {
    state.busy = busy;
    if (!generateButton) return;
    generateButton.disabled = busy;
    generateButton.textContent = busy ? "正在查询路线并排程…" : "根据我的地点生成行程";
  }
  async function generatePlan(silent = false) {
    if (!state.places.length) {
      notify("请先输入或选择至少一个想去的地方。");
      renderPlaces();
      renderGenerateHint();
      return;
    }
    const token = ++state.generationToken;
    setBusy(true);
    try {
      const plan = isLong ? await buildLongPlan() : await buildShortPlan();
      if (token !== state.generationToken) return;
      state.plan = plan;
      state.activeDay = 0;
      state.optimized = false;
      await savePlannerState();
      renderAll();
      if (!silent) notify(isLong ? `已按 ${state.places.length} 个地点生成 ${tripDays()} 天行程。` : "已按你的想去地点生成当天行程。");
    } catch (error) {
      console.error("generate itinerary:", error);
      notify(`行程生成失败：${error.message}`);
    } finally {
      if (token === state.generationToken) setBusy(false);
    }
  }
  async function optimizeAndGenerate() {
    if (!state.places.length) {
      notify("请先输入想去的地方，再进行优化。");
      return;
    }
    const rain = Number(state.ctx?.rain ?? dayContext(0).rain ?? 0);
    if (rain >= 45) {
      state.places.sort((a, b) => Number(INDOOR_PLACE.test(b.name)) - Number(INDOOR_PLACE.test(a.name)));
    } else {
      const date = dayContext(0).date;
      const weatherDay = dayContext(0);
      state.places.sort((a, b) => estimatePlace(b.name, date, weatherDay).heat - estimatePlace(a.name, date, weatherDay).heat);
    }
    state.optimized = true;
    await generatePlan(true);
    notify(rain >= 45 ? "已按实时降雨优先安排室内景点。" : "已按热度与错峰规律重新安排顺序。");
  }

  function renderPlaces() {
    if (!chips) return;
    const count = $("#itinerary-place-count");
    if (count) count.textContent = `${state.places.length} 个`;
    chips.innerHTML = state.places.length
      ? state.places.map((place, index) => `<span class="place-chip">${esc(place.name)}<button type="button" data-remove-place="${index}" aria-label="移除${esc(place.name)}">×</button></span>`).join("")
      : `<span class="place-chip-empty">还没有添加地点。输入你想去的地方，或从下面的当地景点推荐里选择。</span>`;
  }

  function renderRecommendations() {
    if (!recommendations) return;
    const selected = new Set(state.places.map((place) => place.name));
    const items = state.recommendations.filter((item) => !selected.has(item.name)).slice(0, 8);
    const cityLabel = $("#itinerary-rec-city");
    if (cityLabel) cityLabel.textContent = state.recommendationsCity ? `${state.recommendationsCity} · 真实景点` : "正在读取当地景点";
    recommendations.innerHTML = items.length
      ? items.map((item) => `<button class="place-recommend-item" type="button" data-add-place="${esc(item.name)}" data-place-source="recommend"><span class="place-recommend-plus">＋</span><span><strong>${esc(item.name)}</strong><small>${esc(item.address || `${state.city} · 当地景点`)}</small></span></button>`).join("")
      : `<span class="place-recommend-empty">${state.recommendationsCity ? "当地推荐景点已加入或暂无可推荐景点，也可以直接在上方输入。" : "正在读取当地景点…"}</span>`;
  }

  function renderLongSuggestions() {
    const card = $(".ai-suggest-card");
    if (!card) return;
    const target = targetPlacesForLong();
    const pill = $(".ai-suggest-head .pill", card);
    if (pill) pill.innerHTML = `<i></i>已选 ${state.places.length} / 建议 ${target}`;
    const copy = $("p", card);
    const selected = new Set(state.places.map((place) => place.name));
    const items = state.recommendations.filter((item) => !selected.has(item.name)).slice(0, 3);
    if (copy) {
      copy.innerHTML = state.places.length < target
        ? `<strong>当前地点还不够丰富 ${tripDays()} 天行程。</strong>建议总数约 ${target} 个；下面只做推荐，是否加入由你决定。`
        : `<strong>当前已选 ${state.places.length} 个地点，已经可以支撑约 ${tripDays()} 天行程。</strong>仍可从下面继续添加顺路景点。`;
    }
    const list = $(".suggest-list", card);
    if (!list) return;
    list.innerHTML = items.length
      ? items.map((item) => `<div class="suggest-row"><i>${esc(String(item.name).slice(0, 1))}</i><div class="suggest-copy"><strong>${esc(item.name)}</strong><span>${esc(String(item.address || state.city).replace(state.city, "").replace(/^[·\s]+/, "").slice(0, 28) || "当地真实景点，可加入后再规划")}</span></div><button class="suggest-add" type="button" data-add-place="${esc(item.name)}" data-place-source="recommend">＋ 加入行程</button></div>`).join("")
      : `<div class="suggest-empty">暂无可继续推荐的景点，你可以直接在上方输入想去的地方。</div>`;
  }

  function renderGenerateHint() {
    const hint = $("#itinerary-generate-hint");
    if (!hint) return;
    if (!state.places.length) hint.textContent = "未输入地点前不会自动规划";
    else if (!state.plan) hint.textContent = `已选 ${state.places.length} 个地点，点击按钮后才会生成行程`;
    else hint.textContent = `已按 ${state.places.length} 个地点生成；地点或时间改动后会自动重算`;
  }
  function renderContextLine() {
    const line = $("#itinerary-context-line");
    const first = dayContext(0);
    const base = `${state.city} · ${weatherText(first.weatherCode)} ${first.temp}°C · 每天 ${state.start}–${state.end}`;
    const context = isLong
      ? `${base} · ${tripDays()} 天 · 先输入或选择想去的地方，再生成整趟行程`
      : `${base} · 先输入或选择想去的地方，再生成当天时间表`;
    if (line) line.textContent = context;
    const heading = $(".page-title h1");
    if (heading) heading.textContent = isLong ? `${tripDays()} 天行程，先选你真正想去的地方` : `${state.city}一日行程，由你想去的地方决定`;
    const pageCopy = $(".page-title p");
    if (pageCopy) pageCopy.textContent = context;
  }

  function rowMarkup(row, rowIndex, dayIndex) {
    const classes = ["schedule-row"];
    if (row.type === "transport") classes.push("is-transport");
    if (row.type === "food") classes.push("is-food");
    if (row.type === "free") classes.push("is-free");
    if (row.type === "attraction" && row.indoor) classes.push("is-indoor");
    const meta = row.meta?.pill
      ? `<span class="pill ${row.meta.tone || "amber"}"><i></i>${esc(row.meta.text)}</span>`
      : `<span>${esc(row.meta?.text || "")}</span>`;
    return `<div class="${classes.join(" ")}" style="--row-delay:${Math.min(rowIndex, 10) * 65}ms" data-day-index="${dayIndex}" data-row-index="${rowIndex}">
      <div class="schedule-time" contenteditable="true" spellcheck="false">${esc(row.timeText || `${fromMinutes(row.start)}–${fromMinutes(row.end)}`)}</div>
      <div class="schedule-node"><i>${esc(row.node || "·")}</i></div>
      <div class="schedule-content"><strong contenteditable="true" spellcheck="false">${esc(row.title)}</strong><span contenteditable="true" spellcheck="false">${esc(row.desc)}</span></div>
      <div class="schedule-side-meta">${meta}</div>
    </div>`;
  }
  const CURVED_ROUTE_POINTS = {
    1: [[50, 48]],
    2: [[28, 52], [72, 42]],
    3: [[18, 56], [50, 30], [82, 58]],
    4: [[14, 58], [38, 30], [64, 70], [86, 48]],
    5: [[12, 56], [36, 28], [54, 58], [28, 84], [76, 76]],
    6: [[13, 54], [32, 28], [50, 52], [70, 24], [48, 84], [82, 68]],
    7: [[13, 54], [31, 30], [49, 52], [68, 24], [19, 82], [46, 86], [81, 66]]
  };
  const CURVED_ROUTE_ROTATIONS = [-2.4, 1.7, -1, 1.9, -1.6, 1.2, -1.2];
  function curvedRowTone(row) {
    if (row.type === "transport") return "#42b4e2";
    if (row.type === "food") return "#ffab36";
    if (row.type === "free") return "#bca97c";
    if (row.type === "attraction" && row.indoor) return "#33c3a2";
    return "#ff6c57";
  }
  function smoothRoutePath(points) {
    if (!points.length) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
    }
    return d;
  }
  function renderRows(day, dayIndex) {
    if (!scheduleList) return;
    const rows = day.rows || [];
    const major = rows.map((row, index) => ({ row, index })).filter((item) => item.row.type === "attraction" || item.row.type === "food");
    const points = CURVED_ROUTE_POINTS[major.length];
    if (!points) {
      scheduleList.classList.remove("is-curved-route");
      scheduleList.innerHTML = rows.map((row, index) => rowMarkup(row, index, dayIndex)).join("");
      return;
    }
    scheduleList.classList.add("is-curved-route");
    const svgPoints = points.map(([x, y]) => ({ x: x * 10, y: y * 7.2 }));
    const path = smoothRoutePath(svgPoints);
    const majorPosition = new Map(major.map((item, index) => [item.index, index]));
    const gapChips = [];
    let gapSlot = 0;
    rows.forEach((row, index) => {
      if (majorPosition.has(index)) return;
      let previous = -1, next = -1;
      for (let i = index - 1; i >= 0; i--) if (majorPosition.has(i)) { previous = i; break; }
      for (let i = index + 1; i < rows.length; i++) if (majorPosition.has(i)) { next = i; break; }
      if (previous < 0 || next < 0) return;
      const a = points[majorPosition.get(previous)], b = points[majorPosition.get(next)];
      const slot = gapSlot++;
      const x = Math.max(8, Math.min(92, (a[0] + b[0]) / 2 + ((slot % 3) - 1) * 8));
      const y = Math.max(10, Math.min(91, (a[1] + b[1]) / 2 + 9 + (slot % 2 ? 4 : 0)));
      const free = row.type === "free";
      const icon = free ? "☕" : /地铁|轨道/.test(row.title || "") ? "🚇" : /步行/.test(row.desc || "") ? "🚶" : /骑行/.test(row.desc || "") ? "🚲" : "🚌";
      const text = free ? `${row.title || "空闲"}${row.meta?.text ? " · " + row.meta.text : ""}` : (row.meta?.text || row.title || "");
      gapChips.push(`<span class="route-gap-chip" style="left:${x}%;top:${y}%">${icon} <b>${esc(text)}</b></span>`);
    });
    const nodes = major.map(({ row }, index) => `<span class="curved-node" style="left:${points[index][0]}%;top:${points[index][1]}%;--tone:${curvedRowTone(row)}"><i>${esc(row.node || "·")}</i></span>`).join("");
    const cards = major.map(({ row, index }) => rowMarkup(row, index, dayIndex)).join("");
    scheduleList.innerHTML = `<div class="route-curved-board">
      <svg class="route-ribbon" viewBox="0 0 1000 720" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="itineraryRouteGradient" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#ff6c57"/><stop offset=".34" stop-color="#ffab36"/><stop offset=".67" stop-color="#33c3a2"/><stop offset="1" stop-color="#42b4e2"/></linearGradient></defs>
        <path class="route-glow" d="${path}"/><path class="route-shadow" d="${path}"/><path class="route-side" d="${path}"/><path class="route-top" d="${path}"/><path class="route-color" d="${path}"/><path class="route-dash" d="${path}"/>
      </svg>
      ${gapChips.join("")}${nodes}${cards}
    </div>`;
    scheduleList.querySelectorAll(".schedule-row").forEach((element, index) => {
      element.style.left = `${points[index][0]}%`;
      element.style.top = `${points[index][1]}%`;
      element.style.setProperty("--rot", `${CURVED_ROUTE_ROTATIONS[index % CURVED_ROUTE_ROTATIONS.length]}deg`);
    });
  }

  function renderEmptySchedule() {
    scheduleList?.classList.remove("is-curved-route");
    if (tabs) tabs.innerHTML = `<button class="trip-day-tab is-active" type="button"><span>等待生成</span><strong>先选择想去的地方</strong></button>`;
    const title = $("#schedule-title");
    if (title) title.textContent = "还没有生成行程";
    const subtitle = $("#schedule-subtitle");
    if (subtitle) subtitle.textContent = "先在上面输入或选择想去的地方，系统不会替你擅自规划";
    if (scheduleList) {
      scheduleList.innerHTML = `<div class="itinerary-empty-state"><div class="itinerary-empty-icon">?</div><h3>告诉我你想去哪里</h3><p>输入地点名称，或点击上方的当地景点推荐。选好后再点「根据我的地点生成行程」。</p></div>`;
    }
    const pace = $("#itinerary-pace-pill");
    if (pace) pace.innerHTML = "<i></i>等待输入地点";
    resetHealthPanel();
    resetConflictPanel();
    resetEstimatePanel();
    renderLongSuggestions();
  }

  function updateTimeHealth(day) {
    const card = isLong ? $(".trip-health-card") : $(".budget-card");
    if (!card || !day) { resetHealthPanel(); return; }
    const stats = day.stats;
    const scheduled = stats.scheduledMin, total = Math.max(1, stats.totalMin), free = stats.freeMin;
    const pct = Math.max(0.04, Math.min(1, scheduled / total));
    const ring = $(".budget-ring circle:last-of-type", card);
    if (ring) ring.style.strokeDashoffset = String(Math.round(308 * (1 - pct)));
    const ringValue = $(".budget-ring-copy strong", card);
    if (ringValue) ringValue.textContent = compactDuration(scheduled);
    const ringSub = $(".budget-ring-copy span", card);
    if (ringSub) ringSub.textContent = `已安排 / 共 ${compactDuration(total)}`;
    const pill = $(".card-head .pill", card);
    if (pill) {
      const ratio = free / total;
      if (isLong) pill.innerHTML = `<i></i>${ratio >= 0.35 ? "宽松" : ratio >= 0.18 ? "松紧适中" : "偏紧凑"}`;
      else pill.innerHTML = `<i></i>剩余 ${humanDuration(free)}`;
    }
    const values = $$(".budget-legend .budget-row b", card);
    [stats.visitMin, stats.mealMin, stats.transportMin, stats.freeMin].forEach((value, index) => {
      if (values[index]) values[index].textContent = compactDuration(value);
    });
    const pace = $("#itinerary-pace-pill");
    if (pace) {
      const ratio = free / total;
      pace.innerHTML = `<i></i>路线松紧：${ratio >= 0.35 ? "宽松" : ratio >= 0.18 ? "适中" : "紧凑"}`;
    }
  }
  function resetHealthPanel() {
    const card = isLong ? $(".trip-health-card") : $(".budget-card");
    if (!card) return;
    const ring = $(".budget-ring circle:last-of-type", card);
    if (ring) ring.style.strokeDashoffset = "308";
    const ringValue = $(".budget-ring-copy strong", card); if (ringValue) ringValue.textContent = "0h";
    const ringSub = $(".budget-ring-copy span", card); if (ringSub) ringSub.textContent = "等待生成行程";
    const pill = $(".card-head .pill", card); if (pill) pill.innerHTML = "<i></i>尚未生成";
    $$(".budget-legend .budget-row b", card).forEach((item) => { item.textContent = "—"; });
  }

  function updateConflictPanel(plan) {
    const card = $(".conflict-card");
    if (!card || !plan) { resetConflictPanel(); return; }
    const title = $(".conflict-title", card);
    const copy = $("p", card);
    const actions = $(".conflict-actions", card);
    const overflow = plan.overflow || [];
    if (overflow.length) {
      card.classList.add("is-overdue");
      card.classList.remove("is-ok");
      const first = overflow[0];
      if (title) title.innerHTML = `<span>!</span>有 ${overflow.length} 个地点放不下，会超时`;
      if (copy) copy.innerHTML = `<strong>${esc(first.name)}</strong> 至少还需要 ${humanDuration(first.neededMin || 90)}，当前日程会<strong>超出约 ${humanDuration(first.overBy || 30)}</strong>。`;
      if (actions) actions.innerHTML = overflow.slice(0, 2).map((item, index) => `<div class="conflict-action"><span>${index === 0 ? "推荐暂不安排" : "备选移除"}：${esc(item.name)}（含转场）</span><strong>超出约 ${humanDuration(item.overBy || 30)}</strong></div>`).join("");
    } else {
      card.classList.add("is-ok");
      card.classList.remove("is-overdue");
      const free = (plan.days[0]?.stats?.freeMin) || 0;
      const selected = new Set(state.places.map((place) => place.name));
      const next = state.recommendations.find((item) => !selected.has(item.name));
      if (title) title.innerHTML = `<span>✓</span>当前行程没有超时`;
      if (copy) copy.innerHTML = `已选地点都能排进时间范围，还保留约 <strong>${humanDuration(free)}</strong> 空闲。想加地点可直接在上方输入，系统会重新计算。`;
      if (actions) actions.innerHTML = next
        ? `<div class="conflict-action"><span>还可以考虑：${esc(next.name)}</span><strong>点击上方推荐加入后再生成</strong></div>`
        : "";
    }
  }
  function resetConflictPanel() {
    const card = $(".conflict-card");
    if (!card) return;
    card.classList.remove("is-ok", "is-overdue");
    const title = $(".conflict-title", card); if (title) title.innerHTML = "<span>i</span>等待生成行程后再计算超时";
    const copy = $("p", card); if (copy) copy.textContent = "先输入想去的地方；时间不够时，这里会给出超出时长和推荐移除项。";
    const actions = $(".conflict-actions", card); if (actions) actions.innerHTML = "";
  }

  function updateEstimatePanel(day) {
    const card = $(".estimate-card");
    if (!card || !day) { resetEstimatePanel(); return; }
    const list = $(".estimate-list", card);
    if (list) {
      list.innerHTML = day.items.length
        ? day.items.map((item) => `<div class="estimate-row ${item.heat >= 80 ? "is-high" : ""}"><span>${esc(item.name)}</span><b>${esc(item.level)} · ${esc(item.reason)}</b><em>${esc(item.queueText)}</em></div>`).join("")
        : `<div class="estimate-row"><span>暂无已安排景点</span><b>选择地点后显示预估</b><em>—</em></div>`;
    }
    const note = $(".estimate-note span", card);
    if (note) note.textContent = `数值按 ${weekdayOf(day.date)}、${weatherText(day.weatherDay.weatherCode)}、季节和景点类型规律估算，不是实时客流；交通距离参考高德路线，耗时按规则估算。`;
  }
  function resetEstimatePanel() {
    const card = $(".estimate-card");
    if (!card) return;
    const list = $(".estimate-list", card);
    if (list) list.innerHTML = `<div class="estimate-row"><span>等待选择地点</span><b>生成行程后显示热度与排队预估</b><em>—</em></div>`;
    const note = $(".estimate-note span", card);
    if (note) note.textContent = "数值将按日期、天气和景点类型规律估算，不是实时客流。";
  }

  function updateScheduleHeader(day, dayIndex) {
    const title = $("#schedule-title");
    const subtitle = $("#schedule-subtitle");
    const status = $("#schedule-save-state");
    if (isLong) {
      if (title) title.textContent = `${day.label} · ${day.items.length ? day.items.map((item) => item.name).slice(0, 2).join("与") : "自由活动"}`;
      if (subtitle) subtitle.textContent = `${day.date.slice(5).replace("-", "/")} ${weekdayOf(day.date)} · ${weatherText(day.weatherDay.weatherCode)} ${day.weatherDay.min}—${day.weatherDay.max}°C · ${day.items.length} 个已选地点`;
    } else {
      if (title) title.textContent = day.items.length ? "今天的路线" : "今天没有排入景点";
      if (subtitle) subtitle.textContent = `${day.date} ${weekdayOf(day.date)} · ${weatherText(day.weatherDay.weatherCode)} ${day.weatherDay.min}—${day.weatherDay.max}°C · ${day.items.length} 个景点 · ${day.rows.filter((row) => row.type === "food").length} 次正餐`;
    }
    if (status) status.innerHTML = "<i></i>已自动保存";
    const transportPill = $(".schedule-head-tools .pill:not(#schedule-save-state)");
    if (transportPill) transportPill.innerHTML = "<i></i>交通：高德距离 + 规则耗时";
  }

  function renderShortPlan() {
    const day = state.plan?.days?.[0];
    if (!day) { renderEmptySchedule(); return; }
    updateScheduleHeader(day, 0);
    renderRows(day, 0);
    updateTimeHealth(day);
    updateConflictPanel(state.plan);
    updateEstimatePanel(day);
  }
  function renderLongPlan() {
    const plan = state.plan;
    if (!plan?.days?.length) { renderEmptySchedule(); return; }
    state.activeDay = Math.max(0, Math.min(plan.days.length - 1, state.activeDay));
    if (tabs) {
      tabs.innerHTML = plan.days.map((day, index) => `<button class="trip-day-tab ${index === state.activeDay ? "is-active" : ""}" type="button" data-day-tab="${index}"><span>${day.label} · ${day.date.slice(5).replace("-", "/")} <b>${weatherText(day.weatherDay.weatherCode)}</b></span><strong>${day.items.length ? day.items.map((item) => item.name).slice(0, 2).join(" · ") : "自由活动"}</strong></button>`).join("");
    }
    const day = plan.days[state.activeDay];
    updateScheduleHeader(day, state.activeDay);
    renderRows(day, state.activeDay);
    updateTimeHealth(day);
    updateConflictPanel(plan);
    updateEstimatePanel(day);
    renderLongSuggestions();
  }

  function renderAll() {
    if (startInput) startInput.value = state.start;
    if (endInput) endInput.value = state.end;
    renderPlaces();
    renderRecommendations();
    renderLongSuggestions();
    renderGenerateHint();
    renderContextLine();
    if (state.plan) (isLong ? renderLongPlan() : renderShortPlan());
    else renderEmptySchedule();
    const optimize = optimizeButton;
    if (optimize) optimize.disabled = !state.places.length;
  }

  async function addPlace(name, source = "user") {
    let cleaned = String(name || "").replace(/\s+/g, " ").trim();
    if (!cleaned) return false;
    if (isObviousInvalidPlace(cleaned)) {
      notify("请输入真实存在的地点，例如景区、博物馆、街区、商场或餐厅名称。");
      return false;
    }
    if (source === "user") {
      const submit = placeForm?.querySelector('button[type="submit"]');
      const original = submit?.textContent || "＋ 添加地点";
      if (submit) { submit.disabled = true; submit.textContent = "核实地点中…"; }
      try {
        const check = await validatePlaceName(cleaned);
        if (!check.valid) {
          notify(check.message || `没有在${state.city}找到这个真实地点，请检查名称。`);
          return false;
        }
        if (check.name) cleaned = check.name;
      } catch (error) {
        notify(`地点核实失败：${error.message}`);
        return false;
      } finally {
        if (submit) { submit.disabled = false; submit.textContent = original; }
      }
    }
    if (state.places.some((place) => place.name === cleaned)) {
      notify("这个地点已经在你的清单里了。");
      return false;
    }
    state.places.push({ name: cleaned, source });
    renderPlaces();
    renderRecommendations();
    renderLongSuggestions();
    renderGenerateHint();
    if (state.plan) await generatePlan(true);
    else queueSave();
    return true;
  }
  async function removePlace(index) {
    state.places.splice(index, 1);
    renderPlaces();
    renderRecommendations();
    renderLongSuggestions();
    renderGenerateHint();
    if (state.places.length && state.plan) await generatePlan(true);
    else {
      state.plan = null;
      renderEmptySchedule();
      await savePlannerState();
    }
  }
  async function loadRecommendations(city) {
    try {
      const data = await api(`/api/places?city=${encodeURIComponent(city)}&kind=attraction`);
      const seen = new Set();
      state.recommendations = (data.items || [])
        .filter((item) => item.name && !/公交站|停车场|游客中心|售票处|地铁站/.test(item.name))
        .filter((item) => !seen.has(item.name) && seen.add(item.name))
        .slice(0, 12)
        .map((item) => ({ ...item, address: item.address && item.address !== city ? item.address : `${city} · 当地景点` }));
      state.recommendationsCity = city;
    } catch {
      state.recommendations = [];
      state.recommendationsCity = city;
    }
    renderRecommendations();
    renderLongSuggestions();
  }

  function bindEvents() {
    placeForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const added = await addPlace(placeInput?.value || "", "user");
      if (added && placeInput) placeInput.value = "";
    });
    chips?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-place]");
      if (button) removePlace(Number(button.dataset.removePlace));
    });
    recommendations?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-add-place]");
      if (button) addPlace(button.dataset.addPlace, button.dataset.placeSource || "recommend");
    });
    $(".suggest-list")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-add-place]");
      if (button) addPlace(button.dataset.addPlace, button.dataset.placeSource || "recommend");
    });
    generateButton?.addEventListener("click", () => generatePlan(false));
    optimizeButton?.addEventListener("click", optimizeAndGenerate);
    startInput?.addEventListener("change", () => {
      const next = startInput.value || "09:00";
      if (toMinutes(next) >= toMinutes(state.end) - 60) { startInput.value = state.start; return notify("开始时间需要至少早于结束时间 1 小时。"); }
      state.start = next;
      if (state.plan) generatePlan(true);
      else { renderContextLine(); queueSave(); }
    });
    endInput?.addEventListener("change", () => {
      const next = endInput.value || "21:00";
      if (toMinutes(next) <= toMinutes(state.start) + 60) { endInput.value = state.end; return notify("结束时间需要至少晚于开始时间 1 小时。"); }
      state.end = next;
      if (state.plan) generatePlan(true);
      else { renderContextLine(); queueSave(); }
    });
    tabs?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-day-tab]");
      if (!button) return;
      state.activeDay = Number(button.dataset.dayTab);
      renderLongPlan();
    });
    scheduleList?.addEventListener("input", (event) => {
      if (!event.target.isContentEditable || !state.plan) return;
      const rowEl = event.target.closest(".schedule-row");
      if (!rowEl) return;
      const dayIndex = Number(rowEl.dataset.dayIndex), rowIndex = Number(rowEl.dataset.rowIndex);
      const row = state.plan.days?.[dayIndex]?.rows?.[rowIndex];
      if (!row) return;
      if (event.target.classList.contains("schedule-time")) row.timeText = event.target.textContent.trim();
      else if (event.target.tagName === "STRONG") row.title = event.target.textContent.trim();
      else if (event.target.tagName === "SPAN") row.desc = event.target.textContent.trim();
      queueSave();
    });
  }

  async function initPlanner() {
    bindEvents();
    const linkedId = activePlanId();
    const linkedPlan = await loadLinkedPlan(linkedId);
    const scoped = linkedId ? await loadPlannerState(linkedId) : null;
    let saved = scoped;
    if (!hasUsableItinerary(saved) && hasUsableItinerary(linkedPlan?.itinerary)) saved = linkedPlan.itinerary;
    const manual = linkedPlan ? manualPlanFromRows(linkedPlan) : null;
    if (linkedId && !hasUsableItinerary(saved) && !manual) {
      const globalState = await loadPlannerState();
      const linkedCity = cleanCity(String(linkedPlan?.city || "").split("·").at(-1) || "");
      const globalCity = cleanCity(String(globalState?.plan?.city || globalState?.city || "").split("·").at(-1) || "");
      if (hasUsableItinerary(globalState) && linkedCity && globalCity === linkedCity) saved = globalState;
    }
    if (linkedPlan && manual && !hasUsableItinerary(saved)) {
      state.city = manual.city;
      state.loadedCity = manual.city;
      state.places = manual.places;
      state.plan = manual.plan;
      state.start = "09:00";
      state.end = "21:00";
      state.activeDay = 0;
      state.optimized = false;
    } else if (saved) {
      state.city = saved.city || defaultCity;
      state.loadedCity = saved.city || null;
      state.places = Array.isArray(saved.places) ? saved.places.filter((place) => place?.name && !isObviousInvalidPlace(place.name)) : [];
      state.start = saved.start || "09:00";
      state.end = saved.end || "21:00";
      state.plan = saved.plan || null;
      state.activeDay = 0;
      state.optimized = Boolean(saved.optimized);
    } else if (linkedPlan) {
      state.city = cleanCity(String(linkedPlan.city || "").split("·").at(-1) || defaultCity) || defaultCity;
      state.loadedCity = state.city;
      state.places = [];
      state.plan = null;
    }
    renderAll();
    await loadRecommendations(state.city);
    if (linkedId && hasUsableItinerary(state.plan) && !state.plan.manual && !hasUsableItinerary(scoped)) {
      await savePlannerState();
    }
  }

  window.xjInitItinerary = initPlanner;
  window.xjUpdateItineraryWeather = async (weather, ctx = {}) => {
    if (!weather) return;
    state.weather = weather;
    state.ctx = ctx;
    const nextCity = cityFromWeather(weather) || ctx.city || state.city || defaultCity;
    const changedCity = state.loadedCity && state.loadedCity !== nextCity;
    if (changedCity) {
      state.places = [];
      state.plan = null;
      state.recommendations = [];
      state.recommendationsCity = "";
      state.activeDay = 0;
      await savePlannerState();
      notify(`目的地已切换为 ${nextCity}，请重新选择想去的地方。`);
    }
    state.city = nextCity;
    state.loadedCity = nextCity;
    if (state.recommendationsCity !== nextCity) await loadRecommendations(nextCity);
    renderAll();
  };
})();
