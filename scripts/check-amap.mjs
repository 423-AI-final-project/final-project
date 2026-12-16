import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const envPath = path.join(root, ".env");

function loadEnv(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs.readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
      })
  );
}

const env = { ...loadEnv(envPath), ...process.env };
const required = ["AMAP_WEB_KEY", "AMAP_JS_KEY", "AMAP_SECURITY_CODE"];
const missing = required.filter((name) => !env[name]);

if (missing.length) {
  console.log(`尚未配置：${missing.join("、")}`);
  console.log("请把密钥填入项目根目录的 .env 文件，不需要发到聊天里。");
  process.exit(1);
}

const url = new URL("https://restapi.amap.com/v3/geocode/geo");
url.searchParams.set("address", "杭州");
url.searchParams.set("key", env.AMAP_WEB_KEY);

try {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const data = await response.json();
  if (String(data.status) !== "1" || !data.geocodes?.length) {
    console.error(`高德 Web 服务校验失败：${data.info || "未知错误"}（${data.infocode || "无错误码"}）`);
    process.exit(2);
  }
  console.log("格式检查通过：三个高德密钥均已填写。");
  console.log(`Web 服务连接成功：杭州定位到 ${data.geocodes[0].location}`);
  console.log("Web 端 JS Key 与安全密钥的浏览器实际加载，会在网站完成后验证。");
} catch (error) {
  console.error(`连接高德接口失败：${error.message}`);
  process.exit(3);
}
