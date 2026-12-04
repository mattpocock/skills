import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The git toplevel of `cwd`, else `cwd` itself. Both panes must agree on it. */
export function repoRoot(cwd: string = process.cwd()): string {
  try {
    const out = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (out) return out;
  } catch {
    // Not a git repo, or git is missing: fall back to the directory itself.
  }
  try {
    return realpathSync(cwd);
  } catch {
    return cwd;
  }
}

/**
 * Where the pane listens for this repo: a Unix socket in the temp dir, or a
 * named pipe on Windows. `WIZARD_SOCKET` overrides it (used by the tests).
 */
export function socketPathFor(
  root: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (env.WIZARD_SOCKET) return env.WIZARD_SOCKET;
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 16);
  if (platform === "win32") return `\\\\.\\pipe\\ai-hero-wizard-${hash}`;
  return join(tmpdir(), `ai-hero-wizard-${hash}.sock`);
}
