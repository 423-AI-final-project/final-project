(function () {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const isLong = document.body.dataset.checklistMode === "long" || location.port === "3102";
  const moduleKey = isLong ? "long-trip" : "short-trip";
  const toast = $(".toast");
  let toastTimer;
  let customType = "item";
  let customGroup = null;
  let customItemsHost = null;
  let customNotesHost = null;
  const baseBoxes = $$('.check-item input[type="checkbox"]');
  const state = { customItems: [], customNotes: [], removedBase: [], recommendedItems: [], removedRecommended: [], recommendationContext: null, loaded: false };

  function notify(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2300);
  }
  async function api(url, options = {}) {
    const response = await fetch(url, { headers: { "content-type": "application/json" }, ...options });
    const data = await response.json();
    if (!response.ok || data.ok === false) throw new Error(data.error || `请求失败 (${response.status})`);
    return data;
  }
  async function readState(key) {
    try {
      const data = await api(`/api/state/${encodeURIComponent(moduleKey + ":" + key)}`);
      return data.value;
    } catch {
      return null;
    }
  }
  async function writeState(key, value) {
    await api(`/api/state/${encodeURIComponent(moduleKey + ":" + key)}`, {
      method: "PUT",
      body: JSON.stringify({ value })
    });
  }
  async function saveState() {
    const customBoxes = $$('.check-item input[type="checkbox"][data-custom-item]');
    customBoxes.forEach((box) => {
      const item = state.customItems.find((entry) => entry.id === box.dataset.customItem);
      if (item) item.checked = box.checked;
    });
    $$('.check-item input[type="checkbox"][data-recommended-item]').forEach((box) => {
      const item = state.recommendedItems.find((entry) => entry.key === box.dataset.recommendedItem);
      if (item) item.checked = box.checked;
    });
    const payload = {
      baseChecked: baseBoxes.map((box) => box.checked),
      customItems: state.customItems,
      customNotes: state.customNotes,
      removedBase: state.removedBase,
      recommendedItems: state.recommendedItems,
      removedRecommended: state.removedRecommended,
      recommendationContext: state.recommendationContext,
      savedAt: new Date().toISOString()
    };
    try {
      await Promise.all([
        writeState("checklist-state", payload),
        writeState("checklist", payload.baseChecked)
      ]);
    } catch (error) {
      console.warn("checklist save:", error.message);
    }
  }

  function allCheckboxes() {
    return $$('.check-item input[type="checkbox"]');
  }
  function updateProgress() {
    const boxes = allCheckboxes();
    const done = boxes.filter((box) => box.checked).length;
    const percent = boxes.length ? Math.round(done / boxes.length * 100) : 0;
    const fill = isLong ? $("#l2-progress-fill") : $("#progress-fill");
    const percentLabel = isLong ? $("#l2-progress-percent") : $("#progress-percent");
    const countLabel = isLong ? $("#l2-progress-count") : $("#progress-count");
    if (fill) fill.style.width = `${percent}%`;
    if (percentLabel) percentLabel.textContent = `${percent}%`;
    if (countLabel) countLabel.textContent = `已准备 ${done} / ${boxes.length} 项`;
    boxes.forEach((box) => box.closest(".check-item")?.classList.toggle("is-done", box.checked));
    if (isLong) {
      $$("[data-long-group]").forEach((group) => {
        const groupBoxes = $$('input[type="checkbox"]', group);
        const groupDone = groupBoxes.filter((box) => box.checked).length;
        const label = $(".check-group-count", group);
        if (label) label.textContent = `${groupDone} / ${groupBoxes.length}`;
      });
    } else {
      $$("[data-group]").forEach((group) => {
        const groupBoxes = $$('input[type="checkbox"]', group);
        const groupDone = groupBoxes.filter((box) => box.checked).length;
        const label = $(".check-group-count", group);
        if (label) label.textContent = `${groupDone} / ${groupBoxes.length}`;
      });
    }
    const seasonGroup = $("#local-season-group");
    if (seasonGroup) {
      const seasonBoxes = $$('input[type="checkbox"]', seasonGroup);
      const seasonDone = seasonBoxes.filter((box) => box.checked).length;
      const seasonLabel = $(".check-group-count", seasonGroup);
      if (seasonLabel) seasonLabel.textContent = `${seasonDone} / ${seasonBoxes.length}`;
    }
  }

  function makeId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }
  function addBaseDeleteButtons() {
    baseBoxes.forEach((box, index) => {
      const item = box.closest(".check-item");
      if (!item || item.querySelector(".check-delete")) return;
      item.dataset.baseIndex = String(index);
      item.classList.add("has-delete");
      const name = $(".check-copy strong", item)?.textContent.trim() || "这个物品";
      const button = document.createElement("button");
      button.className = "check-delete";
      button.type = "button";
      button.dataset.deleteBaseItem = String(index);
      button.dataset.baseText = name;
      button.title = `删除${name}`;
      button.setAttribute("aria-label", `删除${name}`);
      button.textContent = "×";
      item.appendChild(button);
    });
  }
  function applyRemovedBase() {
    const removed = new Set(state.removedBase.map(Number));
    baseBoxes.forEach((box, index) => {
      if (!removed.has(index)) return;
      box.checked = false;
      box.closest(".check-item")?.remove();
    });
  }
  function ensureShortCustomGroup() {
    if (customGroup) return;
    customGroup = document.createElement("section");
    customGroup.className = "check-group is-wide";
    customGroup.dataset.group = "";
    customGroup.dataset.customGroup = "true";
    customGroup.innerHTML = `
      <div class="check-group-head">
        <h3><i>我</i>我的补充</h3>
        <span class="check-group-count">0 / 0</span>
      </div>
      <div class="check-items"></div>
      <div class="custom-extras" hidden></div>
    `;
    customItemsHost = $(".check-items", customGroup);
    customNotesHost = $(".custom-extras", customGroup);
    $(".check-groups")?.appendChild(customGroup);
  }
  function customItemMarkup(item) {
    return `<div class="check-item custom-check-item ${item.checked ? "is-done" : ""}" data-custom-item="${esc(item.id)}">
      <label class="custom-check-toggle">
        <input type="checkbox" data-custom-item="${esc(item.id)}" ${item.checked ? "checked" : ""}>
        <span class="check-box"></span>
        <span class="check-copy"><strong>${esc(item.text)}</strong><small>${isLong ? "自定义物品" : "自定义物品"} · 自动保存</small></span>
      </label>
      <button class="custom-delete" type="button" data-delete-custom-item="${esc(item.id)}" data-custom-text="${esc(item.text)}" aria-label="删除${esc(item.text)}">删除</button>
    </div>`;
  }
  function customNoteMarkup(note) {
    return `<div class="custom-note" data-custom-note="${esc(note.id)}">
      <i>!</i><span>${esc(note.text)}</span>
      <button class="custom-delete" type="button" data-delete-custom-note="${esc(note.id)}" data-custom-text="${esc(note.text)}" aria-label="删除${esc(note.text)}">删除</button>
    </div>`;
  }
  function renderCustomContent() {
    if (isLong) {
      $$("[data-custom-rendered]").forEach((node) => node.remove());
      state.customItems.forEach((item) => {
        const host = $(`[data-long-group="${item.category || "docs"}"] .check-items`) || $("[data-long-group] .check-items");
        if (!host) return;
        const wrapper = document.createElement("div");
        wrapper.innerHTML = customItemMarkup(item);
        const node = wrapper.firstElementChild;
        node.dataset.customRendered = "true";
        host.appendChild(node);
      });
      return;
    }
    ensureShortCustomGroup();
    if (!customItemsHost || !customNotesHost) return;
    customItemsHost.innerHTML = state.customItems.map(customItemMarkup).join("");
    customNotesHost.innerHTML = state.customNotes.map(customNoteMarkup).join("");
    customNotesHost.hidden = state.customNotes.length === 0;
    if (!state.customItems.length && !state.customNotes.length) {
      customGroup?.remove();
      customGroup = customItemsHost = customNotesHost = null;
    }
  }

  function recommendedItemMarkup(item) {
    return `<label class="check-item has-delete ${item.checked ? "is-done" : ""}" data-recommended-row="${esc(item.key)}">
      <input type="checkbox" data-recommended-item="${esc(item.key)}" ${item.checked ? "checked" : ""}>
      <span class="check-box"></span>
      <span class="check-copy"><strong>${esc(item.text)}</strong><small>${esc(item.note || "根据目的地、日期与季节生成")}</small></span>
      <button class="check-delete" type="button" data-delete-recommended="${esc(item.key)}" data-recommended-text="${esc(item.text)}" aria-label="删除${esc(item.text)}">×</button>
    </label>`;
  }
  function renderRecommendedContent() {
    const host = $(isLong ? "#l2-check-groups" : ".check-groups");
    if (!host) return;
    let group = $("#local-season-group");
    if (!state.recommendedItems.length) {
      group?.remove();
      return;
    }
    if (!group) {
      group = document.createElement("section");
      group.id = "local-season-group";
      group.className = "check-group is-wide";
      group.style.gridColumn = "1 / -1";
      host.prepend(group);
    }
    const context = state.recommendationContext || {};
    group.innerHTML = `
      <div class="check-group-head">
        <h3><i>地</i>当地与季节推荐${context.city ? ` · ${esc(context.city)}` : ""}${context.season ? ` · ${esc(context.season)}` : ""}</h3>
        <span class="check-group-count">0 / ${state.recommendedItems.length}</span>
      </div>
      <div class="check-items">${state.recommendedItems.map(recommendedItemMarkup).join("")}</div>`;
  }
  function buildRecommendations(weather) {
    const snapshot = weather?.snapshot || weather || {};
    const geo = snapshot.geo || weather?.geo || {};
    const textValue = (value) => Array.isArray(value) ? "" : String(value || "").trim();
    const cityText = [geo.name, geo.city, geo.district, snapshot.search?.city, weather?.search?.city, weather?.city].map(textValue).filter(Boolean).join(" ");
    const cityLabel = [geo.district, snapshot.search?.city, weather?.search?.city, weather?.city, geo.name].map(textValue).find(Boolean) || "当前目的地";
    const start = weather?.start || snapshot.search?.start || snapshot.daily?.[0]?.date || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const month = Number(String(start).slice(5, 7)) || 1;
    const season = month >= 3 && month <= 5 ? "春季" : month >= 6 && month <= 8 ? "夏季" : month >= 9 && month <= 11 ? "秋季" : "冬季";
    const tripDays = isLong ? Math.max(1, Number(weather?.days || snapshot.search?.days || snapshot.daily?.length || 1)) : 1;
    const days = Array.isArray(snapshot.daily) ? snapshot.daily.slice(0, tripDays) : [];
    const maxTemp = days.length ? Math.max(...days.map((d) => Number(d.max) || -99)) : Number(snapshot.current?.temperature_2m ?? weather?.current?.temperature_2m ?? 20);
    const minTemp = days.length ? Math.min(...days.map((d) => Number(d.min) || 99)) : Number(snapshot.current?.temperature_2m ?? weather?.current?.temperature_2m ?? 15);
    const maxRain = days.length ? Math.max(...days.map((d) => Number(d.rain) || 0)) : 0;
    const coastalHot = /海南|三亚|海口|广东|广州|深圳|珠海|广西|南宁|北海|福建|厦门|泉州|香港|澳门|台湾|西双版纳/.test(cityText);
    const coastal = /青岛|烟台|威海|大连|秦皇岛|宁波|舟山|台州|温州|连云港|汕头|湛江|阳江|三亚|海口/.test(cityText);
    const coldNorth = /黑龙江|哈尔滨|吉林|长春|辽宁|沈阳|内蒙古|呼伦贝尔|新疆|乌鲁木齐|阿勒泰|河北|山西|陕西|甘肃|宁夏|青海|西藏|拉萨/.test(cityText);
    const dryNorthwest = /新疆|甘肃|敦煌|兰州|宁夏|银川|青海|西宁|内蒙古|陕西|山西/.test(cityText);
    const plateau = /西藏|拉萨|青海|西宁|云南|昆明|丽江|香格里拉|川西|四川/.test(cityText);
    const humidSouth = /广东|广西|海南|福建|湖南|湖北|江西|浙江|江苏|上海|重庆|四川|贵州|云南|香港|澳门|台湾/.test(cityText);
    const snowy = /黑龙江|哈尔滨|吉林|长春|辽宁|沈阳|内蒙古|呼伦贝尔|新疆|乌鲁木齐|阿勒泰|青海|西藏|拉萨/.test(cityText);
    const mountain = /黄山|泰山|华山|峨眉山|九寨沟|张家界|长白山|莫干山|庐山|武夷山|雁荡山|四姑娘山/.test(cityText);
    const existing = new Set($$('.check-item .check-copy strong').filter((node) => !node.closest("#local-season-group")).map((node) => node.textContent.trim()));
    const candidates = [];
    const add = (key, text, note) => {
      if (!text || existing.has(text) || candidates.some((item) => item.key === key || item.text === text)) return;
      candidates.push({ key, text, note, group: "local-season", checked: false });
    };
    if (maxRain >= 45 || /雨|雪/.test(String(snapshot.current?.weather_code ?? ""))) {
      add("rain-shell", "轻量雨衣或防水外套", `${cityLabel}${start}降水概率最高 ${maxRain}%，比厚雨具更省空间。`);
    }
    if (maxTemp >= 30) add("sun-proof", "高倍防晒霜与遮阳帽", `${cityLabel}${season}最高约 ${maxTemp}°C，户外排队时注意防晒。`);
    if (maxTemp - minTemp >= 12) add("temperature-layer", "可脱卸薄外套", `${cityLabel}昼夜温差约 ${Math.round(maxTemp - minTemp)}°C，早晚方便增减。`);
    if (minTemp <= 5 && maxTemp > -5) add("winter-warm", "手套与围巾", `${cityLabel}${season}最低约 ${minTemp}°C，清晨和夜间需要保暖。`);
    if (minTemp <= -5 || (snowy && season === "冬季")) add("deep-winter", "护耳帽、暖宝宝与加厚袜", `${cityLabel}冬季低温约 ${minTemp}°C，重点保护头、手和脚。`);
    if (season === "春季") add("spring-pollen", humidSouth ? "花粉季口罩" : "防风薄外套", `${cityLabel}春季天气变化快，${humidSouth ? "花粉较多时可备用口罩" : "风大时可加一层防风"}。`);
    if (season === "夏季") {
      if (humidSouth) add("summer-mosquito", "驱蚊液与止痒贴", `${cityLabel}夏季湿热，水边、公园和傍晚出行更需要。`);
      if (coastalHot) add("summer-cool", "便携小风扇与速干毛巾", `${cityLabel}夏季体感偏热，排队和户外步行时方便降温。`);
    }
    if (season === "秋季" && (dryNorthwest || coldNorth)) add("autumn-dry", "润唇膏与保湿霜", `${cityLabel}秋季偏干，风大时容易嘴唇和皮肤干燥。`);
    if (coastalHot) {
      add("coastal-sun", "防水防晒霜与墨镜", `${cityLabel}靠近海边，紫外线和水面反光较强。`);
      add("coastal-wet", "防水手机袋与凉拖鞋", `${cityLabel}涉水、沙滩或雨天使用时更方便。`);
    }
    if (coastal) add("coast-wind", "防风外套与防水袋", `${cityLabel}海边风大，电子设备和证件需要防水收纳。`);
    if (dryNorthwest) add("dry-dust", "防风沙口罩与丝巾", `${cityLabel}气候偏干、风沙较明显，可保护口鼻和头发。`);
    if (plateau) add("plateau-care", "墨镜、高倍防晒与个人常用药", `${cityLabel}海拔或日照较强，行程中注意补水和休息。`);
    if (humidSouth && season !== "冬季") add("humid-mosquito", "驱蚊液与清凉油", `${cityLabel}气候湿润，绿地、水边和夜间活动时可备用。`);
    if (mountain) add("mountain-gear", "防滑步行鞋与轻量雨衣", `${cityLabel}包含山地或景区步行，鞋底防滑和防雨更重要。`);
    if (tripDays >= 3) {
      add("long-laundry", "便携洗衣片与折叠衣架", `${tripDays} 天行程可减少携带过多衣物，轻量清洗更方便。`);
      add("long-storage", "分类收纳袋与脏衣袋", "把干净衣物、脏衣物和充电线分开，长途整理更省时间。");
    }
    if ([1, 2, 7, 8, 10].includes(month)) add("peak-booking", "景点预约截图与离线地图", `${cityLabel}处于假期或旅游旺季，提前保存预约凭证和离线路线。`);
    return {
      context: { city: cityLabel, season, start, days: tripDays, maxTemp: Math.round(maxTemp), minTemp: Math.round(minTemp) },
      items: candidates.slice(0, 8)
    };
  }
  async function updateRecommendedForWeather(weather, persist = true) {
    const generated = buildRecommendations(weather);
    const removed = new Set(state.removedRecommended || []);
    const previous = new Map(state.recommendedItems.map((item) => [item.key, item]));
    state.recommendedItems = generated.items
      .filter((item) => !removed.has(item.key))
      .map((item) => ({ ...item, checked: Boolean(previous.get(item.key)?.checked) }));
    state.recommendationContext = generated.context;
    renderRecommendedContent();
    updateProgress();
    if (persist) await saveState();
  }

  function showEmptyInput() {
    notify(isLong ? "请先输入要添加的物品。" : "请先输入要添加的物品或注意事项。");
    (isLong ? $("#l2-custom-input") : $("#custom-input"))?.focus();
  }
  async function addCustomItem(text, category = "docs") {
    const value = String(text || "").trim();
    if (!value) { showEmptyInput(); return; }
    const item = { id: makeId("item"), text: value, checked: false, category };
    state.customItems.push(item);
    renderCustomContent();
    updateProgress();
    await saveState();
    notify(isLong
      ? `已把“${value}”加入清单并自动保存。`
      : `已添加自定义物品“${value}”，并自动保存。`);
  }
  async function addCustomNote(text) {
    const value = String(text || "").trim();
    if (!value) { showEmptyInput(); return; }
    const note = { id: makeId("note"), text: value };
    state.customNotes.push(note);
    renderCustomContent();
    updateProgress();
    await saveState();
    notify(`已添加注意事项“${value}”，并自动保存。`);
  }
  async function deleteCustomItem(id) {
    const item = state.customItems.find((entry) => entry.id === id);
    if (!item) return;
    state.customItems = state.customItems.filter((entry) => entry.id !== id);
    renderCustomContent();
    updateProgress();
    await saveState();
    notify(`已删除自定义物品“${item.text}”。`);
  }
  async function deleteCustomNote(id) {
    const note = state.customNotes.find((entry) => entry.id === id);
    if (!note) return;
    state.customNotes = state.customNotes.filter((entry) => entry.id !== id);
    renderCustomContent();
    updateProgress();
    await saveState();
    notify(`已删除注意事项“${note.text}”。`);
  }

  function bindEvents() {
    document.addEventListener("change", async (event) => {
      if (!event.target.matches('.check-item input[type="checkbox"]')) return;
      updateProgress();
      await saveState();
    });
    document.addEventListener("click", async (event) => {
      const itemButton = event.target.closest("[data-delete-custom-item]");
      if (itemButton) {
        event.preventDefault();
        event.stopPropagation();
        await deleteCustomItem(itemButton.dataset.deleteCustomItem);
        return;
      }
      const noteButton = event.target.closest("[data-delete-custom-note]");
      if (noteButton) {
        event.preventDefault();
        event.stopPropagation();
        await deleteCustomNote(noteButton.dataset.deleteCustomNote);
        return;
      }
      const recommendedButton = event.target.closest("[data-delete-recommended]");
      if (recommendedButton) {
        event.preventDefault();
        event.stopPropagation();
        const key = recommendedButton.dataset.deleteRecommended;
        const text = recommendedButton.dataset.recommendedText || "这项推荐";
        if (key && !state.removedRecommended.includes(key)) state.removedRecommended.push(key);
        state.recommendedItems = state.recommendedItems.filter((item) => item.key !== key);
        renderRecommendedContent();
        updateProgress();
        await saveState();
        notify(`已删除当地季节推荐“${text}”。`);
        return;
      }
      const baseButton = event.target.closest("[data-delete-base-item]");
      if (baseButton) {
        event.preventDefault();
        event.stopPropagation();
        const index = Number(baseButton.dataset.deleteBaseItem);
        const name = baseButton.dataset.baseText || "这个物品";
        if (!state.removedBase.includes(index)) state.removedBase.push(index);
        if (baseBoxes[index]) {
          baseBoxes[index].checked = false;
          baseBoxes[index].closest(".check-item")?.remove();
        }
        updateProgress();
        await saveState();
        notify(`已删除“${name}”。`);
      }
    });
    const resetButton = isLong ? $("#l2-reset-checklist") : $("#reset-checklist");
    resetButton?.addEventListener("click", async () => {
      allCheckboxes().forEach((box) => { box.checked = false; });
      state.customItems.forEach((item) => { item.checked = false; });
      updateProgress();
      await saveState();
      notify("已重置全部勾选；自定义物品和注意事项仍然保留。");
    });
    if (isLong) {
      const form = $("#l2-custom-form");
      const input = $("#l2-custom-input");
      const category = $("#l2-custom-category");
      form?.addEventListener("submit", async (event) => {
        event.preventDefault();
        await addCustomItem(input?.value || "", category?.value || "docs");
        if (input) input.value = "";
        input?.focus();
      });
    } else {
      const form = $("#custom-add-form");
      const input = $("#custom-input");
      $$("[data-add-type]").forEach((button) => {
        button.addEventListener("click", () => {
          $$("[data-add-type]").forEach((item) => item.classList.remove("is-active"));
          button.classList.add("is-active");
          customType = button.dataset.addType || "item";
          if (input) input.placeholder = customType === "item"
            ? "输入其他物品，例如：晕车药、眼镜、小毛巾…"
            : "输入注意事项，例如：湖边风大，注意帽子和伞…";
          input?.focus();
        });
      });
      form?.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (customType === "note") await addCustomNote(input?.value || "");
        else await addCustomItem(input?.value || "", "custom");
        if (input) input.value = "";
        input?.focus();
      });
    }
  }

  async function initChecklist() {
    bindEvents();
    let saved = await readState("checklist-state");
    if (!saved) {
      const legacy = await readState("checklist");
      saved = {
        baseChecked: Array.isArray(legacy) ? legacy : [],
        customItems: [],
        customNotes: [],
        removedBase: []
      };
    }
    state.customItems = Array.isArray(saved.customItems) ? saved.customItems : [];
    state.customNotes = Array.isArray(saved.customNotes) ? saved.customNotes : [];
    state.removedBase = Array.isArray(saved.removedBase) ? saved.removedBase.map(Number) : [];
    state.recommendedItems = Array.isArray(saved.recommendedItems) ? saved.recommendedItems : [];
    state.removedRecommended = Array.isArray(saved.removedRecommended) ? saved.removedRecommended : [];
    state.recommendationContext = saved.recommendationContext || null;
    addBaseDeleteButtons();
    applyRemovedBase();
    baseBoxes.forEach((box, index) => {
      if (typeof saved.baseChecked?.[index] === "boolean") box.checked = saved.baseChecked[index];
    });
    state.loaded = true;
    renderCustomContent();
    renderRecommendedContent();
    updateProgress();
    const weather = await readState(`${moduleKey}:weather`);
    if (weather) await updateRecommendedForWeather(weather, true);
  }

  window.xjInitChecklist = initChecklist;
  window.xjUpdateChecklistContext = (weather) => updateRecommendedForWeather(weather, true);
})();
