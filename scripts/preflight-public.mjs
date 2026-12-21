import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { loadEnv } from "../apps/shared/platform.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = loadEnv(root);
const failures = [];
const warnings = [];
const passes = [];

function fail(message) { failures.push(message); }
function warn(message) { warnings.push(message); }
function pass(message) { passes.push(message); }
function validHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !/localhost|127\.0\.0\.1/i.test(url.hostname);
  } catch { return false; }
}

if (env.NODE_ENV !== "production") fail("NODE_ENV 必须是 production");
else pass("NODE_ENV=production");

if (env.AUTH_REQUIRED !== "true") fail("AUTH_REQUIRED 必须为 true，正式平台禁止游客共享数据");
else pass("AUTH_REQUIRED=true");

for (const key of ["PUBLIC_HOME_URL", "PUBLIC_SHORT_URL", "PUBLIC_LONG_URL"]) {
  if (!validHttpsUrl(env[key])) fail(`${key} 必须是公网 HTTPS 地址`);
  else pass(`${key}=${env[key]}`);
}
const publicOrigins = new Set(["PUBLIC_HOME_URL", "PUBLIC_SHORT_URL", "PUBLIC_LONG_URL"].map((key) => {
  try { return new URL(env[key] || "").hostname; } catch { return ""; }
}).filter(Boolean));
if (publicOrigins.size < 3) fail("首页、短途、长途必须使用三个不同子域名");
else pass("三个公网域名已区分");

const secretPlaceholders = /请替换|change-me|local-development/i;
for (const key of ["SESSION_SECRET", "INTERNAL_API_SECRET"]) {
  const value = String(env[key] || "");
  if (value.length < 28 || secretPlaceholders.test(value)) fail(`${key} 长度至少 28 位且不能使用示例值`);
  else pass(`${key} 已配置`);
}
if (env.SESSION_SECRET && env.SESSION_SECRET === env.INTERNAL_API_SECRET) fail("SESSION_SECRET 与 INTERNAL_API_SECRET 不能相同");

if (!/^postgres(ql)?:\/\//.test(String(env.DATABASE_URL || ""))) fail("DATABASE_URL 必须是 PostgreSQL 连接地址");
else pass("PostgreSQL DATABASE_URL 已配置");

if (!["cos", "oss", "s3"].includes(String(env.STORAGE_DRIVER || "").toLowerCase())) fail("STORAGE_DRIVER 必须是 cos、oss 或 s3");
else pass(`对象存储驱动=${env.STORAGE_DRIVER}`);

for (const key of ["S3_BUCKET", "S3_REGION", "S3_ENDPOINT", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
  if (!env[key]) fail(`${key} 尚未配置`);
}
if (env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) pass("对象存储凭据字段已填写");

for (const key of ["AMAP_WEB_KEY", "AMAP_JS_KEY", "AMAP_SECURITY_CODE"]) {
  if (!env[key]) fail(`${key} 尚未配置`);
  else pass(`${key} 已配置`);
}

if (!env.COOKIE_DOMAIN && publicOrigins.size >= 3) {
  const common = [...publicOrigins].map((host) => host.split(".").slice(-2).join("."));
  if (new Set(common).size === 1) warn(`COOKIE_DOMAIN 建议设置为 .${common[0]}，让三个子域名共享登录状态`);
  else fail("三个域名不在同一个主域名下，无法正确共享登录 Cookie");
} else if (env.COOKIE_DOMAIN) {
  pass(`COOKIE_DOMAIN=${env.COOKIE_DOMAIN}`);
}
if (env.COOKIE_SECURE !== "true") fail("COOKIE_SECURE 必须为 true");
else pass("COOKIE_SECURE=true");

if (process.argv.includes("--network")) {
  for (const key of ["PUBLIC_HOME_URL", "PUBLIC_SHORT_URL", "PUBLIC_LONG_URL"]) {
    if (!validHttpsUrl(env[key])) continue;
    try {
      const response = await fetch(`${env[key]}/api/health`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) fail(`${key} 健康检查失败：HTTP ${response.status}`);
      else pass(`${key}/api/health 可访问`);
    } catch (error) {
      fail(`${key} 暂时无法访问：${error.message}`);
    }
  }
  if (/^postgres(ql)?:\/\//.test(String(env.DATABASE_URL || ""))) {
    try {
      const { Pool } = await import("pg");
      const pool = new Pool({ connectionString: env.DATABASE_URL, ssl: env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined });
      await pool.query("SELECT 1");
      await pool.end();
      pass("PostgreSQL 连接成功");
    } catch (error) {
      fail(`PostgreSQL 连接失败：${error.message}`);
    }
  }
}

console.log("\n上线前体检\n");
for (const item of passes) console.log(`✓ ${item}`);
for (const item of warnings) console.log(`! ${item}`);
for (const item of failures) console.log(`✗ ${item}`);
console.log(`\n结果：${passes.length} 项通过，${warnings.length} 项提示，${failures.length} 项失败`);
if (failures.length) {
  console.log("\n修复服务器 .env 后重新运行：npm run preflight");
  process.exit(1);
}
