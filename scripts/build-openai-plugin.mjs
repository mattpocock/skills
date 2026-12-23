#!/usr/bin/env node
// Builds dist/openai-plugin.zip, the archive to upload at
// https://platform.openai.com/plugins (Create plugin, Skills only).
// OpenAI wants each skill at skills/<name>/SKILL.md, so the promoted skills
// lose their bucket folder. Their portal converts the Claude manifest itself.
// Builds from HEAD, or from a ref: `npm run build-openai-plugin -- v1.3.2`.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "dist", "openai-plugin.zip");
const ref = process.argv[2] ?? "HEAD";
const temp = mkdtempSync(join(tmpdir(), "openai-plugin-"));

// A throwaway index, so the archive is laid out without touching the checkout.
const git = (args, input) =>
  execFileSync("git", args, {
    cwd: repo,
    input,
    encoding: "utf8",
    env: { ...process.env, GIT_INDEX_FILE: join(temp, "index") },
  }).trim();

try {
  const { skills, ...manifest } = JSON.parse(git(["show", `${ref}:.claude-plugin/plugin.json`]));

  // Without a `skills` field, every folder in skills/ is a skill.
  const blob = git(["hash-object", "-w", "--stdin"], `${JSON.stringify(manifest, null, 2)}\n`);
  git(["update-index", "--add", "--cacheinfo", `100644,${blob},.claude-plugin/plugin.json`]);

  const license = git(["rev-parse", `${ref}:LICENSE`]);
  git(["update-index", "--add", "--cacheinfo", `100644,${license},LICENSE`]);

  for (const skill of skills) {
    const source = skill.replace(/^\.\//, "");
    git(["read-tree", `--prefix=skills/${basename(source)}/`, `${ref}:${source}`]);
  }

  mkdirSync(dirname(out), { recursive: true });
  git(["archive", "--format=zip", `--output=${out}`, git(["write-tree"])]);
  console.log(`${out}: ${manifest.name} ${manifest.version}, ${skills.length} skills`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
