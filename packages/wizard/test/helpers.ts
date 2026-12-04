import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
import type { Runner } from "../src/destinations.js";
import type { Request } from "../src/protocol.js";
import { Session } from "../src/session.js";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "wizard-test-"));
  dirs.push(dir);
  return dir;
}

export type Call = { cmd: string; args: string[]; input: string };

export function fakeSession(opts: { open?: boolean; ghCode?: number } = {}) {
  const calls: Call[] = [];
  const opened: string[] = [];
  const run: Runner = async (cmd, args, { input }) => {
    calls.push({ cmd, args, input });
    return { code: opts.ghCode ?? 0, stderr: opts.ghCode ? `bad token ${input}` : "" };
  };
  const session = new Session({
    open: (target) => {
      opened.push(target);
      return opts.open ?? true;
    },
    run,
  });
  return { session, calls, opened };
}

/** Sends one request over a raw socket and returns every byte the pane sent back. */
export function rawRequest(socketPath: string, req: Request): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(socketPath);
    let data = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(JSON.stringify(req) + "\n"));
    socket.on("data", (d: string) => (data += d));
    socket.on("error", reject);
    socket.on("close", () => resolve(data));
  });
}

export const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
