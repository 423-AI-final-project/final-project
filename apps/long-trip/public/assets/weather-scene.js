(function () {
  if (window.__XJ_WEATHER_SCENE__) return;
  window.__XJ_WEATHER_SCENE__ = true;

  const overlay = document.createElement("div");
  overlay.className = "xj-weather-overlay";
  overlay.dataset.weather = "sunny";
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML = `
    <div class="xj-w-sky-tint"></div>
    <div class="xj-w-sun-rays"></div>
    <div class="xj-w-sun-glow"></div>
    <div class="xj-w-sun-disc"></div>
    <div class="xj-cloud-veil xj-veil-a"></div>
    <div class="xj-cloud-veil xj-veil-b"></div>
    <div class="xj-fog-layer"><i class="xj-fog-band"></i><i class="xj-fog-band"></i><i class="xj-fog-band"></i></div>
    <div class="xj-wind-layer"><i class="xj-wind-streak"></i><i class="xj-wind-streak"></i><i class="xj-wind-streak"></i><i class="xj-wind-streak"></i></div>
    <div class="xj-cloud xj-cloud-a"></div>
    <div class="xj-cloud xj-cloud-b"></div>
    <div class="xj-cloud xj-cloud-c"></div>
    <div class="xj-cloud xj-cloud-d"></div>
    <div class="xj-cloud xj-cloud-e"></div>
    <div class="xj-cloud xj-cloud-f"></div>
    <div class="xj-cloud xj-cloud-g"></div>
    <div class="xj-cloud xj-cloud-h"></div>
    <div class="xj-cloud xj-cloud-i"></div>
    <div class="xj-sunny-motes"><i></i><i></i><i></i><i></i><i></i></div>
    <div class="xj-rain-layer"></div>
    <div class="xj-snow-layer"></div>
    <div class="xj-puddle-sheen">
      <span class="xj-ripple" style="--x:10%;--bottom:18px;--size:36px;--delay:.1s;"></span>
      <span class="xj-ripple" style="--x:27%;--bottom:38px;--size:28px;--delay:.8s;"></span>
      <span class="xj-ripple" style="--x:43%;--bottom:14px;--size:44px;--delay:1.4s;"></span>
      <span class="xj-ripple" style="--x:58%;--bottom:32px;--size:30px;--delay:.4s;"></span>
      <span class="xj-ripple" style="--x:73%;--bottom:20px;--size:40px;--delay:1.8s;"></span>
      <span class="xj-ripple" style="--x:88%;--bottom:42px;--size:27px;--delay:2.2s;"></span>
    </div>
    <svg class="xj-lightning" viewBox="0 0 96 172" fill="none">
      <path d="M58 2L20 86H49L37 170L82 66H53L58 2Z" fill="#fff8b8" stroke="#ffe06a" stroke-width="2" stroke-linejoin="round"/>
    </svg>`;
  document.body.appendChild(overlay);

  const rainLayer = overlay.querySelector(".xj-rain-layer");
  const snowLayer = overlay.querySelector(".xj-snow-layer");
  const ripples = [...overlay.querySelectorAll(".xj-ripple")];

  function weatherState(codeValue, rainValue, windValue) {
    const code = Number(codeValue);
    const rain = Number(rainValue) || 0;
    const wind = Number(windValue) || 0;
    if (!Number.isFinite(code)) return "sunny";
    if ([95, 96, 99].includes(code)) return "storm";
    if ([56, 57, 66, 67].includes(code)) return "sleet";
    if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
    if ([65, 82].includes(code)) return "storm";
    if ([53, 55, 63, 81].includes(code)) return "mid";
    if ([51, 61, 80].includes(code)) return rain >= 72 ? "mid" : "light";
    if ([45, 48].includes(code)) return "fog";
    if (code === 3) return wind >= 24 ? "windy" : "overcast";
    if ([1, 2].includes(code)) return wind >= 24 ? "windy" : "partly";
    if (code === 0) return wind >= 24 ? "windy" : "sunny";
    return rain >= 72 ? "mid" : rain > 0 ? "light" : wind >= 24 ? "windy" : "sunny";
  }

  const config = {
    sunny: { drops: 0, flakes: 0, splash: 0 },
    partly: { drops: 0, flakes: 0, splash: 0 },
    overcast: { drops: 0, flakes: 0, splash: 0 },
    fog: { drops: 0, flakes: 0, splash: 0 },
    light: { drops: 28, flakes: 0, splash: 2 },
    mid: { drops: 66, flakes: 0, splash: 4 },
    storm: { drops: 122, flakes: 0, splash: 6 },
    snow: { drops: 0, flakes: 68, splash: 0 },
    sleet: { drops: 26, flakes: 38, splash: 2 },
    windy: { drops: 0, flakes: 0, splash: 0 }
  };

  function buildRain(count, state) {
    rainLayer.innerHTML = "";
    const storm = state === "storm";
    const light = state === "light";
    for (let i = 0; i < count; i++) {
      const drop = document.createElement("span");
      drop.className = "xj-drop";
      const len = (storm ? 40 : light ? 16 : 26) + Math.random() * (storm ? 42 : light ? 12 : 22);
      const dur = (storm ? .48 : light ? 1.25 : .88) + Math.random() * (storm ? .26 : light ? .42 : .34);
      drop.style.setProperty("--x", `${-4 + Math.random() * 108}%`);
      drop.style.setProperty("--len", `${len}px`);
      drop.style.setProperty("--w", `${storm ? 2.1 + Math.random() * .4 : light ? 1.15 : 1.55}px`);
      drop.style.setProperty("--dur", `${dur}s`);
      drop.style.setProperty("--delay", `${-Math.random() * 2.2}s`);
      drop.style.setProperty("--op", `${(storm ? .70 : light ? .44 : .58) + Math.random() * .26}`);
      rainLayer.appendChild(drop);
    }
  }

  const SNOWFLAKE_SVG = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2.2v19.6M4.4 6.6l15.2 10.8M19.6 6.6 4.4 17.4"/>
        <path d="M9.3 4.5 12 6.6l2.7-2.1M9.3 19.5 12 17.4l2.7 2.1"/>
        <path d="m5.4 10.4.4-3.2 3 .9M18.6 13.6l-.4 3.2-3-.9M5.4 13.6l.4 3.2 3-.9M18.6 10.4l-.4-3.2-3 .9"/>
      </g>
    </svg>`;

  function buildSnow(count) {
    snowLayer.innerHTML = "";
    for (let i = 0; i < count; i++) {
      const flake = document.createElement("span");
      flake.className = "xj-flake";
      flake.innerHTML = SNOWFLAKE_SVG;
      flake.style.setProperty("--x", `${Math.random() * 102}%`);
      flake.style.setProperty("--size", `${12 + Math.random() * 9}px`);
      flake.style.setProperty("--dur", `${5.5 + Math.random() * 5}s`);
      flake.style.setProperty("--delay", `${-Math.random() * 8}s`);
      flake.style.setProperty("--op", `${.72 + Math.random() * .26}`);
      flake.style.setProperty("--drift", `${-90 + Math.random() * 180}px`);
      flake.style.setProperty("--spin", `${6 + Math.random() * 6}s`);
      snowLayer.appendChild(flake);
    }
  }

  function applyWeather(data) {
    const active = data.activeDay || data.daily?.[0] || {};
    const currentTime = String(data.current?.time || "").slice(0, 10);
    const activeDate = String(active.date || "").slice(0, 10);
    const isCurrentDay = Boolean(currentTime && (!activeDate || currentTime === activeDate));
    const realtimeCode = data.current?.weather_code ?? data.current?.weatherCode;
    const code = isCurrentDay && Number.isFinite(Number(realtimeCode))
      ? realtimeCode
      : (active.weatherCode ?? realtimeCode);
    const rain = active.rain ?? data.daily?.[0]?.rain ?? data.current?.precipitation_probability ?? 0;
    const wind = isCurrentDay
      ? (data.current?.wind_speed_10m ?? data.current?.windSpeed ?? active.windSpeed ?? active.wind_speed_10m ?? 0)
      : (active.windSpeed ?? active.wind_speed_10m ?? data.current?.wind_speed_10m ?? data.current?.windSpeed ?? 0);
    const state = weatherState(code, rain, wind);
    overlay.dataset.weather = state;
    overlay.dataset.weatherCode = Number.isFinite(Number(code)) ? String(Number(code)) : "";
    overlay.dataset.weatherDate = activeDate || currentTime;
    overlay.dataset.weatherSource = isCurrentDay ? "realtime" : "forecast";
    const item = config[state] || config.sunny;
    buildRain(item.drops, state);
    buildSnow(item.flakes);
    ripples.forEach((ripple, index) => {
      ripple.style.display = index < item.splash ? "block" : "none";
    });
    overlay.dataset.stateLabel = state;
  }

  let receivedWeather = false;
  window.addEventListener("xj-weather-updated", (event) => {
    if (!event.detail) return;
    receivedWeather = true;
    applyWeather(event.detail);
  });

  window.__xjWeatherSceneUpdate = applyWeather;
  window.__xjWeatherSceneState = weatherState;

  setTimeout(async () => {
    if (receivedWeather) return;
    try {
      const moduleKey = location.port === "3102" ? "long-trip" : "short-trip";
      const response = await fetch(`/api/state/${encodeURIComponent(`${moduleKey}:weather`)}`, { credentials: "include" });
      if (!response.ok) return;
      const data = await response.json();
      const snapshot = data.value?.snapshot || data.value;
      if (snapshot) applyWeather(snapshot);
    } catch {}
  }, 1100);
})();
