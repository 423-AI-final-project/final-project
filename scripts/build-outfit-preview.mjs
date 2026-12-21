import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestSource = await readFile(join(root, "apps/short-trip/public/assets/outfit-looks.js"), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(manifestSource, sandbox);
const tiers = sandbox.window.XJ_OUTFIT_LOOKS;
const outDir = join(root, "preview/outfit-confirmation");
await mkdir(outDir, { recursive: true });

const styles = `
  *{box-sizing:border-box}
  html,body{margin:0;min-width:1540px;background:#fff9eb;color:#173d39;font-family:"PingFang SC","Microsoft YaHei",sans-serif}
  body{padding:26px 32px 42px;background:
    radial-gradient(circle at 4% 5%,rgba(255,211,80,.24),transparent 18%),
    radial-gradient(circle at 96% 15%,rgba(114,214,208,.22),transparent 18%),
    #fff9eb}
  .top{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:18px}
  h1{font-family:"Songti SC","STSong",serif;font-size:34px;margin:0 0 5px}
  .sub{font-size:13px;color:rgba(23,61,57,.58);line-height:1.5}
  .tabs{display:flex;gap:8px}
  .tabs a{text-decoration:none;color:#173d39;background:#fff;border:1px solid rgba(23,61,57,.12);padding:10px 18px;border-radius:99px;font-weight:700;font-size:13px;box-shadow:0 6px 14px rgba(35,78,68,.07)}
  .tabs a.active{background:#ff7e54;color:#fff;border-color:transparent}
  .legend{display:flex;gap:16px;margin:10px 0 18px;padding:10px 14px;border-radius:14px;background:rgba(255,255,255,.72);font-size:11px;color:rgba(23,61,57,.66)}
  .row{display:grid;grid-template-columns:170px 1fr;gap:18px;padding:16px;margin-bottom:14px;border:1px solid rgba(23,61,57,.1);border-radius:24px;background:rgba(255,253,247,.88);box-shadow:0 12px 28px rgba(46,78,68,.08)}
  .range{font-family:"Songti SC","STSong",serif;font-size:25px;font-weight:800;line-height:1.1}
  .range b{display:inline-block;margin-top:9px;padding:5px 9px;border-radius:99px;background:#ffb21e;font:800 11px "PingFang SC",sans-serif}
  .note{margin-top:12px;font-size:11px;line-height:1.6;color:rgba(23,61,57,.64)}
  .looks{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:11px}
  .look{margin:0;border-radius:16px;overflow:hidden;background:#fff;border:1px solid rgba(23,61,57,.08);display:flex;flex-direction:column}
  .photo{height:318px;background:#eef6f1;display:flex;align-items:center;justify-content:center;position:relative}
  .photo img{width:100%;height:100%;object-fit:contain;display:block}
  .lookno{position:absolute;left:10px;top:10px;padding:5px 8px;border-radius:99px;background:rgba(23,61,57,.78);color:#fff;font-size:9px;font-weight:800;letter-spacing:.08em}
  .copy{padding:10px 11px 12px;flex:1}
  .copy h3{margin:0 0 8px;font:700 17px "Songti SC","STSong",serif}
  .copy ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
  .copy li{font-size:10px;line-height:1.35;color:rgba(23,61,57,.72)}
  .source{margin-top:16px;font-size:10px;color:rgba(23,61,57,.46);text-align:right}
`;

function htmlFor(gender) {
  const genderLabel = gender === "women" ? "女士" : "男士";
  const rows = tiers.map((tier, index) => `
    <section class="row">
      <div>
        <div class="range">${tier.label}<br><b>${index + 1} / ${tiers.length}</b></div>
        <div class="note">${tier.note}</div>
      </div>
      <div class="looks">
        ${tier[gender].map((look, lookIndex) => `
          <figure class="look">
            <div class="photo">
              <img src="../../apps/short-trip/public/${look.image}" alt="${genderLabel}${tier.label}穿搭：${look.name}">
              <span class="lookno">LOOK 0${lookIndex + 1}</span>
            </div>
            <figcaption class="copy">
              <h3>${look.name}</h3>
              <ul>${look.pieces.map((piece) => `<li>${piece}</li>`).join("")}</ul>
            </figcaption>
          </figure>`).join("")}
      </div>
    </section>`).join("");

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${genderLabel} · 10 个温度档穿搭确认</title>
  <style>${styles}</style>
</head>
<body>
  <header class="top">
    <div>
      <h1>${genderLabel} · 10 个温度档穿搭确认</h1>
      <div class="sub">按实际平均温度命中对应区间；同档共用穿搭标准，每一张都是独立照片，具体单品逐张对应。</div>
    </div>
    <nav class="tabs">
      <a class="${gender === "women" ? "active" : ""}" href="women.html">女士 · 50 张</a>
      <a class="${gender === "men" ? "active" : ""}" href="men.html">男士 · 50 张</a>
    </nav>
  </header>
  <div class="legend"><span>全身实拍</span><span>100 张不重复</span><span>图片与具体穿搭逐张核对</span><span>图源：Pexels</span></div>
  ${rows}
  <div class="source">行间 · 穿搭图片确认页 · 所有照片来自 Pexels，页面内已保存本地素材</div>
</body>
</html>`;
}

await writeFile(join(outDir, "women.html"), htmlFor("women"));
await writeFile(join(outDir, "men.html"), htmlFor("men"));
console.log("Generated women.html and men.html");
