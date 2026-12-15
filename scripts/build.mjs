import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createZipFromDirectory } from "./zip.mjs";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(CURRENT_DIR, "..");
const SRC_DIR = path.join(ROOT_DIR, "src");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const MANIFEST_PATH = path.join(ROOT_DIR, "manifest.json");

const VALID_TARGETS = ["chrome", "firefox"];

main();

/**
 * Parses CLI target arguments and builds extension directories and `.zip` archives into `dist/`.
 */
function main() {
  const arg = (process.argv[2] || "all").toLowerCase();
  const targets = arg === "all" ? VALID_TARGETS : [arg];

  for (const target of targets) {
    if (!VALID_TARGETS.includes(target)) {
      console.error(`Unsupported build target: ${target}. Expected chrome, firefox, or all.`);
      process.exit(1);
    }
  }

  const baseManifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));

  for (const target of targets) {
    buildTarget(target, baseManifest);
  }
}

/**
 * Emits a clean browser-specific extension directory and `.zip` archive under `dist/`.
 * @param {"chrome" | "firefox"} target
 * @param {Record<string, any>} baseManifest
 */
function buildTarget(target, baseManifest) {
  const outDir = path.join(DIST_DIR, target);
  const zipPath = path.join(DIST_DIR, `github-language-colors-${target}.zip`);

  rmSync(outDir, { recursive: true, force: true });
  rmSync(zipPath, { force: true });
  mkdirSync(outDir, { recursive: true });

  cpSync(SRC_DIR, path.join(outDir, "src"), { recursive: true });

  const targetManifest = createTargetManifest(baseManifest, target);
  writeFileSync(
    path.join(outDir, "manifest.json"),
    `${JSON.stringify(targetManifest, null, 2)}\n`,
    "utf8"
  );

  createZipFromDirectory(outDir, zipPath);

  console.log(`Built ${target}: dist/${target} and dist/github-language-colors-${target}.zip`);
}

/**
 * Clones the shared manifest and strips keys unsupported by the target browser.
 * @param {Record<string, any>} baseManifest
 * @param {"chrome" | "firefox"} target
 * @returns {Record<string, any>}
 */
function createTargetManifest(baseManifest, target) {
  const manifest = structuredClone(baseManifest);

  if (target === "chrome") {
    if (manifest.background) {
      delete manifest.background.scripts;
    }
    delete manifest.browser_specific_settings;
  } else if (target === "firefox") {
    if (manifest.background) {
      delete manifest.background.service_worker;
    }
  }

  return manifest;
}
