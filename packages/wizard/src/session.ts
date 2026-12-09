import { basename, join } from "node:path";
import { type Runner, runCommand, writeDestinations } from "./destinations.js";
import { type ExistingValue, readEnvValue } from "./env-file.js";
import { spawnMasked } from "./exec.js";
import type { AgentEvent, AnswerEvent, Destination, Step, StepInput } from "./protocol.js";

export type RunState = { output: string; code?: number };

/** How much of a `run`'s output the pane keeps, and how much its event carries. */
const MAX_RUN_OUTPUT = 64_000;
const MAX_EVENT_OUTPUT = 4_000;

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

/** Where one answer went: still writing, written, kept as it was, or failed. */
export type Badge = { label: string; state: "pending" | "ok" | "kept" | "failed" };

/** One step in the pane's timeline. `say` steps never appear: they are chat. */
export type TimelineRow = {
  id: string;
  kind: Exclude<Step["kind"], "say">;
  label: string;
  status: "done" | "current" | "queued";
  /** For answered steps: what was picked, as a few words. */
  detail?: string;
  /** A `run` that exited non-zero. */
  failed?: true;
  badges: Badge[];
};

/** One `ask` key, for the finish screen. A secret's value is never kept here. */
export type KeySummary = {
  key: string;
  secret: boolean;
  /** The non-secret value; undefined for secrets and undecodable kept values. */
  value: string | undefined;
  kept: boolean;
  badges: Badge[];
};

const DEFAULT_TITLE = "wizard";

/**
 * The pane's whole state, held in memory only: the step queue, the events
 * waiting for the agent, and every answer (secrets included) given so far.
 * The socket server and the Ink UI both drive it; neither holds state of its own.
 */
export class Session {
  status: Status = "running";
  /** Set by the agent's `title` verb, shown in the header. */
  title = DEFAULT_TITLE;
  paused = false;
  /** Why the queue is paused: the user sent a message, or a queued `run` failed. */
  pausedFor: "message" | "run" | undefined;
  /** The last queued `run` that failed, shown while the queue is paused for it. */
  failedRun: Extract<Step, { kind: "run" }> | undefined;
  finishText: string | undefined;
  completed = 0;
  /** The agent has been told about the bail, so the pane may close. */
  bailDelivered = false;
  readonly history: HistoryItem[] = [];
  /** Destinations that failed, for the closing summary. */
  readonly todo: string[] = [];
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
  private openDone = new Set<string>();
  private defaults = new Map<string, AskDefault>();
  private chain: Promise<void> = Promise.resolve();
  /** Output so far of each queued `run` that has started, and its exit code once done. */
  private runs = new Map<string, RunState>();
  private killRun: (() => void) | undefined;
  private answered: TimelineRow[] = [];
  private keys = new Map<string, KeySummary>();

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

  /** A queued `run`'s output so far, and its exit code once it has finished. */
  /** Whether a `run` on screen is still waiting for the user's Enter. */
  awaitingApproval(step: Step): boolean {
    return step.kind === "run" && !this.runs.has(step.id);
  }

  runState(id: string): RunState {
    return this.runs.get(id) ?? { output: "" };
  }

  /** Whether the opener has run for an `open` step yet, and how it went. */
  openState(id: string): "opening" | "opened" | "failed" {
    if (this.openFailed.has(id)) return "failed";
    return this.openDone.has(id) ? "opened" : "opening";
  }

  /** Every step but `say`: answered, on screen, then queued. */
  timeline(): TimelineRow[] {
    const current = this.current();
    const pending = this.steps.flatMap((step): TimelineRow[] =>
      step.kind === "say"
        ? []
        : [{ ...describe(step), status: step === current ? "current" : "queued", badges: [] }],
    );
    return [...this.answered, ...pending];
  }

  /** Answered steps against every step so far, `say` lines left out. */
  progress(): { done: number; total: number } {
    const rows = this.timeline();
    return { done: this.answered.length, total: rows.length };
  }

