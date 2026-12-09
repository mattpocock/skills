import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Destination } from "../src/protocol.js";
import { fakeSession, tempDir, tick } from "./helpers.js";

const env = (dir: string): Destination => ({ kind: "env", path: join(dir, ".env"), label: ".env" });

describe("Session queue", () => {
  it("runs say steps straight into the history and shows the next step", () => {
    const { session } = fakeSession();
    session.enqueue({ kind: "say", text: "Hello" });
    const { id } = session.enqueue({ kind: "confirm", prompt: "Ready?" });
    expect(session.current()?.id).toBe(id);
    expect(session.history.map((h) => h.text)).toEqual(["Hello"]);
  });

  it("opens an open step once, when it reaches the screen", async () => {
    const { session, opened } = fakeSession({ open: false });
    session.enqueue({ kind: "confirm", prompt: "first" });
    const { id } = session.enqueue({ kind: "open", target: "https://example.com", isUrl: true });
    await tick();
    expect(opened).toEqual([]);
    await session.answer(session.current()!.id, false);
    await tick();
    expect(opened).toEqual(["https://example.com"]);
    expect(session.didOpenFail(id)).toBe(true);
    await session.answer(id);
    expect(await session.wait().event).toMatchObject({ type: "answer", id: "s1", value: false });
    expect(await session.wait().event).toEqual({ type: "answer", id });
  });

  it("answers choose with the option and its index", async () => {
    const { session } = fakeSession();
    const { id } = session.enqueue({ kind: "choose", prompt: "Plan?", options: ["free", "pro"] });
    await session.answer(id, 1);
    expect(await session.wait().event).toEqual({ type: "answer", id, value: "pro", index: 1 });
  });

  it("ignores an answer to a step that isn't on screen", async () => {
    const { session } = fakeSession();
    session.enqueue({ kind: "confirm", prompt: "a" });
    const { id } = session.enqueue({ kind: "confirm", prompt: "b" });
    await session.answer(id, true);
    expect(session.current()?.id).toBe("s1");
  });

  it("delivers events to a waiter that was already waiting", async () => {
    const { session } = fakeSession();
    const pending = session.wait();
    const { id } = session.enqueue({ kind: "confirm", prompt: "ok?" });
    await session.answer(id, true);
    expect(await pending.event).toEqual({ type: "answer", id, value: true });
  });

  it("skips a cancelled waiter, so a hung-up agent loses nothing", async () => {
    const { session } = fakeSession();
    session.wait().cancel();
    const { id } = session.enqueue({ kind: "confirm", prompt: "ok?" });
    await session.answer(id, true);
    expect(await session.wait().event).toMatchObject({ id });
  });
});

describe("Session timeline and summary", () => {
  it("lists every step but say, done then current then queued, with progress", async () => {
    const { session } = fakeSession();
    session.enqueue({ kind: "say", text: "hi" });
    const a = session.enqueue({ kind: "choose", prompt: "Plan?", options: ["free", "pro"] });
    session.enqueue({ kind: "open", target: "https://x.dev/keys", isUrl: true });
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await session.answer(a.id, 1);
    expect(session.timeline().map((r) => [r.label, r.status, r.detail])).toEqual([
      ["Plan?", "done", "pro"],
      ["Open x.dev", "current", undefined],
      ["Go?", "queued", undefined],
    ]);
    expect(session.progress()).toEqual({ done: 1, total: 3 });
  });

  it("badges each destination with how its write went, and files the key without a secret value", async () => {
    const dir = tempDir();
    const { session } = fakeSession({ ghCode: 1 });
    const { id } = session.enqueue({
      kind: "ask", key: "TOKEN", prompt: "?", secret: true,
      to: [env(dir), { kind: "gh-secret", label: "gh-secret" }], cwd: dir,
    });
    await session.answer(id, "s3cret");
    expect(session.timeline()[0]?.badges).toEqual([
      { label: ".env", state: "ok" },
      { label: "gh secret", state: "failed" },
    ]);
    expect(session.summary()).toEqual([
      { key: "TOKEN", secret: true, value: undefined, kept: false, badges: session.timeline()[0]?.badges },
    ]);
    expect(JSON.stringify(session.summary())).not.toContain("s3cret");
    expect(JSON.stringify(session.timeline())).not.toContain("s3cret");
  });

  it("a title is set at once, and falls back to wizard when blank", () => {
    const { session } = fakeSession();
    expect(session.title).toBe("wizard");
    session.setTitle("Deploy");
    expect(session.title).toBe("Deploy");
    session.setTitle("  ");
    expect(session.title).toBe("wizard");
  });

  it("reopens the open step on screen", async () => {
    const { session, opened } = fakeSession();
    const { id } = session.enqueue({ kind: "open", target: "https://x.dev", isUrl: true });
    await tick();
    expect(session.openState(id)).toBe("opened");
    session.reopen(id);
    await tick();
    expect(opened).toEqual(["https://x.dev", "https://x.dev"]);
  });
});

