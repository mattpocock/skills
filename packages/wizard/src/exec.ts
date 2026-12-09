import { spawn } from "node:child_process";
import type { Reply } from "./protocol.js";
import { Redactor } from "./redact.js";
import type { Session } from "./session.js";

/**
 * Runs `cmd` in the pane process with the named answers injected as env vars,
 * streaming its output back with every secret value replaced by `***`.
 * Resolves with the exit code.
 */
export async function runExec(
  session: Session,
  request: { env: string[]; cmd: string[]; cwd: string },
  send: (reply: Reply) => void,
): Promise<number> {
  await session.idle();
  if (request.cmd.length === 0) {
    send({ type: "error", message: "exec needs a command after --" });
    return 2;
  }
  let injected: Record<string, string>;
  let masked: string[];
  try {
    ({ env: injected, masked } = session.resolveEnvForExec(request.env, request.cwd));
  } catch (error) {
    send({ type: "error", message: (error as Error).message });
    return 2;
  }
  const label = request.cmd.join(" ");
  session.note(`running ${label}`);
  const code = await spawnMasked(request.cmd, request.cwd, injected, [...masked, ...session.secretValues()], (stream, data) =>
    emit(stream, data),
  ).done;

  session.note(`${label} exited ${code}`, code === 0 ? "ok" : "warn");
  send({ type: "exit", code });
  return code;

  function emit(stream: "stdout" | "stderr", data: string): void {
    if (data) send({ type: stream, data });
  }
}

/**
 * Spawns `cmd` with `env` added, passing each chunk of output on with every
 * value in `secrets` replaced by `***`. `done` resolves with the exit code.
 * With `merged`, both streams share one redactor and arrive as "stdout", so
 * text held back to catch a split secret can't land out of order.
 */
export function spawnMasked(
  cmd: string[],
  cwd: string,
  env: Record<string, string>,
  secrets: string[],
  onData: (stream: "stdout" | "stderr", data: string) => void,
  merged = false,
): { done: Promise<number>; kill: () => void } {
  const [command, ...args] = cmd;
  const out = new Redactor(secrets);
  const err = merged ? out : new Redactor(secrets);
  const emit = (stream: "stdout" | "stderr", data: string) => {
    if (data) onData(stream, data);
  };
  let kill = () => {};
  const done = new Promise<number>((resolve) => {
    const child = spawn(command!, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    kill = () => void child.kill();
    child.stdout.setEncoding("utf8").on("data", (d: string) => emit("stdout", out.push(d)));
    child.stderr.setEncoding("utf8").on("data", (d: string) => emit(merged ? "stdout" : "stderr", err.push(d)));
    child.on("error", (error) => {
      emit("stderr", `${error.message}\n`);
      resolve(127);
    });
    child.on("close", (exit, signal) => {
      emit("stdout", out.flush());
      if (!merged) emit("stderr", err.flush());
      resolve(exit ?? (signal ? 128 : 1));
    });
  });
  return { done, kill };
}
