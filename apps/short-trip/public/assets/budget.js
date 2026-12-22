(function () {
  const module = location.port === "3102" ? "long-trip" : "short-trip";
  const isLong = module === "long-trip";
  const planStorageKey = `xj-plan-id-${module}`;
  const landingQuery = new URLSearchParams(location.search);
  const requestedPlanId = landingQuery.get("plan") || "";
  const startsNewJourney = landingQuery.get("new") === "1";
  if (startsNewJourney) {
    localStorage.removeItem(planStorageKey);
    localStorage.removeItem(`${planStorageKey}-meta`);
  } else if (requestedPlanId) {
    localStorage.setItem(planStorageKey, requestedPlanId);
  }
  if (requestedPlanId || startsNewJourney) {
    try { history.replaceState(null, "", location.pathname); } catch {}
  }
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = (v = "") => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const VERSION = 2;
  const COLORS = ["#ffb21e", "#36a9df", "#26b99a", "#ee6c9e", "#ff8c72", "#806ee8"];
  const RATIOS = isLong
    ? { 餐饮: 0.25, 交通: 0.14, "门票 / 娱乐": 0.10, 购物: 0.08, "应急 / 其他": 0.08, 住宿: 0.35 }
    : { 餐饮: 0.34, 交通: 0.10, "门票 / 娱乐": 0.24, 购物: 0.20, "应急 / 其他": 0.12 };
  const DEFAULTS = isLong ? { total: 4000, people: 2, days: 5 } : { total: 800, people: 1, days: 1 };
  const meta = { city: isLong ? "成都" : "杭州", start: today() };
  let dirty = false, hydrated = false, saveTimer = null;

  function today() { return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); }
  function cleanCity(value = "", fallback = isLong ? "成都" : "杭州") {
    const city = String(value).replace(/^.*?(省|自治区)/, "").replace(/[省市]$/, "").trim();
    return city && city !== "未设置" && city !== "未填写地点" && city !== "当前城市" ? city : fallback;
  }
  function hasUsableItinerary(value) {
    const days = value?.plan?.days;
    return Array.isArray(days) && days.some((day) =>
      (Array.isArray(day?.items) && day.items.length > 0)
      || (Array.isArray(day?.rows) && day.rows.some((row) => row?.type === "attraction" || row?.type === "food"))
    );
  }
  function itineraryMatchesCity(value, city) {
    const plannerCity = String(value?.plan?.city || value?.city || "").replace(/^.*?(省|自治区)/, "").replace(/[省市]$/, "").trim();
    return !plannerCity || plannerCity === cleanCity(city);
  }
  function number(v) { return Number(String(v || "").replace(/[^\d.]/g, "")) || 0; }
  function currency(v) { return Number(v || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  async function readState(key) {
    try { return (await (await fetch(`/api/state/${encodeURIComponent(key)}`)).json()).value || null; }
    catch { return null; }
  }
  const topFields = () => $$(".budget-input strong");
  function rowName(row) {
    const name = row.querySelector(".alloc-name")?.textContent.trim() || "";
    const icon = row.querySelector(".alloc-name i")?.textContent.trim() || "";
    return icon && name.startsWith(icon) ? name.slice(icon.length).trim() : name;
  }
  function daysValue() {
    if (!isLong) return 1;
    return clamp(parseInt(number($(".budget-day-value")?.textContent || topFields()[2]?.textContent), 10) || 1, 1, 30);
  }
  function ensureLayout() {
    $(".budget-editor-card .card-title").textContent = isLong ? "多日预算设置与分类分配" : "预算设置与分类分配";
    $(".budget-editor-card .card-subtitle").textContent = isLong ? "Multi-day budget allocation" : "Budget allocation";
    const list = $(".alloc-list");
    if (isLong && !$(".alloc-row[data-alloc='hotel']", list)) {
      const row = document.createElement("div");
      row.className = "alloc-row";
      row.dataset.alloc = "hotel";
      row.innerHTML = `<div class="alloc-name"><i>住</i>住宿</div><div class="alloc-bar"><i></i></div><div class="alloc-amount">¥ 1,400 <small>元</small></div><div class="alloc-percent">35.0%</div>`;
      list.appendChild(row);
    }
    const box = $(".module-switch");
    if (box) box.innerHTML = isLong
      ? `<a href="http://localhost:3101/budget.html">短途出行</a><span class="is-current">长途远行</span>`
      : `<span class="is-current">短途出行</span><a href="http://localhost:3102/budget.html">长途远行</a>`;
    document.title = isLong ? "预算规划 · 行间长途旅行" : "预算规划 · 行间短途出行";
  }
  function renderDays(days) {
    const strong = topFields()[2], box = strong?.closest(".budget-input");
    if (!strong) return;
    if (!isLong) {
      box?.classList.add("is-locked");
      strong.innerHTML = `1 <small>天 · 固定</small>`;
      box?.setAttribute("title", "短途固定 1 天；需要调整天数请切换长途远行");
      return;
    }
    box?.classList.remove("is-locked");
    strong.innerHTML = `<span class="budget-day-value" contenteditable="true" inputmode="numeric" role="spinbutton" aria-label="旅行天数">${days}</span> <small>天 · 长途可调</small>`;
    const editor = $(".budget-day-value", strong);
    editor?.addEventListener("input", () => { dirty = true; recalc(); });
    editor?.addEventListener("blur", () => { editor.textContent = String(daysValue()); recalc(); });
    editor?.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); editor.blur(); } });
  }
  function setTotal(v) { const f = topFields()[0]; if (f) f.textContent = `¥ ${currency(v)}`; }
  function setPeople(v) { const f = topFields()[1]; if (f) f.innerHTML = `${v} <small>人</small>`; }
  function collect() {
    const fields = topFields();
    return {
      version: VERSION, module,
      total: number(fields[0]?.textContent),
      people: clamp(parseInt(number(fields[1]?.textContent), 10) || 1, 1, 20),
      days: isLong ? daysValue() : 1,
      allocations: $$(".alloc-row").map(row => ({
        name: rowName(row),
        amount: number(row.querySelector(".alloc-amount")?.textContent)
      })),
      updatedAt: new Date().toISOString()
    };
  }
  function applyAllocations(values) {
    $$(".alloc-row").forEach((row, i) => {
      const v = Math.max(0, Math.round(Number(values[i]) || 0));
      const f = row.querySelector(".alloc-amount");
      if (f) f.innerHTML = `¥ ${v.toLocaleString("zh-CN")} <small>元</small>`;
    });
  }
  function applyRatios(total, ratios = RATIOS) {
    const rows = $$(".alloc-row");
    const values = rows.map(row => Math.round(total * (ratios[rowName(row)] || 0)));
    values[0] = Math.max(0, values[0] + Math.round(total) - values.reduce((s, n) => s + n, 0));
    applyAllocations(values);
    recalc();
  }
  function updateSummary(data) {
    const nights = Math.max(1, data.days - 1);
    $(".page-title h1").textContent = isLong ? "出发前，先把整趟旅行的预算安排好" : "出发前，先把这一天的预算安排好";
    $(".page-title p").textContent = isLong
      ? `${meta.city} · ${meta.start} · ${data.people} 人 · ${data.days} 天 ${nights} 晚 · 天数可调整`
      : `${meta.city} · ${meta.start} · ${data.people} 人 · 固定 1 天 · 已结合天气、交通与行程生成建议`;
    $(".plan-pill strong").textContent = isLong ? `${meta.city} · ${data.days}天${nights}晚` : `${meta.city} · 一日短途`;
    $(".donut-center span").textContent = isLong ? "整趟预算" : "单日预算";
  }
  function renderLegend(rows, total) {
    $(".legend").innerHTML = rows.map((row, i) => {
      const pct = total ? row.amount / total * 100 : 0;
      return `<div class="legend-row"><span><i style="background:${COLORS[i % COLORS.length]}"></i>${esc(row.name.replace(/\s*\/\s*/g, ""))}</span><b>¥${Math.round(row.amount).toLocaleString("zh-CN")} · ${pct.toFixed(1)}%</b></div>`;
    }).join("");
  }
  function renderTips(data, sum) {
    const tips = [];
    const ratio = name => data.total ? (data.allocations.find(x => x.name === name)?.amount || 0) / data.total * 100 : 0;
    const diff = Math.round(sum - data.total);
    if (diff) tips.push(["⚖️", "分类合计待平衡", `分类合计与总预算相差 ¥${Math.abs(diff).toLocaleString("zh-CN")}，可点击“一键智能分配”。`]);
    if (isLong) {
      tips.push(["🏨", "住宿优先保障", `住宿 ${ratio("住宿").toFixed(1)}%，交通 ${ratio("交通").toFixed(1)}%、应急 ${ratio("应急 / 其他").toFixed(1)}%，更适合多日长途。`]);
      tips.push(["📅", "天数可调整", `当前 ${data.days} 天 ${Math.max(1, data.days - 1)} 晚，修改顶部天数后可继续调整预算。`]);
    } else {
      tips.push(["🚌", "短途轻量分配", `交通降至 ${ratio("交通").toFixed(1)}%，应急保留 ${ratio("应急 / 其他").toFixed(1)}%，优先保障餐饮与游玩体验。`]);
      tips.push(["🔒", "天数固定", "短途固定为 1 天；如需多日行程与住宿预算，请切换到“长途远行”。"]);
    }
    $(".smart-list").innerHTML = tips.slice(0, 3).map(([icon, title, copy]) => `<div class="smart-item"><span>${icon}</span><div><b>${esc(title)}：</b>${esc(copy)}</div></div>`).join("");
    $(".smart-card .pill").innerHTML = `<i></i>${tips.length} 条建议`;
  }
  function recalc() {
    const data = collect();
    const sum = data.allocations.reduce((s, x) => s + x.amount, 0);
    $$(".alloc-row").forEach(row => {
      const pct = data.total ? number(row.querySelector(".alloc-amount")?.textContent) / data.total * 100 : 0;
      row.querySelector(".alloc-percent").textContent = `${pct.toFixed(1)}%`;
      row.querySelector(".alloc-bar i").style.width = `${Math.min(100, pct)}%`;
    });
    $(".budget-total strong").textContent = `¥ ${currency(sum)}`;
    $(".donut-center strong").textContent = `¥${Math.round(data.total).toLocaleString("zh-CN")}`;
    let cursor = 0;
    const stops = data.allocations.map((item, i) => {
      const start = cursor;
      cursor += data.total ? item.amount / data.total * 100 : 0;
      return `${COLORS[i % COLORS.length]} ${start.toFixed(2)}% ${Math.min(100, cursor).toFixed(2)}%`;
    });
    if (cursor < 100) stops.push(`${COLORS[0]} ${Math.max(0, cursor).toFixed(2)}% 100%`);
    $(".donut").style.background = `conic-gradient(${stops.join(",")})`;
    $(".budget-total span").textContent = `分类合计 · 已自动保存到当前${isLong ? "长途" : "短途"}旅程`;
    renderLegend(data.allocations, data.total);
    renderTips(data, sum);
    updateSummary(data);
  }
  async function save(immediate = false) {
    if (!hydrated) return;
    try {
      await fetch(`/api/state/${module}:budget`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: collect() }), keepalive: immediate
      });
      dirty = false;
      $(".action-card .pill").innerHTML = "<i></i>已自动保存";
    } catch {}
  }
  function queueSave() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(), 5000);
  }
  function notify(text) {
    let node = $(".toast");
    if (!node) {
      node = document.createElement("div");
      node.className = "toast";
      document.body.appendChild(node);
    }
    node.textContent = text;
    node.classList.add("is-visible");
    setTimeout(() => node.classList.remove("is-visible"), 2400);
  }
  async function saveBudgetPlan(silent = false) {
    let planId = localStorage.getItem(planStorageKey);
    try {
      if (!planId && silent) return;
      if (planId && await readState(`plan-deleted:${planId}`)) {
        localStorage.removeItem(planStorageKey);
        localStorage.removeItem(`${planStorageKey}-meta`);
        if (!silent) notify("原规划已被删除，请再次点击“保存到旅程规划”创建新的规划。");
        return;
      }
      const existing = planId ? await readState(`plan:${planId}`) : null;
      const budget = collect();
      const weather = await readState(`${module}:weather`);
      const snapshot = weather?.snapshot;
      const city = cleanCity(meta.city || snapshot?.search?.city || snapshot?.geo?.name || existing?.city || (isLong ? "成都" : "杭州"));
      const days = isLong ? Math.max(1, budget.days) : 1;
      const startDate = meta.start || weather?.start || snapshot?.search?.start || today();
      const endDate = snapshot?.daily?.[days - 1]?.date
        || new Date(Date.parse(`${startDate}T12:00:00Z`) + (days - 1) * 86400_000).toISOString().slice(0, 10);
      const [checklist, itineraryManual, itineraryPlan, itineraryScoped] = await Promise.all([
        readState(`${module}:checklist-state`).then((value) => value || readState(`${module}:checklist`)),
        readState(`${module}:itinerary-manual-long`),
        readState(`${module}:itinerary-planner`),
        planId ? readState(`${module}:itinerary-planner:${planId}`) : Promise.resolve(null)
      ]);
      const manualRows = (Array.isArray(existing?.itineraryRows) ? existing.itineraryRows : [])
        .map((row) => String(row || "").trim())
        .filter(Boolean);
      const directItinerary = [itineraryScoped, existing?.itinerary]
        .find((candidate) => hasUsableItinerary(candidate) && itineraryMatchesCity(candidate, city)) || null;
      const fallbackItinerary = manualRows.length ? null : [itineraryPlan, itineraryManual]
        .find((candidate) => hasUsableItinerary(candidate) && itineraryMatchesCity(candidate, city)) || null;
      const itinerary = directItinerary || fallbackItinerary;
      const hasItinerary = Boolean(itinerary || manualRows.length);
      const features = ["天气", "穿搭"];
      if (hasItinerary) features.push("行程");
      if (weather) features.push("交通");
      features.push("预算");
      if (checklist) features.push("清单");
      if (!planId) planId = `plan-${Date.now()}`;
      const existingFeatures = Array.isArray(existing?.features) ? existing.features.filter((item) => item !== "行程") : [];
      const mergedFeatures = [...new Set([...existingFeatures, ...features])];
      const sameCity = existing && cleanCity(existing.city || "") === city;
      const generatedTitle = `${city} · ${isLong ? `${days} 天多日远行` : "一日短途"}`;
      const { itinerary: _previousItinerary, itineraryRows: _previousRows, ...existingWithoutItinerary } = existing || {};
      const value = {
        ...existingWithoutItinerary,
        title: existing?.title && sameCity && existing.title !== "新旅程规划" ? existing.title : generatedTitle,
        module, type: isLong ? "long" : "short", city, startDate, endDate, days,
        people: budget.people, progress: Math.round(mergedFeatures.length / 7 * 100),
        features: mergedFeatures, totalBudget: budget.total, allocations: budget.allocations,
        updatedAt: new Date().toISOString()
      };
      if (itinerary) value.itinerary = itinerary;
      if (manualRows.length) value.itineraryRows = manualRows;
      await apiState(`plan:${planId}`, value);
      localStorage.setItem(planStorageKey, planId);
      localStorage.setItem(`${planStorageKey}-meta`, JSON.stringify(value));
      if (!silent) notify(`已保存到旅程规划：${value.title}`);
    } catch (error) {
      if (error.status === 410 || error.deleted || /已删除/.test(error.message)) {
        localStorage.removeItem(planStorageKey);
        localStorage.removeItem(`${planStorageKey}-meta`);
        if (!silent) notify("原规划已被删除，请再次点击“保存到旅程规划”创建新的规划。");
        return;
      }
      if (!silent) notify(`保存失败：${error.message}`);
    }
  }
  async function apiState(key, value) {
    const response = await fetch(`/api/state/${encodeURIComponent(key)}`, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ value })
    });
    const data = await response.json();
    if (!response.ok || data.ok === false) {
      const error = new Error(data.error || "保存失败");
      error.status = response.status;
      error.deleted = data.deleted === true;
      throw error;
    }
    return data;
  }
  function bindEditable() {
    const fields = topFields();
    [fields[0], fields[1]].forEach((field, index) => {
      if (!field) return;
      field.contentEditable = "true";
      field.spellcheck = false;
      field.addEventListener("focus", () => { field.textContent = String(number(field.textContent)); });
      field.addEventListener("input", () => { queueSave(); recalc(); });
      field.addEventListener("blur", () => {
        if (index === 0) setTotal(Math.max(0, Math.round(number(field.textContent))));
        else setPeople(clamp(parseInt(number(field.textContent), 10) || 1, 1, 20));
        recalc();
      });
      field.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); field.blur(); } });
    });
    $$(".alloc-amount").forEach(field => {
      field.contentEditable = "true";
      field.spellcheck = false;
      field.addEventListener("focus", () => { field.textContent = String(number(field.textContent)); });
      field.addEventListener("input", () => { queueSave(); recalc(); });
      field.addEventListener("blur", () => {
        const v = Math.max(0, Math.round(number(field.textContent)));
        field.innerHTML = `¥ ${v.toLocaleString("zh-CN")} <small>元</small>`;
        recalc();
      });
      field.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); field.blur(); } });
    });
  }
  async function hydrate() {
    const linkedId = localStorage.getItem(planStorageKey);
    const [weather, saved, linkedPlan] = await Promise.all([
      readState(`${module}:weather`),
      readState(`${module}:budget`),
      linkedId ? readState(`plan:${linkedId}`) : Promise.resolve(null)
    ]);
    const snap = weather?.snapshot;
    const linkedCity = linkedPlan?.city ? String(linkedPlan.city).split("·").at(-1).trim() : "";
    meta.city = cleanCity(linkedCity || snap?.search?.city || snap?.city || snap?.geo?.name || weather?.city || (isLong ? "成都" : "杭州"));
    meta.start = weather?.start || snap?.search?.start || snap?.daily?.[0]?.date || today();
    const valid = saved?.version === VERSION && saved?.module === module ? saved : null;
    const total = Math.max(0, Number(valid?.total) || DEFAULTS.total);
    const people = clamp(Number(valid?.people) || DEFAULTS.people, 1, 20);
    const weatherDays = Number(weather?.days || snap?.search?.days || snap?.daily?.length || 0);
    const days = isLong ? clamp(Number(valid?.days || weatherDays || DEFAULTS.days), 1, 30) : 1;
    setTotal(total); setPeople(people); renderDays(days);
    const amounts = Array.isArray(valid?.allocations) ? valid.allocations.map(x => Number(x.amount) || 0) : null;
    if (amounts?.length === $$(".alloc-row").length) applyAllocations(amounts);
    else applyRatios(total);
    recalc();
    hydrated = true;
  }
  function bindActions() {
    $$(".action-buttons button,.modal-actions button").forEach(button => {
      button.addEventListener("click", () => {
        if (button.textContent.includes("智能分配")) { applyRatios(Math.max(0, number(topFields()[0]?.textContent))); queueSave(); }
        else topFields()[0]?.focus();
      });
    });
    $("#save-budget-plan")?.addEventListener("click", () => saveBudgetPlan(false));
    setInterval(() => { if (localStorage.getItem(planStorageKey)) saveBudgetPlan(true); }, 5000);
    window.addEventListener("beforeunload", () => { if (dirty) save(true); });
  }
  ensureLayout(); bindEditable(); bindActions();
  setTotal(DEFAULTS.total); setPeople(DEFAULTS.people); renderDays(DEFAULTS.days); applyRatios(DEFAULTS.total);
  hydrate();
})();
