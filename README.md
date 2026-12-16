# 行间 · 竞赛版实时旅行网站

明亮“多巴胺旅行手帖”风格的双系统旅行网站。首页只做导航，短途出行与长途远行使用**两套独立前端、独立服务、独立端口和独立 SQLite 数据库**，不共用业务代码与数据。

## 启动

```bash
npm start
```

- 首页：http://localhost:3100
- 短途出行：http://localhost:3101
- 长途远行：http://localhost:3102

要求 Node.js 22.5 或更高版本（当前机器为 Node.js 26，内置 `node:sqlite`）。

## 密钥配置

项目根目录 `.env` 已配置并排除在 Git 之外：

```env
AMAP_WEB_KEY=高德 Web 服务 Key
AMAP_JS_KEY=高德 Web 端 JS API Key
AMAP_SECURITY_CODE=高德安全密钥
```

检查配置：

```bash
npm run check:amap
```

## 已实现能力

- 天气：Open-Meteo 实时天气/空气质量；高德负责国内城市地理编码。输入任意国内城市后由服务端实时查询。
- 地图：两个模块的交通页读取本模块 `/api/config`，配置 Key 后动态加载高德 JS API v2，绘制真实起点、终点和连线；未配置时保留可交互的规则示意图。
- 地点：高德 Web 服务 POI 搜索景点、商场、美食、酒店；高德不可用或超出配额时使用经过整理的经典数据兜底并标明来源。
- 交通方案：第一版为规则模拟，界面明确标记“模拟”。
- 行程：支持手动修改时间/标题/说明并自动保存，也支持“一键优化”按降雨、室内外和停留时长重排时间。
- 清单：独立 SQLite 保存复选框状态，支持自定义添加与重置。
- 记账：独立 SQLite 保存新增账目，同时更新每日合计与旅行总消费。
- 实时刷新：长途天气页按目的地、天数与出发日期重新获取逐日预报；页面显示真实来源和更新时间。

## 目录

```text
apps/
  home-server.mjs         首页服务（3100）
  short-trip/             短途系统（3101）
    server.mjs
    data/short-trip.sqlite
    public/
  long-trip/              长途系统（3102）
    server.mjs
    data/long-trip.sqlite
    public/
site/index.html           首页入口
docs/                     两模块需求记录
preview/                  经确认的静态效果图
scripts/                  启动与高德检查脚本
```

## 验证命令

```bash
npm run check
npm run check:amap
```

已验证：三个服务健康检查、杭州/成都/克拉玛依真实城市与天气、高德成都景点 POI、SQLite 读写、雨天行程重排。

## 数据与使用边界

- 高德个人开发者配额适合课程演示和小流量测试；正式公开运营需按高德平台要求申请商用授权与相应配额。
- 景点热度、排队与交通耗时为规则估算/模拟，不宣称为实时客流或实时导航。
- 长途天气超过可用预报范围时，接口会明确返回覆盖不足提示，不会伪造长期精确预报。