describe("Session ask", () => {
  it("writes a secret to its destinations and keeps the value out of the event", async () => {
    const dir = tempDir();
    const { session, calls } = fakeSession();
    const { id } = session.enqueue({
      kind: "ask",
      key: "TOKEN",
      prompt: "Token?",
      secret: true,
      to: [env(dir), { kind: "gh-secret", label: "gh-secret" }, { kind: "gh-var", label: "gh-var" }],
      cwd: dir,
    });
    await session.answer(id, "s3cret");
    const event = await session.wait().event;
    expect(event).toEqual({ type: "answer", id, key: "TOKEN", set: true, wrote: [".env", "gh-secret", "gh-var"] });
    expect(JSON.stringify(event)).not.toContain("s3cret");
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe("TOKEN='s3cret'\n");
    expect(calls).toEqual([
      { cmd: "gh", args: ["secret", "set", "TOKEN"], input: "s3cret" },
      { cmd: "gh", args: ["variable", "set", "TOKEN"], input: "s3cret" },
    ]);
    expect(session.history.map((h) => h.text).join("\n")).not.toContain("s3cret");
  });

  it("reports a failed gh write without leaking the value", async () => {
    const dir = tempDir();
    const { session } = fakeSession({ ghCode: 1 });
    const { id } = session.enqueue({
      kind: "ask", key: "TOKEN", prompt: "Token?", secret: true,
      to: [{ kind: "gh-secret", label: "gh-secret" }], cwd: dir,
    });
    await session.answer(id, "s3cret");
    const event = await session.wait().event;
    expect(event).toMatchObject({ type: "answer", set: true, failed: [{ to: "gh-secret" }] });
    expect(JSON.stringify(event)).not.toContain("s3cret");
    expect(session.todo).toEqual(["TOKEN to gh-secret"]);
  });

  it("offers the existing .env value, and Enter keeps it", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".env"), "NAME='Ada'\n");
    const { session } = fakeSession();
    const { id } = session.enqueue({ kind: "ask", key: "NAME", prompt: "Name?", secret: false, to: [env(dir)], cwd: dir });
    const step = session.current();
    expect(step?.kind === "ask" && session.askDefault(step)).toEqual({ has: true, value: "Ada" });
    await session.answer(id, "");
    expect(await session.wait().event).toEqual({ type: "answer", id, key: "NAME", kept: true, value: "Ada" });
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe("NAME='Ada'\n");
  });

  it("never wipes an undecodable value the user keeps", async () => {
    const dir = tempDir();
    const original = 'A=1\nNAME="has $dollar"\n';
    writeFileSync(join(dir, ".env"), original);
    const { session, calls } = fakeSession();
    const { id } = session.enqueue({
      kind: "ask", key: "NAME", prompt: "Name?", secret: false,
      to: [env(dir), { kind: "gh-var", label: "gh-var" }], cwd: dir,
    });
    await session.answer(id, "");
    expect(await session.wait().event).toEqual({
      type: "answer", id, key: "NAME", kept: true,
      failed: [{ to: "gh-var", error: "kept an existing .env value that can't be decoded" }],
    });
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe(original);
    expect(calls).toEqual([]);
  });

  it("won't take an empty answer when there is nothing to keep", async () => {
    const dir = tempDir();
    const { session } = fakeSession();
    const { id } = session.enqueue({ kind: "ask", key: "NAME", prompt: "Name?", secret: false, to: [], cwd: dir });
    await session.answer(id, "");
    expect(session.current()?.id).toBe(id);
  });
});

describe("Session messages, clear, bail, done", () => {
  it("a message pauses the queue until the agent queues something new", async () => {
    const { session } = fakeSession();
    const { id } = session.enqueue({ kind: "confirm", prompt: "a" });
    session.message("I'm stuck");
    expect(session.current()).toBeUndefined();
    expect(await session.wait().event).toEqual({ type: "message", text: "I'm stuck", during: id });
    session.enqueue({ kind: "confirm", prompt: "b" });
    expect(session.current()?.id).toBe(id);
  });

  it("clear drops queued steps but keeps the one on screen", () => {
    const { session } = fakeSession();
    session.enqueue({ kind: "confirm", prompt: "a" });
    session.enqueue({ kind: "confirm", prompt: "b" });
    session.enqueue({ kind: "confirm", prompt: "c" });
    expect(session.clear()).toBe(2);
    expect(session.current()?.id).toBe("s1");
    expect(session.queued()).toBe(1);
  });

  it("clear after a message drops everything and resumes", () => {
    const { session } = fakeSession();
    session.enqueue({ kind: "confirm", prompt: "a" });
    session.enqueue({ kind: "confirm", prompt: "b" });
    session.message("wrong plan");
    expect(session.clear()).toBe(2);
    expect(session.paused).toBe(false);
    expect(session.current()).toBeUndefined();
  });

  it("bail reaches the agent's wait, and later verbs are refused", async () => {
    const { session } = fakeSession();
    session.enqueue({ kind: "confirm", prompt: "a" });
    const pending = session.wait();
    session.bail();
    expect(await pending.event).toEqual({ type: "bail" });
    expect(await session.wait().event).toEqual({ type: "bail" });
    expect(() => session.enqueue({ kind: "say", text: "x" })).toThrow(/bailed/);
    expect(session.bailDelivered).toBe(true);
  });

  it("done ends the session and releases any waiting agent", async () => {
    const { session } = fakeSession();
    const pending = session.wait();
    session.finish("All set");
    expect(await pending.event).toEqual({ type: "done" });
    expect(session.status).toBe("done");
    expect(session.finishText).toBe("All set");
  });
});

