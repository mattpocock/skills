import type { Socket } from "node:net";

/** Where an `ask` answer is written the moment it is given. */
export type Destination =
  | { kind: "env"; path: string; label: string }
  | { kind: "gh-secret"; label: "gh-secret" }
  | { kind: "gh-var"; label: "gh-var" };

export type StepInput =
  | { kind: "say"; text: string }
  | { kind: "open"; target: string; isUrl: boolean }
  | {
      kind: "ask";
      key: string;
      prompt: string;
      secret: boolean;
      to: Destination[];
      cwd: string;
    }
  | { kind: "choose"; prompt: string; options: string[] }
  | { kind: "confirm"; prompt: string }
  | { kind: "run"; env: string[]; cmd: string[]; cwd: string; auto?: true };

export type Step = StepInput & { id: string };

export type Request =
  | { verb: "enqueue"; step: StepInput }
  | { verb: "wait" }
  | { verb: "exec"; env: string[]; cmd: string[]; cwd: string }
  | { verb: "clear" }
  | { verb: "title"; text: string }
  | { verb: "done"; text?: string };

export type AnswerEvent = {
  type: "answer";
  id: string;
  key?: string;
  /** Omitted for secrets (see `set`) and for `open`. */
  value?: string | boolean;
  /** For `choose`: the 0-based index of the picked option. */
  index?: number;
  /** For secrets: a value was given, and it stays in the pane. */
  set?: true;
  /** The user kept the existing `.env` value. */
  kept?: true;
  wrote?: string[];
  failed?: { to: string; error: string }[];
};

export type AgentEvent =
  | AnswerEvent
  | { type: "message"; text: string; during?: string }
  /** A queued `run` finished. A non-zero `code` pauses the queue until the agent re-plans. */
  | { type: "ran"; id: string; code: number; output: string }
  | { type: "bail" }
  | { type: "done" };

export type Reply =
  | { type: "queued"; id: string; position: number }
  | { type: "event"; event: AgentEvent }
  | { type: "stdout" | "stderr"; data: string }
  | { type: "exit"; code: number }
  | { type: "cleared"; count: number }
  | { type: "titled"; title: string }
  | { type: "done" }
  | { type: "error"; message: string };

/** Calls `onLine` with each parsed newline-delimited JSON message on `socket`. */
export function readLines(socket: Socket, onLine: (value: unknown) => void): void {
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (line.trim() === "") continue;
      onLine(JSON.parse(line));
    }
  });
}

export function writeLine(socket: Socket, value: Reply | Request): void {
  socket.write(JSON.stringify(value) + "\n");
}