  /** Each `ask` key answered, in the order first asked. */
  summary(): KeySummary[] {
    return [...this.keys.values()];
  }

  setTitle(text: string): void {
    this.assertRunning();
    this.title = text.trim() || DEFAULT_TITLE;
    this.notify();
  }

  /** Opens the `open` step on screen again (the user pressed `o`). */
  reopen(id: string): void {
    const step = this.current();
    if (step?.kind !== "open" || step.id !== id) return;
    this.openDone.delete(id);
    this.openFailed.delete(id);
    this.notify();
    this.runOpener(step);
  }

  /** Deferred, so a terminal editor never blocks the agent's request. */
  private runOpener({ id, target, isUrl }: Extract<Step, { kind: "open" }>): void {
    setImmediate(() => {
      if (this.deps.open(target, isUrl)) this.openDone.add(id);
      else this.openFailed.add(id);
      this.notify();
    });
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
    this.pausedFor = "message";
    this.history.push({ text: `you: ${text}`, tone: "user" });
    this.push({ type: "message", text, ...(during ? { during } : {}) });
    this.notify();
  }

  bail(): void {
    if (this.status !== "running") return;
    this.status = "bailed";
    this.killRun?.();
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
   * default), `choose` the 0-based index, `confirm` a boolean, `open` nothing; `run` nothing,
   * and starts the command.
   * Returns once the answer has been written and its event queued.
   */
  answer(id: string, input?: string | number | boolean): Promise<void> {
    const step = this.current();
    if (!step || step.id !== id) return Promise.resolve();
    let event: AnswerEvent = { type: "answer", id };
    let write: (() => Promise<void>) | undefined;
    let detail: string | undefined;

    switch (step.kind) {
      case "say":
        return Promise.resolve();
      case "run":
        if (!this.runs.has(step.id)) {
          this.startRun(step);
          this.notify();
        }
        return Promise.resolve();
      case "open":
        this.history.push({ text: `opened ${step.target}`, tone: "info" });
        break;
      case "confirm": {
        const yes = input === true;
        event = { ...event, value: yes };
        this.history.push({ text: `${step.prompt} ${yes ? "yes" : "no"}`, tone: "info" });
        detail = yes ? "yes" : "no";
        break;
      }
      case "choose": {
        const index = typeof input === "number" ? input : -1;
        const option = step.options[index];
        if (option === undefined) return Promise.resolve();
        event = { ...event, value: option, index };
        this.history.push({ text: `${step.prompt} ${option}`, tone: "info" });
        detail = option;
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
        detail = keep ? "kept" : step.secret ? "set" : value;
        const row = this.answeredRow(step, detail);
        write = () => this.store(step, value, keep, event, row);
        break;
      }
    }

    if (step.kind !== "ask") this.answeredRow(step, detail);
    this.steps.shift();
    this.completed++;
    // Chain the write before settling, so a `run` shown next starts after it.
    const done = this.chain.then(async () => {
      if (write) await write();
      this.push(event);
      this.notify();
    });
    this.chain = done;
    this.settle();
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

  private answeredRow(step: Exclude<Step, { kind: "say" }>, detail: string | undefined): TimelineRow {
    const badges: Badge[] =
      step.kind === "ask" ? step.to.map((d) => ({ label: badgeLabel(d), state: "pending" })) : [];
    const row: TimelineRow = {
      ...describe(step),
      status: "done",
      ...(detail !== undefined ? { detail } : {}),
      badges,
    };
    this.answered.push(row);
    return row;
  }

  /** Marks each badge of `row` from the write's outcome, and files the key for the summary. */
  private settleBadges(
    step: Extract<Step, { kind: "ask" }>,
    row: TimelineRow,
    value: string | undefined,
    keep: boolean,
    failed: { to: string }[],
  ): void {
    const failedLabels = new Set(failed.map((f) => f.to));
    row.badges = step.to.map((d) => ({
      label: badgeLabel(d),
      state: failedLabels.has(d.label) ? "failed" : keep && d.kind === "env" ? "kept" : "ok",
    }));
    this.keys.delete(step.key);
    this.keys.set(step.key, {
      key: step.key,
      secret: step.secret,
      value: step.secret ? undefined : value,
      kept: keep,
      badges: row.badges,
    });
  }

  private async store(
    step: Extract<Step, { kind: "ask" }>,
    value: string | undefined,
    keep: boolean,
    event: AnswerEvent,
    row: TimelineRow,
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
      for (const f of failed) this.todo.push(`${step.key} to ${f.to}`);
      this.settleBadges(step, row, undefined, true, failed);
      return;
    }
    this.values.set(step.key, { value, secret: step.secret, envPaths });
    const targets = keep ? step.to.filter((d) => d.kind !== "env") : step.to;
    const { wrote, failed } = await writeDestinations(step.key, value, targets, step.cwd, this.deps.run);
    if (wrote.length) event.wrote = wrote;
    if (failed.length) event.failed = failed;
    const where = wrote.length ? ` -> ${wrote.join(", ")}` : keep ? " kept" : "";
    this.history.push({ text: `${step.key}${where}`, tone: "ok" });
    this.settleBadges(step, row, value, keep, failed);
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
    if (head?.kind === "run" && head.auto && !this.runs.has(head.id)) this.startRun(head);
    if (head?.kind === "open" && this.openedId !== head.id) {
      this.openedId = head.id;
      this.runOpener(head);
    }
    this.notify();
  }

