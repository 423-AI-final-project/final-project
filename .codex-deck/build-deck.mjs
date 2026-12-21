import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Presentation, PresentationFile } from "@oai/artifact-tool";
import {
  makeNativeBulletParagraphs,
  makeSpeakerNotesParagraphs,
  resolvePresentationFont,
} from "/Users/ningshan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1218.11356/skills/presentations/container_tools/artifact_tool_utils.mjs";
import {
  addSlideNumber,
  defineLayoutSlot,
  fillLayoutSlot,
} from "/Users/ningshan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1218.11356/skills/presentations/container_tools/native_layout_slots.mjs";

const WORKSPACE = "/Users/ningshan/Documents/ChatGPT/张慧期末作业";
const BUILD_DIR = path.join(WORKSPACE, ".codex-deck");
const RENDER_DIR = path.join(BUILD_DIR, "renders");
const FONT = resolvePresentationFont();
const W = 1280;
const H = 720;
const C = {
  cream: "#FFF8E9",
  paper: "#FFFEF9",
  ink: "#173D39",
  muted: "#5B716D",
  faint: "#81918D",
  coral: "#FF6957",
  orange: "#FF9F1C",
  yellow: "#FFD447",
  mint: "#36C4A2",
  blue: "#36A9DF",
  rose: "#EF79A5",
  paleCoral: "#FFE3DA",
  paleOrange: "#FFEDCF",
  paleYellow: "#FFF2C8",
  paleMint: "#DDF5EA",
  paleBlue: "#E2F2FA",
  paleRose: "#FBE5ED",
  line: "#E8DEC9",
  white: "#FFFFFF",
};
const NO_LINE = { style: "solid", fill: "none", width: 0 };

const IMAGE_SOURCES = [
  "site/assets/desk-scene-transparent.png",
  "preview/3d-redesign/screenshots/flow-01-login.png",
  "preview/3d-redesign/screenshots/flow-02-reveal.png",
  "preview/3d-redesign/screenshots/flow-03-modules.png",
  "preview/3d-redesign/screenshots/05-weather-overcast.png",
  "preview/outfit-confirmation/live-short-outfits.png",
  ".codex-deck/assets/itinerary-board.png",
  ".codex-deck/assets/conflict-ok.png",
  ".codex-deck/assets/conflict-overdue.png",
  ".codex-deck/assets/map-board-flat.png",
  ".codex-deck/assets/map-board-lifted.png",
  "preview/outfit-confirmation/live-short-transport.png",
  "preview/outfit-confirmation/live-food-cixi-local.png",
  "preview/outfit-confirmation/checklist-local-season.png",
  "preview/outfit-confirmation/budget-long-fixed.png",
  "preview/v5/screenshots/03-long-record-editor.png",
  "preview/3d-redesign/screenshots/02-plans.png",
  "preview/integration-check/map-labels-initial.png",
  "preview/integration-check/map-labels-qinghai-lifted.png",
  "preview/integration-check/05-memory-popup.png",
];
const IMAGE_BLOBS = new Map();
for (const source of IMAGE_SOURCES) {
  const bytes = await fs.readFile(path.join(WORKSPACE, source));
  const contentType = path.extname(source).toLowerCase() === ".png" ? "image/png" : "image/jpeg";
  IMAGE_BLOBS.set(source, {
    blob: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    contentType,
  });
}

async function writeBlob(target, blob) {
  await fs.writeFile(target, new Uint8Array(await blob.arrayBuffer()));
}

function addText(slide, value, {
  x, y, w, h, name,
  size = 16, color = C.ink, bold = false, italic = false,
  align = "left", valign = "top",
}) {
  const shape = slide.shapes.add({
    geometry: "textbox",
    name,
    position: { left: x, top: y, width: w, height: h },
    fill: "none",
    line: NO_LINE,
  });
  shape.text = value;
  shape.text.style = {
    typeface: FONT,
    fontSize: `${size}pt`,
    bold,
    italic,
    color,
    alignment: align,
    verticalAlignment: valign,
    wrap: "square",
    autoFit: "none",
    insets: 0,
  };
  return shape;
}

function addBullets(slide, items, {
  x, y, w, h, name,
  size = 16, color = C.ink, bold = false,
  margin = 13, hanging = 6, gap = 6,
}) {
  const shape = slide.shapes.add({
    geometry: "textbox",
    name,
    position: { left: x, top: y, width: w, height: h },
    fill: "none",
    line: NO_LINE,
  });
  shape.text = makeNativeBulletParagraphs(items, {
    marginLeftPoints: margin,
    hangingPoints: hanging,
    spaceAfterPoints: gap,
    bulletCharacter: "•",
  });
  shape.text.style = {
    typeface: FONT,
    fontSize: `${size}pt`,
    bold,
    color,
    alignment: "left",
    verticalAlignment: "top",
    wrap: "square",
    autoFit: "none",
    insets: 0,
  };
  return shape;
}

function addCard(slide, {
  x, y, w, h, fill, name, radius = 24, lineColor = null,
}) {
  return slide.shapes.add({
    geometry: "rect",
    name,
    position: { left: x, top: y, width: w, height: h },
    fill,
    borderRadius: radius,
    line: lineColor
      ? { style: "solid", fill: lineColor, width: 1 }
      : NO_LINE,
  });
}

function addCircle(slide, { x, y, d, fill, name }) {
  return slide.shapes.add({
    geometry: "ellipse",
    name,
    position: { left: x, top: y, width: d, height: d },
    fill,
    line: NO_LINE,
  });
}

function addImage(slide, source, {
  x, y, w, h, alt, fit = "cover", crop, radius = 20,
}) {
  const asset = IMAGE_BLOBS.get(source);
  if (!asset) throw new Error(`Missing prepared image: ${source}`);
  return slide.images.add({
    ...asset,
    alt,
    fit,
    crop,
    geometry: "roundRect",
    borderRadius: radius,
    position: { left: x, top: y, width: w, height: h },
  });
}

function addPanelHeading(slide, value, x, y, w, {
  size = 17, color = C.ink, h = 30,
} = {}) {
  return addText(slide, value, {
    x, y, w, h,
    name: "Panel heading",
    size,
    color,
    bold: true,
  });
}

function addPill(slide, label, x, y, w, fill, textColor = C.ink, size = 11.5) {
  addCard(slide, { x, y, w, h: 34, fill, name: `Pill ${label}`, radius: 17 });
  addText(slide, label, {
    x: x + 8, y: y + 5, w: w - 16, h: 22,
    name: `Pill label ${label}`,
    size,
    color: textColor,
    bold: true,
    align: "center",
    valign: "middle",
  });
}

function addDecor(slide, option = 0) {
  slide.background.fill = C.cream;
  addCircle(slide, {
    x: 1128, y: -150, d: 330,
    fill: option % 2 === 0 ? "#FFE4B8" : "#FFE1D8",
    name: "Decorative circle top right",
  });
  addCircle(slide, {
    x: -145, y: 570, d: 300,
    fill: option % 2 === 0 ? "#DDF4E8" : "#DDEFF9",
    name: "Decorative circle bottom left",
  });
}

