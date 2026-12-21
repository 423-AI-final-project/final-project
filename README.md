# 行间 · 实时旅行与多用户公网平台

明亮“多巴胺旅行手帖”风格的双系统旅行网站。短途出行与长途远行保持**两套独立前端、独立服务和独立端口**；同时已接入共享平台层，支持公网环境变量、邮箱账号、用户与模块数据隔离、PostgreSQL、私有图片存储和协作发布。

## 启动

```bash
npm start
```

- 首页：http://localhost:3100
- 短途出行：http://localhost:3101
- 长途远行：http://localhost:3102
- 旅程规划：http://localhost:3100/plans.html
- 旅行记录：http://localhost:3100/records.html
- 旅行回忆：http://localhost:3100/memories.html

要求 Node.js 22.5 或更高版本（当前机器为 Node.js 26，内置 `node:sqlite`）。

## 密钥配置

项目根目录 `.env` 已配置并排除在 Git 之外：

```env
AMAP_WEB_KEY=高德 Web 服务 Key
AMAP_JS_KEY=高德 Web 端 JS API Key
AMAP_SECURITY_CODE=高德安全密钥
```

公网多用户部署还需配置 `.env.example` 中的：

```env
NODE_ENV=production
AUTH_REQUIRED=true
PUBLIC_HOME_URL=https://example.com
PUBLIC_SHORT_URL=https://short.example.com
PUBLIC_LONG_URL=https://long.example.com
DATABASE_URL=postgresql://...
SESSION_SECRET=...
INTERNAL_API_SECRET=...
COOKIE_DOMAIN=.example.com
COOKIE_SECURE=true
STORAGE_DRIVER=cos
S3_BUCKET=...
S3_ENDPOINT=...
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
```

本地演示默认 `AUTH_REQUIRED=false`，继续免登录使用现有 SQLite 数据；当 `NODE_ENV=production`、配置 `DATABASE_URL` 或显式设置 `AUTH_REQUIRED=true` 时，自动切换为正式多用户模式。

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
- 四个首页入口：开启新旅程、旅程规划、旅行记录、旅行回忆均已串联。
- 短途、长途全部功能页提供“保存到旅程规划”；旅程草稿可在规划列表继续编辑，每 5 秒自动保存并支持立即保存。
- 旅行记录支持单日/多日、地点、行程、分类消费、心情、感受、图片上传、删除与实时摄像头拍照。
- 旅行回忆使用立体省级边界中国地图，自动读取旅行记录生成地点圆点，点击后展示感受、心情和照片。
- 预算规划页已替代记账页：短途 5 类、长途额外包含酒店，可在本模块 SQLite 自动保存。
- 多用户平台：邮箱注册登录、HttpOnly Cookie 会话、超级管理员/编辑/普通用户角色、未登录拦截。
- 用户隔离：规划、记录、预算、清单、上传照片都按 `user_id` 隔离；短途与长途在共享数据库中继续按模块命名空间分开。
- 公网部署：所有 `localhost` 页面地址由环境变量统一改写；支持 PostgreSQL 与 S3/COS/OSS 兼容对象存储，无云凭据时回退本地 SQLite 和本地图片目录。
- 协作发布：GitHub Actions 提供 CI 和自动部署模板，Caddy 与 systemd 配置位于 `deploy/`。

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
apps/shared/platform.mjs  认证、会话、用户隔离、数据库与对象存储适配
deploy/                   Caddy 与 systemd 模板
docs/公网部署操作清单.md   云服务器上线步骤
```

## 验证命令

```bash
npm run check
npm run check:amap
```

上线步骤见 [docs/公网部署操作清单.md](docs/公网部署操作清单.md)。管理员网页装修后台和实时布局推送按已确认方案留待后续。

已验证：三个服务健康检查、杭州/成都/克拉玛依真实城市与天气、高德成都景点 POI、SQLite 读写、雨天行程重排。

## 数据与使用边界

- 高德个人开发者配额适合课程演示和小流量测试；正式公开运营需按高德平台要求申请商用授权与相应配额。
- 景点热度、排队与交通耗时为规则估算/模拟，不宣称为实时客流或实时导航。
- 长途天气超过可用预报范围时，接口会明确返回覆盖不足提示，不会伪造长期精确预报。
