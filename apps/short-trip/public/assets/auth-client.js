(function () {
  if (window.__XJ_AUTH_CLIENT__) return;
  window.__XJ_AUTH_CLIENT__ = true;
  const home = window.__XJ_PUBLIC__?.home || location.origin;
  const roleName = { super_admin: "超级管理员", editor: "内容编辑", user: "旅行用户" };
  async function boot() {
    let data;
    try { data = await (await fetch("/api/auth/me", { credentials: "include" })).json(); }
    catch { return; }
    if (!data?.ok) return;
    if (data.authRequired && !data.user && !/\/login\.html$/.test(location.pathname)) {
      location.replace(`${home}/login.html?next=${encodeURIComponent(location.href)}`);
      return;
    }
    const topbar = document.querySelector(".topbar-inner,.site-header");
    if (!topbar || document.querySelector(".xj-auth-chip")) return;
    const style = document.createElement("style");
    style.textContent = `
      .xj-auth-chip{display:flex;align-items:center;gap:7px;padding:6px 8px 6px 10px;border:1px solid rgba(23,61,57,.10);border-radius:999px;background:rgba(255,255,255,.82);font-size:9px;color:#173d39;box-shadow:0 7px 16px rgba(48,78,68,.08);white-space:nowrap}
      .xj-auth-chip b{font-size:9px}.xj-auth-chip small{color:rgba(23,61,57,.5)}
      .xj-auth-chip button{border:0;border-radius:999px;padding:5px 8px;background:rgba(255,105,87,.12);color:#b5412d;font-size:8px;font-weight:800;cursor:pointer}
      .xj-auth-chip button:hover{background:#ff6957;color:#fff}
      @media(max-width:1100px){.xj-auth-chip{display:none}}
    `;
    document.head.appendChild(style);
    const chip = document.createElement("div");
    chip.className = "xj-auth-chip";
    if (data.user) {
      chip.innerHTML = `<span>👤</span><span><b>${String(data.user.displayName || data.user.email).replace(/[<>&"]/g, "")}</b><small> · ${roleName[data.user.role] || "旅行用户"}</small></span><button type="button">退出</button>`;
      chip.querySelector("button")?.addEventListener("click", async () => {
        await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
        const target = `${home}/login.html`;
        if (window.__xjNavigate) window.__xjNavigate(target);
        else location.href = target;
      });
    } else {
      chip.innerHTML = data.authRequired
        ? `<span>未登录</span><a href="${home}/login.html" style="color:#08745f;font-weight:800">登录</a>`
        : `<span>演示模式</span><a href="${home}/login.html" style="color:#08745f;font-weight:800">登录</a>`;
    }
    topbar.appendChild(chip);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