function addBodyChrome(slide, index, accent = C.coral) {
  addCard(slide, {
    x: 64, y: 681, w: 1152, h: 1, fill: C.line, name: "Footer rule", radius: 0,
  });
  addCircle(slide, { x: 64, y: 690, d: 10, fill: accent, name: "Footer dot" });
  addText(slide, "行间  XINGJIAN TRAVEL", {
    x: 82, y: 686, w: 300, h: 18, name: "Brand footer",
    size: 8.5, color: C.faint, bold: true, valign: "middle",
  });
}

function setNotes(slide, cues, sources = []) {
  slide.speakerNotes.text = makeSpeakerNotesParagraphs({ cues, sources });
  slide.speakerNotes.setVisible(false);
}

const presentation = Presentation.create({ slideSize: { width: W, height: H } });

const coverMaster = presentation.masters.add("封面母版");
const coverLayout = presentation.layouts.add("封面");
coverLayout.setParentLayoutId(coverMaster.id);

const bodyMaster = presentation.masters.add("正文母版");
const bodyLayout = presentation.layouts.add("正文页");
bodyLayout.setParentLayoutId(bodyMaster.id);

const kickerSlot = defineLayoutSlot(bodyLayout, {
  name: "Kicker",
  type: "body",
  index: 0,
  position: { left: 64, top: 22, width: 720, height: 22 },
  style: {
    typeface: FONT,
    fontSize: "9pt",
    bold: true,
    color: C.coral,
    alignment: "left",
    verticalAlignment: "middle",
    insets: 0,
  },
});
const titleSlot = defineLayoutSlot(bodyLayout, {
  name: "Title",
  type: "title",
  index: 1,
  position: { left: 64, top: 43, width: 1152, height: 54 },
  style: {
    typeface: FONT,
    fontSize: "29.5pt",
    bold: true,
    color: C.ink,
    alignment: "left",
    verticalAlignment: "middle",
    insets: 0,
  },
});
const subtitleSlot = defineLayoutSlot(bodyLayout, {
  name: "Subtitle",
  type: "subtitle",
  index: 2,
  position: { left: 64, top: 98, width: 1152, height: 38 },
  style: {
    typeface: FONT,
    fontSize: "13pt",
    bold: false,
    color: C.muted,
    alignment: "left",
    verticalAlignment: "top",
    insets: 0,
  },
});
addSlideNumber(bodyMaster, {
  position: { left: 1176, top: 686, width: 40, height: 18 },
  style: {
    typeface: FONT,
    fontSize: "9pt",
    bold: false,
    color: C.faint,
    alignment: "right",
    verticalAlignment: "middle",
    insets: 0,
  },
});
function addBodySlide(kicker, title, subtitle, accent = C.coral) {
  const slide = presentation.slides.add({ layoutId: bodyLayout.id });
  addDecor(slide, presentation.slides.items.length);
  addBodyChrome(slide, presentation.slides.items.length, accent);
  fillLayoutSlot(slide, kickerSlot, kicker);
  fillLayoutSlot(slide, titleSlot, title);
  fillLayoutSlot(slide, subtitleSlot, subtitle);
  return slide;
}

// 01 Cover
{
  const slide = presentation.slides.add({ layoutId: coverLayout.id });
  slide.background.fill = C.cream;
  addCircle(slide, { x: 864, y: -170, d: 520, fill: "#FFE2B9", name: "Cover circle top right" });
  addCircle(slide, { x: -170, y: 500, d: 460, fill: "#DDF4E8", name: "Cover circle bottom left" });
  addCircle(slide, { x: 616, y: 612, d: 46, fill: C.yellow, name: "Cover yellow dot" });
  addImage(slide, "site/assets/desk-scene-transparent.png", {
    x: 650, y: 0, w: 610, h: 720, fit: "contain",
    alt: "行间旅行桌面：地图、车票、相机与护照",
    radius: 0,
  });
  addCircle(slide, { x: 64, y: 45, d: 44, fill: C.coral, name: "Brand mark" });
  addText(slide, "行", {
    x: 64, y: 53, w: 44, h: 28, name: "Brand glyph",
    size: 18, color: C.white, bold: true, align: "center",
  });
  addText(slide, "行间", {
    x: 122, y: 42, w: 160, h: 38, name: "Brand name",
    size: 25, color: C.ink, bold: true,
  });
  addText(slide, "XINGJIAN TRAVEL", {
    x: 123, y: 81, w: 180, h: 18, name: "Brand English",
    size: 8, color: C.faint, bold: true,
  });
  addPill(slide, "AI 辅助期末作业 比赛讲解", 410, 45, 250, C.paper, C.coral, 10);
  addText(slide, "行间", {
    x: 64, y: 166, w: 520, h: 102, name: "Title",
    size: 58, color: C.ink, bold: true,
  });
  addText(slide, "把旅行装进网页，让每次出发都有回应", {
    x: 68, y: 270, w: 560, h: 52, name: "Subtitle",
    size: 23, color: C.coral, bold: true,
  });
  addText(slide, "从天气、穿搭和行程，到记录、地图与回忆，一个账号完成旅行全流程。", {
    x: 68, y: 334, w: 520, h: 58, name: "Cover description",
    size: 16, color: C.muted,
  });
  addPill(slide, "实时天气", 68, 427, 130, C.paleYellow, C.ink, 12);
  addPill(slide, "真实景点与美食", 210, 427, 164, C.paleMint, C.ink, 12);
  addPill(slide, "多用户空间", 386, 427, 132, C.paleBlue, C.ink, 12);
  addPill(slide, "完整数据闭环", 530, 427, 144, C.paleRose, C.ink, 12);
  addText(slide, "2026 年 12 月", {
    x: 68, y: 646, w: 220, h: 24, name: "Cover date",
    size: 10.5, color: C.faint, italic: true,
  });
  setNotes(slide, [
    "开场先介绍产品名称与核心价值：行间把出发前的决策、旅途中的记录和旅行结束后的回忆放进同一个旅行空间。",
    "提醒评委，接下来会按四个模块、两种旅行模式和多种状态逐一展示。",
  ], [
    "Source: site/index.html; site/login.html; site/memories.html",
  ]);
}

