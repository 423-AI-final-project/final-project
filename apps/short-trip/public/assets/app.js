(function () {
  const page = location.pathname.split("/").pop() || "weather.html";
  const moduleKey = location.port === "3102" ? "long-trip" : "short-trip";
  const planStorageKey = `xj-plan-id-${moduleKey}`;
  const landingQuery = new URLSearchParams(location.search);
  const requestedPlanId = landingQuery.get("plan") || "";
  const startsNewJourney = landingQuery.get("new") === "1";
  if (startsNewJourney) {
    localStorage.removeItem(planStorageKey);
    localStorage.removeItem(`${planStorageKey}-meta`);
    try { sessionStorage.removeItem("xj-short-manual-date"); } catch {}
  } else if (requestedPlanId) {
    localStorage.setItem(planStorageKey, requestedPlanId);
  }
  if (requestedPlanId || startsNewJourney) {
    try { history.replaceState(null, "", location.pathname); } catch {}
  }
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
  const shortDateKey = "xj-short-manual-date";
  const todayShanghai = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const getManualShortDate = () => {
    if (moduleKey !== "short-trip") return "";
    try { return sessionStorage.getItem(shortDateKey) || ""; } catch { return ""; }
  };
  const setManualShortDate = (value) => {
    if (moduleKey !== "short-trip") return;
    try {
      if (value) sessionStorage.setItem(shortDateKey, value);
      else sessionStorage.removeItem(shortDateKey);
    } catch {}
  };

  // ---------- Live transport + real Amap map ----------
  const transport = {
    icons: [], lastWeather: null, lastCtx: null, manual: false,
    weatherCity: "", lastKey: "", current: null, auto: null,
    saveTimer: null, recalcToken: 0, hydrated: false
  };
  let amapPromise = null;
  let amapInstance = null;

  const clampPct = (value, min = 6, max = 98) => Math.max(min, Math.min(max, Math.round(value)));
  const shanghaiParts = () => {
    const d = new Date(Date.now() + 8 * 3600_000);
    return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
  };
  const cleanCity = (value = "") => String(value).replace(/^.*?(省|自治区)/, "").replace(/[省市]$/, "").trim() || "当前城市";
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
  function itineraryMatchesCity(value, city) {
    const plannerCity = cleanCity(value?.plan?.city || value?.city || "");
    return !plannerCity || plannerCity === "当前城市" || plannerCity === cleanCity(city);
  }
  let bootPlanContext = null;
  let bootCityOverride = "";
  let bootStartOverride = "";
  let bootDaysOverride = 0;
  async function linkedPlanForBoot() {
    const planId = localStorage.getItem(planStorageKey);
    if (!planId) return null;
    try { return (await api(`/api/state/${encodeURIComponent("plan:" + planId)}`)).value || null; }
    catch { return null; }
  }
  const cityFromWeather = (weather = {}) => {
    for (const candidate of [weather.geo?.name, weather.search?.city, weather.city]) {
      const cleaned = cleanCity(candidate || "");
      if (cleaned && cleaned !== "当前城市") return cleaned;
    }
    return "当前城市";
  };
  const REGION_CITY = {
    海南: "三亚", 浙江: "杭州", 江苏: "南京", 四川: "成都", 黑龙江: "哈尔滨",
    湖南: "长沙", 湖北: "武汉", 广东: "广州", 福建: "厦门", 山东: "青岛",
    云南: "昆明", 新疆: "乌鲁木齐", 西藏: "拉萨", 贵州: "贵阳", 广西: "桂林",
    甘肃: "兰州", 陕西: "西安", 吉林: "长春", 辽宁: "沈阳", 山西: "太原",
    河北: "石家庄", 安徽: "合肥", 江西: "南昌", 河南: "郑州", 青海: "西宁",
    宁夏: "银川", 内蒙古: "呼和浩特", 香港: "香港", 澳门: "澳门", 台湾: "台北"
  };
  const transportCityFor = (city) => REGION_CITY[city] || city;
  const trimPlace = (value = "", max = 16) => {
    const text = String(value).replace(/[（(].*?[）)]/g, "").trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
  };
  function humanMinutes(total) {
    const mins = Math.max(5, Math.round(Number(total) || 5));
    if (mins < 60) return `约 ${mins} 分钟`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return `约 ${h} 小时${m ? ` ${m} 分` : ""}`;
  }
  function compactDuration(total) {
    const mins = Math.max(5, Math.round(Number(total) || 5));
    if (mins < 60) return { value: String(mins), unit: "分钟 · 估算", text: humanMinutes(mins) };
    const h = Math.floor(mins / 60), m = mins % 60;
    return { value: `${h}h${m ? String(m).padStart(2, "0") : ""}`, unit: "全程 · 估算", text: humanMinutes(mins) };
  }
  async function ensureAmap() {
    if (amapInstance) return amapInstance;
    if (!amapPromise) amapPromise = (async () => {
      const cfg = await api("/api/config");
      if (!cfg.amapJsKey) return null;
      window._AMapSecurityConfig = { securityJsCode: cfg.amapSecurityCode || "" };
      await new Promise((resolve, reject) => {
        if (window.AMap) return resolve();
        const script = document.createElement("script");
        script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(cfg.amapJsKey)}`;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
      const stage = $(".map-stage");
      if (!stage) return null;
      let box = $("#amap-live");
      if (!box) {
        box = document.createElement("div");
        box.id = "amap-live";
        box.style.cssText = "position:absolute;inset:0;z-index:1;border-radius:0 0 23px 23px;overflow:hidden";
        stage.insertBefore(box, stage.firstChild);
      }
      $$("svg", stage).forEach((el) => { el.style.visibility = "hidden"; });
      amapInstance = new window.AMap.Map(box, { zoom: 5, center: [112, 31], mapStyle: "amap://styles/normal" });
      if (!$(".transport-live-badge", stage)) {
        const badge = document.createElement("span");
        badge.className = "pill mint transport-live-badge";
        badge.innerHTML = "<i></i>高德实时地图";
        badge.style.cssText = "position:absolute;z-index:4;left:14px;top:70px";
        stage.appendChild(badge);
      }
      return amapInstance;
    })();
    return amapPromise;
  }
  async function renderAmapRoute(originGeo, destinationGeo, originName, destinationName, routePolyline = []) {
    if (!originGeo || !destinationGeo) return;
    try {
      const map = await ensureAmap();
      if (!map) return;
      const A = window.AMap;
      map.clearMap();
      const pa = new A.Marker({
        position: [originGeo.lon, originGeo.lat], title: originName,
        content: `<div style="display:inline-block;white-space:nowrap;background:#ff6957;color:#fff;padding:6px 10px;border-radius:12px;font-weight:700;box-shadow:0 5px 14px rgba(0,0,0,.18);transform:translate(-50%,-125%)">${esc(trimPlace(originName, 12))}</div>`
      });
      const pb = new A.Marker({
        position: [destinationGeo.lon, destinationGeo.lat], title: destinationName,
        content: `<div style="display:inline-block;white-space:nowrap;background:#26b99a;color:#fff;padding:6px 10px;border-radius:12px;font-weight:700;box-shadow:0 5px 14px rgba(0,0,0,.18);transform:translate(-50%,-125%)">${esc(trimPlace(destinationName, 12))}</div>`
      });
      const hasRoadPath = Array.isArray(routePolyline) && routePolyline.length > 1;
      const path = hasRoadPath ? routePolyline : [[originGeo.lon, originGeo.lat], [destinationGeo.lon, destinationGeo.lat]];
      const lineGlow = new A.Polyline({
        path, strokeColor: "#ff6957", strokeWeight: 11, strokeOpacity: 0.16, lineJoin: "round"
      });
      const line = new A.Polyline({
        path, strokeColor: "#ff6957", strokeWeight: 4, strokeOpacity: 0.90,
        strokeStyle: hasRoadPath ? "solid" : "dashed", lineJoin: "round", showDir: hasRoadPath
      });
      map.add([lineGlow, line, pa, pb]);
      if (Math.abs(originGeo.lon - destinationGeo.lon) + Math.abs(originGeo.lat - destinationGeo.lat) < 0.02) {
        map.setZoomAndCenter(11, [originGeo.lon, originGeo.lat]);
      } else {
        map.setFitView([pa, pb], false, [70, 70, 90, 70]);
      }
      map.resize();
    } catch (error) {
      console.warn("Amap:", error.message);
    }
  }

  function transportPills(items = []) {
    return items.map((item, index) => `<span class="pill ${item.tone || (index === 0 ? "amber" : "mint")}"><i></i>${esc(item.text)}</span>`).join("");
  }
  function transportOptionMarkup(option, selected, index) {
    const icon = transport.icons[index] || transport.icons[0] || "";
    const parts = Array.isArray(option.path) ? option.path : [];
    const tags = Array.isArray(option.tags) ? option.tags : [];
    const path = parts.map((part, i) => `<span class="route-path-text" contenteditable="true" spellcheck="false" title="点击修改">${esc(part)}</span>${i < parts.length - 1 ? '<i class="line"></i>' : ""}`).join("");
    return `<article class="route-option ${selected ? "is-selected" : ""}" data-mode="${esc(option.mode || "")}" data-name="${esc(option.summaryName || option.name)}" data-time="${esc(option.durationText || "约 " + option.durationValue + " " + option.durationUnit)}" tabindex="0">
      <div class="route-mode-icon">${icon}</div>
      <div class="route-option-main">
        <div class="route-option-title"><h2 class="route-title-text" contenteditable="true" spellcheck="false" title="点击修改">${esc(option.name)}</h2>${transportPills(option.badges)}</div>
        <div class="route-path">${path}</div>
        <div class="route-tags">${tags.map((tag) => `<span class="route-tag" contenteditable="true" spellcheck="false" title="点击修改">${esc(tag)}</span>`).join("")}</div>
      </div>
      <div class="route-numbers">
        <div class="route-duration"><strong class="route-duration-value" contenteditable="true" spellcheck="false" title="点击修改">${esc(option.durationValue)}</strong><span class="route-duration-unit" contenteditable="true" spellcheck="false" title="点击修改">${esc(option.durationUnit)}</span></div>
        <div class="route-price" contenteditable="true" spellcheck="false" title="点击修改">${esc(option.price)}</div>
        <div class="route-detail" contenteditable="true" spellcheck="false" title="点击修改">${esc(option.detail)}</div>
      </div>
      <div class="route-check" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 8.3L6.5 11.5L13 4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
    </article>`;
  }
  function ensureTransportEditBar() {
    if ($("#transport-edit-bar")) return;
    const form = $("#route-search");
    if (!form) return;
    const bar = document.createElement("div");
    bar.className = "transport-edit-bar";
    bar.id = "transport-edit-bar";
    bar.innerHTML = `<div class="transport-edit-hint"><i></i><span id="transport-edit-hint"><strong>实时同步中：</strong>可点击路线文字直接修改，修改后自动保存。</span></div>
      <div class="transport-edit-actions">
        <button type="button" data-transport-action="refresh">刷新实时数据</button>
        <button type="button" data-transport-action="reset">恢复自动推荐</button>
        <button type="button" class="is-primary" data-transport-action="save">保存修改</button>
      </div>`;
    form.insertAdjacentElement("afterend", bar);
    bar.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-transport-action]");
      if (!button) return;
      const action = button.dataset.transportAction;
      if (action === "save") {
        await persistTransportState(true);
        notify("交通修改已保存到 SQLite。");
      } else if (action === "reset") {
        await resetTransportToAuto();
      } else if (action === "refresh") {
        if (window.__xjRefreshAll) await window.__xjRefreshAll();
        if (transport.manual) {
          const origin = $("#route-origin")?.value.trim(), destination = $("#route-destination")?.value.trim(), departure = $("#route-departure")?.value.trim();
          const selectedMode = $("#route-options .route-option.is-selected")?.dataset.mode || "";
          if (origin && destination) await recalculateTransport({ origin, destination, departure, weather: transport.lastWeather, ctx: transport.lastCtx, manual: true, selectedMode });
        } else if (transport.lastWeather) {
          await updateTransportFromWeather(transport.lastWeather, transport.lastCtx, true);
        }
        notify("已重新查询最新天气与路线。");
      }
    });
  }
  function setTransportHint(html) {
    const hint = $("#transport-edit-hint");
    if (hint) hint.innerHTML = html;
  }
  function readTransportOptionsFromDom() {
    return $$("#route-options .route-option").map((card) => ({
      mode: card.dataset.mode || "",
      name: $(".route-title-text", card)?.textContent.trim() || "",
      summaryName: card.dataset.name || $(".route-title-text", card)?.textContent.trim() || "",
      badges: $$(".route-option-title .pill", card).map((pill) => ({
        text: pill.textContent.trim(),
        tone: pill.classList.contains("coral") ? "coral" : pill.classList.contains("mint") ? "mint" : "amber"
      })),
      path: $$(".route-path-text", card).map((item) => item.textContent.trim()),
      tags: $$(".route-tag", card).map((item) => item.textContent.trim()),
      durationValue: $(".route-duration-value", card)?.textContent.trim() || "",
      durationUnit: $(".route-duration-unit", card)?.textContent.trim() || "",
      durationText: card.dataset.time || "",
      price: $(".route-price", card)?.textContent.trim() || "",
      detail: $(".route-detail", card)?.textContent.trim() || ""
    }));
  }
  function updateSelectedTransportSummary() {
    const card = $("#route-options .route-option.is-selected");
    if (!card) return;
    const title = $(".route-title-text", card)?.textContent.trim() || "";
    const dest = $("#route-destination")?.value.trim() || "";
    card.dataset.name = dest && !title.includes(dest) ? `${title} · ${trimPlace(dest, 14)}` : title;
    const value = $(".route-duration-value", card)?.textContent.trim() || "";
    const unit = $(".route-duration-unit", card)?.textContent.trim() || "";
    card.dataset.time = `约 ${value} ${unit.split("·")[0].trim()}`.replace(/\s+/g, " ").trim();
    const mapName = $("#selected-route-name"); if (mapName) mapName.textContent = card.dataset.name;
    const mapTime = $("#selected-route-time"); if (mapTime) mapTime.textContent = card.dataset.time;
  }
  function queueTransportSave() {
    clearTimeout(transport.saveTimer);
    transport.saveTimer = setTimeout(() => persistTransportState(false).catch(() => {}), 700);
  }
  async function persistTransportState(explicit = false) {
    if (page !== "transport.html") return null;
    const origin = $("#route-origin")?.value.trim() || "";
    const destination = $("#route-destination")?.value.trim() || "";
    const departure = $("#route-departure")?.value.trim() || "";
    const options = readTransportOptionsFromDom();
    if (!options.length || !origin || !destination) return null;
    const selectedIndex = Math.max(0, $$("#route-options .route-option").findIndex((card) => card.classList.contains("is-selected")));
    const payload = {
      manual: true, origin, destination, departure, selectedIndex, options,
      city: transport.current?.city || transport.weatherCity || "",
      savedAt: new Date().toISOString()
    };
    await saveState("transport-manual", payload);
    transport.manual = true;
    transport.current = { ...(transport.current || {}), origin, destination, departure, options, selectedIndex, city: payload.city };
    const time = shanghaiParts().time;
    setTransportHint(`<strong>已保存手动修改：</strong>${time} 写入本模块 SQLite，刷新页面仍会保留。`);
    if (explicit) updateSelectedTransportSummary();
    return payload;
  }
  function bindTransportOptionEvents() {
    const list = $("#route-options");
    if (!list || list.dataset.bound === "1") return;
    list.dataset.bound = "1";
    const select = (card) => {
      if (!card) return;
      $$(".route-option", list).forEach((item) => item.classList.toggle("is-selected", item === card));
      updateSelectedTransportSummary();
      transport.manual = true;
      queueTransportSave();
    };
    list.addEventListener("click", (event) => {
      if (event.target.closest('[contenteditable="true"]')) return;
      select(event.target.closest(".route-option"));
    });
    list.addEventListener("keydown", (event) => {
      if (event.target.isContentEditable) {
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.target.blur(); }
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        const card = event.target.closest(".route-option");
        if (card) { event.preventDefault(); select(card); }
      }
    });
    list.addEventListener("input", (event) => {
      if (!event.target.isContentEditable) return;
      transport.manual = true;
      updateSelectedTransportSummary();
      queueTransportSave();
    });
    list.addEventListener("focusout", (event) => {
      if (event.target.isContentEditable) {
        const text = event.target.textContent.trim();
        if (!text) event.target.textContent = "待补充";
        updateSelectedTransportSummary();
        queueTransportSave();
      }
    });
  }
  function renderTransportForm(origin, destination, departure) {
    const originInput = $("#route-origin"), destInput = $("#route-destination"), departureInput = $("#route-departure");
    if (originInput) originInput.value = origin || "";
    if (destInput) destInput.value = destination || "";
    if (departureInput) departureInput.value = departure || "";
  }
  function renderTransportOptions(options, selectedIndex = 0) {
    const list = $("#route-options");
    if (!list) return;
    list.innerHTML = options.map((option, index) => transportOptionMarkup(option, index === selectedIndex, index)).join("");
    $$(".route-option", list).forEach((card, index) => {
      if (index === selectedIndex) {
        const name = $("#selected-route-name"), time = $("#selected-route-time");
        if (name) name.textContent = card.dataset.name;
        if (time) time.textContent = card.dataset.time;
      }
    });
    bindTransportOptionEvents();
  }
  function shortTripOptions(context) {
    const { origin, destination, city, routeInfo, rain, temp, departure } = context;
    const driving = routeInfo.driving || {};
    const distanceKm = Math.max(0.8, Math.round((driving.distanceMeters || routeInfo.straightKm * 1220) / 100) / 10);
    const driveMinutes = Math.max(8, Math.round((driving.durationSeconds || distanceKm / 32 * 3600) / 60));
    const weatherPenalty = (rain >= 65 ? 8 : rain >= 35 ? 5 : rain >= 15 ? 2 : 0) + (temp <= 0 ? 4 : 0);
    const metroMinutes = Math.max(18, Math.round(distanceKm * 2.4 + 12 + Math.min(5, rain / 22)));
    const taxiMinutes = Math.max(12, driveMinutes + Math.round(weatherPenalty * 0.8));
    const busMinutes = Math.max(28, Math.round(metroMinutes * 1.35 + 8 + weatherPenalty * 0.45));
    const bikeMinutes = Math.max(16, Math.round(distanceKm / 12 * 60 + 10));
    const taxiBase = Math.max(12, Math.round(10 + distanceKm * 2.5));
    const metroPrice = `约 ¥${Math.max(2, Math.round(2 + distanceKm * 0.35))}`;
    const busPrice = `约 ¥${Math.max(2, Math.min(5, Math.round(1 + distanceKm * 0.18)))}`;
    const destinationShort = trimPlace(destination, 15);
    const period = departure.includes("17:") || departure.includes("18:") ? "晚高峰" : "平峰";
    const metro = {
      mode: "metro", name: "城市轨道交通",
      badges: [{ text: "综合推荐", tone: "amber" }, { text: rain >= 50 ? "雨天更稳" : "受路况影响小", tone: "mint" }],
      path: [origin, `${destinationShort}`, "步行至入口"],
      tags: [`约 ${distanceKm} km`, "班次约 4–6 分钟", `步行约 ${Math.max(180, Math.round(distanceKm * 110))} m`, rain >= 50 ? "室内路段较多" : "准点率高"],
      durationValue: String(metroMinutes), durationUnit: "分钟 · 含步行", durationText: humanMinutes(metroMinutes),
      price: metroPrice, detail: rain >= 50 ? `稳定 · 雨天预计多 ${Math.min(5, Math.round(rain / 20))} 分钟` : "稳定 · 受地面路况影响较小",
      summaryName: `城市轨道交通 · ${destinationShort}`
    };
    const taxi = {
      mode: "taxi", name: "网约车 / 出租车",
      badges: [{ text: rain >= 50 ? "雨天可能拥堵" : "点对点直达", tone: rain >= 50 ? "coral" : "mint" }],
      path: [origin, "城市快速路", destinationShort],
      tags: [`约 ${distanceKm} km`, `预计等车 ${rain >= 50 ? "5–9" : "3–6"} 分钟`, `${period}出发`, `${temp.toFixed(1)}°C`],
      durationValue: String(taxiMinutes), durationUnit: "分钟 · 预计", durationText: humanMinutes(taxiMinutes),
      price: `约 ¥${taxiBase}–${taxiBase + Math.max(4, Math.round(distanceKm * 0.9))}`,
      detail: `${driving.source === "amap-driving" ? "高德驾车路线估算" : "规则估算"} · ${rain >= 50 ? "雨天波动较大" : "按当前路况较稳定"}`,
      summaryName: `网约车 / 出租车 · ${destinationShort}`
    };
    const bus = {
      mode: "bus", name: "公交 / 景区接驳",
      badges: [{ text: "更省钱", tone: "mint" }],
      path: [origin, "公交接驳", destinationShort],
      tags: ["少换乘优先", "约 8–12 分钟一班", `步行约 ${Math.max(220, Math.round(distanceKm * 80))} m`, rain >= 50 ? "雨天车厢较拥挤" : "沿途可看街景"],
      durationValue: String(busMinutes), durationUnit: "分钟 · 含步行", durationText: humanMinutes(busMinutes),
      price: busPrice, detail: rain >= 50 ? "较慢 · 雨天候车时间可能延长" : "较慢 · 适合不赶时间的行程",
      summaryName: `公交 / 景区接驳 · ${destinationShort}`
    };
    const bikeBlocked = rain >= 45 || distanceKm > 10 || temp <= 2;
    const bike = {
      mode: "bike", name: "地铁 + 共享单车",
      badges: [{ text: bikeBlocked ? "当前不推荐" : "灵活短途", tone: "coral" }],
      path: [origin, "地铁 + 骑行", destinationShort],
      tags: [`骑行约 ${Math.max(0.5, Math.min(12, Math.round(distanceKm * 0.6 * 10) / 10))} km`, "需找车", rain >= 45 ? "淋雨风险高" : "短途灵活", temp <= 2 ? "低温不舒适" : "适合轻装"],
      durationValue: String(bikeMinutes), durationUnit: "分钟 · 预计", durationText: humanMinutes(bikeMinutes),
      price: "约 ¥4–7", detail: bikeBlocked ? (rain >= 45 ? "雨天路面湿滑 · 优先轨道或网约车" : "距离或气温不合适 · 不建议") : "晴天更舒适 · 注意还车点",
      summaryName: `地铁 + 共享单车 · ${destinationShort}`
    };
    const recommended = rain >= 45 || distanceKm > 6 || bikeBlocked ? 0 : (bikeMinutes < metroMinutes ? 3 : 0);
    return { options: [metro, taxi, bus, bike], selectedIndex: recommended };
  }
  function longTripOptions(context) {
    const { origin, destination, city, routeInfo, rain, destinationRain, temp, departure, days } = context;
    const straightKm = Math.max(30, Number(routeInfo.straightKm || 600));
    const driving = routeInfo.driving || {};
    const driveKm = Math.max(straightKm, Math.round((driving.distanceMeters || straightKm * 1220) / 1000));
    const railKm = Math.max(40, straightKm * 1.08);
    const flightMinutes = Math.max(75, Math.round(70 + straightKm / 950 * 60));
    const railMinutes = Math.max(90, Math.round(railKm / 235 * 60));
    const regularMinutes = Math.max(railMinutes + 120, Math.round(railKm / 72 * 60 + 120));
    const driveBase = Math.max(60, Math.round((driving.durationSeconds || driveKm / 78 * 3600) / 60));
    const driveMinutes = driveBase + (rain >= 50 ? 25 : 0);
    const flightBase = Math.max(360, Math.round((420 + straightKm * 0.24) / 10) * 10);
    const railPrice = Math.max(120, Math.round(railKm * 0.42 / 10) * 10);
    const regularPrice = Math.max(90, Math.round(railKm * 0.19 / 10) * 10);
    const drivePrice = Math.max(120, Math.round((driveKm * 0.82 + Number(driving.tolls || 0)) / 10) * 10);
    const orgShort = trimPlace(origin, 12), destShort = trimPlace(destination, 12);
    const flightDur = compactDuration(flightMinutes), railDur = compactDuration(railMinutes), regularDur = compactDuration(regularMinutes), driveDur = compactDuration(driveMinutes);
    const totalFlight = flightMinutes + 150, totalRail = railMinutes + 35;
    let recommended = totalFlight <= totalRail + 45 ? 0 : 1;
    if (straightKm < 600) recommended = 1;
    if (days >= 7 && straightKm < 2200) recommended = 1;
    const flightDelay = rain >= 40 || destinationRain >= 40;
    const flight = {
      mode: "flight", name: "航班方案",
      badges: [{ text: recommended === 0 ? "行程首选" : "节省时间", tone: "amber" }, { text: flightDelay ? "雨天可能延误" : "速度最快", tone: flightDelay ? "coral" : "mint" }],
      path: [`${orgShort}机场`, `${destShort}最近机场`, "机场到市区"],
      tags: ["班次以购票平台为准", `飞行 ${flightDur.value}`, "含约 20kg 托运", flightDelay ? "预估延误 20–35 分" : "机场往返约 2.5 小时"],
      durationValue: flightDur.value, durationUnit: "飞行 · 不含往返机场", durationText: humanMinutes(flightMinutes),
      price: `约 ¥${flightBase}–${flightBase + 180}`,
      detail: flightDelay ? "降雨可能造成流量控制或晚点" : `与高铁相比节省约 ${Math.max(0, Math.round((railMinutes - flightMinutes) / 60 * 10) / 10)} 小时`,
      summaryName: `航班方案 · ${orgShort} → ${destShort}`
    };
    const rail = {
      mode: "rail", name: "高铁直达",
      badges: [{ text: "受天气影响小", tone: "mint" }],
      path: [`${orgShort}站`, "沿线枢纽", `${destShort}站`],
      tags: ["市区到市区", `约 ${Math.round(railKm)} km`, "可带大件行李", railMinutes > 480 ? "会占用较长时间" : "适合中短距离"],
      durationValue: railDur.value, durationUnit: "车程 · 不含候车", durationText: humanMinutes(railMinutes),
      price: `约 ¥${railPrice}–${railPrice + Math.max(60, Math.round(railPrice * 0.16 / 10) * 10)}`,
      detail: railMinutes > 480 ? "最稳妥 · 但会占用较多白天时间" : "稳妥 · 市区到市区更方便",
      summaryName: `高铁 · ${orgShort} → ${destShort}`
    };
    const regular = {
      mode: "train", name: "普速列车",
      badges: [{ text: days <= 5 ? "不推荐" : "预算优先", tone: "coral" }],
      path: [orgShort, "夜间行驶", `${destShort}西/南站`],
      tags: [`约 ${Math.round(railKm)} km`, "可选卧铺", "票价较低", `耗时 ${regularDur.value}`],
      durationValue: regularDur.value, durationUnit: "全程 · 耗时较长", durationText: humanMinutes(regularMinutes),
      price: `约 ¥${regularPrice}–${regularPrice + 180}`,
      detail: days <= 5 ? "会明显压缩游玩和休息时间" : "费用低 · 适合时间宽裕的慢旅行",
      summaryName: `普速列车 · ${orgShort} → ${destShort}`
    };
    const drive = {
      mode: "drive", name: `自驾${destShort}`,
      badges: [{ text: driveMinutes > 720 ? "距离远 · 易疲劳" : "行程灵活", tone: "coral" }],
      path: [orgShort, "高速主线", destShort],
      tags: [`约 ${Math.round(driveKm)} km`, `纯驾驶 ${driveDur.value}`, "沿途自由", driveMinutes > 720 ? "建议拆成 2 天" : "可灵活停靠"],
      durationValue: driveDur.value, durationUnit: "纯驾驶 · 不含休息", durationText: humanMinutes(driveMinutes),
      price: `约 ¥${drivePrice}–${Math.round(drivePrice * 1.16 / 10) * 10}`,
      detail: `${driving.source === "amap-driving" ? "高德驾车路线估算" : "规则估算"} · ${driveMinutes > 720 ? "冬日长途容易疲劳" : "注意休息与路况"}`,
      summaryName: `自驾 · ${orgShort} → ${destShort}`
    };
    return { options: [flight, rail, regular, drive], selectedIndex: recommended };
  }
  function updateTransportWeatherPanel(weather, ctx, computed) {
    if (!weather || page !== "transport.html") return;
    const { city, cond, temp, feel, rain, hum } = ctx;
    const now = shanghaiParts().time;
    const origin = $("#route-origin")?.value.trim() || "";
    const destination = $("#route-destination")?.value.trim() || "";
    const heading = $(".page-title h1");
    if (heading && origin && destination) heading.textContent = `从${trimPlace(origin, 12)}到${trimPlace(destination, 14)}，怎么去更合适？`;
    const p = $(".page-title p");
    if (p) p.textContent = `已同步${city}天气：${cond} ${temp}°C，降水 ${rain}% · 地图与驾车距离来自高德，其他方式按实时天气与规则估算 · 最近计算 ${now}`;
    const topPills = $$(".page-tools .pill").filter((pill) => pill.id !== "live-status");
    if (topPills[0]) topPills[0].innerHTML = `<i></i>${city} ${cond} · ${temp}°C · 降水 ${rain}%`;
    if (topPills[1]) topPills[1].innerHTML = `<i></i>高德路线 + 规则估算`;
    const subtitle = $(".map-card .card-subtitle");
    if (subtitle) subtitle.textContent = `${trimPlace(origin, 12)} → ${trimPlace(destination, 14)}`;
    const cardTitle = $(".weather-route-card .card-title");
    if (cardTitle) cardTitle.textContent = "实时出行影响";
    const crop = $(".map-stage svg");
    if (crop) crop.style.visibility = amapInstance ? "hidden" : "visible";
    const badge = $(".weather-route-card .card-head .pill.coral");
    if (badge) badge.innerHTML = `<i></i>${city} ${temp}°C · 降水 ${rain}%`;
    const banner = $(".impact-banner div");
    if (banner) banner.innerHTML = `<strong>${city}实时天气：</strong>${cond}，体感 ${feel}°C，降水概率 ${rain}%。${rain >= 50 ? (moduleKey === "short-trip" ? "地面交通更容易拥堵，优先轨道或稳定路线。" : "航班和地面交通可能延误，高铁更稳。") : "当前天气对交通影响较小，可按耗时和费用选择。"}`;
    const rows = $$(".impact-row");
    if (moduleKey === "short-trip") {
      const metroStable = clampPct(96 - rain * 0.08 - (temp <= 0 ? 5 : 0), 70, 98);
      const congestion = clampPct(38 + rain * 0.42 + (temp <= 0 ? 8 : 0), 28, 94);
      const cycling = clampPct(98 - rain * 0.95 - Math.max(0, 5 - temp) * 3.2 - Math.max(0, temp - 31) * 2.5, 6, 96);
      const values = [["地铁稳定性", metroStable], ["地面拥堵度", congestion], ["骑行舒适度", cycling]];
      rows.forEach((row, i) => {
        if (!values[i]) return;
        const label = $("span", row), bar = $(".bar i", row), num = $("b", row);
        if (label) label.textContent = values[i][0];
        if (bar) bar.style.width = `${values[i][1]}%`;
        if (num) num.textContent = `${values[i][1]}%`;
      });
    } else {
      const selectedIndex = computed?.selectedIndex ?? 0;
      const efficiency = clampPct([94, 88, 66, 72][selectedIndex] - Math.max(0, rain - 30) * 0.18, 55, 96);
      const delay = clampPct(18 + rain * 0.55 + (weather.daily?.[0]?.rain || 0) * 0.12, 12, 86);
      const luggage = clampPct([84, 94, 78, 90][selectedIndex], 70, 96);
      const values = [["旅程效率", efficiency], ["雨天延误", delay], ["行李便利", luggage]];
      rows.forEach((row, i) => {
        if (!values[i]) return;
        const label = $("span", row), bar = $(".bar i", row), num = $("b", row);
        if (label) label.textContent = values[i][0];
        if (bar) bar.style.width = `${values[i][1]}%`;
        if (num) num.textContent = `${values[i][1]}%`;
      });
    }
    const note = $(".sim-note span");
    if (note) note.textContent = moduleKey === "short-trip"
      ? `地图定位与驾车路线由高德地图提供；地铁、公交、骑行依据实时天气、距离与高峰期规则估算，计算时间 ${now}。`
      : `地图定位与驾车路线由高德地图提供；航班、高铁、普速依据距离、天数与天气规则估算，计算时间 ${now}。`;
  }
  async function recalculateTransport({ origin, destination, departure, weather, ctx, manual = false, selectedMode = "" }) {
    if (page !== "transport.html") return;
    const token = ++transport.recalcToken;
    setTransportHint("<strong>正在重新计算：</strong>查询高德地图路线与当前天气影响…");
    renderTransportForm(origin, destination, departure);
    try {
      const activeWeather = weather || transport.lastWeather;
      const activeCtx = ctx || transport.lastCtx || { city: cleanCity(activeWeather?.search?.city || activeWeather?.city), temp: 15, feel: 15, rain: 0, cond: "多云", hum: "—", wind: "—" };
      const routeCity = moduleKey === "short-trip" ? transportCityFor(activeCtx.city) : "";
      const cityHint = routeCity ? `&city=${encodeURIComponent(routeCity)}` : "";
      const routeInfo = await api(`/api/route-info?origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}${cityHint}`);
      if (token !== transport.recalcToken) return;
      const base = {
        origin, destination, city: activeCtx.city, routeInfo, rain: Number(activeCtx.rain || 0), temp: Number(activeCtx.temp || 15),
        departure: departure || $("#route-departure")?.value || "", days: Number(activeWeather?.search?.days || activeWeather?.daily?.length || (moduleKey === "long-trip" ? 5 : 1))
      };
      const computed = moduleKey === "long-trip" ? longTripOptions(base) : shortTripOptions(base);
      const keepIndex = manual && selectedMode ? computed.options.findIndex((item) => item.mode === selectedMode) : -1;
      const selectedIndex = keepIndex >= 0 ? keepIndex : computed.selectedIndex;
      renderTransportForm(origin, destination, departure);
      transport.icons = transport.icons.length ? transport.icons : $$(".route-option .route-mode-icon").map((el) => el.innerHTML);
      renderTransportOptions(computed.options, selectedIndex);
      transport.current = { ...base, options: computed.options, selectedIndex, city: activeCtx.city };
      transport.auto = { origin, destination, departure, options: computed.options, selectedIndex, city: activeCtx.city };
      updateTransportWeatherPanel(activeWeather, activeCtx, { selectedIndex, routeInfo });
      await renderAmapRoute(routeInfo.origin, routeInfo.destination, origin, destination, routeInfo.driving?.polyline || []);
      transport.current.routeInfo = routeInfo;
      if (manual) {
        transport.manual = true;
        await saveState("transport-manual", {
          manual: true, origin, destination, departure, selectedIndex,
          options: computed.options, city: activeCtx.city, savedAt: new Date().toISOString()
        });
        setTransportHint(`<strong>已按你的修改重新计算：</strong>${shanghaiParts().time} 已保存到本模块 SQLite。`);
      } else {
        transport.manual = false;
        setTransportHint(`<strong>已随实时数据更新：</strong>${activeCtx.city} ${activeCtx.temp}°C · 降水 ${activeCtx.rain}% · 路线计算于 ${shanghaiParts().time}。`);
      }
    } catch (error) {
      console.error("transport:", error);
      setTransportHint(`<strong>路线更新失败：</strong>${esc(error.message || "请检查地点名称")}`);
      notify(`路线更新失败：${error.message}`);
    }
  }
  async function autoDestinationFor(city) {
    try {
      const result = await api(`/api/places?city=${encodeURIComponent(city)}&kind=attraction`);
      const first = result.items?.find((item) => item.name && !String(item.name).includes(city));
      return first?.name || `${city}热门景点`;
    } catch {
      return `${city}市中心`;
    }
  }
  async function updateTransportFromWeather(weather, ctx, force = false) {
    if (!weather || page !== "transport.html") return;
    transport.lastWeather = weather;
    const city = cityFromWeather(weather) || cleanCity(ctx?.city || "杭州");
    const activeCtx = { ...(ctx || {}), city };
    transport.lastCtx = activeCtx;
    const key = `${city}|${weather.daily?.[0]?.date || weather.search?.start || ""}|${activeCtx.rain}|${activeCtx.temp}|${weather.updatedAt || weather.fetchedAt || ""}`;
    if (!force && transport.lastKey === key) { updateTransportWeatherPanel(weather, activeCtx, transport.current || {}); return; }
    if (!force && transport.manual && transport.weatherCity === city && transport.current) {
      updateTransportWeatherPanel(weather, activeCtx, transport.current);
      setTransportHint(`<strong>天气已同步：</strong>${city} ${activeCtx.temp}°C，已保留你的手动修改；可点“刷新实时数据”或“恢复自动推荐”。`);
      transport.lastKey = key;
      return;
    }
    if (transport.weatherCity && transport.weatherCity !== city) {
      await api(`/api/state/${encodeURIComponent(moduleKey + ":transport-manual")}`, { method: "DELETE" }).catch(() => {});
      transport.manual = false;
    }
    transport.weatherCity = city;
    transport.lastKey = key;
    const now = shanghaiParts();
    const resolvedCity = transportCityFor(city);
    const origin = moduleKey === "long-trip" ? (resolvedCity === "杭州" ? "上海" : "杭州") : `${resolvedCity}站`;
    const destination = moduleKey === "long-trip" ? resolvedCity : await autoDestinationFor(resolvedCity);
    const departure = moduleKey === "long-trip"
      ? (weather.search?.start || weather.daily?.[0]?.date || now.date)
      : `今天 ${now.time}`;
    await recalculateTransport({ origin, destination, departure, weather, ctx: activeCtx, manual: false });
  }
  async function resetTransportToAuto() {
    await api(`/api/state/${encodeURIComponent(moduleKey + ":transport-manual")}`, { method: "DELETE" }).catch(() => {});
    transport.manual = false;
    transport.lastKey = "";
    if (transport.lastWeather) await updateTransportFromWeather(transport.lastWeather, transport.lastCtx, true);
    notify("已恢复按当前天气自动生成的推荐方案。");
  }
  async function hydrateTransportMap(origin, destination) {
    try {
      const routeCity = moduleKey === "short-trip" ? transportCityFor(transport.weatherCity) : "";
      const cityHint = routeCity ? `&city=${encodeURIComponent(routeCity)}` : "";
      const routeInfo = await api(`/api/route-info?origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}${cityHint}`);
      if (transport.current) transport.current.routeInfo = routeInfo;
      await renderAmapRoute(routeInfo.origin, routeInfo.destination, origin, destination, routeInfo.driving?.polyline || []);
      const subtitle = $(".map-card .card-subtitle");
      if (subtitle) subtitle.textContent = `${trimPlace(origin, 12)} → ${trimPlace(destination, 14)}`;
    } catch (error) {
      console.warn("transport map hydrate:", error.message);
    }
  }
  async function initTransport() {
    if (page !== "transport.html") return;
    transport.icons = $$(".route-option .route-mode-icon").map((el) => el.innerHTML);
    ensureTransportEditBar();
    bindTransportOptionEvents();
    const form = $("#route-search");
    if (form) {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const origin = $("#route-origin")?.value.trim(), destination = $("#route-destination")?.value.trim(), departure = $("#route-departure")?.value.trim();
        if (!origin || !destination) return notify("请填写出发地和目的地。");
        const selectedMode = $("#route-options .route-option.is-selected")?.dataset.mode || "";
        await recalculateTransport({ origin, destination, departure, weather: transport.lastWeather, ctx: transport.lastCtx, manual: true, selectedMode });
        notify("已按新地点重新规划，并保存到本模块 SQLite。");
      });
    }
    $(".swap-btn")?.addEventListener("click", () => {
      const a = $("#route-origin"), b = $("#route-destination");
      if (!a || !b) return;
      [a.value, b.value] = [b.value, a.value];
      form?.requestSubmit?.();
    });
    const saved = await loadState("transport-manual");
    if (saved?.options?.length) {
      transport.manual = true;
      transport.weatherCity = saved.city || "";
      transport.current = { ...saved, city: saved.city || "" };
      renderTransportForm(saved.origin, saved.destination, saved.departure);
      renderTransportOptions(saved.options, Math.max(0, Number(saved.selectedIndex || 0)));
      setTransportHint(`<strong>已恢复手动修改：</strong>保存于 ${new Date(saved.savedAt || Date.now()).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}，可继续编辑或恢复自动推荐。`);
      hydrateTransportMap(saved.origin, saved.destination);
    }
    window.xjUpdateTransport = updateTransportFromWeather;
  }

  // One live weather snapshot drives every feature in this module.
  const WEEK = ["周日","周一","周二","周三","周四","周五","周六"];
  async function ensureWeatherSnapshot(force = false) {
    const saved = await loadState("weather");
    const manualDate = getManualShortDate();
    const requiredCity = bootCityOverride;
    const requiredStart = bootStartOverride;
    const requiredDays = bootDaysOverride;
    const defaults = moduleKey === "long-trip"
      ? { city: "成都", days: 5, start: "2026-12-18" }
      : { city: "杭州", days: 4, start: manualDate || todayShanghai() };
    const params = moduleKey === "long-trip"
      ? { city: requiredCity || saved?.city || defaults.city, days: requiredDays || Number(saved?.days || defaults.days), start: requiredStart || saved?.start || defaults.start }
      : { city: requiredCity || saved?.city || defaults.city, days: 4, start: requiredStart || manualDate || todayShanghai() };
    const age = saved?.snapshot?.fetchedAt ? Date.now() - Date.parse(saved.snapshot.fetchedAt) : Infinity;
    const savedStart = saved?.snapshot?.search?.start || saved?.start || saved?.snapshot?.requestedStart || saved?.snapshot?.daily?.[0]?.date || "";
    const sameShortDate = moduleKey !== "short-trip" || savedStart === params.start;
    const savedCity = cleanCity(saved?.city || saved?.snapshot?.search?.city || saved?.snapshot?.geo?.name || "");
    const sameContextCity = !requiredCity || savedCity === cleanCity(requiredCity);
    if (!force && saved?.snapshot?.current && age < 3 * 60_000 && sameShortDate && sameContextCity) {
      bootCityOverride = "";
      bootStartOverride = "";
      bootDaysOverride = 0;
      return saved.snapshot;
    }
    const data = await api(`/api/weather?city=${encodeURIComponent(params.city)}&days=${params.days}&start=${encodeURIComponent(params.start)}`);
    const snapshot = { ...data, fetchedAt: new Date().toISOString(), search: params };
    await saveState("weather", { ...params, updatedAt: data.current.time, snapshot });
    bootCityOverride = "";
    bootStartOverride = "";
    bootDaysOverride = 0;
    return snapshot;
  }

  function renderShortWeather(data) {
    const c = data.current, d = data.daily[0];
    const selectedDate = data.search?.start || d.date;
    const today = todayShanghai();
    const isToday = selectedDate === today;
    const realtimeCode = Number(c.weather_code);
    const conditionCode = isToday && Number.isFinite(realtimeCode) ? realtimeCode : d.weatherCode;
    const avg = Math.round((((d.max + d.min) / 2) + Number.EPSILON) * 10) / 10;
    $(".page-title h1").textContent = `${data.geo.name} · ${isToday ? `今天 ${selectedDate}` : selectedDate} 约 ${avg}°C 的${weatherText(conditionCode)}`;
    $(".page-title p").textContent = `${data.source} · ${isToday ? "今天" : "所选日期"} ${selectedDate} · 天气数据更新于 ${c.time}`;
    $(".location-name").innerHTML = `<svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M9 16.2C9 16.2 14 11.7 14 7.2C14 4.3 11.8 2.1 9 2.1C6.2 2.1 4 4.3 4 7.2C4 11.7 9 16.2 9 16.2Z" stroke="currentColor" stroke-width="1.5"/><circle cx="9" cy="7.1" r="1.7" fill="currentColor"/></svg>${esc(data.geo.name)}<span class="pill mint"><i></i>${isToday ? "今天实时天气" : "所选日期预报"}</span>`;
    $(".updated-time").textContent = isToday ? `今天 · ${selectedDate}` : selectedDate;
    $(".condition").textContent = weatherText(conditionCode); $(".temp-big").textContent = avg;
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
    const hourlyEntries = data.hourly.time.map((t, i) => ({ t, i }));
    let selectedHours = [];
    let currentPosition = -1;
    if (isToday) {
      const currentStamp = String(c.time || new Date(Date.now() + 8 * 3600_000).toISOString()).slice(0, 13);
      const anchor = hourlyEntries.findIndex((item) => item.t.slice(0, 13) >= currentStamp);
      if (anchor >= 0) {
        selectedHours = [0, 2, 4, 6, 8, 10, 12, 14]
          .map((offset) => hourlyEntries[anchor + offset])
          .filter(Boolean);
        currentPosition = 0;
      }
    }
    if (!selectedHours.length) {
      const wantedHours = ["08","10","12","14","16","18","20","22"];
      selectedHours = wantedHours.map((h) => dayHourIndices.find((x) => x.t.slice(11, 13) === h)).filter(Boolean);
    }
    if (selectedHours.length) list.innerHTML = selectedHours.map(({ t, i }, n) => {
      const rain = data.hourly.rain[i] ?? 0;
      return `<div class="hour ${n === currentPosition ? "is-now" : ""}"><div class="hour-time">${t.slice(11,16)}</div><div class="hour-icon" style="font-size:22px">${iconFor(data.hourly.weatherCode[i])}</div><div class="hour-temp">${data.hourly.temperature[i]}°</div><div class="rain-meter"><i style="width:${rain}%"></i></div><div class="hour-rain">${rain}%</div></div>`;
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
      return `<div class="forecast-day ${i === 0 ? "is-today" : ""}"><div class="forecast-date"><strong>${i === 0 ? (isToday ? "今天" : "所选日") : i === 1 ? "后一天" : WEEK[date.getDay()]}</strong><span>${day.date.slice(5).replace("-","/")} · ${WEEK[date.getDay()]}</span></div><div class="forecast-middle"><div class="forecast-icon" style="font-size:27px">${iconFor(day.weatherCode)}</div><div class="forecast-temp"><strong>${day.max}°</strong><span>${day.min}°</span></div></div><div class="forecast-rain"><span>${weatherText(day.weatherCode)}</span><span>降水 ${day.rain}%</span></div></div>`;
    }).join("");
    $(".advice-strip p").innerHTML = `<strong>${esc(data.geo.name)} ${selectedDate} 提示：</strong>${weatherText(conditionCode)}，平均 ${avg}°C（最高 ${d.max}° / 最低 ${d.min}°），降水概率 ${d.rain}%。${d.rain >= 50 ? "优先室内点位并带伞。" : "适合按原计划步行。"}`;
    const adviceLabel = $(".advice-label"); if (adviceLabel) adviceLabel.textContent = isToday ? "今天的一日提示" : `${selectedDate} 一日提示`;
    const source = $(".weather-source");
    if (source) source.innerHTML = `天气数据：${esc(data.source)} · ${selectedDate} ${String(c.time || "").slice(11, 16)}<br>AQI 为美国 AQI 数值；空气质量、风力和预报均为接口返回结果`;
    const footerSpans = $$(".hourly-footer > span"); if (footerSpans.length) footerSpans[footerSpans.length - 1].textContent = `所选日期午后约 ${d.max}°C`;
    window.dispatchEvent(new CustomEvent("xj-weather-updated", { detail: { ...data, activeDay: d } }));
  }

  async function initWeather(existing) {
    if (page !== "weather.html") return;
    if ($("#trip-days")) {
      const form = $("#trip-search");
      function applyDay(data, index) {
        const d = data.daily[index]; if (!d) return;
        const realtimeCode = Number(data.current?.weather_code);
        const isCurrentDay = d.date === todayShanghai() || d.date === String(data.current?.time || "").slice(0, 10);
        const conditionCode = isCurrentDay && Number.isFinite(realtimeCode) ? realtimeCode : d.weatherCode;
        $("#hero-day-label").textContent = `Day ${index + 1} · ${d.date}`;
        $("#hero-theme").textContent = `${weatherText(conditionCode)}，最高 ${d.max}°C / 最低 ${d.min}°C`;
        $("#hero-note").textContent = `降水概率 ${d.rain}% · 建议根据早晚温差分层穿衣`;
        $("#hero-condition").textContent = weatherText(conditionCode); $("#hero-high").textContent = d.max;
        $("#hero-low").textContent = fmtTemp(d.min); $("#hero-diff").textContent = `${(d.max - d.min).toFixed(1)}°`;
        $("#hero-sunrise").textContent = d.sunrise.slice(11, 16); $("#hero-sunset").textContent = d.sunset.slice(11, 16);
        $("#hero-rain").textContent = `${d.rain}%`; $("#hero-uv").textContent = `${d.uv} · ${d.uv >= 3 ? "中等" : "较弱"}`;
        $$(".trip-day").forEach((b, i) => b.classList.toggle("is-selected", i === index));
        const hourly = data.hourly.time.map((t, i) => ({ t, i })).filter((x) => x.t.startsWith(d.date) && ["09","11","13","15","17","19","21"].includes(x.t.slice(11, 13)));
        const list = $(".hourly7"); if (list && hourly.length) list.innerHTML = hourly.map((x, i) => `<div class="hourly7-item ${i === 3 ? "is-peak" : ""}"><span>${x.t.slice(11,16)}</span><div class="mini-sun" style="font-size:18px">${iconFor(data.hourly.weatherCode[x.i])}</div><strong>${data.hourly.temperature[x.i]}°</strong><small>降水 ${data.hourly.rain[x.i]}%</small></div>`).join("");
        window.dispatchEvent(new CustomEvent("xj-weather-updated", { detail: { ...data, activeDay: d } }));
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
      dateInput.value = getManualShortDate() || todayShanghai();
      async function searchShortWeather(city, start, { manual = false, quiet = false } = {}) {
        const targetDate = start || todayShanghai();
        if (manual) setManualShortDate(targetDate === todayShanghai() ? "" : targetDate);
        if (!quiet) notify(`正在获取${targetDate} 的天气并同步到全部功能…`);
        try {
          const data = await api(`/api/weather?city=${encodeURIComponent(city)}&days=4&start=${encodeURIComponent(targetDate)}`);
          data.fetchedAt = new Date().toISOString(); data.search = { city, days: 4, start: targetDate };
          if (dateInput) dateInput.value = targetDate;
          renderShortWeather(data); await saveState("weather", { city, days: 4, start: targetDate, updatedAt: data.current.time, snapshot: data });
          applyLiveContext(data);
          if (!quiet) notify(`${targetDate} 的天气已更新，穿搭、清单、交通、行程等页面已同步。`);
        } catch (e) { console.error(e); notify(`天气获取失败：${e.message}`); }
      }
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); e.stopImmediatePropagation();
        const city = cityInput.value.trim() || "杭州";
        const start = dateInput.value || todayShanghai();
        await searchShortWeather(city, start, { manual: true });
      }, true);
      $("#weather-today-btn")?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        setManualShortDate("");
        dateInput.value = todayShanghai();
        form.requestSubmit();
      });
      if (existing?.current) {
        cityInput.value = existing.search?.city || existing.city;
        dateInput.value = existing.search?.start || getManualShortDate() || todayShanghai();
        renderShortWeather(existing);
      }
      let lastKnownToday = todayShanghai();
      async function checkShortDateRollover() {
        const nowToday = todayShanghai();
        if (nowToday === lastKnownToday) return;
        lastKnownToday = nowToday;
        if (getManualShortDate()) return;
        const city = cityInput.value.trim() || existing?.city || "杭州";
        dateInput.value = nowToday;
        await searchShortWeather(city, nowToday, { manual: false, quiet: true });
        notify(`已进入新的一天 ${nowToday}，天气已自动更新。`);
      }
      setInterval(checkShortDateRollover, 30_000);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") checkShortDateRollover();
      });
    }
  }

  const OUTFIT_TIERS = window.XJ_OUTFIT_LOOKS || [];
  function tierLooks(temp, feel, rain, city, daily) {
    const tier = OUTFIT_TIERS.find((item) => temp >= item.min) || OUTFIT_TIERS.at(-1);
    const dateText = daily?.date ? `${daily.date} ` : "";
    const make = (gender) => tier[gender].map((look) => ({
      kicker: `主题 · ${tier.label}`, name: look.name, image: look.image, pieces: look.pieces,
      reason: `<strong>${city}${dateText}平均 ${temp}°C，体感约 ${feel}°C，命中「${tier.label}」穿搭档：</strong>${tier.note}${rain >= 50 ? "降水概率较高，带折叠伞，鞋面优先选防滑、防泼水材质。" : ""}`,
      fit: look.fit || tier.fit, warmth: `${tier.label} · 实时同步`
    }));
    return { women: make("women"), men: make("men") };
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
      if (window.xjSetLooks) window.xjSetLooks(tierLooks(temp, feel, rain, city, w.daily?.[0]));
      const count = $(".outfit-count span"); if (count) count.textContent = `已同步：${city} ${temp}°C ${cond}`;
    }
    if (page === "checklist.html") {
      $(".page-title p").textContent = `按${city}${cond}、${temp}°C、降水 ${rain}% 自动生成 · 天气变化后清单同步更新`;
      const ws = $(".pack-weather"); if (ws) { $("strong", ws).textContent = `${temp}°C · ${cond}`; $("span", ws).textContent = `${city} · 降水 ${rain}% · 湿度 ${hum}%`; }
      const rule = $(".pack-rule"); if (rule) { $("strong", rule).textContent = `${city}当前：${rain >= 50 ? "雨具优先" : "轻装优先"}，${temp <= 8 ? "早晚保暖" : "注意透气"}`; $("p", rule).textContent = `实时天气：${cond} ${temp}°C（体感 ${feel}°C），降水概率 ${rain}%，空气湿度 ${hum}%。清单会随目的地和天气自动调整。`; }
      $$(".check-item").forEach((item) => { const title = $(".check-copy strong", item)?.textContent || ""; const note = $(".check-copy small", item); if (!note) return; if (title.includes("折叠伞")) note.textContent = `${city}降水 ${rain}%，${rain >= 50 ? "今天必带" : "放包里备用"}`; if (title.includes("防泼水外套")) note.textContent = `${cond} ${temp}°C，外层按实时天气选择`; if (title.includes("保暖中层")) note.textContent = temp <= 8 ? "体感偏冷，建议叠穿" : "午间升温后可收进包里"; });
      if (window.xjUpdateChecklistContext) await window.xjUpdateChecklistContext(w);
    }
    if (page === "transport.html") {
      if (window.xjUpdateTransport) await window.xjUpdateTransport(w, { city, cond, temp, feel, rain, hum, wind });
    }
    if (page === "itinerary.html") {
      if (window.xjUpdateItineraryWeather) await window.xjUpdateItineraryWeather(w, { city, cond, temp, feel, rain, hum, wind });
    }
    if (page === "food-wheel.html") {
      $(".page-title h1").textContent = `${city}旅行，每天吃什么靠转盘`;
      $(".page-title p").textContent = `已同步当前目的地 ${city} · ${cond} ${temp}°C · 转盘只推荐真实菜名，点击任意美食可查看对应店铺`;
      const title = $(".wheel-heading h2"); if (title) title.textContent = `${city} · 吃什么转盘`;
      const wheelSub = $(".wheel-heading p"); if (wheelSub) wheelSub.textContent = "先选今天想吃的味道；店铺只在点击某道美食后弹出";
      try {
        const result = await api(`/api/dishes?city=${encodeURIComponent(city)}`);
        const localCount = Math.min(12, Number(result.localCount || 0));
        const topPills = $$(".page-tools .pill").filter((pill) => pill.id !== "live-status");
        if (topPills[0]) topPills[0].innerHTML = `<i></i>${city} · 12 道美食候选`;
        if (topPills[1]) topPills[1].innerHTML = localCount >= 12
          ? `<i></i>${city} 本地特色 12 道`
          : `<i></i>本地特色 ${localCount} 道 + 全国经典 ${12 - localCount} 道`;
        const next = result.items.slice(0, 12).map((item) => {
          const flavors = Array.isArray(item.flavors) && item.flavors.length ? item.flavors : ["地方风味", "真实菜名"];
          return {
            name: item.name, flavor: flavors.join(" · "), flavors,
            icon: String(item.name || "食").slice(0, 1), category: item.category || "特色小吃",
            reason: item.reason, source: item.source,
            image: item.image || "", imageNote: item.imageNote || ""
          };
        });
        if (next.length === 12 && window.xjSetFoods) window.xjSetFoods(next, { city, localCount, source: result.source });
      } catch (error) { console.warn("dish catalog:", error.message); }
    }
  }

  // The checklist manager owns checkbox, custom item, and delete persistence.
  async function initCheckboxes() {
    if (page !== "checklist.html") return;
    if (window.xjInitChecklist) return window.xjInitChecklist();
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

  // The itinerary planner owns its input capture, route calculation, and editing UI.
  async function initItinerary() {
    if (page !== "itinerary.html") return;
    if (window.xjInitItinerary) return window.xjInitItinerary();
  }

  async function initPlanSaveButton() {
    const bar = $(".topbar-inner"); if (!bar || $(".save-journey-btn")) return;
    const button = document.createElement("button");
    button.className = "save-journey-btn";
    button.type = "button";
    button.innerHTML = "▣ 保存到旅程规划";
    const pill = $(".plan-pill"); if (pill) bar.insertBefore(button, pill); else bar.appendChild(button);
    const storageKey = planStorageKey;
    let planId = localStorage.getItem(storageKey);
    let savingPlan = false;
    async function readState(key) { try { return (await api(`/api/state/${encodeURIComponent(moduleKey + ":" + key)}`)).value; } catch { return null; } }
    async function readRawState(key) { try { return (await api(`/api/state/${encodeURIComponent(key)}`)).value; } catch { return null; } }
    function clearPlanLink() {
      planId = null;
      localStorage.removeItem(storageKey);
      localStorage.removeItem(storageKey + "-meta");
    }
    async function stopIfDeleted(silent) {
      if (!planId) return false;
      const deleted = await readRawState(`plan-deleted:${planId}`);
      if (!deleted) return false;
      clearPlanLink();
      const label = pill?.querySelector("strong");
      if (label) label.textContent = "未保存 · 新规划";
      if (!silent) notify("原规划已被删除，请再次点击“保存到旅程规划”创建新的规划。");
      return true;
    }
    async function savePlan(silent = false) {
      if (savingPlan) return;
      if (!planId && silent) return;
      savingPlan = true;
      try {
        if (await stopIfDeleted(silent)) return;
        const existing = planId ? await readRawState(`plan:${planId}`) : null;
        const weather = await readState("weather");
        const geoName = weather?.snapshot?.geo?.name || weather?.snapshot?.city || weather?.city || (moduleKey === "long-trip" ? "成都" : "杭州");
        const city = cleanCity(weather?.city || weather?.snapshot?.search?.city || geoName || existing?.city || (moduleKey === "long-trip" ? "成都" : "杭州"));
        const days = moduleKey === "long-trip"
          ? Math.max(1, Number(weather?.days || weather?.snapshot?.search?.days || 5))
          : 1;
        const startDate = weather?.start || weather?.snapshot?.search?.start || weather?.snapshot?.daily?.[0]?.date || "";
        const endDate = moduleKey === "long-trip"
          ? (weather?.snapshot?.daily?.[days - 1]?.date || weather?.snapshot?.daily?.at(-1)?.date || startDate)
          : startDate;
        const [checklist, budget, itineraryManual, itineraryPlan, itineraryScoped] = await Promise.all([
          readState("checklist"), readState("budget"), readState("itinerary-manual-long"), readState("itinerary-planner"),
          planId ? readRawState(`${moduleKey}:itinerary-planner:${planId}`) : Promise.resolve(null)
        ]);
        const manualRows = (Array.isArray(existing?.itineraryRows) ? existing.itineraryRows : [])
          .map((row) => String(row || "").trim())
          .filter(Boolean);
        const directItinerary = [itineraryScoped, existing?.itinerary]
          .find((candidate) => hasUsableItinerary(candidate) && itineraryMatchesCity(candidate, city)) || null;
        const fallbackItinerary = manualRows.length ? null : [itineraryPlan, itineraryManual]
          .find((candidate) => hasUsableItinerary(candidate) && itineraryMatchesCity(candidate, city)) || null;
        const itinerary = directItinerary || fallbackItinerary;
        const generatedRows = itineraryRowsFromState(itinerary);
        const itineraryRows = generatedRows.length ? generatedRows : manualRows;
        const hasItinerary = Boolean(itinerary || itineraryRows.length);
        const features = ["天气", "穿搭"];
        if (hasItinerary) features.push("行程");
        if (weather) features.push("交通");
        if (budget) features.push("预算");
        if (checklist) features.push("清单");
        if (!planId) planId = `plan-${Date.now()}`;
        const existingFeatures = Array.isArray(existing?.features) ? existing.features.filter((item) => item !== "行程") : [];
        const mergedFeatures = [...new Set([...existingFeatures, ...features])];
        const sameCity = existing && cleanCity(existing.city || "") === city;
        const generatedTitle = `${city} · ${moduleKey === "long-trip" ? `${days} 天多日远行` : "一日短途"}`;
        const { itinerary: _previousItinerary, itineraryRows: _previousRows, ...existingWithoutItinerary } = existing || {};
        const value = {
          ...existingWithoutItinerary,
          title: existing?.title && sameCity && existing.title !== "新旅程规划" ? existing.title : generatedTitle,
          module: moduleKey, type: moduleKey === "long-trip" ? "long" : "short", city,
          startDate, endDate, days, people: Number(existing?.people) || 1,
          progress: Math.round(mergedFeatures.length / 7 * 100),
          features: mergedFeatures, updatedAt: new Date().toISOString()
        };
        if (itinerary) value.itinerary = itinerary;
        if (itineraryRows.length) value.itineraryRows = itineraryRows;
        await api(`/api/state/${encodeURIComponent("plan:" + planId)}`, { method: "PUT", body: JSON.stringify({ value }) });
        localStorage.setItem(storageKey, planId); localStorage.setItem(storageKey + "-meta", JSON.stringify(value));
        if (pill) pill.querySelector("strong").textContent = value.title;
        if (!silent) notify(`已保存到旅程规划：${value.title}`);
      } catch (e) {
        if (/已删除/.test(e.message)) {
          clearPlanLink();
          const label = pill?.querySelector("strong");
          if (label) label.textContent = "未保存 · 新规划";
          if (!silent) notify("原规划已被删除，请再次点击“保存到旅程规划”创建新的规划。");
          return;
        }
        if (!silent) notify(`保存失败：${e.message}`);
      } finally { savingPlan = false; }
    }
    button.addEventListener("click", () => savePlan(false));
    setInterval(() => { if (localStorage.getItem(storageKey)) savePlan(true); }, 5000);
    window.__xjSavePlan = savePlan;
  }

  (async function boot() {
    bootPlanContext = await linkedPlanForBoot();
    if (bootPlanContext?.city) {
      const linkedCity = cleanCity(String(bootPlanContext.city).split("·").at(-1).trim());
      if (linkedCity !== "当前城市") bootCityOverride = linkedCity;
    }
    if (bootPlanContext) {
      const linkedStart = String(bootPlanContext.startDate || "").match(/\d{4}-\d{2}-\d{2}/)?.[0] || "";
      if (linkedStart) {
        bootStartOverride = linkedStart;
        if (moduleKey === "short-trip") {
          try {
            if (linkedStart === todayShanghai()) sessionStorage.removeItem("xj-short-manual-date");
            else sessionStorage.setItem("xj-short-manual-date", linkedStart);
          } catch {}
        }
      }
      if (moduleKey === "long-trip") bootDaysOverride = Math.max(1, Number(bootPlanContext.days) || 0);
    }
    let snapshot = null;
    try { snapshot = await ensureWeatherSnapshot(false); } catch (e) { console.warn("weather snapshot:", e.message); }
    await Promise.all([initWeather(snapshot), initCheckboxes(), initExpenses(), initItinerary(), initTransport(), initPlanSaveButton()]);
    if (snapshot) await applyLiveContext(snapshot);
    async function refreshAll() {
      try {
        const fresh = await ensureWeatherSnapshot(true);
        if (window.__xjWeatherRender) window.__xjWeatherRender(fresh);
        await applyLiveContext(fresh);
        const status = $("#live-status"); if (status) status.innerHTML = `<i></i>${moduleKey === "long-trip" ? "长途" : "短途"}天气已同步 · ${fresh.geo?.name || fresh.city} ${fresh.current.temperature_2m}°C`;
      } catch (e) { console.warn("live refresh:", e.message); }
    }
    window.__xjRefreshAll = refreshAll;
    setInterval(refreshAll, 5 * 60_000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshAll(); });
    // Subtle live status chip shared by every page.
    const pill = document.createElement("span"); pill.className = "pill mint"; pill.id = "live-status";
    pill.innerHTML = `<i></i>${moduleKey === "long-trip" ? "长途" : "短途"}实时服务${snapshot ? ` · ${snapshot.geo?.name || snapshot.city} ${snapshot.current.temperature_2m}°C` : ""}`;
    pill.title = "天气实时刷新；清单、记账、行程自动保存至本模块独立 SQLite";
    const tools = $(".page-tools"); if (tools) tools.prepend(pill);
  })();
})();
