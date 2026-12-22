(function () {
  if (window.__XJ_PAGE_MOTION__) return;
  window.__XJ_PAGE_MOTION__ = true;

  const reduceMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const REVEAL_SELECTOR = [
    ".auth-art > *",
    ".auth-form > *",
    "main .copy > *:not(.entries)",
    "main .entries > .entry",
    "main .visual > *",
    ".page-head .page-title > *",
    ".page-head .page-tools > *",
    ".feature-grid > .feature-item",
    ".summary-grid > .summary-item",
    "main .card:not(.feature-card)",
    ".memory-board",
    ".trash-list > .trash-item"
  ].join(",");
  const SKIP_SELECTOR = ".xj-page-transition,.toast,.memory-popover,[hidden],script,style";
  const EASE = "cubic-bezier(.2,.78,.2,1)";
  const seen = new WeakSet();
  let overlay = null;
  let transitioning = false;
  let revealObserver = null;

  function publicUrls() {
    return window.__XJ_PUBLIC__ || {
      home: location.origin,
      short: "http://localhost:3101",
      long: "http://localhost:3102"
    };
  }

  function buildOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.className = "xj-page-transition";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
      <div class="xj-pt-veil"></div>
      <div class="xj-pt-content">
        <span class="xj-pt-badge">行间 · BETWEEN JOURNEYS</span>
        <div class="xj-pt-route">
          <span class="xj-pt-plane">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
              <path d="M3.5 12.2L20.5 4.5L14.4 20L11 14.4L3.5 12.2Z" fill="#ff6c57"/>
              <path d="M11 14.4L20.5 4.5" stroke="#fffdf6" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </span>
          <span>正在出发</span>
        </div>
        <span class="xj-pt-sub">把下一段旅程，慢慢展开</span>
      </div>`;
    document.body.appendChild(overlay);
    return overlay;
  }

  function navigateWithMotion(target) {
    if (!target) return false;
    if (reduceMotion) {
      location.href = target;
      return true;
    }
    if (transitioning) return true;
    transitioning = true;
    const layer = buildOverlay();
    layer.classList.remove("is-active");
    void layer.offsetWidth;
    requestAnimationFrame(() => layer.classList.add("is-active"));
    setTimeout(() => {
      location.href = target;
    }, 540);
    return true;
  }

  window.__xjNavigate = navigateWithMotion;

  function targetOriginAllowed(target) {
    if (target.origin === location.origin) return true;
    return Object.values(publicUrls()).some((value) => {
      try { return new URL(value).origin === target.origin; } catch { return false; }
    });
  }

  function canGoBackInSite() {
    if (!document.referrer) return false;
    try {
      const referrer = new URL(document.referrer);
      if (!targetOriginAllowed(referrer)) return false;
      if (/\/login\.html$/.test(referrer.pathname)) return false;
      return true;
    } catch {
      return false;
    }
  }

  function navigateBack(fallbackTarget) {
    const fallback = fallbackTarget || "/modules.html";
    if (reduceMotion) {
      if (canGoBackInSite()) history.back();
      else location.href = fallback;
      return true;
    }
    if (transitioning) return true;
    transitioning = true;
    const layer = buildOverlay();
    layer.classList.remove("is-active");
    void layer.offsetWidth;
    requestAnimationFrame(() => layer.classList.add("is-active"));
    setTimeout(() => {
      if (canGoBackInSite()) history.back();
      else location.href = fallback;
    }, 460);
    return true;
  }

  window.__xjBack = navigateBack;

  function entryTarget(value) {
    const urls = publicUrls();
    if (value === "start") return `${urls.short}/?new=1`;
    if (value === "plan") return `${urls.home}/plans.html`;
    if (value === "record") return `${urls.home}/records.html`;
    if (value === "memory") return `${urls.home}/memories.html`;
    return "";
  }

  function motionTargetForEvent(event) {
    const action = event.target.closest("button[data-entry],[data-motion-link]");
    if (action) {
      if (action.matches("button[data-entry]")) return entryTarget(action.dataset.entry);
      return action.dataset.motionLink || "";
    }

    const link = event.target.closest("a[href]");
    if (link) {
      if (link.target === "_blank" || link.hasAttribute("download") || link.dataset.noMotion === "true") return "";
      const href = link.getAttribute("href") || "";
      if (!href || href === "#" || /^(javascript:|mailto:|tel:)/i.test(href)) return "";
      let url;
      try { url = new URL(link.href, location.href); } catch { return ""; }
      if (!targetOriginAllowed(url)) return "";
      if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search) {
        return "";
      }
      return url.href;
    }

    if (event.target.closest("button,a,input,select,textarea,label,summary")) return "";
    const card = event.target.closest("[data-url]");
    if (card) {
      const target = card.dataset.url || "";
      try {
        const url = new URL(target, location.href);
        return targetOriginAllowed(url) ? url.href : "";
      } catch {
        return "";
      }
    }
    return "";
  }

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const backButton = event.target.closest(".module-back-button");
    if (backButton) {
      event.preventDefault();
      event.stopPropagation();
      navigateBack(backButton.getAttribute("href") || "/modules.html");
      return;
    }
    const target = motionTargetForEvent(event);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    navigateWithMotion(target);
  }, true);

  function eligible(element) {
    if (!(element instanceof HTMLElement)) return false;
    if (seen.has(element)) return false;
    if (element.closest(SKIP_SELECTOR)) return false;
    if (element.offsetParent === null && getComputedStyle(element).position !== "fixed") return false;
    return true;
  }

  function topLevelCandidates(root = document) {
    const list = Array.from(root.querySelectorAll(REVEAL_SELECTOR)).filter(eligible);
    return list.filter((element) => {
      const parentCandidate = element.parentElement?.closest(REVEAL_SELECTOR);
      return !parentCandidate || !list.includes(parentCandidate);
    });
  }

  function revealNow(element, delay = 0) {
    element.style.opacity = "";
    element.style.translate = "";
    element.style.willChange = "";
    if (reduceMotion || typeof element.animate !== "function") return;
    try {
      const animation = element.animate(
        [
          { opacity: 0, translate: "0 24px" },
          { opacity: 1, translate: "0 0" }
        ],
        { duration: 620, delay, easing: EASE, fill: "both" }
      );
      const finish = () => {
        try { animation.cancel(); } catch {}
        element.style.opacity = "";
        element.style.translate = "";
        element.style.willChange = "";
      };
      animation.onfinish = finish;
      animation.oncancel = finish;
      setTimeout(finish, delay + 900);
    } catch {
      element.style.opacity = "";
      element.style.translate = "";
      element.style.willChange = "";
    }
  }

  function compareDom(a, b) {
    if (a === b) return 0;
    const position = a.compareDocumentPosition(b);
    return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  }

  function queueReveal(elements) {
    if (!elements.length) return;
    if (reduceMotion || !("IntersectionObserver" in window)) {
      elements.forEach((element) => revealNow(element, 0));
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => entry.target)
          .filter((element) => element.isConnected && element.style.opacity === "0")
          .sort(compareDom);
        visible.forEach((element, index) => {
          revealObserver.unobserve(element);
          revealNow(element, Math.min(index, 9) * 68);
        });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    }
    elements.forEach((element) => {
      seen.add(element);
      element.style.opacity = "0";
      element.style.translate = "0 24px";
      element.style.willChange = "opacity, translate";
      revealObserver.observe(element);
    });
    requestAnimationFrame(() => {
      elements.forEach((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.top < innerHeight * 0.96 && rect.bottom > 0 && element.style.opacity === "0") {
          revealObserver.unobserve(element);
          revealNow(element, Math.min(elements.indexOf(element), 9) * 68);
        }
      });
    });
  }

  function scan(root = document) {
    if (reduceMotion) return;
    try {
      queueReveal(topLevelCandidates(root));
    } catch {
      document.querySelectorAll(REVEAL_SELECTOR).forEach((element) => revealNow(element, 0));
    }
  }

  function observeDynamicContent() {
    if (reduceMotion || !("MutationObserver" in window)) return;
    const root = document.querySelector("main") || document.body;
    if (!root) return;
    const observer = new MutationObserver((mutations) => {
      const added = [];
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (node.matches(REVEAL_SELECTOR)) added.push(...topLevelCandidates(node.parentElement || document));
          else if (node.querySelector(REVEAL_SELECTOR)) added.push(...topLevelCandidates(node));
        });
      });
      if (added.length) queueReveal([...new Set(added)]);
    });
    observer.observe(root, { childList: true, subtree: true });
  }

  function init() {
    if (!reduceMotion) {
      const layer = buildOverlay();
      layer.classList.remove("is-active");
    }
    scan(document);
    observeDynamicContent();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  window.addEventListener("pageshow", () => {
    transitioning = false;
    if (overlay) overlay.classList.remove("is-active");
  });
})();