// 02 Product loop
{
  const slide = addBodySlide(
    "OVERVIEW 旅程闭环",
    "一条从想去到走过的完整旅程",
    "四个模块衔接出发前、旅途中和旅行结束后，数据只在当前用户空间内流动",
    C.coral,
  );
  const cards = [
    {
      no: "01", glyph: "启", title: "开启新旅程", fill: C.paleCoral, accent: C.coral,
      text: "选择短途或长途，连续完成天气、穿搭、行程、交通、美食、清单和预算。",
    },
    {
      no: "02", glyph: "规", title: "旅程规划", fill: C.paleMint, accent: C.mint,
      text: "把完成或中断的规划保存成票券，回到列表后继续修改，每 5 秒自动保存。",
    },
    {
      no: "03", glyph: "记", title: "旅行记录", fill: C.paleBlue, accent: C.blue,
      text: "按天记下地点、活动、消费、心情、感受和照片。短途一天，长途多天。",
    },
    {
      no: "04", glyph: "忆", title: "旅行回忆", fill: C.paleRose, accent: C.rose,
      text: "记录自动点亮中国地图，点击省份浮起，点击图钉回放当时的文字和照片。",
    },
  ];
  cards.forEach((card, index) => {
    const x = 64 + index * 292;
    addCard(slide, { x, y: 168, w: 276, h: 438, fill: card.fill, name: `${card.no} card`, radius: 28 });
    addText(slide, card.no, {
      x: x + 22, y: 190, w: 70, h: 24, name: `${card.no} number`,
      size: 10, color: card.accent, bold: true,
    });
    addText(slide, card.glyph, {
      x: x + 165, y: 176, w: 92, h: 96, name: `${card.no} glyph`,
      size: 51, color: C.white, bold: true, align: "right",
    });
    addText(slide, card.title, {
      x: x + 22, y: 238, w: 232, h: 42, name: "Panel heading",
      size: 22, color: C.ink, bold: true,
    });
    addText(slide, card.text, {
      x: x + 22, y: 302, w: 230, h: 166, name: `${card.no} copy`,
      size: 15, color: C.ink,
    });
    addCard(slide, { x: x + 22, y: 520, w: 232, h: 54, fill: C.paper, name: `${card.no} action`, radius: 18 });
    const action = ["开始规划", "继续编辑", "写旅行记录", "打开回忆地图"][index];
    addText(slide, action, {
      x: x + 38, y: 536, w: 200, h: 24, name: `${card.no} action label`,
      size: 13.5, color: C.ink, bold: true,
    });
  });
  addText(slide, "从输入目的地，到回看记忆，旅行数据始终连续。", {
    x: 64, y: 625, w: 1152, h: 34, name: "Loop takeaway",
    size: 16.5, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "这一页先让评委看到完整闭环：开启新旅程负责规划，旅程规划负责暂存与继续编辑，旅行记录负责沉淀，旅行回忆负责回看。",
    "四个模块不是孤立页面，它们按同一个用户空间串联。",
  ], [
    "Source: site/index.html; site/modules.html; site/plans.html; site/records.html; site/memories.html",
  ]);
}

// 03 Entry flow
{
  const slide = addBodySlide(
    "ENTRY 进入体验",
    "进入网站，先看见自己的旅行空间",
    "登录门保护个人数据，旅行桌面和四个模块通过渐进浮现建立仪式感",
    C.blue,
  );
  const steps = [
    {
      img: "preview/3d-redesign/screenshots/flow-01-login.png",
      no: "01", title: "登录与注册", note: "每次先进入登录页，账号之间数据隔离",
      alt: "行间登录与注册页面",
    },
    {
      img: "preview/3d-redesign/screenshots/flow-02-reveal.png",
      no: "02", title: "旅行桌面", note: "登录成功后，卡片和车票依次浮现",
      alt: "登录成功后的旅行桌面浮现画面",
    },
    {
      img: "preview/3d-redesign/screenshots/flow-03-modules.png",
      no: "03", title: "模块选择", note: "四个大模块逐个飞出，点击即可进入",
      alt: "四个旅行模块选择页面",
    },
  ];
  steps.forEach((step, index) => {
    const x = 64 + index * 392;
    addCard(slide, { x: x - 6, y: 160, w: 380, h: 270, fill: C.paper, name: `${step.no} frame`, radius: 24 });
    addImage(slide, step.img, {
      x, y: 168, w: 368, h: 254, alt: step.alt, radius: 18,
    });
    addPill(slide, step.no, x, 440, 48, [C.paleCoral, C.paleMint, C.paleBlue][index], C.ink, 11);
    addPanelHeading(slide, step.title, x + 58, 439, 296, { size: 18 });
    addText(slide, step.note, {
      x, y: 482, w: 360, h: 46, name: `${step.no} description`,
      size: 13.5, color: C.muted,
    });
  });
  addCard(slide, { x: 64, y: 585, w: 1152, h: 56, fill: C.paleYellow, name: "Navigation note", radius: 20 });
  addText(slide, "站内返回始终回到上一层，首页和 Logo 回到浮现桌面", {
    x: 88, y: 601, w: 1104, h: 24, name: "Navigation statement",
    size: 16, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "强调进入网站的节奏：先登录，再浮现旅行桌面，最后选择四个模块。",
    "站内返回按层级回到上一页，首页与 Logo 回到浮现桌面，用户不会在演示中迷路。",
  ], [
    "Source: site/login.html; site/index.html; site/modules.html; site/assets/page-motion.js",
  ]);
}

// 04 Short vs long
{
  const slide = addBodySlide(
    "MODES 双模式",
    "短途与长途，共用七项准备能力",
    "功能顺序一致，输入与结果随旅行长度变化，两套模块各自运行并各自保存",
    C.mint,
  );
  const steps = [
    ["01", "天气", C.paleYellow],
    ["02", "穿搭", C.paleOrange],
    ["03", "行程", C.paleMint],
    ["04", "交通", C.paleBlue],
    ["05", "美食", C.paleRose],
    ["06", "清单", "#E9F0D8"],
    ["07", "预算", "#EFE7FB"],
  ];
  steps.forEach(([no, label, fill], index) => {
    const x = 64 + index * 165;
    addCard(slide, { x, y: 154, w: 154, h: 46, fill, name: `Flow ${label}`, radius: 16 });
    addText(slide, `${no}  ${label}`, {
      x: x + 8, y: 167, w: 138, h: 22, name: `Flow label ${label}`,
      size: 12.5, color: C.ink, bold: true, align: "center",
    });
  });
  const modes = [
    {
      x: 64, fill: C.paleYellow, title: "短途出行  1 天", accent: C.orange,
      items: [
        "天气：查看所选单日实况和 24 小时预报",
        "行程：按 09:00 至 21:00 生成当天时间表",
        "预算：旅行天数固定为 1 天",
        "记录：一条记录只有 1 天",
      ],
    },
    {
      x: 656, fill: C.paleBlue, title: "长途远行  多天", accent: C.blue,
      items: [
        "天气：从出发日开始连续显示整段天气",
        "行程：自动拆为 Day 1 到 Day N，可逐日切换",
        "预算：旅行天数可调整，住宿占比提高到 35%",
        "记录：一条记录包含多天，再汇总总消费",
      ],
    },
  ];
  modes.forEach((mode) => {
    addCard(slide, { x: mode.x, y: 226, w: 560, h: 342, fill: mode.fill, name: mode.title, radius: 28 });
    addCircle(slide, { x: mode.x + 26, y: 250, d: 38, fill: mode.accent, name: `${mode.title} marker` });
    addText(slide, mode.title, {
      x: mode.x + 78, y: 251, w: 420, h: 38, name: "Panel heading",
      size: 21, color: C.ink, bold: true,
    });
    addBullets(slide, mode.items, {
      x: mode.x + 28, y: 314, w: 500, h: 218, name: `${mode.title} details`,
      size: 16, color: C.ink, margin: 14, hanging: 7, gap: 10,
    });
  });
  addCard(slide, { x: 64, y: 596, w: 1152, h: 54, fill: C.paper, name: "Independent modules note", radius: 20 });
  addText(slide, "能力一致，代码与数据各自独立", {
    x: 88, y: 611, w: 1104, h: 24, name: "Independent modules statement",
    size: 16, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "这一页解释短途和长途的关系：七项能力顺序一致，但输入项、日程拆分、预算比例和记录结构会随天数变化。",
    "同时强调短途和长途是两套独立代码与独立 SQLite，便于后续分别维护。",
  ], [
    "Source: apps/short-trip/public/*; apps/long-trip/public/*",
    "Source: 需求记录中的短途与长途功能差异",
  ]);
}

