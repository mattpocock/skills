import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { NoPaneError, request } from "./client.js";
import { repoRoot, socketPathFor } from "./paths.js";
import type { Destination, Reply, Request, StepInput } from "./protocol.js";
import { spool, spoolPathFor } from "./spool.js";

const USAGE = `wizard: walk a human through the steps only they can take.

The human runs it with no arguments, in a second terminal pane:
  npx @ai-hero/wizard@1

The agent drives that pane with verbs (each queues a step and prints JSON;
with no pane open yet, steps wait for it):
  wizard say "<text>"                       an instruction line
  wizard open <url|path>                    open a URL or file, wait for Enter
  wizard ask KEY "<prompt>" [--secret] [--to .env|gh-secret|gh-var]...
                                            a typed answer, written to each --to
  wizard choose "<prompt>" <option>...      pick one with the arrows or a number
                                            (2 to 9 options)
  wizard confirm "<question>"               Yes / No, No selected
  wizard run [--env KEY]... [--auto] -- <cmd...>
                                            show cmd and run it when the user
                                            presses Enter (--auto: at once),
                                            secrets printed as ***; exit 0
                                            moves on, anything else pauses

Agent-only verbs:
  wizard title "<text>"                     name the session in the pane's header
                                            (shown at once; with no pane open,
                                            starts a fresh plan)
  wizard wait                               block for the next event, print it
                                            (waits for the pane to open first)
  wizard exec --env KEY [--env KEY]... -- <cmd...>
                                            run cmd in the pane with answers
                                            injected, secrets printed as ***
  wizard clear                              drop queued steps not yet shown
  wizard done ["<message>"]                 show the finish screen, close the pane
`;

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

class UsageError extends Error {}

export function parse(argv: string[], cwd: string): Request | "pane" | "help" | "version" {
  const [verb, ...rest] = argv;
  switch (verb) {
    case undefined:
      return "pane";
    case "-h":
    case "--help":
    case "help":
      return "help";
    case "-v":
    case "--version":
      return "version";
    case "say":
      return enqueue({ kind: "say", text: need(rest.join(" "), "say needs some text") });
    case "open": {
      const target = need(rest[0], "open needs a URL or a path");
      const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(target);
      return enqueue({ kind: "open", target: isUrl ? target : resolve(cwd, target), isUrl });
    }
    case "ask":
      return enqueue(parseAsk(rest, cwd));
    case "choose": {
      const [prompt, ...options] = rest;
      need(prompt, "choose needs a prompt and options");
      if (options.length < 2 || options.length > 9) {
        throw new UsageError("choose needs between 2 and 9 options");
      }
      return enqueue({ kind: "choose", prompt: prompt!, options });
    }
    case "confirm":
      return enqueue({ kind: "confirm", prompt: need(rest.join(" "), "confirm needs a question") });
    case "title":
      return { verb: "title", text: need(rest.join(" ").trim(), "title needs some text") };
    case "wait":
      return { verb: "wait" };
    case "clear":
      return { verb: "clear" };
    case "done":
      return rest.length ? { verb: "done", text: rest.join(" ") } : { verb: "done" };
    case "exec":
      return { verb: "exec", ...parseCommand("exec", rest), cwd };
    case "run":
      {
      const auto = rest.indexOf("--auto");
      const dash = rest.indexOf("--");
      const flagged = auto !== -1 && (dash === -1 || auto < dash);
      const args = flagged ? rest.filter((_, i) => i !== auto) : rest;
      return enqueue({ kind: "run", ...parseCommand("run", args), cwd, ...(flagged ? { auto: true as const } : {}) });
    }
    default:
      throw new UsageError(`unknown verb: ${verb}`);
  }
}

function enqueue(step: StepInput): Request {
  return { verb: "enqueue", step };
}

function need<T>(value: T | undefined, message: string): T {
  if (value === undefined || value === "") throw new UsageError(message);
  return value;
}

