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
  const [command, ...args] = request.cmd;
  if (!command) {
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
  const secrets = [...masked, ...session.secretValues()];
  const out = new Redactor(secrets);
  const err = new Redactor(secrets);
  const label = request.cmd.join(" ");
  session.note(`running ${label}`);

  const code = await new Promise<number>((resolve) => {
    const child = spawn(command, args, {
      cwd: request.cwd,
      env: { ...process.env, ...injected },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.setEncoding("utf8").on("data", (d: string) => emit("stdout", out.push(d)));
    child.stderr.setEncoding("utf8").on("data", (d: string) => emit("stderr", err.push(d)));
    child.on("error", (error) => {
      emit("stderr", `${error.message}\n`);
      resolve(127);
    });
    child.on("close", (exit, signal) => {
      emit("stdout", out.flush());
      emit("stderr", err.flush());
      resolve(exit ?? (signal ? 128 : 1));
    });
  });

  session.note(`${label} exited ${code}`, code === 0 ? "ok" : "warn");
  send({ type: "exit", code });
  return code;

  function emit(stream: "stdout" | "stderr", data: string): void {
    if (data) send({ type: stream, data });
  }
}