// 05 Weather
{
  const slide = addBodySlide(
    "01 WEATHER 实时天气",
    "天气是全站联动的第一输入",
    "Open-Meteo 提供实时天气、空气质量和多日预报，日期、城市与天气变化会联动其他功能",
    C.blue,
  );
  addCard(slide, { x: 58, y: 158, w: 680, h: 454, fill: C.paper, name: "Weather screenshot frame", radius: 26 });
  addImage(slide, "preview/3d-redesign/screenshots/05-weather-overcast.png", {
    x: 64, y: 166, w: 668, h: 438, alt: "短途天气页面，显示实时天气和阴天云层图层",
    radius: 20,
  });
  const features = [
    ["实时数据", "气温、体感、风速、湿度、降水和 AQI 同屏", C.paleYellow],
    ["短途单日", "默认当天，手动选择日期后查看所选当天", C.paleMint],
    ["长途多日", "从出发日开始连续显示，可逐日切换", C.paleBlue],
    ["模块联动", "城市、日期或天气变化后，穿搭、行程和清单同步重算", C.paleRose],
  ];
  features.forEach(([title, copy, fill], index) => {
    const y = 164 + index * 112;
    addCard(slide, { x: 768, y, w: 448, h: 98, fill, name: `Weather feature ${title}`, radius: 20 });
    addPanelHeading(slide, title, 790, y + 15, 390, { size: 16.5, color: C.ink });
    addText(slide, copy, {
      x: 790, y: y + 49, w: 396, h: 38, name: `Weather feature copy ${title}`,
      size: 13, color: C.muted,
    });
  });
  addText(slide, "同页天气图层", {
    x: 64, y: 620, w: 126, h: 30, name: "Weather state label",
    size: 12.5, color: C.ink, bold: true, valign: "middle",
  });
  const states = ["晴", "多云", "阴", "雾", "小雨", "中雨", "暴雨", "雪", "雨夹雪", "大风"];
  const stateFills = ["#FFF2B8", "#FFF0D4", "#E8F0F1", "#E4EEF1", "#D9EEF9", "#C7E4F6", "#B3D5EB", "#EAF3FA", "#E4EFF8", "#DCF3ED"];
  states.forEach((label, index) => {
    const x = 190 + index * 102;
    addCard(slide, { x, y: 614, w: 94, h: 42, fill: stateFills[index], name: `Weather state ${label}`, radius: 19 });
    addText(slide, label, {
      x: x + 4, y: 624, w: 86, h: 22, name: `Weather state label ${label}`,
      size: 11.5, color: C.ink, bold: true, align: "center",
    });
  });
  setNotes(slide, [
    "天气是第一输入：用户搜索城市和日期后，页面会刷新实时数据，并把气温、降水、风速等结果同步给穿搭、行程和清单。",
    "演示时说明短途默认当天，手动改日期才切到所选日；长途从出发日开始连续显示多天。",
    "底部十个状态代表同一页面上的动态天气图层，不改动原页面结构。",
  ], [
    "Source: apps/short-trip/public/assets/weather-scene.js; apps/long-trip/public/assets/weather-scene.js",
    "Source: apps/short-trip/public/assets/weather-scene.css; apps/long-trip/public/assets/weather-scene.css",
  ]);
}

// 06 Outfits
{
  const slide = addBodySlide(
    "02 OUTFIT 智能穿搭",
    "穿搭跟着真实温度变化",
    "10 个温度区间覆盖 30℃以上到 -10℃以下，每个区间提供男女各 5 套真实照片和具体单品",
    C.orange,
  );
  addCard(slide, { x: 58, y: 158, w: 704, h: 506, fill: C.paper, name: "Outfit screenshot frame", radius: 26 });
  addImage(slide, "preview/outfit-confirmation/live-short-outfits.png", {
    x: 64, y: 166, w: 692, h: 490, alt: "穿搭页面展示五套全身穿搭照片和具体单品",
    radius: 20,
  });
  const tiers = [
    ["30℃以上", "轻薄短袖、短裤或薄裙、防晒帽", "#FFF0B5"],
    ["20–25℃", "长袖 T 恤、薄外套、长裤或长裙", "#FFE3B5"],
    ["10–15℃", "毛衣或卫衣、风衣、保暖休闲鞋", "#FFD5C9"],
    ["0–5℃", "厚毛衣、羽绒服、加绒裤、帽子", "#D9EAF6"],
    ["-10℃以下", "排汗内层、厚保暖中层、防风羽绒、防滑雪地靴", "#D9D6F4"],
  ];
  tiers.forEach(([range, copy, fill], index) => {
    const y = 166 + index * 88;
    addCard(slide, { x: 782, y, w: 434, h: 76, fill, name: `Temperature tier ${range}`, radius: 20 });
    addText(slide, range, {
      x: 802, y: y + 13, w: 126, h: 24, name: `Temperature range ${range}`,
      size: 15.5, color: C.ink, bold: true,
    });
    addText(slide, copy, {
      x: 926, y: y + 12, w: 274, h: 50, name: `Temperature garments ${range}`,
      size: 13, color: C.muted,
    });
  });
  addText(slide, "完整 10 档  ×  男女双视图  ×  每个区间 5 套", {
    x: 782, y: 622, w: 434, h: 32, name: "Outfit statistic",
    size: 13, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "穿搭页不是只换标题：它会读取目的地当天的真实温度区间，并切换到对应的五套照片与文字标注。",
    "演示时强调同一温度区间复用同一逻辑，不同温度区间必须更换图片和具体单品。",
  ], [
    "Source: apps/short-trip/public/assets/outfit-looks.js; apps/short-trip/public/assets/outfits/",
    "Source: preview/outfit-confirmation/live-short-outfits.png",
  ]);
}

