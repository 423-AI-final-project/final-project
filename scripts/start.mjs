import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const children = [
  ["home", path.join(root, "apps/home-server.mjs")],
  ["short-trip", path.join(root, "apps/short-trip/server.mjs")],
  ["long-trip", path.join(root, "apps/long-trip/server.mjs")]
].map(([name, script]) => spawn(process.execPath, [script], { cwd: root, stdio: ["ignore", "pipe", "pipe"] }));

children.forEach((child) => {
  child.stdout.on("data", (d) => process.stdout.write(d));
  child.stderr.on("data", (d) => process.stderr.write(d));
  child.on("exit", (code) => { if (code && code !== 0) console.error(`服务异常退出：${code}`); });
});

console.log("行间旅行已启动：首页 3100 · 短途出行 3101 · 长途远行 3102");
const stop = () => { children.forEach((child) => child.kill("SIGTERM")); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