describe("Session.resolveEnv", () => {
  it("prefers memory, then the .env the key was written to", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".env"), "OLD='from-file'\n");
    const { session } = fakeSession();
    const { id } = session.enqueue({ kind: "ask", key: "NEW", prompt: "?", secret: true, to: [], cwd: dir });
    await session.answer(id, "from-memory");
    expect(session.resolveEnv(["NEW", "OLD"], dir)).toEqual({ NEW: "from-memory", OLD: "from-file" });
    expect(() => session.resolveEnv(["MISSING"], dir)).toThrow(/no value for MISSING/);
  });
});

describe("Session run steps", () => {
  const node = (code: string) => [process.execPath, "-e", code];

  it("runs when it reaches the screen, masks secrets, and moves on after exit 0", async () => {
    const dir = tempDir();
    const { session } = fakeSession();
    session.enqueue({ kind: "ask", key: "TOKEN", prompt: "Token?", secret: true, to: [], cwd: dir });
    const run = session.enqueue({ kind: "run", auto: true, env: ["TOKEN"], cmd: node("console.log('t=' + process.env.TOKEN)"), cwd: dir });
    const next = session.enqueue({ kind: "confirm", prompt: "After?" });
    expect(session.runState(run.id)).toEqual({ output: "" });
    await session.answer(session.current()!.id, "sk_live_SECRET");
    await session.wait().event;
    const ran = await session.wait().event;
    expect(ran).toEqual({ type: "ran", id: run.id, code: 0, output: "t=***\n" });
    expect(JSON.stringify(ran)).not.toContain("sk_live_SECRET");
    expect(session.current()?.id).toBe(next.id);
    expect(session.timeline().find((r) => r.id === run.id)).toMatchObject({ status: "done", detail: "exit 0" });
  });

  it("waits for the user's Enter unless the agent marked it --auto", async () => {
    const { session } = fakeSession();
    const run = session.enqueue({ kind: "run", env: [], cmd: node("console.log('ok')"), cwd: tempDir() });
    expect(session.awaitingApproval(session.current()!)).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    expect(session.runState(run.id)).toEqual({ output: "" });
    await session.answer(run.id);
    expect(await session.wait().event).toEqual({ type: "ran", id: run.id, code: 0, output: "ok\n" });
  });

  it("pauses the queue on a non-zero exit until the agent re-plans", async () => {
    const { session } = fakeSession();
    const run = session.enqueue({ kind: "run", auto: true, env: [], cmd: node("console.error('boom'); process.exit(3)"), cwd: tempDir() });
    session.enqueue({ kind: "confirm", prompt: "After?" });
    expect(await session.wait().event).toEqual({ type: "ran", id: run.id, code: 3, output: "boom\n" });
    expect(session.paused).toBe(true);
    expect(session.pausedFor).toBe("run");
    expect(session.current()).toBeUndefined();
    expect(session.clear()).toBe(1);
    const retry = session.enqueue({ kind: "confirm", prompt: "Retry?" });
    expect(session.current()?.id).toBe(retry.id);
  });

  it("keeps stdout and stderr in one ordered stream, still masked", async () => {
    const dir = tempDir();
    const { session } = fakeSession();
    session.enqueue({ kind: "ask", key: "K", prompt: "K?", secret: true, to: [], cwd: dir });
    session.enqueue({
      kind: "run", auto: true, env: ["K"], cwd: dir,
      cmd: node("process.stdout.write('a ' + process.env.K + ' b\\n'); setTimeout(() => process.stderr.write('c\\n'), 50)"),
    });
    await session.answer(session.current()!.id, "secretvalue");
    await session.wait().event;
    expect(await session.wait().event).toMatchObject({ code: 0, output: "a *** b\nc\n" });
  });

  it("reports a missing value as a failed run instead of starting it", async () => {
    const { session } = fakeSession();
    const run = session.enqueue({ kind: "run", auto: true, env: ["NOPE"], cmd: node("1"), cwd: tempDir() });
    const event = await session.wait().event;
    expect(event).toMatchObject({ type: "ran", id: run.id, code: 2 });
    expect((event as { output: string }).output).toMatch(/no value for NOPE/);
    expect(session.pausedFor).toBe("run");
  });
});