// 07 Itinerary
{
  const slide = addBodySlide(
    "03 ITINERARY 行程规划",
    "行程先听用户的，再计算排不排得开",
    "用户先输入或选择真实地点，系统再按停留、排队、转场、用餐和空闲时间生成路线",
    C.mint,
  );
  addCard(slide, { x: 58, y: 158, w: 474, h: 420, fill: C.paper, name: "Itinerary board frame", radius: 26 });
  addImage(slide, ".codex-deck/assets/itinerary-board.png", {
    x: 64, y: 166, w: 462, h: 406, alt: "弯曲立体路线时间轴，标出景点、交通、用餐和空闲时间",
    radius: 20,
  });
  addCard(slide, { x: 550, y: 158, w: 314, h: 198, fill: "#F7FFFC", lineColor: "#91DDD1", name: "Normal state frame", radius: 22 });
  addImage(slide, ".codex-deck/assets/conflict-ok.png", {
    x: 558, y: 166, w: 298, h: 182, alt: "未超时状态卡片，青色背景显示当前行程没有超时",
    fit: "contain", radius: 16,
  });
  addCard(slide, { x: 876, y: 158, w: 314, h: 198, fill: "#FFF4EF", lineColor: "#F2B0A4", name: "Overdue state frame", radius: 22 });
  addImage(slide, ".codex-deck/assets/conflict-overdue.png", {
    x: 884, y: 166, w: 298, h: 182, alt: "超时状态卡片，红色背景显示有 4 个地点放不下会超时",
    fit: "contain", radius: 16,
  });
  addCard(slide, { x: 550, y: 372, w: 640, h: 248, fill: C.paper, lineColor: C.line, name: "Itinerary rules", radius: 22 });
  addPanelHeading(slide, "时间计算规则", 574, 390, 560, { size: 17 });
  const rules = [
    ["大景点", "1 至 2 小时"],
    ["小景点", "0.5 至 1 小时"],
    ["用餐", "60 分钟"],
    ["空闲缓冲", "30 分钟"],
  ];
  rules.forEach(([label, value], index) => {
    const x = 574 + (index % 2) * 296;
    const y = 431 + Math.floor(index / 2) * 58;
    addCard(slide, { x, y, w: 276, h: 46, fill: [C.paleYellow, C.paleMint, C.paleOrange, C.paleBlue][index], name: `Rule ${label}`, radius: 16 });
    addText(slide, `${label}  ${value}`, {
      x: x + 14, y: y + 12, w: 248, h: 22, name: `Rule text ${label}`,
      size: 13.5, color: C.ink, bold: true,
    });
  });
  addText(slide, "时间不足时只给出移除建议，不自动替用户删除地点", {
    x: 574, y: 566, w: 592, h: 28, name: "Overflow policy",
    size: 14, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "行程页不会在用户没有输入地点时擅自规划。用户选择地点后，系统才调用真实地点验证和距离数据。",
    "画面左侧是弯曲路线时间轴，右侧是时间体检。未超时时卡片保持青色，时间不够时才变红，并给出具体超出时长和推荐移除项。",
    "排队和高峰是规律估算，页面明确标注，不冒充实时客流。",
  ], [
    "Source: apps/short-trip/public/assets/itinerary-planner.js; apps/long-trip/public/assets/itinerary-planner.js",
    "Source: apps/short-trip/public/assets/itinerary-3d.css; apps/long-trip/public/assets/itinerary-3d.css",
  ]);
}

// 08 Transport
{
  const slide = addBodySlide(
    "04 TRANSPORT 交通推荐",
    "交通给出多种方案，把选择权留给用户",
    "目的地与天气参与计算，路线、时长、费用和天气影响同屏比较，用户可以选择并手动修改",
    C.blue,
  );
  addCard(slide, { x: 58, y: 158, w: 704, h: 506, fill: C.paper, name: "Transport screenshot frame", radius: 26 });
  addImage(slide, "preview/outfit-confirmation/live-short-transport.png", {
    x: 64, y: 166, w: 692, h: 490, alt: "交通推荐页面展示地图、路线方案、时长、价格与实时出行影响",
    radius: 20,
  });
  const items = [
    ["真实地图", "高德地图显示起点、终点和路线预览", C.paleBlue],
    ["多种方案", "城市轨道、网约车、公交接驳和骑行并列展示", C.paleMint],
    ["实时影响", "天气、步行距离、行驶时间和预估费用共同参与排序", C.paleYellow],
    ["手动修改", "出发地、目的地、出发时间和路线时长可以编辑后再保存", C.paleRose],
  ];
  items.forEach(([title, copy, fill], index) => {
    const y = 166 + index * 110;
    addCard(slide, { x: 782, y, w: 434, h: 98, fill, name: `Transport feature ${title}`, radius: 20 });
    addPanelHeading(slide, title, 804, y + 14, 390, { size: 16.5 });
    addText(slide, copy, {
      x: 804, y: y + 48, w: 384, h: 40, name: `Transport feature copy ${title}`,
      size: 13, color: C.muted,
    });
  });
  addCard(slide, { x: 782, y: 622, w: 434, h: 38, fill: C.paper, name: "Transport mode note", radius: 18 });
  addText(slide, "短途偏市内交通，长途增加飞机、高铁、普速与自驾", {
    x: 796, y: 632, w: 406, h: 20, name: "Transport mode statement",
    size: 11.5, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "交通页把地图、路线方案和实时影响放在同一屏。每个方案都有时长、费用、步行距离和推荐理由。",
    "地图与驾车距离使用高德数据，耗时与天气影响结合规则估算。用户可以在出发前修改路线，或选择更适合自己的交通方式。",
  ], [
    "Source: preview/outfit-confirmation/live-short-transport.png",
    "Source: apps/short-trip/public/assets/app.js; apps/long-trip/public/assets/app.js",
  ]);
}

