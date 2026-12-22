import path from "node:path";
import { pathToFileURL } from "node:url";

const WORKSPACE = "/Users/ningshan/Documents/ChatGPT/张慧期末作业";
const BUILD_DIR = path.join(WORKSPACE, ".codex-deck");
const SKILL_DIR = "/Users/ningshan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1218.11356/skills/presentations";
const RUNTIME_PYTHON = "/Users/ningshan/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3";
const candidatePath = path.join(BUILD_DIR, "output", "candidate.pptx");
const finalPath = path.join(WORKSPACE, "行间旅行网站_比赛讲解.pptx");
const receiptPath = path.join(BUILD_DIR, "output", "行间旅行网站_比赛讲解.validation.json");

const { finalizePresentation } = await import(
  pathToFileURL(path.join(SKILL_DIR, "container_tools/artifact_tool_utils.mjs")).href
);

const result = await finalizePresentation({
  requiredNativeTableOwnerSlides: [],
  requiredNativeChartOwnerSlides: [],
  workspaceDir: WORKSPACE,
  candidatePath,
  finalPath,
  pythonExecutable: RUNTIME_PYTHON,
  integrityValidatorPath: path.join(SKILL_DIR, "container_tools/inspect_presentation_package_integrity.py"),
  layoutValidatorPath: path.join(SKILL_DIR, "container_tools/inspect_presentation_layout_geometry.py"),
  layoutArgs: [
    "--expected-slide-size-emu",
    "12192000,6858000",
    "--validate-bullet-geometry",
  ],
  fontPolicy: {
    basis: "design",
    families: ["Arial"],
    scriptFonts: { ea: "Hiragino Sans GB" },
  },
  verifyArtifactToolImport: true,
  receiptPath,
});

console.log(JSON.stringify(result, null, 2));
