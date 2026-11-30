import { readFileSync, writeFileSync } from "node:fs";

export type ExistingValue =
  | { found: false }
  | { found: true; value: string }
  /** A line exists, but its quoting can't be decoded safely. */
  | { found: true; value: undefined };

const SQ_ESCAPE = "'\\''";

/**
 * The current value of `key` in the dotenv file at `path`, with `upsertEnv`'s
 * single quotes or a plain double-quoted value undone. A double-quoted value
 * holding escapes, `$` or `"` is reported as undecodable rather than guessed.
 */
export function readEnvValue(path: string, key: string): ExistingValue {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { found: false };
  }
  const prefix = `${key}=`;
  const line = text
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.startsWith(prefix))
    .at(-1);
  if (line === undefined) return { found: false };
  let value = line.slice(prefix.length);
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    value = value.slice(1, -1).split(SQ_ESCAPE).join("'");
  } else if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1);
    if (/[\\$"]/.test(value)) return { found: true, value: undefined };
  }
  return { found: true, value };
}

/**
 * Upserts `KEY='VALUE'` into the dotenv file at `path`, replacing every
 * existing `KEY=` line. Idempotent. Creates the file at mode 0600; an existing
 * file keeps its mode, and a symlink is written through, not replaced.
 */
export function upsertEnv(path: string, key: string, value: string): void {
  let existing = "";
  try {
    existing = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    writeFileSync(path, "", { mode: 0o600, flag: "wx" });
  }
  const lines = existing === "" ? [] : existing.replace(/\n$/, "").split("\n");
  const kept = lines.filter((l) => !l.startsWith(`${key}=`));
  kept.push(`${key}='${value.split("'").join(SQ_ESCAPE)}'`);
  writeFileSync(path, kept.join("\n") + "\n");
}
