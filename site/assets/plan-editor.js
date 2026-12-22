(async function () {
  const query = new URLSearchParams(location.search);
  const module = query.get("module") || "short-trip";
  const id = query.get("id") || "";
  const base = module === "long-trip" ? "http://localhost:3102/" : "http://localhost:3101/";
  const PLAN_STEPS = ["天气", "穿搭", "交通", "美食", "行程", "清单", "预算"];
  const defaultCity = module === "long-trip" ? "成都" : "杭州";
  let plan = { title: "新旅程规划", city: "未设置", startDate: "", endDate: "", days: 1, people: 1, features: [] };
  let dirty = false, saving = false, countdown = 5, deleted = false, itineraryEdited = false;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const todayShanghai = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

  function dateOnly(value) {
    const match = String(value || "").match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : "";
  }

  function cleanCity(value, fallback = defaultCity) {
    const city = String(value || "")
      .replace(/^.*?(省|自治区)/, "")
      .replace(/[省市]$/, "")
      .replace(/^未设置$/, "")
      .trim();
    return city && city !== "未填写地点" && city !== "当前城市" ? city : fallback;
  }

  function cityFromPlan(value = plan) {
    const direct = cleanCity(value.city, "");
    if (direct) return direct;
    const prefix = String(value.title || "").split("·")[0];
    return cleanCity(prefix, defaultCity);
  }

  function featuresOf(value = plan) {
    return new Set(Array.isArray(value.features) ? value.features.filter((item) => PLAN_STEPS.includes(item)) : []);
  }

  function progressOf(value = plan) {
    if (Array.isArray(value.features)) return Math.round(featuresOf(value).size / PLAN_STEPS.length * 100);
    return Math.max(0, Math.min(100, Math.round(Number(value.progress) || 0)));
  }

  function dayCount(value = plan) {
    const start = dateOnly(value.startDate);
    const end = dateOnly(value.endDate);
    if (start && end) {
      const diff = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400_000) + 1;
      if (Number.isFinite(diff) && diff > 0) return module === "long-trip" ? diff : 1;
    }
    return Math.max(1, Number(value.days) || 1);
  }

  function dateRange(value = plan) {
    const start = dateOnly(value.startDate);
    const end = dateOnly(value.endDate) || start;
    if (!start) return "日期待定";
    return start === end ? start : `${start}—${end}`;
  }

  function rowDate(start, index) {
    if (!start) return "待定日期";
    const date = new Date(Date.parse(`${start}T12:00:00Z`) + index * 86400_000).toISOString().slice(0, 10);
    return date.slice(5).replace("-", "/");
  }

  function prettyTime(value) {
    const date = new Date(value || 0);
    if (Number.isNaN(date.getTime())) return "刚刚";
    return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function planMomentHint(value = plan) {
    const complete = progressOf(value) >= 100;
    const start = dateOnly(value.startDate);
    const end = dateOnly(value.endDate) || start;
    const today = todayShanghai();
    if (!start) return complete ? "内容齐全，还需填写出行日期" : "正在编辑行程";
    if (end < today) return value.recordCompleted ? "已关联旅行记录" : "行程已结束，可补充旅行记录";
    if (start <= today && today <= end) return start === end ? "今日出行，继续完善准备" : "旅行进行中";
    return complete ? "规划内容已齐全，等待出发" : "出发前继续完善";
  }

  function renderDeleted() {
    deleted = true;
    dirty = false;
    const crumb = $("#crumb");
    if (crumb) crumb.textContent = "旅程规划 / 已删除";
    const heading = $(".page-title h1");
    if (heading) heading.textContent = "这份旅行规划已被删除";
    const description = $(".page-title p");
    if (description) description.textContent = "它已从旅程规划中移除，当前页面不会再自动保存。";
    const tools = $(".page-tools");
    if (tools) tools.innerHTML = `<span class="pill amber"><i></i>规划已删除</span>`;
    $$(".save-btn,.top-save").forEach((button) => {
      button.disabled = true;
      button.textContent = "规划已删除";
    });
    const layout = $(".editor-layout");
    if (layout) {
      layout.innerHTML = `<div class="card" style="grid-column:1/-1;min-height:360px;display:grid;place-content:center;justify-items:center;gap:10px;text-align:center;padding:48px">
        <span class="pill amber"><i></i>已删除</span>
        <h2 style="margin:4px 0 0;font-family:'Songti SC','STSong',serif;font-size:28px">这条旅行规划已经被删除</h2>
        <p style="margin:0;color:rgba(23,61,57,.62);font-size:11px">删除后的规划不会再被自动保存，也不会出现在旅程规划列表中。</p>
        <a class="save-btn" href="/plans.html" style="justify-content:center;text-decoration:none">返回旅程规划 →</a>
      </div>`;
    }
  }

  async function load() {
    if (!id) return;
    const response = await fetch(`/api/plans/${module}/${encodeURIComponent(id)}`);
    const data = await response.json().catch(() => ({}));
    if (response.status === 410 || data.deleted) {
      renderDeleted();
      return;
    }
    if (response.ok && data.value) plan = { ...plan, ...data.value, module };
  }

  function featureDescription(name, done, city, days, range) {
    if (name === "天气") return `${range} · ${days} 日预报<br>当前城市：${city}`;
    if (name === "穿搭") return `按 ${city} ${days} 天行程匹配<br>${done ? "穿搭方案已同步" : "进入穿搭页自动生成"}`;
    if (name === "交通") return `前往 ${city}<br>${done ? "交通方案已同步" : "进入交通页生成路线"}`;
    if (name === "美食") return `${city}当地风味<br>${done ? "12 道候选已同步" : "进入美食转盘生成候选"}`;
    if (name === "行程") return `${city} · ${days} 天<br>${done ? "行程安排已同步" : "进入行程页选择地点"}`;
    if (name === "清单") return `${city}行前清单<br>${done ? "清单已同步，可继续增减" : "进入清单页自动生成"}`;
    return `${city}预算方案<br>${done ? "预算已同步，可继续调整" : "进入预算页生成建议比例"}`;
  }

  function renderDerived() {
    const city = cityFromPlan(plan);
    const features = featuresOf(plan);
    const progress = progressOf(plan);
    const days = dayCount(plan);
    const range = dateRange(plan);
    const short = module === "short-trip";
    const nights = Math.max(0, days - 1);
    const duration = short ? "一日短途" : `${days} 天${nights ? ` ${nights} 晚` : ""}多日远行`;
    const moment = planMomentHint(plan);
    const crumb = $("#crumb");
    if (crumb) crumb.textContent = `旅程规划 / ${short ? "短途" : "长途"} · ${plan.title || `${city} · ${duration}`}`;
    const eyebrow = $(".page-title .eyebrow2");
    if (eyebrow) eyebrow.textContent = `JOURNEY PLAN · ${city} · ${duration}`;
    const fixedDestination = $(".summary-item strong.is-fixed");
    if (fixedDestination) fixedDestination.textContent = city;
    const heading = $(".page-title h1");
    if (heading) heading.textContent = `继续完善这趟${city}旅程`;
    const description = $(".page-title p");
    if (description) description.textContent = `保存于旅程规划 · 目的地固定 · 上次修改 ${prettyTime(plan.updatedAt)} · 修改后每 5 秒自动保存`;
    const toolPills = $$(".page-tools .pill");
    if (toolPills[0]) toolPills[0].innerHTML = `<i></i>上次编辑：${prettyTime(plan.updatedAt)}`;
    if (toolPills[1]) toolPills[1].innerHTML = `<i></i>规划完整度 ${progress}%`;
    const overall = $(".overall-progress");
    if (overall) {
      const copy = overall.querySelector(".card-head span");
      const number = overall.querySelector(".card-head b");
      const bar = overall.querySelector(".line i");
      if (copy) copy.textContent = `${PLAN_STEPS.length} 项规划内容已完成 ${features.size} 项 · ${moment}`;
      if (number) number.textContent = `${progress}%`;
      if (bar) bar.style.width = `${progress}%`;
    }
    $$(".feature-item").forEach((element) => {
      const label = element.querySelector("b")?.textContent.trim();
      if (!label || !PLAN_STEPS.includes(label)) return;
      const done = features.has(label);
      const badge = element.querySelector("em");
      const detail = element.querySelector("span");
      if (badge) badge.textContent = done ? "已完成" : "待完善";
      if (detail) detail.innerHTML = featureDescription(label, done, city, days, range);
      element.classList.remove("editing");
    });
    const facts = $$(".save-fact b");
    if (facts[0]) facts[0].textContent = prettyTime(plan.updatedAt);
    if (facts[1]) facts[1].textContent = `旅程规划 · ${city}草稿`;
  }

  function fill() {
    const city = cityFromPlan(plan);
    const days = dayCount(plan);
    const values = [
      city,
      dateRange(plan),
      `${days} 天${module === "long-trip" && days > 1 ? ` ${days - 1} 晚` : ""}`,
      `${plan.people || 1} 人`
    ];
    $$(".summary-item strong").forEach((element, index) => {
      const fixed = index === 0;
      element.textContent = values[index];
      element.contentEditable = fixed ? "false" : "true";
      element.spellcheck = false;
      element.classList.toggle("is-fixed", fixed);
      element.setAttribute("aria-readonly", fixed ? "true" : "false");
      element.title = fixed ? "继续完善已有规划时，目的地固定，不能修改" : "";
    });
    const rows = $$(".edit-row");
    const start = dateOnly(plan.startDate);
    rows.forEach((row, index) => {
      row.style.display = index < Math.min(days, rows.length) ? "" : "none";
      const label = row.querySelector("span");
      if (label) label.textContent = `Day ${index + 1} · ${start ? rowDate(start, index) : "待定"}`;
      const input = row.querySelector("input");
      if (input) {
        input.value = plan.itineraryRows?.[index] || "";
        input.placeholder = `填写 ${city} Day ${index + 1} 的安排，或前往行程页生成`;
        input.addEventListener("input", () => { dirty = true; itineraryEdited = true; });
      }
    });
    $$(".summary-item strong").forEach((element, index) => {
      if (index === 0) return;
      element.addEventListener("input", () => { dirty = true; });
    });
    renderDerived();
  }

  function collect() {
    const values = $$(".summary-item strong");
    const previousCity = cityFromPlan(plan);
    const city = previousCity || defaultCity;
    plan.city = city;
    const rawDate = values[1].textContent.trim();
    const dates = rawDate.match(/\d{4}-\d{2}-\d{2}/g) || [];
    if (dates.length) {
      plan.startDate = dates[0];
      plan.endDate = dates[1] || dates[0];
    }
    const manualDays = parseInt(values[2].textContent, 10);
    const datesGiveDays = dateOnly(plan.startDate) && dateOnly(plan.endDate);
    plan.days = module === "short-trip" ? 1 : (Number.isFinite(manualDays) && manualDays > 0 ? manualDays : dayCount(plan));
    if (datesGiveDays) plan.days = dayCount({ ...plan, days: plan.days });
    plan.people = parseInt(values[3].textContent, 10) || 1;
    plan.itineraryRows = $$(".edit-row").filter((row) => row.style.display !== "none").map((row) => row.querySelector("input")?.value || "");
    if (itineraryEdited) delete plan.itinerary;
    const suffix = String(plan.title || "").includes("·")
      ? String(plan.title).split("·").slice(1).join("·").trim()
      : (module === "long-trip" ? `${plan.days} 天多日远行` : "一日短途");
    plan.title = `${city} · ${suffix || (module === "long-trip" ? `${plan.days} 天多日远行` : "一日短途")}`;
    plan.updatedAt = new Date().toISOString();
    return plan;
  }

  function toast(text) {
    let node = $(".toast");
    if (!node) {
      node = document.createElement("div");
      node.className = "toast";
      document.body.appendChild(node);
    }
    node.textContent = text;
    node.classList.add("is-visible");
    setTimeout(() => node.classList.remove("is-visible"), 2200);
  }

  async function save(silent = false) {
    if (saving || deleted) return false;
    saving = true;
    collect();
    try {
      const response = await fetch(`/api/plans/${module}/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: plan })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 410 || data.deleted) {
        renderDeleted();
        return false;
      }
      if (!response.ok) throw new Error(data.error || "保存失败");
      if (data.value) plan = { ...plan, ...data.value };
      dirty = false;
      itineraryEdited = false;
      countdown = 5;
      const badge = $(".autosave-card .pill");
      if (badge) badge.innerHTML = "<i></i>已保存";
      const facts = $$(".save-fact b");
      if (facts[0]) facts[0].textContent = new Date().toLocaleTimeString("zh-CN");
      renderDerived();
      if (!silent) toast("已保存到旅程规划");
      return true;
    } catch (error) {
      toast(error.message);
      return false;
    } finally {
      saving = false;
    }
  }

  await load();
  if (!deleted) fill();
  setInterval(() => {
    countdown--;
    if (countdown <= 0) {
      if (dirty && !deleted) save(true);
      countdown = 5;
    }
    $("#countdown")?.remove();
    const ring = $(".countdown-ring");
    if (ring) {
      ring.querySelector("strong").textContent = `${countdown} 秒`;
      const circle = ring.querySelector("circle:last-child");
      if (circle) circle.style.strokeDashoffset = String(308 - (308 * countdown / 5));
    }
  }, 1000);
  $$(".save-btn,.top-save").forEach((button) => button.addEventListener("click", () => save(false)));
  window.addEventListener("beforeunload", (event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  $(".home-button")?.addEventListener("click", async (event) => {
    if (!dirty) return;
    event.preventDefault();
    if (confirm("这份旅程有尚未最终保存的修改，是否保存并离开？")) {
      const saved = await save(true);
      if (saved && !deleted) location.href = "/modules.html";
    } else if (confirm("不保存刚才的修改并离开？")) {
      location.href = "/modules.html";
    }
  });
  const pages = { 天气: "weather.html", 穿搭: "outfits.html", 交通: "transport.html", 美食: "food-wheel.html", 行程: "itinerary.html", 清单: "checklist.html", 预算: "budget.html" };
  $$(".feature-item").forEach((element) => {
    const name = element.querySelector("b")?.textContent.trim();
    if (!pages[name]) return;
    element.addEventListener("click", async () => {
      if (dirty && !await save(true)) return;
      const query = new URLSearchParams();
      if (id) query.set("plan", id);
      const targetQuery = query.toString() ? `?${query}` : "";
      location.href = base + pages[name] + targetQuery;
    });
  });
})();
