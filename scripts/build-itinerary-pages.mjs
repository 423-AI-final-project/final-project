import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function header(mode) {
  const isLong = mode === "long";
  const shortHref = isLong ? "http://localhost:3101/itinerary.html" : "itinerary.html";
  const longHref = isLong ? "itinerary.html" : "http://localhost:3102/itinerary.html";
  return `<body data-itinerary-mode="${mode}" data-default-city="${isLong ? "成都" : "杭州"}">
  <div class="m1-page">
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="http://localhost:3100/" aria-label="行间首页">
          <span class="brand-mark" aria-hidden="true">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
              <path d="M5 17.5C7.4 11.5 12.1 7.3 19 6" stroke="${isLong ? "#fff" : "#F5F0E5"}" stroke-width="1.5" stroke-linecap="round"/>
              <circle cx="5" cy="17.5" r="2.2" fill="${isLong ? "#FFD447" : "#9CD9BD"}"/>
              <path d="M18.8 3.6L15.4 7l3.6 3.2L22.4 7l-3.6-3.4Z" fill="${isLong ? "#fff" : "#F4B45F"}"/>
            </svg>
          </span>
          <span class="brand-name">行间</span>
          <span class="brand-sub">Between<br>Journeys</span>
        </a>
        <nav class="main-nav" aria-label="${isLong ? "长途远行" : "短途出行"}功能导航">
          <a href="weather.html">天气</a>
          <a href="outfits.html">穿搭</a>
          <a class="is-active" href="itinerary.html">行程</a>
          <a href="transport.html">交通</a>
          <a href="food-wheel.html">美食</a>
          <a href="checklist.html">清单</a>
          <a href="budget.html">预算</a>
        </nav>
        <div class="topbar-spacer"></div>
        <a class="home-button" href="http://localhost:3100/" title="回到首页">
          <svg width="14" height="14" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M2.5 8.4L9 2.5L15.5 8.4V15.2H11.4V10.8H6.6V15.2H2.5V8.4Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
          首页
        </a>
        <div class="module-switch" aria-label="出行模块">
          <a class="${isLong ? "" : "is-current"}" href="${shortHref}">短途出行</a>
          <a class="${isLong ? "is-current" : ""}" href="${longHref}">长途远行</a>
        </div>
        <div class="plan-pill" title="当前旅行规划"><i></i><span>当前规划</span><strong>${isLong ? "成都 · 5天4晚" : "杭州 · 一日短途"}</strong></div>
      </div>
    </header>`;
}

function inputPanel(isLong) {
  return `<section class="card itinerary-input-card" id="itinerary-input-card">
        <div class="itinerary-input-head">
          <div>
            <div class="eyebrow3">先选地点 · 再生成行程</div>
            <h2>${isLong ? "这次旅行，你想去哪里？" : "今天，你想去哪里？"}</h2>
            <p id="itinerary-context-line">正在读取当前城市与天气，读取后再由你输入想去的地方。</p>
          </div>
          <div class="itinerary-time-fields">
            <label><span>每天开始</span><input id="itinerary-start" type="time" value="09:00"></label>
            <label><span>每天结束</span><input id="itinerary-end" type="time" value="21:00"></label>
          </div>
        </div>
        <form class="itinerary-place-form" id="itinerary-place-form">
          <input id="itinerary-place-input" type="text" autocomplete="off" placeholder="输入一个想去的地方，例如：西湖、灵隐寺、博物馆">
          <button type="submit">＋ 添加地点</button>
        </form>
        <div class="itinerary-selected-row">
          <div class="planner-section-label"><span>我已经选的地点</span><b id="itinerary-place-count">0 个</b></div>
          <div class="itinerary-place-chips" id="itinerary-place-chips"></div>
        </div>
        <div class="itinerary-recommend-block">
          <div class="planner-section-label"><span>当地景点推荐（只有你选择后才会加入）</span><span id="itinerary-rec-city">正在读取当地景点</span></div>
          <div class="itinerary-recommendations" id="itinerary-recommendations"></div>
        </div>
        <div class="itinerary-generate-row">
          <button class="btn btn-primary" id="generate-itinerary" type="button">根据我的地点生成行程</button>
          <span id="itinerary-generate-hint">未输入地点前不会自动规划</span>
        </div>
      </section>`;
}

function healthCard(isLong) {
  const cls = isLong ? "trip-health-card" : "budget-card";
  const mainCls = isLong ? "trip-health-main" : "budget-main";
  return `<article class="card ${cls}">
            <div class="card-head">
              <h2 class="card-title">${isLong ? "当天时间体检" : "时间体检"}</h2>
              <span class="pill mint"><i></i>尚未生成</span>
            </div>
            <div class="${mainCls}">
              <div class="budget-ring">
                <svg viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="49" fill="none" stroke="rgba(23,61,57,.10)" stroke-width="9"/>
                  <circle cx="60" cy="60" r="49" fill="none" stroke="#26b99a" stroke-width="9" stroke-linecap="round" stroke-dasharray="308" stroke-dashoffset="308" transform="rotate(-90 60 60)"/>
                </svg>
                <div class="budget-ring-copy"><strong>0h</strong><span>等待生成行程</span></div>
              </div>
              <div class="budget-legend">
                <div class="budget-row"><i></i><span>景点与排队</span><b>—</b></div>
                <div class="budget-row"><i></i><span>用餐</span><b>—</b></div>
                <div class="budget-row"><i></i><span>交通</span><b>—</b></div>
                <div class="budget-row"><i></i><span>空闲缓冲</span><b>—</b></div>
              </div>
            </div>
          </article>`;
}

