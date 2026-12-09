import { appendFileSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Reply, Request } from "./protocol.js";
import type { Session } from "./session.js";

/**
 * Steps queued before the pane opens wait in a spool file next to the socket,
 * one request per line. The pane replays it on start, in order, so the ids
 * handed out here (`s1`, `s2`, ...) are the ones the session gives them.
 */
export function spoolPathFor(socketPath: string): string {
  if (!socketPath.startsWith("\\\\")) return `${socketPath}.queue`;
  return join(tmpdir(), `${socketPath.split("\\").pop()}.queue`);
}

type Spooled = Extract<Request, { verb: "enqueue" | "title" }>;

function read(path: string): Spooled[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Spooled);
}

/**
 * Queues a request for the pane that isn't open yet and returns the reply
 * the pane would have sent. `title` starts a fresh spool, so a plan left
 * over from an earlier session never leaks into this one. `clear` empties it.
 */
export function spool(path: string, req: Request): Reply | undefined {
  switch (req.verb) {
    case "title":
      writeFileSync(path, `${JSON.stringify(req)}\n`, { mode: 0o600 });
      return { type: "titled", title: req.text.trim() };
    case "enqueue": {
      appendFileSync(path, `${JSON.stringify(req)}\n`, { mode: 0o600 });
      const count = read(path).filter((r) => r.verb === "enqueue").length;
      return { type: "queued", id: `s${count}`, position: count };
    }
    case "clear": {
      const count = read(path).filter((r) => r.verb === "enqueue").length;
      remove(path);
      return { type: "cleared", count };
    }
    default:
      return undefined;
  }
}

/** Replays spooled requests from line `from` on; returns how many lines it has now applied. */
export function replaySpool(session: Session, path: string, from = 0): number {
  const requests = read(path);
  for (const req of requests.slice(from)) {
    if (req.verb === "title") session.setTitle(req.text);
    else session.enqueue(req.step);
  }
  return Math.max(from, requests.length);
}

export function remove(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone.
  }
}
