import { chmodSync, existsSync, unlinkSync } from "node:fs";
import { connect, createServer, type Server, type Socket } from "node:net";
import { runExec } from "./exec.js";
import { type Reply, type Request, readLines, writeLine } from "./protocol.js";
import type { Session } from "./session.js";
import { remove, replaySpool, spoolPathFor } from "./spool.js";

export class PaneAlreadyRunningError extends Error {
  constructor() {
    super("a wizard pane is already running for this repo");
  }
}

export type PaneServer = { close: () => Promise<void> };

/**
 * Listens on `socketPath` (mode 0600) and serves agent requests against
 * `session`. A socket file left by a crashed pane is removed; a live one is
 * an error. Steps the agent queued before the pane opened are replayed first.
 */
export async function startServer(session: Session, socketPath: string): Promise<PaneServer> {
  const spoolPath = spoolPathFor(socketPath);
  const isPipe = socketPath.startsWith("\\\\");
  if (!isPipe && existsSync(socketPath)) {
    if (await isLive(socketPath)) throw new PaneAlreadyRunningError();
    unlinkSync(socketPath);
  }

  // Replay before listening, so the agent's next step gets the next id.
  const replayed = replaySpool(session, spoolPath);

  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let handled = false;
    readLines(socket, (value) => {
      if (handled) return;
      handled = true;
      handle(session, value as Request, socket);
    });
  });

  const previous = process.umask(0o077);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(socketPath, () => resolve());
    });
  } finally {
    process.umask(previous);
  }
  if (!isPipe) chmodSync(socketPath, 0o600);
  // Pick up anything spooled while the server was starting, then drop the file.
  replaySpool(session, spoolPath, replayed);
  remove(spoolPath);

  return {
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
        if (!isPipe) {
          try {
            unlinkSync(socketPath);
          } catch {
            // Already gone.
          }
        }
      }),
  };
}

function handle(session: Session, request: Request, socket: Socket): void {
  const reply = (r: Reply) => writeLine(socket, r);
  const fail = (error: unknown) => {
    reply({ type: "error", message: (error as Error).message });
    socket.end();
  };

  try {
    switch (request.verb) {
      case "enqueue": {
        const { id, position } = session.enqueue(request.step);
        reply({ type: "queued", id, position });
        socket.end();
        return;
      }
      case "clear": {
        reply({ type: "cleared", count: session.clear() });
        socket.end();
        return;
      }
      case "title": {
        session.setTitle(request.text);
        reply({ type: "titled", title: session.title });
        socket.end();
        return;
      }
      case "done": {
        session.finish(request.text);
        reply({ type: "done" });
        socket.end();
        return;
      }
      case "wait": {
        const pending = session.wait();
        socket.on("close", pending.cancel);
        void pending.event.then((event) => {
          if (socket.destroyed || !socket.writable) {
            session.requeue(event);
            return;
          }
          reply({ type: "event", event });
          socket.end();
          if (event.type === "bail") session.markBailDelivered();
        });
        return;
      }
      case "exec": {
        if (session.status === "bailed") session.markBailDelivered();
        if (session.status !== "running") throw new Error(`the wizard is ${session.status}`);
        void runExec(session, request, reply).then(() => socket.end(), fail);
        return;
      }
      default:
        throw new Error(`unknown request: ${JSON.stringify(request)}`);
    }
  } catch (error) {
    fail(error);
  }
}

function isLive(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = connect(socketPath);
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
}