function conflictCard() {
  return `<article class="card conflict-card">
            <div class="conflict-title"><span>i</span>等待生成行程后再计算超时</div>
            <p>先输入想去的地方；时间不够时，这里会给出超出时长和推荐移除项。</p>
            <div class="conflict-actions"></div>
          </article>`;
}

function estimateCard() {
  return `<article class="card estimate-card">
            <div class="card-head">
              <h2 class="card-title">
                <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M3 15V9M9 15V3M15 15V6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
                热度与排队预估
              </h2>
              <span class="card-subtitle">估算值</span>
            </div>
            <div class="estimate-list"><div class="estimate-row"><span>等待选择地点</span><b>生成行程后显示热度与排队预估</b><em>—</em></div></div>
            <div class="estimate-note"><i>i</i><span>数值将按日期、天气和景点类型规律估算，不是实时客流。</span></div>
          </article>`;
}

function longSuggestCard() {
  return `<article class="card ai-suggest-card">
            <div class="ai-suggest-head"><h2>想去地点够不够？</h2><span class="pill coral"><i></i>已选 0 / 建议 0</span></div>
            <p>先选择你想去的地方，系统会判断是否足以支撑整趟行程，再只做推荐，不自动加入。</p>
            <div class="suggest-list"><div class="suggest-empty">正在读取当地真实景点…</div></div>
          </article>`;
}

function pageTemplate(mode) {
  const isLong = mode === "long";
  const title = isLong ? "多日行程与时间表 · 行间长途远行" : "当天行程与时间表 · 行间";
  const favicon = isLong
    ? "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='16' fill='%23FF6957'/%3E%3Cpath d='M8 22C11 14 16 10 24 8' stroke='white' stroke-width='2' fill='none' stroke-linecap='round'/%3E%3Ccircle cx='8' cy='22' r='3' fill='%23FFD447'/%3E%3C/svg%3E"
    : "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='16' fill='%230B1D1E'/%3E%3Cpath d='M8 22C11 14 16 10 24 8' stroke='%23F5F0E5' stroke-width='2' fill='none' stroke-linecap='round'/%3E%3Ccircle cx='8' cy='22' r='3' fill='%239CD9BD'/%3E%3C/svg%3E";
  const mainLayout = isLong ? `
      <section class="multi-trip-layout" aria-label="多日行程规划">
        <article class="card multi-trip-main">
          <div class="trip-day-tabs" id="trip-day-tabs"></div>
          <div class="schedule-head">
            <div class="schedule-title-row"><h2 id="schedule-title">还没有生成行程</h2><span id="schedule-subtitle">先选择想去的地方</span></div>
            <div class="schedule-head-tools"><span class="pill"><i></i>交通：高德距离 + 规则耗时</span><span class="pill mint" id="schedule-save-state"><i></i>尚未生成</span></div>
          </div>
          <div class="schedule-list" id="schedule-list"></div>
        </article>
        <aside class="trip-side">
          ${healthCard(true)}
          ${longSuggestCard()}
          ${conflictCard()}
          ${estimateCard()}
        </aside>
      </section>` : `
      <section class="itinerary-layout" aria-label="当天行程规划">
        <article class="card schedule-card">
          <div class="schedule-head">
            <div class="schedule-title-row"><h2 id="schedule-title">还没有生成行程</h2><span id="schedule-subtitle">先选择想去的地方</span></div>
            <div class="schedule-head-tools"><span class="pill"><i></i>交通：高德距离 + 规则耗时</span><span class="pill mint" id="schedule-save-state"><i></i>尚未生成</span></div>
          </div>
          <div class="schedule-list" id="schedule-list"></div>
        </article>
        <aside class="itinerary-side">
          ${healthCard(false)}
          ${conflictCard()}
          ${estimateCard()}
        </aside>
      </section>`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="icon" href="${favicon}">
  <link rel="stylesheet" href="assets/styles.css">${isLong ? '\n  <link rel="stylesheet" href="assets/module2.css">' : ""}
</head>
${header(mode)}

    <main class="module-main">
      <section class="page-head">
        <div class="page-title">
          <div class="eyebrow2">${isLong ? "05 / Multi-day planner · 整趟行程与每日时间表" : "05 / Day planner · 当天行程"}</div>
          <h1>${isLong ? "先选想去的地方，再生成多日行程" : "先选想去的地方，再生成当天行程"}</h1>
          <p>正在同步当前城市与天气…</p>
        </div>
        <div class="page-tools">
          <span class="pill mint" id="itinerary-pace-pill"><i></i>等待输入地点</span>
          <button class="btn btn-primary" type="button" id="${isLong ? "auto-plan-button" : "optimize-button"}">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.8L9.7 5.6L13.8 6.1L10.8 8.9L11.6 13L8 10.9L4.4 13L5.2 8.9L2.2 6.1L6.3 5.6L8 1.8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
            ${isLong ? "按天气重新优化" : "按天气优化"}
          </button>
        </div>
      </section>

      ${inputPanel(isLong)}${mainLayout}
    </main>
    <div class="toast" role="status" aria-live="polite"></div>
  </div>

  <script src="assets/itinerary-planner.js"></script>
  <script src="assets/app.js" defer></script>
</body>
</html>`;
}

await writeFile(join(root, "apps/short-trip/public/itinerary.html"), pageTemplate("short"));
await writeFile(join(root, "apps/long-trip/public/itinerary.html"), pageTemplate("long"));
console.log("Generated short and long itinerary pages");