function parseAsk(args: string[], cwd: string): StepInput {
  const positional: string[] = [];
  const to: Destination[] = [];
  let secret = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--secret") secret = true;
    else if (arg === "--to") to.push(destination(need(args[++i], "--to needs a destination"), cwd));
    else if (arg.startsWith("--to=")) to.push(destination(arg.slice(5), cwd));
    else positional.push(arg);
  }
  const [key, ...prompt] = positional;
  if (!key || !KEY_PATTERN.test(key)) {
    throw new UsageError("ask needs a KEY (letters, digits and _) and a prompt");
  }
  return { kind: "ask", key, prompt: need(prompt.join(" "), "ask needs a prompt"), secret, to, cwd };
}

function destination(value: string, cwd: string): Destination {
  if (value === "gh-secret") return { kind: "gh-secret", label: "gh-secret" };
  if (value === "gh-var") return { kind: "gh-var", label: "gh-var" };
  const name = basename(value);
  if (name.startsWith(".env") || name.endsWith(".env")) {
    return { kind: "env", path: resolve(cwd, value), label: value };
  }
  throw new UsageError(`--to takes a .env file, gh-secret or gh-var, not ${value}`);
}

function parseCommand(verb: string, args: string[]): { env: string[]; cmd: string[] } {
  const env: string[] = [];
  let i = 0;
  for (; i < args.length && args[i] !== "--"; i++) {
    if (args[i] === "--env") {
      const key = need(args[++i], "--env needs a KEY");
      if (!KEY_PATTERN.test(key)) throw new UsageError(`not a KEY: ${key}`);
      env.push(key);
    } else {
      throw new UsageError(`${verb}: unexpected ${args[i]} (put the command after --)`);
    }
  }
  const cmd = args.slice(i + 1);
  if (cmd.length === 0) throw new UsageError(`${verb} needs a command after --`);
  return { env, cmd };
}

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return pkg.version as string;
}

export async function main(argv: string[]): Promise<number> {
  const cwd = process.cwd();
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv, cwd);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (parsed === "help") {
    process.stdout.write(USAGE);
    return 0;
  }
  if (parsed === "version") {
    process.stdout.write(`${version()}\n`);
    return 0;
  }

  const socketPath = socketPathFor(repoRoot(cwd));
  if (parsed === "pane") {
    const { runPane } = await import("./pane.js");
    return runPane(socketPath);
  }

  let code = 0;
  const onReply = (reply: Reply) => {
    switch (reply.type) {
      case "stdout":
        process.stdout.write(reply.data);
        break;
      case "stderr":
        process.stderr.write(reply.data);
        break;
      case "exit":
        code = reply.code;
        break;
      case "error":
        process.stderr.write(`${reply.message}\n`);
        code = 1;
        break;
      case "event":
        process.stdout.write(`${JSON.stringify(reply.event)}\n`);
        break;
      case "queued":
        process.stdout.write(`${JSON.stringify({ id: reply.id, position: reply.position })}\n`);
        break;
      case "cleared":
        process.stdout.write(`${JSON.stringify({ cleared: reply.count })}\n`);
        break;
      case "titled":
        process.stdout.write(`${JSON.stringify({ title: reply.title })}\n`);
        break;
      case "done":
        process.stdout.write(`${JSON.stringify({ done: true })}\n`);
        break;
    }
  };
  for (;;) {
    try {
      await request(socketPath, parsed, onReply);
      return code;
    } catch (error) {
      if (!(error instanceof NoPaneError)) {
        process.stderr.write(`${(error as Error).message}\n`);
        return 1;
      }
      // No pane yet: `wait` waits for one, and steps queue up for it.
      if (parsed.verb === "wait") {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      const reply = spool(spoolPathFor(socketPath), parsed);
      if (!reply) {
        process.stderr.write(`${error.message}\n`);
        return 1;
      }
      if (reply.type !== "cleared") {
        process.stderr.write("the pane isn't open yet: queued for when the user starts it\n");
      }
      onReply(reply);
      return code;
    }
  }
}