// 09 Food
{
  const slide = addBodySlide(
    "05 FOOD 美食转盘",
    "美食从当地菜单里转出来",
    "按省、市、县拆分地方菜单，每座城市 12 道候选美食，味道标签覆盖酸甜苦辣与鲜香",
    C.coral,
  );
  addCard(slide, { x: 58, y: 158, w: 568, h: 526, fill: C.paper, name: "Food screenshot frame", radius: 26 });
  addImage(slide, "preview/outfit-confirmation/live-food-cixi-local.png", {
    x: 64, y: 166, w: 556, h: 510, alt: "慈溪美食转盘与十二道本地特色菜，图片各不相同",
    radius: 20,
  });
  const items = [
    ["当地特色", "省级、市级、县级菜单分开，绍兴、慈溪、义乌各自不同", C.paleCoral],
    ["图片不重复", "每道美食使用独立真实图片，阻止重复图和相似图进入成品", C.paleYellow],
    ["清爽转盘", "扁平配色、十二道菜和酸甜苦辣标签，不再堆砌立体效果", C.paleMint],
    ["先菜后店", "点击某道菜后才展开对应本地真实店铺，不提前展示商店", C.paleBlue],
  ];
  items.forEach(([title, copy, fill], index) => {
    const y = 166 + index * 110;
    addCard(slide, { x: 650, y, w: 566, h: 98, fill, name: `Food feature ${title}`, radius: 20 });
    addPanelHeading(slide, title, 674, y + 14, 510, { size: 16.5 });
    addText(slide, copy, {
      x: 674, y: y + 48, w: 510, h: 40, name: `Food feature copy ${title}`,
      size: 13, color: C.muted,
    });
  });
  addCard(slide, { x: 650, y: 622, w: 566, h: 42, fill: C.paper, name: "Food action note", radius: 18 });
  addText(slide, "转盘解决选择困难，点击美食再连接当地门店", {
    x: 672, y: 634, w: 522, h: 20, name: "Food action statement",
    size: 13, color: C.ink, bold: true, align: "center",
  });
  setNotes(slide, [
    "美食页首先展示菜品与地方风味，不在主列表里直接堆商店。用户转盘选到某道菜，或点击某道菜，才展开对应本地门店。",
    "地方菜单已经按省、市、县拆开，并用图片审核脚本阻止重复和近相似图片进入成品。",
  ], [
    "Source: preview/outfit-confirmation/live-food-cixi-local.png; preview/outfit-confirmation/live-food-shops-modal.png",
    "Source: apps/short-trip/public/assets/dishes/; apps/long-trip/public/assets/dishes/",
  ]);
}

// 10 Checklist + budget
{
  const slide = addBodySlide(
    "06 CHECKLIST  +  07 BUDGET 清单与预算",
    "清单与预算，随行程情况一起变化",
    "清单把天气、季节和当地环境变成可勾选准备项，预算则根据旅行天数重新分配各类比例",
    C.orange,
  );
  addCard(slide, { x: 58, y: 158, w: 554, h: 394, fill: C.paper, name: "Checklist frame", radius: 24 });
  addImage(slide, "preview/outfit-confirmation/checklist-local-season.png", {
    x: 64, y: 166, w: 542, h: 378, alt: "物品清单页面展示当地建议、勾选进度和一键重置",
    radius: 18,
  });
  addCard(slide, { x: 660, y: 158, w: 556, h: 394, fill: C.paper, name: "Budget frame", radius: 24 });
  addImage(slide, "preview/outfit-confirmation/budget-long-fixed.png", {
    x: 666, y: 166, w: 544, h: 378, alt: "长途预算页面展示分类比例、自动保存和预算状态",
    radius: 18,
  });
  addPanelHeading(slide, "物品清单", 64, 572, 500, { size: 18, color: C.orange });
  addBullets(slide, [
    "按当地天气、季节和环境生成，可自定义添加和删除",
    "勾选进度实时计算，可一键重置，清单数据自动保存",
  ], {
    x: 64, y: 610, w: 542, h: 58, name: "Checklist bullets",
    size: 13.5, color: C.ink, margin: 13, hanging: 6, gap: 4,
  });
  addPanelHeading(slide, "预算规划", 666, 572, 500, { size: 18, color: C.orange });
  addBullets(slide, [
    "短途固定 1 天，长途可改天数并同步重算",
    "住宿 35%、交通 14%、应急 8%，支持手动调整与一键分配",
  ], {
    x: 666, y: 610, w: 544, h: 58, name: "Budget bullets",
    size: 13.5, color: C.ink, margin: 13, hanging: 6, gap: 4,
  });
  setNotes(slide, [
    "清单页负责把天气、季节和目的地变成具体准备项，用户勾选后进度实时上升，还能添加自己的物品和注意事项。",
    "预算页把记账前移为预算规划。短途固定 1 天，长途允许改天数。交通和应急比例下调，多日住宿比例提升，所有修改可以保存到旅程规划。",
  ], [
    "Source: preview/outfit-confirmation/checklist-local-season.png; preview/outfit-confirmation/budget-long-fixed.png",
    "Source: apps/short-trip/public/assets/checklist.js; apps/long-trip/public/assets/checklist.js; apps/short-trip/public/assets/budget.js",
  ]);
}

// 11 Records
{
  const slide = addBodySlide(
    "03 TRAVEL RECORD 旅行记录",
    "一条记录，记住一趟旅行的每一天",
    "每趟旅行一条记录，短途一天，长途可分 Day 1 到 Day N，并在同一条记录里完成所有填写",
    C.blue,
  );
  addCard(slide, { x: 58, y: 158, w: 628, h: 492, fill: C.paper, name: "Record editor frame", radius: 26 });
  addImage(slide, "preview/v5/screenshots/03-long-record-editor.png", {
    x: 64, y: 166, w: 616, h: 476, alt: "长途旅行记录编辑页，展示 Day 切换、地点、行程、消费、照片和自动保存",
    radius: 20,
  });
  const recordFeatures = [
    ["基础记录", "日期、标题、地点和心情标签，一页集中填写"],
    ["行程与消费", "多条时间活动，餐饮、购物、交通、娱乐、医疗和其他，长途额外酒店"],
    ["照片", "JPG、PNG、WebP，单张不超过 10MB，每天最多 20 张，支持上传、实时拍照和删除"],
    ["感受", "自由文字记录当天情绪和记忆点"],
    ["保存", "每 5 秒自动保存，支持立即保存，显示当天合计与整趟总消费"],
  ];
  recordFeatures.forEach(([title, copy], index) => {
    const y = 166 + index * 94;
    addCard(slide, { x: 712, y, w: 504, h: 82, fill: [C.paleBlue, C.paleYellow, C.paleRose, C.paleMint, "#EFE7FB"][index], name: `Record feature ${title}`, radius: 18 });
    addPanelHeading(slide, title, 733, y + 12, 458, { size: 15.5 });
    addText(slide, copy, {
      x: 733, y: y + 42, w: 458, h: 34, name: `Record feature copy ${title}`,
      size: 12, color: C.muted,
    });
  });
  setNotes(slide, [
    "旅行记录模块用来保存旅行后的真实经历，一条记录对应一趟旅行。",
    "短途只有一天，长途可以切换 Day 1 到 Day N。每天都能填写地点、活动、消费、心情、感受和照片。照片支持电脑或手机上传，也能直接调用摄像头拍照。",
    "每 5 秒自动保存，当天消费合计与整趟总消费自动汇总。",
  ], [
    "Source: preview/v5/screenshots/03-long-record-editor.png; preview/v5/screenshots/01-records-list.png",
    "Source: site/record-editor.html; site/assets/record-editor.js",
  ]);
}

