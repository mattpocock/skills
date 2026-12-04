import { spawn } from "node:child_process";
import { upsertEnv } from "./env-file.js";
import type { Destination } from "./protocol.js";
import { redact } from "./redact.js";

export type RunResult = { code: number; stderr: string };

/** Runs a command with `input` on stdin. Injectable so tests never call `gh`. */
export type Runner = (
  cmd: string,
  args: string[],
  options: { cwd: string; input: string },
) => Promise<RunResult>;

export const runCommand: Runner = (cmd, args, { cwd, input }) =>
  new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (error) => resolve({ code: 127, stderr: error.message }));
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });

export type WriteResult = {
  wrote: string[];
  failed: { to: string; error: string }[];
};

/** Writes one answer to each destination, in order. Never throws. */
export async function writeDestinations(
  key: string,
  value: string,
  to: Destination[],
  cwd: string,
  run: Runner,
): Promise<WriteResult> {
  const result: WriteResult = { wrote: [], failed: [] };
  for (const dest of to) {
    try {
      if (dest.kind === "env") {
        upsertEnv(dest.path, key, value);
      } else {
        const sub = dest.kind === "gh-secret" ? "secret" : "variable";
        const { code, stderr } = await run("gh", [sub, "set", key], { cwd, input: value });
        if (code !== 0) {
          const detail = redact(stderr.trim(), [value]) || `exit ${code}`;
          throw new Error(`gh ${sub} set ${key} failed: ${detail}`);
        }
      }
      result.wrote.push(dest.label);
    } catch (error) {
      result.failed.push({ to: dest.label, error: redact((error as Error).message, [value]) });
    }
  }
  return result;
}
