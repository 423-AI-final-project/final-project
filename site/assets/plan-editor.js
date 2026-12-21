(async function () {
  const query = new URLSearchParams(location.search);
  const module = query.get("module") || "short-trip";
  const id = query.get("id") || "";
  const base = module === "long-trip" ? "http://localhost:3102/" : "http://localhost:3101/";
  let plan = { title: "新旅程规划", city: "未设置", startDate: "", endDate: "", days: 1, people: 1, features: [] };
  let dirty = false, saving = false, countdown = 5, deleted = false;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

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
    if (response.ok && data.value) plan = { ...plan, ...data.value };
  }

  function fill() {
    const crumb = $("#crumb");
    if (crumb) crumb.textContent = `旅程规划 / ${module === "long-trip" ? "长途" : "短途"} · ${plan.title}`;
    $(".page-title h1").textContent = `继续完善：${plan.title}`;
    $(".page-title p").textContent = `保存于旅程规划 · 修改后每 5 秒自动保存到 ${module === "long-trip" ? "长途" : "短途"} SQLite`;
    const values = [
      plan.city || "未设置",
      plan.startDate ? `${plan.startDate}${plan.endDate ? "—" + plan.endDate : ""}` : "待填写",
      `${plan.days || 1} 天${plan.days > 1 ? " " + (plan.days - 1) + " 晚" : ""}`,
      `${plan.people || 1} 人`
    ];
    $$(".summary-item strong").forEach((element, index) => {
      element.textContent = values[index];
      element.contentEditable = "true";
      element.spellcheck = false;
    });
    $$(".feature-item").forEach((element, index) => {
      const label = element.querySelector("b");
      if (!label || label.textContent.includes("更多")) return;
      const done = plan.features?.includes(label.textContent.trim());
      element.querySelector("em").textContent = done ? "已完成" : "待完善";
      element.classList.toggle("editing", index === 4);
    });
    if (plan.itineraryRows?.length) {
      const rows = $$(".edit-row");
      plan.itineraryRows.slice(0, rows.length).forEach((row, index) => {
        rows[index].querySelector("input").value = row;
      });
    }
    $$(".summary-item strong,.edit-row input").forEach((element) => {
      element.addEventListener("input", () => { dirty = true; });
    });
  }

  function collect() {
    const values = $$(".summary-item strong");
    plan.city = values[0].textContent.trim();
    plan.startDate = values[1].textContent.trim();
    plan.people = parseInt(values[3].textContent, 10) || 1;
    plan.itineraryRows = $$(".edit-row input").map((input) => input.value);
    plan.title = plan.title || plan.city + "旅行";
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
    if (saving || deleted) return;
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
      dirty = false;
      countdown = 5;
      const badge = $(".autosave-card .pill");
      if (badge) badge.innerHTML = "<i></i>已保存";
      const facts = $$(".save-fact b");
      if (facts[0]) facts[0].textContent = new Date().toLocaleTimeString("zh-CN");
      if (!silent) toast("已保存到旅程规划");
      return true;
    } catch (error) {
      toast(error.message);
      return false;
    } finally {
      saving = false;
    }
  }

  function leaveEditor() {
    if (window.__xjBack) window.__xjBack("/plans.html");
    else if (window.__xjNavigate) window.__xjNavigate("/plans.html");
    else location.href = "/plans.html";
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
  $$(".reminder-card .modal-actions button").forEach((button) => {
    button.addEventListener("click", async () => {
      const label = button.textContent.trim();
      if (label.includes("留在此页")) {
        toast("已留在当前页面，未完成的修改会继续保留在编辑器中。");
        return;
      }
      if (label.includes("保存并离开")) {
        const saved = await save(true);
        if (saved !== false) leaveEditor();
        return;
      }
      if (label.includes("不保存离开")) {
        dirty = false;
        leaveEditor();
        return;
      }
      if (label.includes("立即保存")) {
        await save(false);
      }
    });
  });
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
      await save(true);
      if (!deleted) location.href = "/?enter=1";
    } else if (confirm("不保存刚才的修改并离开？")) {
      location.href = "/?enter=1";
    }
  });
  const pages = { 天气: "weather.html", 穿搭: "outfits.html", 交通: "transport.html", 美食: "food-wheel.html", 行程: "itinerary.html", 清单: "checklist.html", 预算: "budget.html" };
  $$(".feature-item").forEach((element) => {
    const name = element.querySelector("b")?.textContent.trim();
    if (pages[name]) element.addEventListener("click", () => { location.href = base + pages[name]; });
  });
})();
