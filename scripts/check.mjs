import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(CURRENT_DIR, "..");

main();

/**
 * Validates manifest paths, individual JS module syntax, and combined content-script scope.
 */
function main() {
  const manifestPath = path.join(ROOT_DIR, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  verifyManifestFiles(manifest);

  const jsFiles = [
    ...collectJsFiles(path.join(ROOT_DIR, "src")),
    ...collectJsFiles(path.join(ROOT_DIR, "scripts"))
  ];

  for (const file of jsFiles) {
    execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
  }

  verifyContentScriptScope(manifest);

  console.log(`Checked ${jsFiles.length} JavaScript files and manifest paths successfully.`);
}

/**
 * Ensures every file referenced inside `manifest.json` exists on disk.
 * @param {Record<string, any>} manifest
 */
function verifyManifestFiles(manifest) {
  const referenced = [];

  if (manifest.background?.service_worker) {
    referenced.push(manifest.background.service_worker);
  }
  if (Array.isArray(manifest.background?.scripts)) {
    referenced.push(...manifest.background.scripts);
  }
  if (manifest.action?.default_popup) {
    referenced.push(manifest.action.default_popup);
  }
  if (manifest.icons && typeof manifest.icons === "object") {
    referenced.push(...Object.values(manifest.icons));
  }
  if (manifest.action?.default_icon && typeof manifest.action.default_icon === "object") {
    referenced.push(...Object.values(manifest.action.default_icon));
  }
  if (Array.isArray(manifest.content_scripts)) {
    for (const entry of manifest.content_scripts) {
      if (Array.isArray(entry.css)) {
        referenced.push(...entry.css);
      }
      if (Array.isArray(entry.js)) {
        referenced.push(...entry.js);
      }
    }
  }

  for (const relPath of referenced) {
    const absPath = path.join(ROOT_DIR, relPath);
    if (!existsSync(absPath)) {
      throw new Error(`Manifest references missing file: ${relPath}`);
    }
  }
}

/**
 * Verifies that ordered classic content scripts share a clean lexical scope without redeclaration errors.
 * @param {Record<string, any>} manifest
 */
function verifyContentScriptScope(manifest) {
  for (const entry of manifest.content_scripts || []) {
    if (!Array.isArray(entry.js) || entry.js.length === 0) {
      continue;
    }
    const combinedSource = entry.js
      .map((relPath) => readFileSync(path.join(ROOT_DIR, relPath), "utf8"))
      .join("\n");

    new vm.Script(combinedSource, { filename: "combined-content-scripts.js" });
  }
}

/**
 * Recursively collects `.js` and `.mjs` files under a directory.
 * @param {string} dir
 * @returns {string[]}
 */
function collectJsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.name.endsWith(".js") || entry.name.endsWith(".mjs")) {
      results.push(fullPath);
    }
  }
  return results;
}
