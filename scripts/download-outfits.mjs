import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "apps/short-trip/public/assets/outfit-looks.js");
const manifestSource = await readFile(manifestPath, "utf8");
const sandbox = { window: {} };
vm.runInNewContext(manifestSource, sandbox);

const tiers = sandbox.window.XJ_OUTFIT_LOOKS;
const paths = [...new Set(tiers.flatMap((tier) => [...tier.women, ...tier.men].map((look) => look.image)))];
if (paths.length !== 100) throw new Error(`Expected 100 unique outfit images, found ${paths.length}`);

const targets = [
  join(root, "apps/short-trip/public"),
  join(root, "apps/long-trip/public")
];
for (const target of targets) await mkdir(join(target, "assets/outfits"), { recursive: true });

async function exists(path) {
  try {
    const info = await stat(path);
    return info.size > 5_000;
  } catch {
    return false;
  }
}

async function download(relativePath) {
  const filename = relativePath.split("/").pop();
  if (await exists(join(targets[0], relativePath))) return { filename, skipped: true };
  const id = filename.replace(".jpg", "");
  const url = `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=720`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 10_000) throw new Error(`${id}: downloaded file is unexpectedly small`);
  for (const target of targets) await writeFile(join(target, relativePath), buffer);
  return { filename, bytes: buffer.length };
}

const queue = [...paths];
const results = [];
const workers = Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const path = queue.shift();
    try {
      results.push(await download(path));
    } catch (error) {
      console.error("download failed:", error.message);
      process.exitCode = 1;
    }
  }
});
await Promise.all(workers);
console.log(`Downloaded ${results.filter((item) => !item.skipped).length}; already present ${results.filter((item) => item.skipped).length}; total ${results.length}.`);
