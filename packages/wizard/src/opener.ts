import { spawn, spawnSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

/** Whether `cmd` is an executable on PATH. */
export function commandExists(cmd: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const exts = process.platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      try {
        accessSync(join(dir, cmd + ext), constants.X_OK);
        return true;
      } catch {
        // Keep looking.
      }
    }
  }
  return false;
}

function detached(cmd: string, args: string[]): boolean {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Opens a URL (or a file) with the OS opener, WSL included. */
export function openWithOs(target: string): boolean {
  if (process.platform === "win32") return detached("explorer.exe", [target]);
  for (const opener of ["wslview", "explorer.exe", "xdg-open", "open"]) {
    if (commandExists(opener)) return detached(opener, [target]);
  }
  return false;
}

function shellQuote(value: string): string {
  if (process.platform === "win32") return `"${value.replace(/"/g, '""')}"`;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * Opens a file in `$VISUAL` / `$EDITOR` (which may be a terminal editor, so it
 * gets the terminal until it exits), else VS Code, else the OS opener.
 */
export function openFile(path: string): boolean {
  const editor = process.env.VISUAL || process.env.EDITOR;
  if (editor) {
    const result = spawnSync(`${editor} ${shellQuote(path)}`, { shell: true, stdio: "inherit" });
    return result.status === 0;
  }
  if (commandExists("code")) return detached("code", [path]);
  return openWithOs(path);
}

export function openTarget(target: string, isUrl: boolean): boolean {
  return isUrl ? openWithOs(target) : openFile(target);
}