// 12 Plans and trash
{
  const slide = addBodySlide(
    "02 JOURNEY PLAN 旅程规划",
    "规划会自动保存，误删还能找回",
    "开启新旅程中的规划可保存为票券，列表持续保留修改，删除后进入垃圾桶而不是直接消失",
    C.mint,
  );
  addCard(slide, { x: 58, y: 158, w: 682, h: 490, fill: C.paper, name: "Plans screenshot frame", radius: 26 });
  addImage(slide, "preview/3d-redesign/screenshots/02-plans.png", {
    x: 64, y: 166, w: 670, h: 474, alt: "旅程规划票券列表，每条规划可继续编辑，右侧有删除按钮",
    radius: 20,
  });
  const planSteps = [
    ["01", "保存进入列表", "点击“保存到旅程规划”，生成一张带目的地、日期和完成度的票券", C.paleCoral],
    ["02", "继续完善", "点击票券继续编辑，每 5 秒自动保存\n离开前提醒保存", C.paleMint],
    ["03", "删除保护", "每条规划右侧有 ×，删除后进入垃圾桶", C.paleYellow],
    ["04", "恢复与永久删除", "垃圾桶可以恢复误删记录，垃圾桶内再次删除才永久消失", C.paleBlue],
  ];
  planSteps.forEach(([no, title, copy, fill], index) => {
    const y = 166 + index * 112;
    addCard(slide, { x: 768, y, w: 448, h: 100, fill, name: `Plan step ${no}`, radius: 20 });
    addText(slide, no, {
      x: 786, y: y + 17, w: 38, h: 24, name: `Plan step number ${no}`,
      size: 12, color: C.coral, bold: true,
    });
    addPanelHeading(slide, title, 832, y + 13, 360, { size: 16 });
    addText(slide, copy, {
      x: 832, y: y + 46, w: 360, h: 46, name: `Plan step copy ${no}`,
      size: 12.5, color: C.muted,
    });
  });
  setNotes(slide, [
    "旅程规划承接开启新旅程里的保存动作，每条规划以票券形式列出，方便一眼看到目的地、日期、进度和上次编辑时间。",
    "规划每 5 秒自动保存，离开前还会提醒。每条右侧的叉号只把数据移入垃圾桶，垃圾桶中可恢复，再删除才永久消失。",
  ], [
    "Source: preview/3d-redesign/screenshots/02-plans.png",
    "Source: site/plans.html; site/assets/plans.js; site/assets/plan-editor.js",
  ]);
}

// 13 Memories
{
  const slide = addBodySlide(
    "04 TRAVEL MEMORY 旅行回忆",
    "旅行回忆，是地图上会发光的足迹",
    "旅行记录自动汇总成中国地图上的亮点，省份可以浮起，图钉可以打开当时的感受和照片",
    C.rose,
  );
  const frames = [
    {
      img: ".codex-deck/assets/map-board-flat.png",
      no: "01", title: "全图平铺", note: "34 个省级行政区都标出简洁省名",
      alt: "立体中国地图全图平铺，省名全部可见",
    },
    {
      img: ".codex-deck/assets/map-board-lifted.png",
      no: "02", title: "点击省份", note: "拼图式上浮并投影，再次点击复位",
      alt: "点击青海省后，省份和省名一起向上浮起",
    },
    {
      img: "preview/integration-check/05-memory-popup.png",
      no: "03", title: "点击图钉", note: "感受、地点和照片从点位旁逐张浮出",
      alt: "点击地图图钉后展开回忆卡片和旅行照片", crop: { top: 0.24, bottom: 0.05, left: 0.04, right: 0.04 },
    },
  ];
  frames.forEach((frame, index) => {
    const x = 64 + index * 392;
    addCard(slide, { x: x - 6, y: 158, w: 380, h: 270, fill: C.paper, name: `Memory frame ${frame.no}`, radius: 24 });
    addImage(slide, frame.img, {
      x, y: 166, w: 368, h: 254, alt: frame.alt, crop: frame.crop, radius: 18,
    });
    addPill(slide, frame.no, x, 442, 48, [C.paleYellow, C.paleCoral, C.paleBlue][index], C.ink, 11);
    addPanelHeading(slide, frame.title, x + 58, 441, 294, { size: 17.5 });
    addText(slide, frame.note, {
      x, y: 483, w: 362, h: 32, name: `Memory note ${frame.no}`,
      size: 13, color: C.muted,
    });
  });
  const facts = [
    ["数据来源", "只读取当前用户的旅行记录", C.paleRose],
    ["省份标注", "全国 34 个省级行政区全部显示简洁省名", C.paleYellow],
    ["交互反馈", "省份浮起，回忆卡片和照片依次出现", C.paleMint],
  ];
  facts.forEach(([title, copy, fill], index) => {
    const x = 64 + index * 392;
    addCard(slide, { x, y: 550, w: 368, h: 104, fill, name: `Memory fact ${title}`, radius: 22 });
    addPanelHeading(slide, title, x + 20, 567, 328, { size: 16 });
    addText(slide, copy, {
      x: x + 20, y: 601, w: 328, h: 38, name: `Memory fact copy ${title}`,
      size: 13, color: C.muted,
    });
  });
  setNotes(slide, [
    "旅行回忆从当前用户的旅行记录里自动取地点、感受和照片，在三维彩色中国地图上点亮。",
    "演示时点一个省份，它会像拼图一样向上浮起，省名一起上移。点击图钉后，旅行感受、地点和照片从点位旁依次浮出。",
    "全国 34 个省级行政区都标了简洁省名，而且每个用户只看到自己的足迹。",
  ], [
    "Source: site/memories.html; preview/integration-check/map-labels-initial.png; preview/integration-check/map-labels-qinghai-lifted.png",
    "Source: preview/integration-check/05-memory-popup.png",
  ]);
}

