(async function () {
  const list = document.querySelector(".record-layout");
  const counter = document.querySelector(".topbar .pill.mint");
  const filterButtons = [...document.querySelectorAll(".segmented button")];
  const trashModal = document.querySelector("#trash-modal");
  const trashList = document.querySelector("#trash-list");
  const trashCount = document.querySelector("#trash-count");
  let records = [];
  let trashItems = [];
  let currentFilter = "all";
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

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

  function updateFilterLabels() {
    const shortCount = records.filter((item) => item.module === "short-trip").length;
    const longCount = records.filter((item) => item.module === "long-trip").length;
    if (filterButtons[0]) filterButtons[0].textContent = `全部 ${records.length}`;
    if (filterButtons[1]) filterButtons[1].textContent = `短途 ${shortCount}`;
    if (filterButtons[2]) filterButtons[2].textContent = `长途 ${longCount}`;
  }

  function render(filter = currentFilter) {
    currentFilter = filter;
    const rows = records.filter((item) => filter === "all" ||
      (filter === "short" && item.module === "short-trip") ||
      (filter === "long" && item.module === "long-trip"));
    counter.innerHTML = `<i></i>${records.length} 条旅行记录`;
    updateFilterLabels();
    list.innerHTML = rows.length ? rows.map(({ id, module, value: v, updatedAt }) => {
      const long = module === "long-trip";
      const dayItems = Array.isArray(v.dayItems) ? v.dayItems : [];
      const photos = [...new Set([
        ...(Array.isArray(v.photos) ? v.photos : []),
        ...dayItems.flatMap((day) => Array.isArray(day.photos) ? day.photos : [])
      ])].filter(Boolean);
      const places = [...new Set([
        ...(Array.isArray(v.places) ? v.places : []),
        ...(Array.isArray(v.visitedPlaces) ? v.visitedPlaces : []),
        ...dayItems.flatMap((day) => Array.isArray(day.places) ? day.places : [])
      ])].filter(Boolean);
      const expenses = [
        ...(Array.isArray(v.expenses) ? v.expenses : []),
        ...dayItems.flatMap((day) => Array.isArray(day.expenses) ? day.expenses : [])
      ];
      const totalAmount = expenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const totalSpend = totalAmount > 0 ? `¥${totalAmount.toFixed(2)}` : (v.totalSpend || v.totalCost || "¥0.00");
      const cover = photos[0];
      const title = v.title || "未命名旅行";
      const city = String(v.city || "").trim();
      const cityLabel = city || "未填写旅行地点";
      const detailedPlaces = places.filter((place) => place !== city);
      const placeCount = places.length || (city ? 1 : 0);
      const locationSummary = detailedPlaces.length
        ? `${city ? `${city} · ` : ""}${detailedPlaces.slice(0, 3).join("、")}`
        : cityLabel;
      const thoughts = v.thoughts || v.feelings || dayItems.map((day) => day.thoughts || day.feelings).filter(Boolean).at(-1) || "还没有写下感受";
      const mood = v.mood || dayItems.map((day) => day.mood).filter(Boolean).at(-1) || "😊 开心";
      return `<article class="card record-card ${long ? "long" : ""}" data-url="/record-editor.html?module=${module}&id=${encodeURIComponent(id)}">
        <div class="record-cover">${cover ? `<img src="${cover}" alt="${esc(title)}">` : '<svg viewBox="0 0 220 180"><rect width="220" height="180" fill="#bdeafa"/><path d="M0 130L80 70L140 115L220 55V180H0Z" fill="#42b9a0"/></svg>'}<span>${long ? `${v.days || 1} DAYS` : "DAY 1"} · 封面</span></div>
        <div class="record-main"><div class="record-title-row"><h2 class="record-title">${esc(title)}</h2><span class="pill amber">${long ? "长途" : "短途"} · ${v.days || 1} 天</span><span class="pill mint">${v.complete ? "已完成记录" : "持续记录中"}</span></div><p class="record-desc">${esc(v.dateRange || v.startDate || "")} · ${esc(locationSummary)} · ${photos.length} 张照片</p><div class="record-tags"><span># ${esc(cityLabel)}</span><span># 可继续编辑</span></div><p class="record-feelings">“${esc(thoughts.slice(0, 46))}”</p></div>
        <div class="record-stats"><div class="stat"><span>去过地点</span><b>${placeCount} 个</b></div><div class="stat"><span>照片</span><b>${photos.length} 张</b></div><div class="stat"><span>${long ? "整趟消费" : "当天消费"}</span><b>${esc(totalSpend)}</b></div><div class="mood-badge">${esc(mood)}</div></div>
        <div class="record-side"><span>最后编辑</span><b>${new Date(updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</b><button class="open-record" type="button">打开记录 →</button></div>
        <button class="delete-record" type="button" title="删除记录" aria-label="删除${esc(title)}" data-delete-id="${esc(id)}" data-delete-module="${module}" data-delete-title="${esc(title)}">×</button>
      </article>`;
    }).join("") : `<div class="card" style="padding:60px;text-align:center;color:rgba(23,61,57,.55)">当前筛选下还没有旅行记录。</div>`;
  }

  async function deleteRecord(button) {
    if (button.disabled) return;
    const id = button.dataset.deleteId;
    const module = button.dataset.deleteModule;
    const title = button.dataset.deleteTitle || "这条旅行记录";
    if (!confirm(`确定把旅行记录“${title}”移到垃圾桶吗？\n之后可以从垃圾桶恢复。`)) return;
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "删除中…";
    try {
      const response = await fetch(`/api/records/${module}/${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || "删除失败");
      records = records.filter((item) => !(item.module === module && item.id === id));
      render(currentFilter);
      await loadTrash(false);
      showToast(`已把“${title}”移到垃圾桶，可点击右上角垃圾桶恢复`);
    } catch (error) {
      button.disabled = false;
      button.textContent = originalText;
      alert(`删除失败：${error.message}`);
    }
  }

  function renderTrash() {
    if (!trashList) return;
    trashList.innerHTML = trashItems.length ? trashItems.map(({ id, module, value: v, updatedAt }) => {
      const long = module === "long-trip";
      const deletedAt = v.deletedAt ? new Date(v.deletedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : new Date(updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      return `<article class="trash-item">
        <span class="trash-icon">🗑</span>
        <div class="trash-copy"><h3>${esc(v.title || "未命名旅行")}</h3><p>${long ? "长途" : "短途"} · ${esc(v.city || "未填写旅行地点")} · 删除于 ${esc(deletedAt)}</p></div>
        <button class="restore-record" type="button" data-restore-id="${esc(id)}" data-restore-module="${module}" data-restore-title="${esc(v.title || "未命名旅行")}">恢复</button>
      </article>`;
    }).join("") : `<div class="trash-empty"><strong>垃圾桶是空的</strong><span>被删除的旅行记录会暂时保留在这里。</span></div>`;
  }

  async function loadTrash(renderDialog = true) {
    try {
      const response = await fetch("/api/records-trash");
      const data = await response.json();
      trashItems = data.items || [];
      if (trashCount) trashCount.textContent = String(trashItems.length);
      if (renderDialog) renderTrash();
    } catch (error) {
      if (renderDialog && trashList) trashList.innerHTML = `<div class="trash-empty"><strong>读取垃圾桶失败</strong><span>${esc(error.message)}</span></div>`;
    }
  }

  function openTrash() {
    if (!trashModal) return;
    trashModal.classList.add("is-open");
    trashModal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (trashList) trashList.innerHTML = `<div class="trash-empty"><strong>正在读取垃圾桶…</strong></div>`;
    loadTrash(true);
  }

  function closeTrash() {
    if (!trashModal) return;
    trashModal.classList.remove("is-open");
    trashModal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  async function restoreRecord(button) {
    if (button.disabled) return;
    const id = button.dataset.restoreId;
    const module = button.dataset.restoreModule;
    const title = button.dataset.restoreTitle || "这条旅行记录";
    const original = button.textContent;
    button.disabled = true;
    button.textContent = "恢复中…";
    try {
      const response = await fetch(`/api/records-trash/${module}/${encodeURIComponent(id)}/restore`, { method: "POST" });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || "恢复失败");
      trashItems = trashItems.filter((item) => !(item.module === module && item.id === id));
      if (trashCount) trashCount.textContent = String(trashItems.length);
      renderTrash();
      records = (await (await fetch("/api/records")).json()).items || [];
      render(currentFilter);
      showToast(`已恢复“${title}”`);
    } catch (error) {
      button.disabled = false;
      button.textContent = original;
      alert(`恢复失败：${error.message}`);
    }
  }

  list.addEventListener("click", (event) => {
    const deleteButton = event.target.closest(".delete-record");
    if (deleteButton) {
      event.preventDefault();
      event.stopPropagation();
      deleteRecord(deleteButton);
      return;
    }
    const card = event.target.closest(".record-card");
    if (card) location.href = card.dataset.url;
  });
  trashModal?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-trash]")) return closeTrash();
    const restoreButton = event.target.closest(".restore-record");
    if (restoreButton) restoreRecord(restoreButton);
  });
  document.querySelector("#open-trash")?.addEventListener("click", openTrash);
  document.querySelector("#close-trash")?.addEventListener("click", closeTrash);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && trashModal?.classList.contains("is-open")) closeTrash();
  });

  filterButtons.forEach((button, index) => {
    button.addEventListener("click", () => {
      filterButtons.forEach((item) => item.classList.remove("is-active"));
      button.classList.add("is-active");
      render(index === 1 ? "short" : index === 2 ? "long" : "all");
    });
  });

  document.querySelector(".topbar .btn-primary")?.addEventListener("click", () => {
    const long = confirm("新建长途旅行记录？\n确定＝长途，取消＝短途");
    location.href = `/record-editor.html?module=${long ? "long-trip" : "short-trip"}&new=1`;
  });

  try {
    records = (await (await fetch("/api/records")).json()).items || [];
    render();
    await loadTrash(false);
  } catch (error) {
    list.innerHTML = `<div class="card" style="padding:40px">读取失败：${esc(error.message)}</div>`;
  }
})();
