(async function () {
  const list = document.querySelector("#plan-list") || document.querySelector(".plans-layout");
  const counter = document.querySelector(".plan-count");
  let plans = [];
  let currentFilter = "all";
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  let thumbSeq = 0;
  const PLAN_STEPS = ["天气", "穿搭", "行程", "交通", "美食", "清单", "预算"];
  const todayShanghai = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const dateOnly = (value) => {
    const match = String(value || "").match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : "";
  };
  const cleanCity = (value) => String(value || "")
    .replace(/^.*?(省|自治区)/, "")
    .replace(/[省市]$/, "")
    .trim();

  function planSnapshot(value = {}, module) {
    const features = [...new Set(Array.isArray(value.features) ? value.features.filter((item) => PLAN_STEPS.includes(item)) : [])];
    const progress = Array.isArray(value.features)
      ? Math.round(features.length / PLAN_STEPS.length * 100)
      : Math.max(0, Math.min(100, Math.round(Number(value.progress) || 0)));
    const doneSteps = PLAN_STEPS.filter((step) => features.includes(step));
    const remaining = PLAN_STEPS.filter((step) => !features.includes(step));
    const start = dateOnly(value.startDate);
    const end = dateOnly(value.endDate) || start;
    const today = todayShanghai();
    const complete = progress >= 100;
    let state;

    if (value.completed === true) {
      state = { label: "旅行已完成", tone: "mint", note: "已标记为完成", done: true };
    } else if (!start) {
      state = {
        label: complete ? "待定日期" : "规划中",
        tone: complete ? "amber" : (module === "short-trip" ? "amber" : "sky"),
        note: complete ? "内容齐全，还需填写出发日期" : "先确定日期，再继续完善内容",
        done: false
      };
    } else if (start > today) {
      state = {
        label: complete ? "规划已完成" : "规划中",
        tone: complete ? "mint" : (module === "short-trip" ? "amber" : "sky"),
        note: complete ? "行前准备齐全，等待出发" : `还差${remaining.slice(0, 2).join("与")}`,
        done: complete
      };
    } else if (end < today) {
      state = value.recordCompleted
        ? { label: "旅行已完成", tone: "mint", note: "已关联旅行记录", done: true }
        : {
            label: "行程已结束",
            tone: "sky",
            note: complete ? "规划齐全，可补充旅行记录" : `行程已结束，仍有 ${remaining.length} 项未完善`,
            done: false
          };
    } else {
      const label = start === end ? "今日出行" : end === today ? "今日返程" : "旅行中";
      state = {
        label,
        tone: "amber",
        note: complete ? "准备齐全，按计划出发" : `旅途中仍可继续完善：还差${remaining.slice(0, 2).join("与")}`,
        done: false
      };
    }
    return { features, doneSteps, remaining, progress, start, end, state };
  }

  function displayPlan(value = {}, module) {
    const rawTitle = String(value.title || "").trim();
    const titleCity = rawTitle.includes("·") ? cleanCity(rawTitle.split("·")[0]) : "";
    const city = cleanCity(value.city) || titleCity || "地点待补充";
    const titleSuffix = rawTitle.includes("·") ? rawTitle.split("·").slice(1).join("·").trim() : "";
    const title = rawTitle && !rawTitle.startsWith("·")
      ? rawTitle
      : `${city} · ${titleSuffix || (module === "long-trip" ? "多日远行" : "一日短途")}`;
    const dateText = value.startDate
      ? `${dateOnly(value.startDate) || value.startDate}${value.endDate && dateOnly(value.endDate) !== dateOnly(value.startDate) ? " 至 " + (dateOnly(value.endDate) || value.endDate) : ""}`
      : "日期待定";
    return { title, city, dateText };
  }

  function navigate(url) {
    if (window.__xjNavigate) window.__xjNavigate(url);
    else location.href = url;
  }

  function ticketThumb(short, id) {
    const gid = `journey-thumb-${++thumbSeq}`;
    if (short) {
      return `<svg viewBox="0 0 150 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><linearGradient id="${gid}-sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffe77a"/><stop offset=".55" stop-color="#ffd4a7"/><stop offset="1" stop-color="#79d7e6"/></linearGradient><linearGradient id="${gid}-sea" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#54c5dc"/><stop offset="1" stop-color="#1e99af"/></linearGradient></defs>
        <rect width="150" height="150" fill="url(#${gid}-sky)"/>
        <circle cx="104" cy="38" r="20" fill="#ffd447"/><circle cx="104" cy="38" r="33" fill="#ffd447" opacity=".17"/>
        <path d="M0 88L29 64L55 82L84 52L112 80L150 61V106H0Z" fill="#62cbb4"/>
        <rect y="92" width="150" height="58" fill="url(#${gid}-sea)"/>
        <path d="M0 105C28 97 41 116 73 106C104 96 123 111 150 103" fill="none" stroke="#fff6cf" stroke-width="4" opacity=".7"/>
        <path d="M70 88C68 74 70 64 79 53" fill="none" stroke="#fffdf2" stroke-width="4" stroke-linecap="round"/>
        <path d="M79 53C73 57 68 60 63 61M79 53C86 58 92 61 97 61M79 53C75 48 72 43 68 40M79 53C84 48 88 43 93 40" stroke="#288d72" stroke-width="6" stroke-linecap="round"/>
      </svg>`;
    }
    return `<svg viewBox="0 0 150 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="${gid}-sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c9effa"/><stop offset="1" stop-color="#f8dfd0"/></linearGradient><linearGradient id="${gid}-mount" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#61c4b8"/><stop offset="1" stop-color="#1f817c"/></linearGradient></defs>
      <rect width="150" height="150" fill="url(#${gid}-sky)"/>
      <circle cx="112" cy="34" r="16" fill="#ffd447"/>
      <path d="M0 96L34 68L58 87L86 48L116 88L150 66V150H0Z" fill="#7cd1c6"/>
      <path d="M0 118L38 91L72 112L103 77L136 111L150 102V150H0Z" fill="url(#${gid}-mount)"/>
      <path d="M32 108C54 100 65 110 82 102C100 94 115 103 136 94" fill="none" stroke="#fff7db" stroke-width="5" stroke-linecap="round" opacity=".8"/>
      <g transform="translate(41 108)"><rect x="-15" y="-20" width="30" height="30" rx="6" fill="#fff8e8"/><path d="M-19-10L0-23L19-10" fill="none" stroke="#173d39" stroke-width="3" stroke-linejoin="round"/><rect x="-4" y="-4" width="8" height="14" rx="2" fill="#ff6c57"/></g>
      <g fill="#1a6f68"><circle cx="14" cy="118" r="11"/><circle cx="27" cy="124" r="9"/><circle cx="138" cy="124" r="11"/></g>
    </svg>`;
  }

  function showToast(message) {
    let toast = document.querySelector(".toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("is-visible"), 2300);
  }

  function updateCounts() {
    const shortCount = plans.filter((item) => item.module === "short-trip").length;
    const longCount = plans.filter((item) => item.module === "long-trip").length;
    if (counter) counter.textContent = `${plans.length} 个已保存计划`;
    const buttons = $$(".segmented button");
    if (buttons[0]) buttons[0].textContent = `全部 ${plans.length}`;
    if (buttons[1]) buttons[1].textContent = `短途 ${shortCount}`;
    if (buttons[2]) buttons[2].textContent = `长途 ${longCount}`;
  }

  function render(filter = currentFilter) {
    currentFilter = filter;
    updateCounts();
    const rows = plans.filter((item) => filter === "all" ||
      (filter === "short" && item.module === "short-trip") ||
      (filter === "long" && item.module === "long-trip"));
    list.innerHTML = rows.length ? rows.map(({ id, module, value: v, updatedAt }) => {
      const short = module === "short-trip";
      const { doneSteps, progress: done, state } = planSnapshot(v, module);
      const { title, city, dateText } = displayPlan(v, module);
      return `<article class="card ticket-card plan-card ${short ? "short" : "long"}" data-url="/plan-editor.html?module=${module}&id=${encodeURIComponent(id)}">
        <div class="ticket-thumb">
          <div class="thumb-frame">
            <span class="thumb-badge">${short ? "SHORT ESCAPE" : "LONG VOYAGE"}</span>
            ${ticketThumb(short, id)}
          </div>
        </div>
        <div class="ticket-main">
          <div class="ticket-title-row">
            <h2>${esc(title)}</h2>
            <span class="pill ${state.tone}">${esc(state.label)} · ${done}%</span>
          </div>
          <p class="ticket-date">${esc(dateText)} · ${v.people || 1} 人 · ${esc(city)} · ${short ? "短途一日" : "多日远行"}</p>
          <div class="ticket-tags">
            <span># ${short ? "短途" : "长途"}</span>
            <span># ${v.days || 1} 天</span>
            ${doneSteps.slice(0, 2).map((step) => `<span># ${esc(step)}</span>`).join("")}
            <span># 可继续编辑</span>
          </div>
        </div>
        <div class="ticket-progress">
          <div class="progress-ring" style="--p:${done}%;"><strong>${done}%</strong></div>
          <div class="progress-copy">
            <span>PLAN COMPLETION</span>
            <b>${esc(state.note)}</b>
            <div class="mini-steps">${PLAN_STEPS.slice(0, 4).map((step, index) => `<i class="${index < Math.ceil(doneSteps.length / PLAN_STEPS.length * 4) ? "done" : ""}"></i>`).join("")}</div>
          </div>
        </div>
        <div class="ticket-stub">
          <div class="stub-top">
            <div><span>LAST EDITED<b>${new Date(updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</b></span></div>
            <button class="delete-x" type="button" title="删除规划" aria-label="删除${esc(title)}" data-delete-plan-id="${esc(id)}" data-delete-module="${module}" data-delete-title="${esc(title)}">×</button>
          </div>
          <div class="stub-code"></div>
          <span class="stub-action">继续规划 →</span>
        </div>
      </article>`;
    }).join("") : `<div class="card" style="padding:60px;text-align:center;color:rgba(23,61,57,.6)">${plans.length ? "当前筛选下没有旅程规划。" : "还没有保存的旅程规划，去“开启新旅程”规划后点击保存。"}</div>`;
  }

  async function deletePlan(button) {
    if (button.disabled) return;
    const id = button.dataset.deletePlanId;
    const module = button.dataset.deleteModule;
    const title = button.dataset.deleteTitle || "这条旅程规划";
    if (!confirm(`确定删除“${title}”这条旅行规划吗？\n删除后将无法恢复。`)) return;
    button.disabled = true;
    button.textContent = "…";
    try {
      const response = await fetch(`/api/plans/${module}/${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || "删除失败");
      plans = plans.filter((item) => !(item.module === module && item.id === id));
      render(currentFilter);
      showToast(`已删除“${title}”`);
    } catch (error) {
      button.disabled = false;
      button.textContent = "×";
      alert(`删除失败：${error.message}`);
    }
  }

  list.addEventListener("click", (event) => {
    const deleteButton = event.target.closest(".delete-x");
    if (deleteButton) {
      event.preventDefault();
      event.stopPropagation();
      deletePlan(deleteButton);
      return;
    }
    const card = event.target.closest(".plan-card");
    if (card) navigate(card.dataset.url);
  });

  document.querySelectorAll(".segmented button").forEach((button, index) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".segmented button").forEach((item) => item.classList.remove("is-active"));
      button.classList.add("is-active");
      render(index === 1 ? "short" : index === 2 ? "long" : "all");
    });
  });
  document.querySelector(".topbar .btn-primary")?.addEventListener("click", () => {
    navigate("http://localhost:3101/?new=1");
  });

  try {
    const response = await fetch("/api/plans");
    const data = await response.json();
    if (!response.ok || data.ok === false) throw new Error(data.error || "读取失败");
    plans = data.items || [];
    render();
  } catch (error) {
    plans = [];
    updateCounts();
    list.innerHTML = `<div class="card" style="padding:40px">未能读取旅程规划：${esc(error.message)}</div>`;
  }
})();
