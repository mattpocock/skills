import { join } from "node:path";
import { type Runner, runCommand, writeDestinations } from "./destinations.js";
import { type ExistingValue, readEnvValue } from "./env-file.js";
import type { AgentEvent, AnswerEvent, Step, StepInput } from "./protocol.js";

export type Tone = "say" | "info" | "ok" | "warn" | "user";
export type HistoryItem = { text: string; tone: Tone };

export type SessionDeps = {
  /** Opens a URL in the browser or a file in the editor; false if nothing could. */
  open: (target: string, isUrl: boolean) => boolean;
  run: Runner;
};

export type Status = "running" | "bailed" | "done";

type Stored = { value: string; secret: boolean; envPaths: string[] };

type Waiter = { resolve: (event: AgentEvent) => void; cancelled: boolean };

export type AskDefault =
  | { has: false }
  | { has: true; value: string | undefined };

/**
 * The pane's whole state, held in memory only: the step queue, the events
 * waiting for the agent, and every answer (secrets included) given so far.
 * The socket server and the Ink UI both drive it; neither holds state of its own.
 */
export class Session {
  status: Status = "running";
  paused = false;
  finishText: string | undefined;
  completed = 0;
  /** The agent has been told about the bail, so the pane may close. */
  bailDelivered = false;
  readonly history: HistoryItem[] = [];
  /** Destinations that failed, for the closing summary. */
  readonly todo: string[] = [];
  readonly written: string[] = [];
  /** Bumped on every change, for `useSyncExternalStore`. */
  version = 0;