  /**
   * Runs a queued `run` once every earlier answer has been written. Exit 0
   * moves the queue on; anything else pauses it until the agent re-plans.
   */
  private startRun(step: Extract<Step, { kind: "run" }>): void {
    const state: RunState = { output: "" };
    this.runs.set(step.id, state);
    const done = this.chain.then(async () => {
      let code: number;
      try {
        const { env, masked } = this.resolveEnvForExec(step.env, step.cwd);
        const child = spawnMasked(step.cmd, step.cwd, env, [...masked, ...this.secretValues()], (_, data) => {
          state.output = (state.output + data).slice(-MAX_RUN_OUTPUT);
          this.notify();
        }, true);
        this.killRun = child.kill;
        code = await child.done;
      } catch (error) {
        state.output += `${(error as Error).message}\n`;
        code = 2;
      }
      this.killRun = undefined;
      state.code = code;
      if (this.status !== "running") return;
      const row = this.answeredRow(step, `exit ${code}`);
      if (code !== 0) {
        row.failed = true;
        this.failedRun = step;
      }
      if (this.steps[0]?.id === step.id) {
        this.steps.shift();
        this.completed++;
      }
      if (code !== 0) {
        this.paused = true;
        this.pausedFor = "run";
      }
      this.push({ type: "ran", id: step.id, code, output: state.output.slice(-MAX_EVENT_OUTPUT) });
      this.settle();
    });
    this.chain = done;
  }

  private assertRunning(): void {
    if (this.status === "bailed") {
      this.markBailDelivered();
      throw new Error("the user bailed out of the wizard");
    }
    if (this.status === "done") throw new Error("the wizard has finished");
  }
}

/** A step's timeline label: the key for `ask`, the prompt for `choose` and `confirm`. */
function describe(step: Exclude<Step, { kind: "say" }>): Pick<TimelineRow, "id" | "kind" | "label"> {
  const { id, kind } = step;
  switch (step.kind) {
    case "ask":
      return { id, kind, label: step.key };
    case "open":
      return { id, kind, label: `Open ${shortTarget(step.target, step.isUrl)}` };
    case "choose":
    case "confirm":
      return { id, kind, label: step.prompt };
    case "run":
      return { id, kind, label: `Run ${step.cmd.join(" ")}` };
  }
}

function shortTarget(target: string, isUrl: boolean): string {
  if (isUrl) {
    try {
      return new URL(target).host || target;
    } catch {
      return target;
    }
  }
  return basename(target);
}

function badgeLabel(d: Destination): string {
  if (d.kind === "gh-secret") return "gh secret";
  if (d.kind === "gh-var") return "gh var";
  return d.label;
}