// 14 Multi-user platform
{
  const slide = addBodySlide(
    "PLATFORM 多用户架构",
    "每个用户，拥有完全独立的旅行空间",
    "账号体系把会话、规划、记录、照片和足迹分开保存，避免不同用户看到彼此的数据",
    C.blue,
  );
  addCard(slide, { x: 64, y: 166, w: 660, h: 478, fill: C.paper, lineColor: C.line, name: "Architecture panel", radius: 28 });
  addPanelHeading(slide, "一次登录后的数据路径", 92, 190, 500, { size: 18 });
  addCard(slide, { x: 92, y: 270, w: 142, h: 94, fill: C.paleCoral, name: "User block", radius: 22 });
  addText(slide, "用户", { x: 106, y: 289, w: 114, h: 24, name: "User block label", size: 17, bold: true, align: "center" });
  addText(slide, "邮箱与密码", { x: 106, y: 323, w: 114, h: 20, name: "User block copy", size: 12, color: C.muted, align: "center" });
  addCard(slide, { x: 266, y: 270, w: 142, h: 94, fill: C.paleYellow, name: "Session block", radius: 22 });
  addText(slide, "会话", { x: 280, y: 289, w: 114, h: 24, name: "Session block label", size: 17, bold: true, align: "center" });
  addText(slide, "Cookie 与权限", { x: 280, y: 323, w: 114, h: 20, name: "Session block copy", size: 12, color: C.muted, align: "center" });
  addCard(slide, { x: 440, y: 246, w: 248, h: 220, fill: C.paleMint, name: "Service stack", radius: 24 });
  addPanelHeading(slide, "三个独立服务", 464, 262, 200, { size: 15.5 });
  const services = [
    ["首页", "3100", C.paper],
    ["短途", "3101", C.paper],
    ["长途", "3102", C.paper],
  ];
  services.forEach(([label, port, fill], index) => {
    const y = 304 + index * 48;
    addCard(slide, { x: 462, y, w: 204, h: 38, fill, name: `Service ${label}`, radius: 14 });
    addText(slide, `${label}  ${port}`, {
      x: 476, y: y + 9, w: 176, h: 20, name: `Service label ${label}`,
      size: 12, bold: true, align: "center",
    });
  });
  slide.shapes.add({
    geometry: "rightArrow",
    name: "Arrow user to session",
    position: { left: 238, top: 301, width: 24, height: 30 },
    fill: C.orange,
    line: NO_LINE,
  });
  slide.shapes.add({
    geometry: "rightArrow",
    name: "Arrow session to services",
    position: { left: 412, top: 301, width: 24, height: 30 },
    fill: C.orange,
    line: NO_LINE,
  });
  slide.shapes.add({
    geometry: "downArrow",
    name: "Arrow services to storage",
    position: { left: 550, top: 470, width: 28, height: 26 },
    fill: C.blue,
    line: NO_LINE,
  });
  addCard(slide, { x: 92, y: 500, w: 596, h: 98, fill: C.paleBlue, name: "Storage block", radius: 22 });
  addPanelHeading(slide, "独立数据存储", 116, 515, 500, { size: 16 });
  addText(slide, "平台数据库保存账号与状态，短途和长途各自保存规划、预算、记录、清单与照片", {
    x: 116, y: 549, w: 548, h: 38, name: "Storage copy",
    size: 13, color: C.muted,
  });
  const callouts = [
    ["数据隔离", "lemon 和 zns 的计划、记录与足迹互不串线", C.paleCoral],
    ["会话隔离", "每次访问先进入登录页，接口按当前账号读取数据", C.paleYellow],
    ["可部署", "本地使用 SQLite；公网方案可切换 PostgreSQL 与对象存储", C.paleMint],
    ["网页更新", "页面更新不会清空用户旅行数据", C.paleBlue],
  ];
  callouts.forEach(([title, copy, fill], index) => {
    const y = 166 + index * 122;
    addCard(slide, { x: 756, y, w: 460, h: 108, fill, name: `Platform callout ${title}`, radius: 22 });
    addPanelHeading(slide, title, 780, y + 16, 410, { size: 16 });
    addText(slide, copy, {
      x: 780, y: y + 52, w: 410, h: 38, name: `Platform callout copy ${title}`,
      size: 13, color: C.muted,
    });
  });
  setNotes(slide, [
    "这一页回答竞赛答辩里常见的问题：是不是只是单机演示？答案是多用户模式已经落地，账号、会话和用户状态都在平台数据库中。",
    "浏览器访问首页、短途和长途三个服务时，每组请求都携带当前用户身份，不同用户之间的数据不会混用。",
    "本地使用 SQLite，公网部署文档已经预留 PostgreSQL 与对象存储方案。",
  ], [
    "Source: apps/shared/platform.mjs; apps/home-server.mjs; site/login.html",
    "Source: docs/公网多用户平台与协作改造方案.md",
  ]);
}

// 15 Closing
{
  const slide = addBodySlide(
    "行间 XINGJIAN",
    "让旅行从计划，走进可重看的回忆",
    "把搜索、选择、消费和照片沉淀为下一次出发的底气",
    C.rose,
  );
  addCircle(slide, { x: 842, y: 62, d: 390, fill: "#FFE1D8", name: "Closing background circle" });
  addText(slide, "从想去，到走过", {
    x: 64, y: 190, w: 560, h: 78, name: "Panel heading",
    size: 37, color: C.ink, bold: true,
  });
  addText(slide, "再到一张会发光的中国地图", {
    x: 64, y: 272, w: 580, h: 62, name: "Closing line",
    size: 27, color: C.coral, bold: true,
  });
  addText(slide, "四个模块连接出发前、旅途中和旅行结束后，让每一次选择都留在自己的旅行空间。", {
    x: 66, y: 358, w: 520, h: 76, name: "Closing description",
    size: 17, color: C.muted,
  });
  const stats = [
    ["4", "大模块", C.paleCoral],
    ["7", "项旅行能力", C.paleYellow],
    ["2", "种出行模式", C.paleMint],
    ["1", "个用户空间", C.paleBlue],
  ];
  stats.forEach(([number, label, fill], index) => {
    const x = 64 + index * 128;
    addCard(slide, { x, y: 495, w: 114, h: 106, fill, name: `Closing stat ${label}`, radius: 22 });
    addText(slide, number, {
      x: x + 8, y: 511, w: 98, h: 38, name: `Closing stat number ${label}`,
      size: 25, bold: true, align: "center",
    });
    addText(slide, label, {
      x: x + 8, y: 557, w: 98, h: 22, name: `Closing stat label ${label}`,
      size: 11, bold: true, align: "center",
    });
  });
  addCard(slide, { x: 730, y: 170, w: 468, h: 366, fill: C.paper, name: "Closing map frame", radius: 28 });
  addImage(slide, ".codex-deck/assets/map-board-lifted.png", {
    x: 740, y: 180, w: 448, h: 300, alt: "行间旅行回忆地图，青海省在点击后上浮",
    radius: 20,
  });
  addText(slide, "点击省份，拼图浮起", {
    x: 760, y: 495, w: 408, h: 24, name: "Closing map caption",
    size: 13, color: C.muted, bold: true, align: "center",
  });
  addPill(slide, "谢谢聆听", 1012, 580, 126, C.coral, C.white, 13);
  setNotes(slide, [
    "收尾时回到产品价值：行间覆盖从想去、计划、出发到回忆的完整过程。",
    "最后一句话留给评委：每个用户都能在自己的空间里，把一次旅行变成可以再次打开的回忆。",
  ], [
    "Source: site/index.html; site/modules.html; site/plans.html; site/records.html; site/memories.html",
  ]);
}

await fs.mkdir(RENDER_DIR, { recursive: true });
for (const [index, slide] of presentation.slides.items.entries()) {
  const png = await presentation.export({ slide, format: "png", scale: 1 });
  await writeBlob(path.join(RENDER_DIR, `slide-${String(index + 1).padStart(2, "0")}.png`), png);
}
await fs.mkdir(path.join(BUILD_DIR, "output"), { recursive: true });
const draftPath = path.join(BUILD_DIR, "output", "candidate.pptx");
const pptx = await PresentationFile.exportPptx(presentation);
await pptx.save(draftPath);
console.log(`Rendered ${presentation.slides.items.length} slides to ${RENDER_DIR}`);
console.log(`Draft saved to ${draftPath}`);
