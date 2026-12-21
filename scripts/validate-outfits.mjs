import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const modules = ["short-trip", "long-trip"];
const manifest = await readFile(join(root, "apps/short-trip/public/assets/outfit-looks.js"), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(manifest, sandbox);
const tiers = sandbox.window.XJ_OUTFIT_LOOKS;
const errors = [];

if (tiers.length !== 10) errors.push(`Expected 10 temperature tiers, found ${tiers.length}`);
const allImages = [];
for (const [tierIndex, tier] of tiers.entries()) {
  for (const gender of ["women", "men"]) {
    if (tier[gender]?.length !== 5) errors.push(`${tier.label} ${gender}: expected 5 looks`);
    for (const [lookIndex, look] of tier[gender].entries()) {
      if (!look.name) errors.push(`${tier.label} ${gender}[${lookIndex}] missing name`);
      if (!Array.isArray(look.pieces) || look.pieces.length < 3) errors.push(`${look.name}: incomplete pieces`);
      allImages.push(look.image);
    }
  }
}

if (allImages.length !== 100) errors.push(`Expected 100 looks, found ${allImages.length}`);
if (new Set(allImages).size !== allImages.length) errors.push("Duplicate image path in manifest");

const hashes = new Map();
for (const module of modules) {
  for (const relativePath of allImages) {
    const path = join(root, "apps", module, "public", relativePath);
    try {
      const info = await stat(path);
      if (info.size < 10_000) errors.push(`${module}/${relativePath}: file too small`);
      const hash = createHash("sha256").update(await readFile(path)).digest("hex");
      if (module === "short-trip") {
        if (hashes.has(hash)) errors.push(`Duplicate image content: ${relativePath} and ${hashes.get(hash)}`);
        hashes.set(hash, relativePath);
      }
    } catch {
      errors.push(`${module}/${relativePath}: missing`);
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`Validated ${tiers.length} tiers, ${allImages.length} unique looks, ${hashes.size} unique image hashes across both modules.`);
