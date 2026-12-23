#!/usr/bin/env node
// Copies package.json's version into .claude-plugin/plugin.json and into the
// plugin's entry in .claude-plugin/marketplace.json, then writes
// .cursor-plugin/plugin.json as a copy of .claude-plugin/plugin.json.
// Runs as part of `npm run version`, immediately after `changeset version`.
// With --check it changes nothing and exits 1 if anything differs.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const { version } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));

const targets = [
  { file: "plugin.json", read: (json) => json.version },
  { file: "marketplace.json", read: (json) => json.plugins[0].version },
];

let failed = false;

for (const { file, read } of targets) {
  const path = join(repo, ".claude-plugin", file);
  const source = readFileSync(path, "utf8");
  const current = read(JSON.parse(source));

  if (current === version) {
    console.log(`${file} version is ${version} (already in sync)`);
    continue;
  }

  if (check) {
    console.error(
      `${file} version is ${current}, package.json is ${version}. Run \`node scripts/sync-plugin-version.mjs\`.`,
    );
    failed = true;
    continue;
  }

  // Rewrite only the version line, to keep the key order and the formatting.
  const updated = source.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);

  if (read(JSON.parse(updated)) !== version) {
    console.error(`Could not find a version field to replace in ${path}.`);
    process.exit(1);
  }

  writeFileSync(path, updated);
  console.log(`${file} version ${current} -> ${version}`);
}

// Cursor doesn't read .claude-plugin/, so it gets the same manifest under its own name.
const cursorPath = join(repo, ".cursor-plugin", "plugin.json");
const claudeManifest = readFileSync(join(repo, ".claude-plugin", "plugin.json"), "utf8");
let cursorManifest = "";
try {
  cursorManifest = readFileSync(cursorPath, "utf8");
} catch {}

if (cursorManifest === claudeManifest) {
  console.log(".cursor-plugin/plugin.json matches .claude-plugin/plugin.json");
} else if (check) {
  console.error(
    ".cursor-plugin/plugin.json differs from .claude-plugin/plugin.json. Run `node scripts/sync-plugin-version.mjs`.",
  );
  failed = true;
} else {
  mkdirSync(dirname(cursorPath), { recursive: true });
  writeFileSync(cursorPath, claudeManifest);
  console.log(".cursor-plugin/plugin.json written from .claude-plugin/plugin.json");
}

if (failed) process.exit(1);
