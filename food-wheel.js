(function () {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const wheelDisc = $("#wheel-disc");
  const wheelLabels = $("#wheel-labels");
  const spinButton = $("#spin-button");
  const resultCard = $("#wheel-result");
  const resultIcon = $("#result-icon");
  const resultKicker = $("#result-kicker");
  const resultName = $("#result-name");
  const resultReason = $("#result-reason");
  const resultBadge = $("#result-badge");
  const resultShops = $("#result-shops");
  const tiles = $$(".food-tile");
  const modal = $("#food-shop-modal");
  const modalTitle = $("#food-shop-title");
  const modalCity = $("#food-shop-city");
  const modalSub = $("#food-shop-sub");
  const shopList = $("#food-shop-list");
  const closeButton = $("#food-shop-close");
  let foods = [];
  let currentCity = document.body.dataset.foodCity || "当前城市";
  let rotation = 0;
  let spinning = false;
  let lastIndex = -1;
  let modalRequest = 0;

  const flavorList = (food) => Array.isArray(food.flavors) && food.flavors.length
    ? food.flavors
    : String(food.flavor || "地方风味 · 真实美食").split(" · ").filter(Boolean);
  const iconOf = (food) => food.icon || String(food.name || "食").slice(0, 1);

  function readInitialFoods() {
    return tiles.map((tile) => {
      const name = $("h3", tile)?.textContent.trim() || "";
      const tags = $$(".food-flavors span", tile).map((item) => item.textContent.trim()).filter(Boolean);
      return {
        name,
        flavors: tags.length ? tags : ["地方风味", "真实菜名"],
        flavor: tags.join(" · "),
        icon: tile.dataset.flavorMark || name.slice(0, 1),
        category: tile.dataset.group || "特色小吃",
        reason: $("p", tile)?.textContent.trim() || ""
      };
    }).filter((food) => food.name);
  }

  function labelMarkup(food, index) {
    const rad = index * 30 * Math.PI / 180;
    const x = Math.sin(rad) * 150;
    const y = -Math.cos(rad) * 150;
    return `<span class="wheel-label" style="left:calc(50% + ${x.toFixed(1)}px);top:calc(50% + ${y.toFixed(1)}px);transform:translate(-50%,-50%) rotate(${-(rotation % 360)}deg)">${esc(String(food.name).slice(0, 7))}</span>`;
  }

  function renderWheelLabels() {
    wheelLabels.innerHTML = foods.map((food, index) => labelMarkup(food, index)).join("");
  }

  function updateTiles() {
    tiles.forEach((tile, index) => {
      const food = foods[index];
      tile.classList.toggle("is-winner", index === lastIndex);
      if (!food) {
        tile.style.display = "none";
        return;
      }
      tile.style.display = "";
      tile.dataset.flavorMark = iconOf(food);
      tile.dataset.group = food.category || "";
      let photo = $(".food-tile-photo", tile);
      if (food.image) {
        if (!photo) {
          photo = document.createElement("div");
          photo.className = "food-tile-photo";
          tile.prepend(photo);
        }
        photo.hidden = false;
        photo.innerHTML = `<img src="${esc(food.image)}" alt="${esc(food.name)}" loading="lazy"><span>${esc(food.imageNote || "菜品示意图")}</span>`;
      } else if (photo) {
        photo.hidden = true;
      }
      const title = $("h3", tile);
      if (title) title.textContent = food.name;
      const flavors = flavorList(food);
      const tags = $$(".food-flavors span", tile);
      if (tags[0]) tags[0].textContent = flavors[0] || "地方风味";
      if (tags[1]) tags[1].textContent = flavors.slice(1).join(" · ") || "真实菜名";
      const description = $("p", tile);
      if (description) description.textContent = food.reason || "";
      tile.setAttribute("aria-label", `查看「${food.name}」对应的店铺`);
    });
  }

  function setResult(food, index, chosen = true) {
    if (!food) return;
    lastIndex = index;
    const flavors = flavorList(food);
    if (food.image) {
      resultIcon.classList.add("has-photo");
      resultIcon.innerHTML = `<img src="${esc(food.image)}" alt="${esc(food.name)}">`;
    } else {
      resultIcon.classList.remove("has-photo");
      resultIcon.textContent = iconOf(food);
    }
    resultKicker.textContent = chosen ? "转盘帮你选中了" : "你点开了这道美食";
    resultName.textContent = food.name;
    resultReason.textContent = `${food.reason || ""} 点击这里或下方按钮查看对应店铺。`;
    resultBadge.textContent = flavors[0] || "地方风味";
    resultShops.disabled = false;
    resultShops.textContent = "查看对应店铺";
    resultCard?.classList.add("has-result");
    updateTiles();
  }

  function closeFoodShops() {
    if (!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  async function openFoodShops(index) {
    const food = foods[index];
    if (!food || !modal) return;
    setResult(food, index, false);
    const token = ++modalRequest;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    modalTitle.textContent = `「${food.name}」对应店铺`;
    modalCity.textContent = `${currentCity} · 点击美食后展示门店`;
    modalSub.textContent = food.reason || "根据当前城市检索与这道美食对应的真实餐饮门店。";
    let dishPhoto = $("#food-shop-dish-photo", modal);
    if (!dishPhoto) {
      dishPhoto = document.createElement("div");
      dishPhoto.id = "food-shop-dish-photo";
      dishPhoto.className = "food-shop-dish-photo";
      $(".food-shop-head", modal)?.insertBefore(dishPhoto, modalTitle);
    }
    if (food.image) {
      dishPhoto.hidden = false;
      dishPhoto.innerHTML = `<img src="${esc(food.image)}" alt="${esc(food.name)}"><span>${esc(food.imageNote || "菜品示意图")}</span>`;
    } else {
      dishPhoto.hidden = true;
      dishPhoto.innerHTML = "";
    }
    shopList.innerHTML = `<div class="food-shop-loading"><i></i><span>正在按菜名检索 ${esc(currentCity)} 的真实餐饮门店…</span></div>`;
    closeButton?.focus();
    try {
      const response = await fetch(`/api/food-shops?city=${encodeURIComponent(currentCity)}&dish=${encodeURIComponent(food.name)}`);
      const data = await response.json();
      if (token !== modalRequest) return;
      if (!response.ok || data.ok === false) throw new Error(data.error || "门店查询失败");
      if (!data.items?.length) {
        shopList.innerHTML = `<div class="food-shop-empty"><strong>暂时没查到对应门店</strong><p>${esc(data.note || "可以换个菜名，或稍后再试。")}</p></div>`;
        return;
      }
      shopList.innerHTML = `
        <div class="food-shop-meta"><span>${esc(currentCity)} · 共找到 ${data.items.length} 家</span><span>高德地图真实门店</span></div>
        <div class="shop-result-list">
          ${data.items.map((shop, shopIndex) => {
            const facts = [];
            if (Number.isFinite(shop.rating)) facts.push(`评分 ${Number(shop.rating).toFixed(1)}`);
            if (Number.isFinite(shop.cost) && shop.cost > 0) facts.push(`人均约 ¥${Math.round(shop.cost)}`);
            if (shop.tel) facts.push(`电话 ${shop.tel}`);
            return `<article class="food-shop-item">
              <span class="food-shop-no">${String(shopIndex + 1).padStart(2, "0")}</span>
              <div class="food-shop-copy">
                <h3>${esc(shop.name)}</h3>
                <p>${esc(shop.address || `${currentCity} · 高德地图门店`)}</p>
                ${facts.length ? `<div class="food-shop-facts">${facts.map((fact) => `<span>${esc(fact)}</span>`).join("")}</div>` : ""}
              </div>
            </article>`;
          }).join("")}
        </div>
        <p class="food-shop-source">店铺信息来自高德地图，仅在点击菜名后加载，不出现在转盘推荐中。</p>`;
    } catch (error) {
      if (token !== modalRequest) return;
      shopList.innerHTML = `<div class="food-shop-empty"><strong>门店查询失败</strong><p>${esc(error.message || "请稍后再试。")}</p></div>`;
    }
  }

  window.xjSetFoods = (next, meta = {}) => {
    foods.splice(0, foods.length, ...(Array.isArray(next) ? next : []));
    if (meta.city) currentCity = meta.city;
    rotation = 0;
    lastIndex = -1;
    if (wheelDisc) wheelDisc.style.transform = "rotate(0deg)";
    renderWheelLabels();
    updateTiles();
    resultIcon.textContent = "？";
    resultIcon.classList.remove("has-photo");
    resultKicker.textContent = "还没开始选择";
    resultName.textContent = "交给今天的运气";
    resultReason.textContent = `转盘已换成 ${currentCity} 的 12 道美食推荐；也可以直接点右侧任意一道查看店铺。`;
    resultBadge.textContent = "等待转动";
    resultShops.disabled = true;
    resultShops.textContent = "先转或点一道菜";
    resultCard?.classList.remove("has-result");
  };

  foods = readInitialFoods();
  renderWheelLabels();
  updateTiles();

  tiles.forEach((tile, index) => {
    tile.tabIndex = 0;
    tile.setAttribute("role", "button");
    tile.addEventListener("click", () => openFoodShops(index));
    tile.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openFoodShops(index);
      }
    });
  });

  spinButton?.addEventListener("click", () => {
    if (spinning || !foods.length) return;
    spinning = true;
    const index = Math.floor(Math.random() * foods.length);
    const targetCenter = index * 30;
    const current = ((rotation % 360) + 360) % 360;
    const delta = (360 - targetCenter - current + 360) % 360;
    rotation += 360 * 5 + delta;
    wheelDisc.style.transform = `rotate(${rotation}deg)`;
    $$(".wheel-label", wheelLabels).forEach((label) => {
      label.style.transform = `translate(-50%,-50%) rotate(${-(rotation % 360)}deg)`;
    });
    setResult(foods[index], index, true);
    setTimeout(() => { spinning = false; }, 950);
  });

  resultShops?.addEventListener("click", () => {
    if (lastIndex >= 0) openFoodShops(lastIndex);
  });
  resultCard?.addEventListener("click", (event) => {
    if (event.target.closest("#result-shops") || lastIndex < 0) return;
    openFoodShops(lastIndex);
  });
  closeButton?.addEventListener("click", closeFoodShops);
  modal?.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-food-modal]")) closeFoodShops();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal?.classList.contains("is-open")) closeFoodShops();
  });
})();