  private steps: Step[] = [];
  private events: AgentEvent[] = [];
  private waiters: Waiter[] = [];
  private values = new Map<string, Stored>();
  private listeners = new Set<() => void>();
  private counter = 0;
  private openedId: string | undefined;
  private openFailed = new Set<string>();
  private defaults = new Map<string, AskDefault>();
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly deps: SessionDeps = { open: () => false, run: runCommand }) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private notify(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** The step on screen, if any: none while paused, ended, or the queue is empty. */
  current(): Step | undefined {
    if (this.status !== "running" || this.paused) return undefined;
    return this.steps[0];
  }

  queued(): number {
    return this.steps.length;
  }

  didOpenFail(id: string): boolean {
    return this.openFailed.has(id);
  }

  enqueue(input: StepInput): { id: string; position: number } {
    this.assertRunning();
    const id = `s${++this.counter}`;
    this.steps.push({ ...input, id } as Step);
    this.paused = false;
    const position = this.steps.length;
    this.settle();
    return { id, position };
  }

  /** Drops queued steps the user hasn't seen. While paused, that is all of them. */
  clear(): number {
    this.assertRunning();
    const keep = this.paused ? 0 : Math.min(1, this.steps.length);
    const count = this.steps.length - keep;
    this.steps = this.steps.slice(0, keep);
    this.paused = false;
    this.settle();
    return count;
  }

  /** Sends the agent a message and pauses the queue until it queues or clears. */
  message(text: string): void {
    if (this.status !== "running") return;
    const during = this.current()?.id;
    this.paused = true;
    this.history.push({ text: `you: ${text}`, tone: "user" });
    this.push({ type: "message", text, ...(during ? { during } : {}) });
    this.notify();
  }

  bail(): void {
    if (this.status !== "running") return;
    this.status = "bailed";
    this.push({ type: "bail" });
    this.notify();
  }

  finish(text?: string): void {
    this.assertRunning();
    this.status = "done";
    this.finishText = text;
    for (const waiter of this.waiters.splice(0)) {
      if (!waiter.cancelled) waiter.resolve({ type: "done" });
    }
    this.notify();
  }

  markBailDelivered(): void {
    if (this.bailDelivered) return;
    this.bailDelivered = true;
    this.notify();
  }

  /** The next event for the agent. Cancel it if the agent hangs up first. */
  wait(): { event: Promise<AgentEvent>; cancel: () => void } {
    const queued = this.events.shift();
    if (queued) return { event: Promise.resolve(queued), cancel: () => {} };
    if (this.status === "bailed") {
      return { event: Promise.resolve({ type: "bail" }), cancel: () => {} };
    }
    let waiter!: Waiter;
    const event = new Promise<AgentEvent>((resolve) => {
      waiter = { resolve, cancelled: false };
    });
    this.waiters.push(waiter);
    return { event, cancel: () => (waiter.cancelled = true) };
  }

  /** Puts back an event the agent hung up before receiving. */
  requeue(event: AgentEvent): void {
    this.events.unshift(event);
  }

  /** Resolves once every answer so far has reached its destinations. */
  idle(): Promise<void> {
    return this.chain;
  }

  /** The `.env` value an `ask` offers as its default (Enter keeps it). */
  askDefault(step: Extract<Step, { kind: "ask" }>): AskDefault {
    const cached = this.defaults.get(step.id);
    if (cached) return cached;
    const paths = step.to.flatMap((d) => (d.kind === "env" ? [d.path] : []));
    if (paths.length === 0) paths.push(join(step.cwd, ".env"));
    let found: AskDefault = { has: false };
    for (const path of paths) {
      const existing: ExistingValue = readEnvValue(path, step.key);
      if (existing.found) {
        found = { has: true, value: existing.value };
        break;
      }
    }
    this.defaults.set(step.id, found);
    return found;
  }

  /**
   * Answers the step on screen. `ask` takes the typed text (empty keeps the
   * default), `choose` the 0-based index, `confirm` a boolean, `open` nothing.
   * Returns once the answer has been written and its event queued.
   */
  answer(id: string, input?: string | number | boolean): Promise<void> {
    const step = this.current();
    if (!step || step.id !== id) return Promise.resolve();
    let event: AnswerEvent = { type: "answer", id };
    let write: (() => Promise<void>) | undefined;

    switch (step.kind) {
      case "say":
        return Promise.resolve();
      case "open":
        this.history.push({ text: `opened ${step.target}`, tone: "info" });
        break;
      case "confirm": {
        const yes = input === true;
        event = { ...event, value: yes };
        this.history.push({ text: `${step.prompt} ${yes ? "yes" : "no"}`, tone: "info" });
        break;
      }
      case "choose": {
        const index = typeof input === "number" ? input : -1;
        const option = step.options[index];
        if (option === undefined) return Promise.resolve();
        event = { ...event, value: option, index };
        this.history.push({ text: `${step.prompt} ${option}`, tone: "info" });
        break;
      }
      case "ask": {
        const typed = typeof input === "string" ? input : "";
        const fallback = this.askDefault(step);
        if (typed === "" && !fallback.has) return Promise.resolve();
        const keep = typed === "";
        const value = keep ? (fallback.has ? fallback.value : undefined) : typed;
        event = { ...event, key: step.key, ...(keep ? { kept: true } : {}) };
        if (step.secret) event.set = true;
        else if (value !== undefined) event.value = value;
        write = () => this.store(step, value, keep, event);
        break;
      }
    }

    this.steps.shift();
    this.completed++;
    this.settle();
    const done = this.chain.then(async () => {
      if (write) await write();
      this.push(event);
      this.notify();
    });
    this.chain = done;
    return done;
  }

  /** Values for `exec`: from memory first, then the `.env` files they went to. */
  resolveEnv(keys: string[], cwd: string): Record<string, string> {
    return this.resolveEnvForExec(keys, cwd).env;
  }

  /**
   * `resolveEnv`, plus the values `exec` must mask: every secret, and every
   * value read back from a file, since the pane can't tell whether it is one.
   */
  resolveEnvForExec(keys: string[], cwd: string): { env: Record<string, string>; masked: string[] } {
    const env: Record<string, string> = {};
    const masked: string[] = [];
    for (const key of keys) {
      const stored = this.values.get(key);
      if (stored) {
        env[key] = stored.value;
        if (stored.secret) masked.push(stored.value);
        continue;
      }
      const paths = [...new Set([...this.envPathsFor(key), join(cwd, ".env")])];
      const found = paths
        .map((p) => readEnvValue(p, key))
        .find((v): v is { found: true; value: string } => v.found && v.value !== undefined);
      if (!found) throw new Error(`no value for ${key}: ask for it first`);
      env[key] = found.value;
      masked.push(found.value);
    }
    return { env, masked };
  }

  /** Every secret answered this session, for redaction. */
  secretValues(): string[] {
    return [...this.values.values()].filter((v) => v.secret).map((v) => v.value);
  }

  note(text: string, tone: Tone = "info"): void {
    this.history.push({ text, tone });
    this.notify();
  }

  private envPathsFor(key: string): string[] {
    return this.values.get(key)?.envPaths ?? [];
  }

  private async store(
    step: Extract<Step, { kind: "ask" }>,
    value: string | undefined,
    keep: boolean,
    event: AnswerEvent,
  ): Promise<void> {
    const envPaths = step.to.flatMap((d) => (d.kind === "env" ? [d.path] : []));
    if (value === undefined) {
      // Kept an undecodable .env line: leave every file alone, and say what
      // couldn't be copied elsewhere.
      const failed = step.to
        .filter((d) => d.kind !== "env")
        .map((d) => ({ to: d.label, error: "kept an existing .env value that can't be decoded" }));
      if (failed.length) event.failed = failed;
      this.history.push({ text: `${step.key} kept as is`, tone: "ok" });
      return;
    }
    this.values.set(step.key, { value, secret: step.secret, envPaths });
    const targets = keep ? step.to.filter((d) => d.kind !== "env") : step.to;
    const { wrote, failed } = await writeDestinations(step.key, value, targets, step.cwd, this.deps.run);
    if (wrote.length) event.wrote = wrote;
    if (failed.length) event.failed = failed;
    const where = wrote.length ? ` -> ${wrote.join(", ")}` : keep ? " kept" : "";
    this.history.push({ text: `${step.key}${where}`, tone: "ok" });
    if (wrote.length) this.written.push(`${step.key} -> ${wrote.join(", ")}`);
    for (const f of failed) {
      this.history.push({ text: `${step.key} not written to ${f.to}: ${f.error}`, tone: "warn" });
      this.todo.push(`${step.key} to ${f.to}`);
    }
  }

  private push(event: AgentEvent): void {
    while (this.waiters.length) {
      const waiter = this.waiters.shift()!;
      if (waiter.cancelled) continue;
      waiter.resolve(event);
      return;
    }
    this.events.push(event);
  }

  /** Runs `say` steps straight into the history and opens a newly shown `open`. */
  private settle(): void {
    let head = this.current();
    while (head?.kind === "say") {
      this.history.push({ text: head.text, tone: "say" });
      this.steps.shift();
      this.completed++;
      head = this.current();
    }
    if (head?.kind === "open" && this.openedId !== head.id) {
      this.openedId = head.id;
      const { id, target, isUrl } = head;
      // Deferred, so a terminal editor never blocks the agent's request.
      setImmediate(() => {
        if (!this.deps.open(target, isUrl)) {
          this.openFailed.add(id);
          this.notify();
        }
      });
    }
    this.notify();
  }

  private assertRunning(): void {
    if (this.status === "bailed") {
      this.markBailDelivered();
      throw new Error("the user bailed out of the wizard");
    }
    if (this.status === "done") throw new Error("the wizard has finished");
  }
}
