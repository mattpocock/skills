import { connect } from "node:net";
import { type Reply, type Request, readLines, writeLine } from "./protocol.js";

export const NO_PANE_MESSAGE =
  "no wizard pane running: ask the user to run `npx @ai-hero/wizard` in a second terminal";

export class NoPaneError extends Error {
  constructor() {
    super(NO_PANE_MESSAGE);
  }
}

/**
 * Sends one request to the pane and calls `onReply` with each reply until the
 * pane hangs up. Rejects with `NoPaneError` when nothing is listening.
 */
export function request(
  socketPath: string,
  req: Request,
  onReply: (reply: Reply) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect(socketPath);
    let connected = false;
    let finished = false;
    socket.once("connect", () => {
      connected = true;
      writeLine(socket, req);
    });
    readLines(socket, (value) => {
      const reply = value as Reply;
      if (reply.type === "event" || reply.type === "exit" || reply.type === "error" ||
          reply.type === "queued" || reply.type === "cleared" || reply.type === "titled" ||
          reply.type === "done") {
        finished = true;
      }
      onReply(reply);
    });
    socket.once("error", (error: NodeJS.ErrnoException) => {
      if (!connected && ["ENOENT", "ECONNREFUSED", "ENOTSOCK"].includes(error.code ?? "")) {
        reject(new NoPaneError());
      } else {
        reject(error);
      }
    });
    socket.once("close", () => {
      if (finished) resolve();
      else if (connected) reject(new Error("the wizard pane closed before replying"));
    });
  });
}
