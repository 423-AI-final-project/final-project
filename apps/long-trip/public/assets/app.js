(function () {
  const page = location.pathname.split("/").pop() || "weather.html";
  const moduleKey = location.port === "3102" ? "long-trip" : "short-trip";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s = "") => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const toast = $(".toast");
  let toastTimer;
  function notify(text) {
    if (!toast) return alert(text);
    toast.textContent = text; toast.classList.add("is-visible");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2600);
  }
  async function api(url, options = {}) {
    const r = await fetch(url, { headers: { "content-type": "application/json" }, ...options });
    const data = await r.json();
    if (!r.ok || data.ok === false) throw new Error(data.error || `请求失败 (${r.status})`);
    return data;
  }
  async function loadState(key) { try { return (await api(`/api/state/${encodeURIComponent(moduleKey + ":" + key)}`)).value; } catch { return null; } }
  async function saveState(key, value) { return api(`/api/state/${encodeURIComponent(moduleKey + ":" + key)}`, { method: "PUT", body: JSON.stringify({ value }) }); }
  const weatherText = (code) => code === 0 ? "晴" : code <= 2 ? "多云" : code === 3 ? "阴" : code <= 55 ? "小雨 / 雾" : code <= 67 ? "雨" : code <= 77 ? "雪" : "阵雨";
  const iconFor = (code) => code <= 1 ? "☀" : code <= 3 ? "☁" : code <= 55 ? "☂" : "🌧";
  function fmtTemp(v) { return Number.isFinite(Number(v)) ? `${Number(v)}°` : "—"; }

  // High-DPI real Amap map for transport pages.
  async function initAmap() {
    const stage = $(".map-stage"); if (!stage) return;
    try {
      const cfg = await api("/api/config"); if (!cfg.amapJsKey) return;
      window._AMapSecurityConfig = { securityJsCode: cfg.amapSecurityCode };
      await new Promise((resolve, reject) => {
        if (window.AMap) return resolve();
        const script = document.createElement("script");
        script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(cfg.amapJsKey)}`;
        script.onload = resolve; script.onerror = reject; document.head.appendChild(script);
      });
      const origin = ($(".place-copy strong")?.textContent || "杭州").replace(/东站|萧山机场/g, "");
      const fields = $$(".place-copy strong"); const destination = (fields[1]?.textContent || "成都").replace(/东站|天府机场|风景区/g, "");
      const [a, b] = await Promise.all([api(`/api/weather?city=${encodeURIComponent(origin)}&days=1`), api(`/api/weather?city=${encodeURIComponent(destination)}&days=1`)]);
      const box = document.createElement("div"); box.id = "amap-live";
      box.style.cssText = "position:absolute;inset:0;z-index:1;border-radius:0 0 23px 23px;overflow:hidden";
      stage.insertBefore(box, stage.firstChild);
      $$("svg", stage).forEach((el) => { el.style.visibility = "hidden"; });
      const map = new AMap.Map(box, { zoom: 5, center: [(a.geo.lon + b.geo.lon) / 2, (a.geo.lat + b.geo.lat) / 2], mapStyle: "amap://styles/normal" });
      const pa = new AMap.Marker({ position: [a.geo.lon, a.geo.lat], title: origin, content: `<div style="background:#ff6957;color:#fff;padding:6px 9px;border-radius:12px;font-weight:700">${esc(origin)}</div>` });
      const pb = new AMap.Marker({ position: [b.geo.lon, b.geo.lat], title: destination, content: `<div style="background:#26b99a;color:#fff;padding:6px 9px;border-radius:12px;font-weight:700">${esc(destination)}</div>` });
      map.add([pa, pb]);
      const line = new AMap.Polyline({ path: [[a.geo.lon, a.geo.lat], [b.geo.lon, b.geo.lat]], strokeColor: "#ff6957", strokeWeight: 4, strokeStyle: "dashed" });
      map.add(line); map.setFitView([pa, pb], false, [70, 70, 90, 70]);
      let badge = document.createElement("span"); badge.className = "pill mint"; badge.innerHTML = "<i></i>高德真实地图";
      badge.style.cssText = "position:absolute;z-index:4;left:14px;top:70px;background:#fff";
      stage.appendChild(badge);
    } catch (error) { console.warn("Amap:", error.message); }
  }

  // One live weather snapshot drives every feature in this module.
  const WEEK = ["周日","周一","周二","周三","周四","周五","周六"];
  async function ensureWeatherSnapshot(force = false) {
    const saved = await loadState("weather");
    const defaults = moduleKey === "long-trip" ? { city: "成都", days: 5, start: "2026-12-18" } : { city: "杭州", days: 4, start: "" };
    const params = { city: saved?.city || defaults.city, days: Number(saved?.days || defaults.days), start: saved?.start || defaults.start };
    const age = saved?.snapshot?.fetchedAt ? Date.now() - Date.parse(saved.snapshot.fetchedAt) : Infinity;
    if (!force && saved?.snapshot?.current && age < 10 * 60_000) return saved.snapshot;
    const data = await api(`/api/weather?city=${encodeURIComponent(params.city)}&days=${params.days}&start=${encodeURIComponent(params.start)}`);
    const snapshot = { ...data, fetchedAt: new Date().toISOString(), search: params };
    await saveState("weather", { ...params, updatedAt: data.current.time, snapshot });
    return snapshot;
  }

  function renderShortWeather(data) {
    const c = data.current, d = data.daily[0];
    const selectedDate = data.search?.start || d.date;
    const avg = Math.round((((d.max + d.min) / 2) + Number.EPSILON) * 10) / 10;
    $(".page-title h1").textContent = `${data.geo.name} · ${selectedDate} 约 ${avg}°C 的${weatherText(d.weatherCode)}`;
    $(".page-title p").textContent = `${data.source} · 所选日期 ${selectedDate} · 天气数据更新于 ${c.time}`;
    $(".location-name").innerHTML = `<svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M9 16.2C9 16.2 14 11.7 14 7.2C14 4.3 11.8 2.1 9 2.1C6.2 2.1 4 4.3 4 7.2C4 11.7 9 16.2 9 16.2Z" stroke="currentColor" stroke-width="1.5"/><circle cx="9" cy="7.1" r="1.7" fill="currentColor"/></svg>${esc(data.geo.name)}<span class="pill mint"><i></i>所选日期预报</span>`;
    $(".updated-time").textContent = selectedDate;
    $(".condition").textContent = weatherText(d.weatherCode); $(".temp-big").textContent = avg;
    $$(".temp-meta").forEach((el) => { el.innerHTML = `<span>平均 <strong>${avg}°</strong></span><span>最高 <strong>${d.max}°</strong></span><span>最低 <strong>${d.min}°</strong></span>`; });
    const dayHourIndices = data.hourly.time.map((t, i) => ({ t, i })).filter((x) => x.t.startsWith(d.date));
    const midday = dayHourIndices.find((x) => x.t.includes("T14:00")) || dayHourIndices[Math.floor(dayHourIndices.length / 2)] || { i: 0 };
    const humidityValue = data.hourly.humidity?.[midday.i] ?? c.relative_humidity_2m ?? "—";
    const values = [`${humidityValue}<small>%</small>`, `${Math.round(c.wind_speed_10m)}<small>km/h</small>`, `${d.rain}<small>%</small>`, `${d.uv}`];
    $$(".weather-metrics .metric strong").forEach((el, i) => el.innerHTML = values[i] || el.innerHTML);
    const aqi = data.air?.us_aqi;
    if (Number.isFinite(aqi)) {
      $(".aqi-text strong").textContent = Math.round(aqi);
      $(".aqi-text span").textContent = `AQI · ${aqi <= 50 ? "优" : aqi <= 100 ? "良" : aqi <= 150 ? "轻度污染" : "中度污染"}`;
      const ring = $(".aqi-badge circle:last-of-type"); if (ring) ring.style.strokeDashoffset = String(302 * (1 - Math.min(100, aqi) / 100));
    }
    const list = $(".hourly-list");
    const wantedHours = ["08","10","12","14","16","18","20","22"];
    const selectedHours = wantedHours.map((h) => dayHourIndices.find((x) => x.t.slice(11, 13) === h)).filter(Boolean);
    if (selectedHours.length) list.innerHTML = selectedHours.map(({ t, i }, n) => {
      const rain = data.hourly.rain[i] ?? 0;
      return `<div class="hour ${n === 3 ? "is-now" : ""}"><div class="hour-time">${t.slice(11,16)}</div><div class="hour-icon" style="font-size:22px">${iconFor(data.hourly.weatherCode[i])}</div><div class="hour-temp">${data.hourly.temperature[i]}°</div><div class="rain-meter"><i style="width:${rain}%"></i></div><div class="hour-rain">${rain}%</div></div>`;
    }).join("");
    const windStats = $$(".wind-stats .wind-stat strong");
    if (windStats.length >= 2) { windStats[0].textContent = `${c.wind_speed_10m} km/h`; windStats[1].textContent = `${c.wind_gusts_10m} km/h`; }
    const compass = $(".compass-center strong"); if (compass) compass.textContent = `${Math.max(1, Math.min(8, Math.round(c.wind_speed_10m / 5)))}级`;
    const humidity = $(".gauge-center strong"); if (humidity) humidity.textContent = `${humidityValue}%`;
    const comfort = $$(".comfort-row strong");
    if (comfort.length >= 3) {
      const dew = Math.round((avg - (100 - Number(humidityValue)) / 5) * 10) / 10;
      comfort[0].textContent = `约 ${dew}°C`;
      comfort[1].textContent = avg >= 25 ? "闷热，选轻薄速干衣物" : avg >= 15 ? "舒适，早晚可备薄外套" : avg >= 5 ? "偏冷，注意分层保暖" : "湿冷，注意头颈保暖";
      comfort[2].textContent = d.rain >= 60 ? "不适宜" : "一般";
    }
    const forecast = $(".forecast-list");
    if (forecast && data.daily.length) forecast.innerHTML = data.daily.slice(0, 4).map((day, i) => {
      const date = new Date(day.date + "T12:00:00+08:00");
      return `<div class="forecast-day ${i === 0 ? "is-today" : ""}"><div class="forecast-date"><strong>${i === 0 ? "所选日" : i === 1 ? "后一天" : WEEK[date.getDay()]}</strong><span>${day.date.slice(5).replace("-","/")} · ${WEEK[date.getDay()]}</span></div><div class="forecast-middle"><div class="forecast-icon" style="font-size:27px">${iconFor(day.weatherCode)}</div><div class="forecast-temp"><strong>${day.max}°</strong><span>${day.min}°</span></div></div><div class="forecast-rain"><span>${weatherText(day.weatherCode)}</span><span>降水 ${day.rain}%</span></div></div>`;
    }).join("");
    $(".advice-strip p").innerHTML = `<strong>${esc(data.geo.name)} ${selectedDate} 提示：</strong>${weatherText(d.weatherCode)}，平均 ${avg}°C（最高 ${d.max}° / 最低 ${d.min}°），降水概率 ${d.rain}%。${d.rain >= 50 ? "优先室内点位并带伞。" : "适合按原计划步行。"}`;
    const footerSpans = $$(".hourly-footer > span"); if (footerSpans.length) footerSpans[footerSpans.length - 1].textContent = `所选日期午后约 ${d.max}°C`;
  }

  async function initWeather(existing) {
    if (page !== "weather.html") return;
    if ($("#trip-days")) {
      const form = $("#trip-search");
      function applyDay(data, index) {
        const d = data.daily[index]; if (!d) return;
        $("#hero-day-label").textContent = `Day ${index + 1} · ${d.date}`;
        $("#hero-theme").textContent = `${weatherText(d.weatherCode)}，最高 ${d.max}°C / 最低 ${d.min}°C`;
        $("#hero-note").textContent = `降水概率 ${d.rain}% · 建议根据早晚温差分层穿衣`;
        $("#hero-condition").textContent = weatherText(d.weatherCode); $("#hero-high").textContent = d.max;
        $("#hero-low").textContent = fmtTemp(d.min); $("#hero-diff").textContent = `${(d.max - d.min).toFixed(1)}°`;
        $("#hero-sunrise").textContent = d.sunrise.slice(11, 16); $("#hero-sunset").textContent = d.sunset.slice(11, 16);
        $("#hero-rain").textContent = `${d.rain}%`; $("#hero-uv").textContent = `${d.uv} · ${d.uv >= 3 ? "中等" : "较弱"}`;
        $$(".trip-day").forEach((b, i) => b.classList.toggle("is-selected", i === index));
        const hourly = data.hourly.time.map((t, i) => ({ t, i })).filter((x) => x.t.startsWith(d.date) && ["09","11","13","15","17","19","21"].includes(x.t.slice(11, 13)));
        const list = $(".hourly7"); if (list && hourly.length) list.innerHTML = hourly.map((x, i) => `<div class="hourly7-item ${i === 3 ? "is-peak" : ""}"><span>${x.t.slice(11,16)}</span><div class="mini-sun" style="font-size:18px">${iconFor(data.hourly.weatherCode[x.i])}</div><strong>${data.hourly.temperature[x.i]}°</strong><small>降水 ${data.hourly.rain[x.i]}%</small></div>`).join("");
      }
      function renderWeather(data) {
        const strip = $("#trip-days");
        strip.innerHTML = data.daily.map((d, i) => `<button class="trip-day ${i === 0 ? "is-selected" : ""}" type="button" data-day="${i}"><div class="trip-day-head"><strong>Day ${i + 1} · ${d.date.slice(5).replace("-", "/")}</strong><span>${weatherText(d.weatherCode)}</span></div><div class="trip-day-theme">实时预报 · ${esc(data.geo.name)}</div><div class="trip-day-body"><div class="trip-day-weather"><span class="trip-day-icon" style="font-size:21px">${iconFor(d.weatherCode)}</span><div><span>最高 / 最低</span><strong>${d.max}°<small>/ ${d.min}°</small></strong></div></div><div class="trip-day-extra"><b>降水 ${d.rain}%</b><span>UV ${d.uv}</span></div></div></button>`).join("");
        $$(".trip-day", strip).forEach((b, i) => b.onclick = () => applyDay(data, i)); applyDay(data, 0);
        $(".page-title h1").textContent = `${data.geo.name} ${data.daily.length} 天，天气已经更新`;
        $(".page-title p").textContent = `${data.source} · 更新于 ${data.updatedAt || "刚刚"}${data.notice ? " · " + data.notice : ""}`;
      }
      window.__xjWeatherRender = renderWeather;
      async function searchWeather() {
        const inputs = $$(".trip-input input"); const city = inputs[0].value.trim() || "成都";
        const days = Math.max(1, Math.min(16, parseInt(inputs[1].value.replace(/\D/g, ""), 10) || 5)); const start = inputs[2].value.trim();
        notify("正在连接 Open-Meteo 获取真实预报…");
        try {
          const data = await api(`/api/weather?city=${encodeURIComponent(city)}&days=${days}&start=${encodeURIComponent(start)}`);
          data.fetchedAt = new Date().toISOString(); data.search = { city, days, start };
          renderWeather(data); await saveState("weather", { city, days, start, updatedAt: data.updatedAt, snapshot: data });
          applyLiveContext(data); notify("天气已更新，穿搭、清单、行程等页面已同步。");
        } catch (e) { notify(`天气获取失败：${e.message}`); }
      }
      form.addEventListener("submit", (e) => { e.preventDefault(); e.stopImmediatePropagation(); searchWeather(); }, true);
      const inputs = $$(".trip-input input");
      if (existing?.search) { inputs[0].value = existing.search.city; inputs[1].value = `${existing.search.days} 天`; inputs[2].value = existing.search.start; renderWeather(existing); }
      else searchWeather();
    } else {
      window.__xjWeatherRender = renderShortWeather;
      const form = $("#weather-search");
      const cityInput = $('input[aria-label="目的地城市"]', form);
      const dateInput = $('.date-filter input', form);
      const todayShanghai = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      if (dateInput && !dateInput.value) dateInput.value = todayShanghai;
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); e.stopImmediatePropagation(); const city = cityInput.value.trim() || "杭州"; const start = dateInput.value || todayShanghai; notify(`正在获取${start} 的天气并同步到全部功能…`);
        try {
          const data = await api(`/api/weather?city=${encodeURIComponent(city)}&days=4&start=${encodeURIComponent(start)}`); data.fetchedAt = new Date().toISOString(); data.search = { city, days: 4, start };
          renderShortWeather(data); await saveState("weather", { city, days: 4, start, updatedAt: data.current.time, snapshot: data });
          applyLiveContext(data); notify(`${start} 的天气已更新，穿搭、清单、交通、行程等页面已同步。`);
        } catch (e) { console.error(e); notify(`天气获取失败：${e.message}`); }
      }, true);
      if (existing?.current) {
        cityInput.value = existing.search?.city || existing.city;
        dateInput.value = existing.search?.start || existing.daily?.[0]?.date || todayShanghai;
        renderShortWeather(existing);
      }
    }
  }

  function seasonalLooks(temp, feel, rain, city) {
    if (temp < 10 && window.__xjOriginalLooks) return window.__xjOriginalLooks;
    const hot = temp >= 24, mild = temp < 19, extra = hot ? "冰箱里备用薄衬衫" : "早晚加一件轻薄防晒衬衫";
    const range = hot ? `适合 ${Math.max(24, Math.round(temp - 2))}—${Math.round(temp + 4)}°C` : `适合 ${Math.max(10, Math.round(temp - 3))}—${Math.round(temp + 4)}°C`;
    const wetTip = rain >= 50 ? "有阵雨，鞋子选快干材质并带折叠伞。" : "以透气、防晒和方便步行为主。";
    return {
      women: [
        { kicker: "主题 · 海岛清凉", name: "背心短裤", image: "assets/summer-w-01.jpg", pieces: ["上衣｜黑色无袖背心", "下装｜浅蓝牛仔短裤", "鞋｜轻便运动鞋", "包｜黑色斜挎包", "防晒｜遮阳帽、防晒霜"], reason: `<strong>${city}体感 ${feel}°C，</strong>无袖背心配牛仔短裤最清爽；${wetTip}`, fit: "海边 / 城市步行", warmth: range },
        { kicker: "主题 · 明亮假日", name: "明黄裙装", image: "assets/summer-w-02.jpg", pieces: ["连衣裙｜明黄色中长裙", "鞋｜浅色平底凉鞋", "配饰｜墨镜", "包｜迷你斜挎包", "备用｜" + extra], reason: `<strong>一件式裙装减少叠穿，</strong>明黄色在晴天更出片；进入空调餐厅时搭薄衬衫。`, fit: "咖啡店 / 旅行拍照", warmth: range },
        { kicker: "主题 · 海风晚餐", name: "轻盈长裙", image: "assets/summer-w-03.jpg", pieces: ["连衣裙｜红色轻盈长裙", "鞋｜平底凉鞋", "配饰｜小耳饰", "备用｜薄披肩", "包｜编织手袋"], reason: `<strong>长裙遮阳又通风，</strong>适合傍晚海边散步；${hot ? "24°C 以上不要加厚外套。" : "海风大时再加薄披肩。"}`, fit: "海边日落 / 晚餐", warmth: range },
        { kicker: "主题 · 防晒漫游", name: "浅色长裙", image: "assets/summer-w-04.jpg", pieces: ["连衣裙｜浅色透气长裙", "鞋｜平底凉鞋", "防晒｜宽檐草帽", "包｜编织手提包", "个护｜防晒霜、驱蚊液"], reason: `<strong>轻薄长袖和长裙兼顾防晒与透气，</strong>逛古城、植物园和公园都舒适。`, fit: "公园 / 文化街区", warmth: range },
        { kicker: "主题 · 轻松转场", name: "轻装短途", image: "assets/summer-w-01.jpg", pieces: ["上衣｜速干背心", "外搭｜" + extra, "下装｜浅蓝牛仔短裤", "鞋｜白色轻便鞋", "包｜小巧双肩包"], reason: `<strong>适合高温转场：</strong>室外穿透气背心，进入高铁、商场或餐厅再套薄衬衫，避免冷热交替着凉。`, fit: "高铁 / 机场 / 市区", warmth: range }
      ],
      men: [
        { kicker: "主题 · 夏日城市", name: "白T短裤", image: "assets/summer-m-01.svg", pieces: ["上衣｜速干短袖 T 恤", "下装｜浅色休闲短裤", "鞋｜透气运动鞋", "配饰｜棒球帽", "个护｜防晒霜"], reason: `<strong>${city}体感 ${feel}°C，</strong>短袖和短裤保持通风；选速干面料，出汗后更容易干。`, fit: "城市漫步 / 海边", warmth: range },
        { kicker: "主题 · 清爽通勤", name: "Polo 轻装", image: "assets/summer-m-02.svg", pieces: ["上衣｜浅色 Polo 衫", "下装｜米色轻薄长裤", "鞋｜浅色休闲鞋", "配饰｜墨镜", "备用｜" + extra], reason: "<strong>Polo 衫比圆领更有精神，</strong>轻薄长裤防晒又适合餐厅；午间热时可换短裤。", fit: "餐厅 / 城市观光", warmth: range },
        { kicker: "主题 · 海滩度假", name: "背心短裤", image: "assets/summer-m-03.svg", pieces: ["上衣｜浅色无袖背心", "下装｜蓝色休闲短裤", "鞋｜防滑凉鞋", "包｜轻量双肩包", "个护｜防晒、驱蚊"], reason: "<strong>无袖和短裤最适合高温海边，</strong>防滑凉鞋方便涉水；进入室内加一件薄衬衫。", fit: "沙滩 / 海滨步道", warmth: range },
        { kicker: "主题 · 轻户外", name: "速干运动", image: "assets/summer-m-01.svg", pieces: ["上衣｜速干运动 T 恤", "下装｜轻量运动短裤", "鞋｜透气跑步鞋", "配饰｜遮阳帽", "随身｜550ml 水壶"], reason: "<strong>走路多就选速干和轻量材质，</strong>帽子、水壶和防晒比多带衣服更重要。", fit: "公园 / 半日徒步", warmth: range },
        { kicker: "主题 · 晚间散步", name: "棉麻套装", image: "assets/summer-m-02.svg", pieces: ["上衣｜浅色棉麻短袖", "下装｜松紧腰薄长裤", "鞋｜帆布鞋", "配饰｜轻便斜挎包", "备用｜" + extra], reason: `<strong>${mild ? "早晚有温差时，薄长裤更稳妥。" : "夜间散步仍闷热，宽松版型更通风。"}棉麻材质透气，适合长时间穿着。`, fit: "夜市 / 晚间散步", warmth: range }
      ]
    };
  }

  async function applyLiveContext(w) {
    if (!w?.current) return;
    const city = w.search?.city || w.geo?.name || w.city || "当前城市";
    const planPillTitle = $(".plan-pill strong");
    if (planPillTitle) {
      const cleanCity = String(city).replace(/[省市]$/, "").replace(/^.*?(省|自治区)/, "");
      const planDays = Number(w.search?.days || w.daily?.length || (moduleKey === "long-trip" ? 5 : 1));
      planPillTitle.textContent = moduleKey === "long-trip"
        ? `${cleanCity} · ${planDays}天多日远行`
        : `${cleanCity} · 一日短途`;
    }
    const selectedDay = w.daily?.[0];
    const temp = selectedDay ? Math.round(((selectedDay.max + selectedDay.min) / 2) * 10) / 10 : w.current.temperature_2m;
    const feel = selectedDay ? Math.round((temp - 0.8) * 10) / 10 : w.current.apparent_temperature;
    const code = selectedDay?.weatherCode ?? w.current.weather_code;
    const cond = weatherText(code), rain = w.daily?.[0]?.rain ?? 0, hum = w.current.relative_humidity_2m ?? "—", wind = w.current.wind_speed_10m ?? "—";
    const summary = `${city} · ${cond} ${temp}°C · 降水 ${rain}% · 湿度 ${hum}%`;
    if (page === "outfits.html") {
      $(".page-title h1").textContent = `${city}今天，${cond}天这样穿`;
      $(".page-title p").textContent = `${summary} · 已随实时天气同步 5 套穿搭`;
      const snap = $(".weather-snapshot-copy"); if (snap) { $("strong", snap).textContent = `${temp}°C · ${cond}`; $("span", snap).textContent = `${city} · 降水 ${rain}% · 湿度 ${hum}%`; }
      const layers = $$(".layer-row");
      const layerPlan = temp >= 20
        ? [["透气速干打底", "背心或短袖，选速干、棉麻面料"], ["轻薄防晒层", "薄衬衫或防晒衣，进空调房备用"], rain >= 50 ? ["轻便防雨外层", `降水 ${rain}%，选速干材质并带折叠伞`] : ["遮阳外层", `体感 ${feel}°C，帽子与防晒霜比厚外套更重要`]]
        : temp >= 10
          ? [["薄长袖打底", "短袖或薄长袖，按午间温度选择"], ["轻薄中层", "薄开衫或卫衣，早晚温差大时穿"], rain >= 50 ? ["防风防雨薄外套", `降水 ${rain}%，选择轻量防泼水外套`] : ["防风薄外套", `体感 ${feel}°C，早晚备一件薄外套`]]
          : [["速干保暖打底", "薄羊毛或发热纤维，避免纯棉久湿"], ["针织 / 薄抓绒", "锁温，方便进入室内后脱卸"], rain >= 50 ? ["防泼水羽绒 / 冲锋衣", `降水 ${rain}%，外层优先防泼水`] : ["保暖羽绒 / 厚外套", `体感 ${feel}°C，注意头颈和脚部保暖`]];
      layers.forEach((row, i) => { if (!layerPlan[i]) return; $("strong", row).textContent = layerPlan[i][0]; $("span", row).textContent = layerPlan[i][1]; });
      const rules = $$(".rule-list li");
      if (rules[0]) rules[0].innerHTML = temp >= 20 ? `<strong>鞋要透气防滑：</strong>网面运动鞋或凉鞋，雨天优先快干材质。` : `<strong>鞋比外套更重要：</strong>选防滑、防水的短靴或运动鞋，袜子多带一双。`;
      if (rules[1]) rules[1].innerHTML = `<strong>${rain >= 40 ? "今天带折叠伞：" : "伞放包里备用："}</strong>${city}降水概率 ${rain}%，${wind >= 20 ? "阵风较大，选抗风伞骨。" : "步行时注意路面湿滑。"}`;
      if (rules[2]) rules[2].innerHTML = temp >= 20 ? `<strong>防晒比叠穿更重要：</strong>准备遮阳帽、墨镜、防晒霜和驱蚊用品。` : `<strong>外层尽量耐脏：</strong>下摆容易溅水，浅色衣物可喷防水喷雾。`;
      $$(".look-footer span").forEach((el) => el.textContent = temp <= 5 ? "适合 0—6°C · 实时同步" : temp <= 15 ? "适合 5—16°C · 实时同步" : "适合 16°C 以上 · 实时同步");
      if (window.xjSetLooks) window.xjSetLooks(seasonalLooks(temp, feel, rain, city));
      const count = $(".outfit-count span"); if (count) count.textContent = `已同步：${city} ${temp}°C ${cond}`;
    }
    if (page === "checklist.html") {
      $(".page-title p").textContent = `按${city}${cond}、${temp}°C、降水 ${rain}% 自动生成 · 天气变化后清单同步更新`;
      const ws = $(".pack-weather"); if (ws) { $("strong", ws).textContent = `${temp}°C · ${cond}`; $("span", ws).textContent = `${city} · 降水 ${rain}% · 湿度 ${hum}%`; }
      const rule = $(".pack-rule"); if (rule) { $("strong", rule).textContent = `${city}当前：${rain >= 50 ? "雨具优先" : "轻装优先"}，${temp <= 8 ? "早晚保暖" : "注意透气"}`; $("p", rule).textContent = `实时天气：${cond} ${temp}°C（体感 ${feel}°C），降水概率 ${rain}%，空气湿度 ${hum}%。清单会随目的地和天气自动调整。`; }
      $$(".check-item").forEach((item) => { const title = $(".check-copy strong", item)?.textContent || ""; const note = $(".check-copy small", item); if (!note) return; if (title.includes("折叠伞")) note.textContent = `${city}降水 ${rain}%，${rain >= 50 ? "今天必带" : "放包里备用"}`; if (title.includes("防泼水外套")) note.textContent = `${cond} ${temp}°C，外层按实时天气选择`; if (title.includes("保暖中层")) note.textContent = temp <= 8 ? "体感偏冷，建议叠穿" : "午间升温后可收进包里"; });
    }
    if (page === "transport.html") {
      const p = $(".page-title p"); if (p) p.textContent = `已同步${city}天气：${cond} ${temp}°C，降水 ${rain}% · 交通耗时第一版为模拟规则`;
      const badge = $(".weather-route-card .pill.coral"); if (badge) badge.innerHTML = `<i></i>${city} ${temp}°C · 降水 ${rain}%`;
      const banner = $(".impact-banner div"); if (banner) banner.innerHTML = `<strong>${city}实时天气：</strong>${cond}，体感 ${feel}°C，降水概率 ${rain}%。${rain >= 50 ? "地面交通与步行更易受影响，优先稳定方案。" : "当前天气对交通影响较小，可按耗时和费用选择。"}`;
    }
    if (page === "itinerary.html") {
      const p = $(".page-title p"); if (p) p.textContent = `${p.dataset.base || p.textContent.split(" · 实时天气")[0]} · 实时天气：${summary}`;
      const advice = $(".advice-strip p"); if (advice) advice.innerHTML = `<strong>${city}实时行程提示：</strong>${cond} ${temp}°C，降水 ${rain}%。${rain >= 50 ? "点击“按天气优化”优先安排室内点并带伞。" : "当前适合户外主线，可点击“按天气优化”重新平衡时间。"}`;
      $$(".schedule-head-tools .pill").forEach((pill) => { if (pill.textContent.includes("实时天气") || pill.textContent.includes("天气同步")) pill.innerHTML = `<i></i>${city} ${temp}°C · 降水 ${rain}%`; });
    }
    if (page === "food-wheel.html") {
      $(".page-title h1").textContent = `${city}旅行，每天吃什么靠转盘`;
      $(".page-title p").textContent = `已同步当前目的地 ${city} · ${cond} ${temp}°C · 以下是${city}当地真实餐饮与特色推荐`;
      $$(".pill").forEach((pill) => { if (pill.textContent.includes("道候选")) pill.innerHTML = `<i></i>${city} · 12 道候选`; });
      const title = $(".wheel-heading h2"); if (title) title.textContent = `${city} · 吃什么转盘`;
      try {
        const result = await api(`/api/places?city=${encodeURIComponent(city)}&kind=food`);
        const groupMeta = {
          "烤肉火锅": ["烤", "香辣 · 火锅烤肉"], "面食小吃": ["面", "鲜香 · 面食小吃"],
          "地方菜": ["菜", "经典 · 地方菜"], "甜品饮品": ["甜", "甜香 · 甜品饮品"],
          "河海鲜": ["鲜", "清鲜 · 河海鲜"], "异国料理": ["洋", "特色 · 异国料理"],
          "特色小吃": ["小", "风味 · 特色小吃"]
        };
        const next = result.items.slice(0, 12).map((item) => {
          const group = item.group || "特色小吃", [icon, flavor] = groupMeta[group] || groupMeta["特色小吃"];
          const shortName = item.name.replace(/[（(].*?[）)]/g, "").trim();
          return { name: shortName, flavor: `${flavor} · ${result.source === "amap" ? "高德真实门店" : "当地经典"}`, icon, category: group, reason: `${city}推荐：${item.name}${item.address ? `，位于${item.address}` : ""}。` };
        });
        if (next.length === 12 && window.xjSetFoods) window.xjSetFoods(next);
      } catch {}
    }
  }

  // SQLite persistence for checkboxes.
  async function initCheckboxes() {
    const boxes = $$('.check-item input[type="checkbox"]'); if (!boxes.length) return;
    const saved = await loadState("checklist");
    if (saved) boxes.forEach((b, i) => { if (typeof saved[i] === "boolean") b.checked = saved[i]; });
    boxes.forEach((b, i) => b.addEventListener("change", async () => {
      await saveState("checklist", $$('.check-item input[type="checkbox"]').map((x) => x.checked)).catch(() => {});
    }));
    // Refresh visible counters after restoring state.
    boxes[0]?.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Expenses: persist added records and update daily + trip totals.
  async function initExpenses() {
    const form = $("#quick-form, #m2-quick-form"); if (!form) return;
    const key = "expenses"; const saved = (await loadState(key)) || { added: [], dailyExtra: 0, tripExtra: 0 };
    const typeMap = { 餐饮: ["food", "餐"], 购物: ["shopping", "购"], 交通: ["transport", "交"], 娱乐: ["fun", "娱"], 医疗: ["medical", "医"], 酒店: ["hotel", "酒"], 其他: ["other", "他"] };
    const table = $(".expense-table");
    function append(record) {
      const [cat, icon] = typeMap[record.type] || typeMap["其他"];
      const row = document.createElement("div"); row.className = "expense-row"; row.dataset.category = cat;
      row.innerHTML = `<span class="expense-time">${esc(record.time)}</span><span class="expense-category ${cat}"><i>${icon}</i>${esc(record.type)}</span><div class="expense-note"><strong>${esc(record.note || record.type)}</strong><small>${esc(record.date)} · 已保存到 SQLite</small></div><span class="expense-amount">− ¥${Number(record.amount).toFixed(2)}</span>`;
      table.appendChild(row);
    }
    saved.added.forEach(append);
    function updateTotals() {
      const dailyBase = page === "expenses.html" && moduleKey === "long-trip" ? 343 : 377.5;
      const tripBase = moduleKey === "long-trip" ? 3217.5 : 377.5;
      const daily = Number(saved.dailyExtra || 0) + dailyBase, trip = Number(saved.tripExtra || 0) + tripBase;
      const foot = $(".expense-table-foot strong"); if (foot) foot.textContent = `¥${daily.toFixed(2)}`;
      const tripEl = $(".trip-total-card .total-amount strong, .total-card .total-amount strong"); if (tripEl) tripEl.textContent = trip.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    updateTotals();
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      const amountEl = $('input[type="number"]', form), noteEl = $(".note-field", form), sel = $("select", form);
      const amount = Number(amountEl.value); if (!amount || amount <= 0) return notify("请输入正确的消费金额。");
      const now = new Date(); const record = { amount, type: sel?.value || "餐饮", note: noteEl.value.trim() || "未填写备注", time: now.toTimeString().slice(0, 5), date: now.toISOString().slice(0, 10) };
      saved.added.push(record); saved.dailyExtra = Number(saved.dailyExtra || 0) + amount; saved.tripExtra = Number(saved.tripExtra || 0) + amount;
      try { await saveState(key, saved); append(record); updateTotals(); amountEl.value = ""; noteEl.value = ""; notify("已保存到 SQLite，并更新每日与旅行总额。"); }
      catch (err) { notify(`保存失败：${err.message}`); }
    }, true);
  }

  // Manual itinerary editing + one-click rule-based re-optimization.
  async function initItinerary() {
    const list = $(".schedule-list"); if (!list) return;
    const rows = $$(".schedule-row", list); if (!rows.length) return;
    rows.forEach((row) => $$(".schedule-time, .schedule-content strong, .schedule-content span", row).forEach((el) => { el.contentEditable = "true"; el.spellcheck = false; el.title = "可直接点击修改"; }));
    const button = $("#optimize-button, #auto-plan-button"); if (button) { const tip = document.createElement("span"); tip.className = "pill mint"; tip.innerHTML = "<i></i>时间与文字可手动修改"; button.parentElement.insertBefore(tip, button); }
    const manualKey = "itinerary-manual-" + (page === "itinerary.html" && moduleKey === "long-trip" ? "long" : "short");
    const saved = await loadState(manualKey);
    if (saved) { rows.forEach((row, i) => { if (!saved[i]) return; const t = $(".schedule-time", row), title = $(".schedule-content strong", row), desc = $(".schedule-content span", row); if (t) t.textContent = saved[i].time; if (title) title.textContent = saved[i].title; if (desc) desc.textContent = saved[i].desc; }); }
    let saveTimer;
    function snapshot() { return rows.map((row) => ({ time: $(".schedule-time", row)?.textContent || "", title: $(".schedule-content strong", row)?.textContent || "", desc: $(".schedule-content span", row)?.textContent || "" })); }
    function queueSave() { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { await saveState(manualKey, snapshot()).catch(() => {}); const badge = $(".schedule-head-tools .pill.mint"); if (badge) badge.innerHTML = "<i></i>手动修改已保存"; }, 500); }
    list.addEventListener("input", queueSave); list.addEventListener("blur", queueSave, true);
    if (button) {
      button.addEventListener("click", async (e) => {
        e.preventDefault(); e.stopImmediatePropagation();
        const payload = rows.map((row) => {
          const range = ($(".schedule-time", row)?.textContent || "").match(/(\d\d):(\d\d).*?(\d\d):(\d\d)/);
          const duration = range ? (Number(range[3]) * 60 + Number(range[4])) - (Number(range[1]) * 60 + Number(range[2])) : 45;
          return { title: $(".schedule-content strong", row)?.textContent || "", desc: $(".schedule-content span", row)?.textContent || "", duration: Math.max(20, duration), kind: row.classList.contains("is-food") ? "food" : row.classList.contains("is-indoor") ? "indoor" : row.classList.contains("is-transport") ? "transport" : row.classList.contains("is-free") ? "free" : "outdoor" };
        });
        try {
          button.disabled = true; const result = await api("/api/optimize", { method: "POST", body: JSON.stringify({ rows: payload, rainfall: moduleKey === "short-trip" ? 43 : page === "itinerary.html" ? 8 : 50 }) });
          const byTitle = new Map(rows.map((r) => [$(".schedule-content strong", r)?.textContent, r]));
          const duplicateFree = []; result.rows.forEach((r) => { const node = byTitle.get(r.title); if (node) { $(".schedule-time", node).textContent = `${r.start}–${r.end}`; list.appendChild(node); } else duplicateFree.push(r); });
          await saveState(manualKey, snapshot()); notify(result.basis);
        } catch (err) { notify(`优化失败：${err.message}`); } finally { button.disabled = false; }
      }, true);
    }
  }

  async function initPlanSaveButton() {
    const bar = $(".topbar-inner"); if (!bar || $(".save-journey-btn")) return;
    const button = document.createElement("button");
    button.className = "save-journey-btn";
    button.type = "button";
    button.innerHTML = "▣ 保存到旅程规划";
    const pill = $(".plan-pill"); if (pill) bar.insertBefore(button, pill); else bar.appendChild(button);
    const storageKey = `xj-plan-id-${moduleKey}`;
    let planId = localStorage.getItem(storageKey);
    async function readState(key) { try { return (await api(`/api/state/${encodeURIComponent(moduleKey + ":" + key)}`)).value; } catch { return null; } }
    async function savePlan(silent = false) {
      const weather = await readState("weather");
      const geoName = weather?.snapshot?.geo?.name || weather?.snapshot?.city || weather?.city || (moduleKey === "long-trip" ? "成都" : "杭州");
      const city = geoName.replace(/[省市]$/, "").replace(/^.*?(省|自治区)/, "");
      const days = Number(weather?.days || weather?.snapshot?.search?.days || (moduleKey === "long-trip" ? 5 : 1));
      const startDate = weather?.start || weather?.snapshot?.search?.start || weather?.snapshot?.daily?.[0]?.date || "";
      const endDate = weather?.snapshot?.daily?.at(-1)?.date || startDate;
      const [checklist, budget, itinerary] = await Promise.all([readState("checklist"), readState("budget"), readState("itinerary-manual-long")]);
      const features = ["天气", "穿搭"];
      if (weather) features.push("交通");
      if (budget) features.push("预算");
      if (itinerary) features.push("行程");
      if (checklist) features.push("清单");
      if (!planId) planId = `plan-${Date.now()}`;
      const value = {
        title: `${city} · ${moduleKey === "long-trip" ? `${days} 天多日远行` : "一日短途"}`,
        module: moduleKey, type: moduleKey === "long-trip" ? "long" : "short", city,
        startDate, endDate, days, people: 1, progress: Math.round(features.length / 7 * 100),
        features: [...new Set(features)], updatedAt: new Date().toISOString()
      };
      try {
        await api(`/api/state/${encodeURIComponent(moduleKey + ":plan:" + planId)}`, { method: "PUT", body: JSON.stringify({ value }) });
        localStorage.setItem(storageKey, planId); localStorage.setItem(storageKey + "-meta", JSON.stringify(value));
        if (pill) pill.querySelector("strong").textContent = value.title;
        if (!silent) notify(`已保存到旅程规划：${value.title}`);
      } catch (e) { if (!silent) notify(`保存失败：${e.message}`); }
    }
    button.addEventListener("click", () => savePlan(false));
    if (planId) setInterval(() => savePlan(true), 5000);
    window.__xjSavePlan = savePlan;
  }

  (async function boot() {
    let snapshot = null;
    try { snapshot = await ensureWeatherSnapshot(false); } catch (e) { console.warn("weather snapshot:", e.message); }
    await Promise.all([initWeather(snapshot), initCheckboxes(), initExpenses(), initItinerary(), initAmap(), initPlanSaveButton()]);
    if (snapshot) await applyLiveContext(snapshot);
    async function refreshAll() {
      try {
        const fresh = await ensureWeatherSnapshot(true);
        if (window.__xjWeatherRender) window.__xjWeatherRender(fresh);
        await applyLiveContext(fresh);
        const status = $("#live-status"); if (status) status.innerHTML = `<i></i>${moduleKey === "long-trip" ? "长途" : "短途"}天气已同步 · ${fresh.geo?.name || fresh.city} ${fresh.current.temperature_2m}°C`;
      } catch (e) { console.warn("live refresh:", e.message); }
    }
    setInterval(refreshAll, 10 * 60_000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshAll(); });
    // Subtle live status chip shared by every page.
    const pill = document.createElement("span"); pill.className = "pill mint"; pill.id = "live-status";
    pill.innerHTML = `<i></i>${moduleKey === "long-trip" ? "长途" : "短途"}实时服务${snapshot ? ` · ${snapshot.geo?.name || snapshot.city} ${snapshot.current.temperature_2m}°C` : ""}`;
    pill.title = "天气实时刷新；清单、记账、行程自动保存至本模块独立 SQLite";
    const tools = $(".page-tools"); if (tools) tools.prepend(pill);
  })();
})();
