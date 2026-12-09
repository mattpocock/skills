import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NO_PANE_MESSAGE, NoPaneError, request } from "../src/client.js";
import { repoRoot, socketPathFor } from "../src/paths.js";
import type { AgentEvent, Reply, Request } from "../src/protocol.js";
import { PaneAlreadyRunningError, type PaneServer, startServer } from "../src/server.js";
import { spool, spoolPathFor } from "../src/spool.js";
import { fakeSession, rawRequest, tempDir, tick } from "./helpers.js";

const closers: PaneServer[] = [];
afterEach(async () => {
  for (const s of closers.splice(0)) await s.close();
});

async function pane() {
  const dir = tempDir();
  const socketPath = join(dir, "wizard.sock");
  const fake = fakeSession();
  const server = await startServer(fake.session, socketPath);
  closers.push(server);
  const send = async (req: Request) => {
    const replies: Reply[] = [];
    await request(socketPath, req, (r) => replies.push(r));
    return replies;
  };
  const wait = async () => (await send({ verb: "wait" }))[0] as { type: "event"; event: AgentEvent };
  return { ...fake, dir, socketPath, server, send, wait };
}

describe("socket discovery", () => {
  it("derives one socket per repo root, in the temp dir or a named pipe", () => {
    const a = socketPathFor("/repo/a", "linux", {});
    expect(a).toMatch(/ai-hero-wizard-[0-9a-f]{16}\.sock$/);
    expect(socketPathFor("/repo/a", "linux", {})).toBe(a);
    expect(socketPathFor("/repo/b", "linux", {})).not.toBe(a);
    expect(socketPathFor("C:\\repo", "win32", {})).toMatch(/^\\\\\.\\pipe\\ai-hero-wizard-/);
    expect(socketPathFor("/repo/a", "linux", { WIZARD_SOCKET: "/x.sock" })).toBe("/x.sock");
  });

  it("uses the git toplevel from a subdirectory, else the directory", () => {
    const repo = realpathSync(tempDir());
    execFileSync("git", ["init", "-q"], { cwd: repo });
    mkdirSync(join(repo, "sub"));
    expect(repoRoot(join(repo, "sub"))).toBe(repo);
    const plain = tempDir();
    expect(repoRoot(plain)).toMatch(/wizard-test-/);
  });

  it("fails every agent verb with the no-pane message when nothing listens", async () => {
    const socketPath = join(tempDir(), "none.sock");
    await expect(request(socketPath, { verb: "wait" }, () => {})).rejects.toBeInstanceOf(NoPaneError);
    await expect(request(socketPath, { verb: "clear" }, () => {})).rejects.toThrow(NO_PANE_MESSAGE);
  });
});

describe("pane server", () => {
  it("listens at mode 0600 and removes the socket on close", async () => {
    const { socketPath, server } = await pane();
    expect(statSync(socketPath).mode & 0o777).toBe(0o600);
    await server.close();
    expect(existsSync(socketPath)).toBe(false);
  });

  it("replaces a stale socket left by a crash", async () => {
    const socketPath = join(tempDir(), "stale.sock");
    writeFileSync(socketPath, "");
    const { session } = fakeSession();
    const server = await startServer(session, socketPath);
    closers.push(server);
    const replies: Reply[] = [];
    await request(socketPath, { verb: "clear" }, (r) => replies.push(r));
    expect(replies).toEqual([{ type: "cleared", count: 0 }]);
  });

  it("refuses to start beside a live pane", async () => {
    const { socketPath } = await pane();
    await expect(startServer(fakeSession().session, socketPath)).rejects.toBeInstanceOf(
      PaneAlreadyRunningError,
    );
  });

  it("enqueue, answer, wait: ask, choose, confirm", async () => {
    const { session, send, wait, dir } = await pane();
    const q = await send({
      verb: "enqueue",
      step: { kind: "ask", key: "NAME", prompt: "Name?", secret: false, to: [], cwd: dir },
    });
    expect(q).toEqual([{ type: "queued", id: "s1", position: 1 }]);
    await send({ verb: "enqueue", step: { kind: "choose", prompt: "Plan?", options: ["a", "b"] } });
    await send({ verb: "enqueue", step: { kind: "confirm", prompt: "Go?" } });

    const waiting = wait();
    await tick();
    await session.answer("s1", "Ada");
    expect((await waiting).event).toEqual({ type: "answer", id: "s1", key: "NAME", value: "Ada" });
    await session.answer("s2", 0);
    expect((await wait()).event).toEqual({ type: "answer", id: "s2", value: "a", index: 0 });
    await session.answer("s3", true);
    expect((await wait()).event).toEqual({ type: "answer", id: "s3", value: true });
  });

  it("never sends a secret value to the agent, on any verb", async () => {
    const { session, socketPath, dir } = await pane();
    const secret = "sk_live_DO_NOT_LEAK";
    const raw: string[] = [];
    raw.push(
      await rawRequest(socketPath, {
        verb: "enqueue",
        step: { kind: "ask", key: "TOKEN", prompt: "Token?", secret: true, to: [{ kind: "env", path: join(dir, ".env"), label: ".env" }], cwd: dir },
      }),
    );
    await session.answer("s1", secret);
    raw.push(await rawRequest(socketPath, { verb: "wait" }));
    raw.push(
      await rawRequest(socketPath, {
        verb: "exec", env: ["TOKEN"], cwd: dir,
        cmd: [process.execPath, "-e", "console.log(process.env.TOKEN); console.error('e:' + process.env.TOKEN)"],
      }),
    );
    raw.push(await rawRequest(socketPath, { verb: "title", text: "Secrets" }));
    raw.push(await rawRequest(socketPath, { verb: "clear" }));
    raw.push(await rawRequest(socketPath, { verb: "done" }));
    const all = raw.join("");
    expect(all).toContain('"set":true');
    expect(all).toContain("***");
    expect(all).not.toContain(secret);
  });

  it("a message pauses the queue and wait returns it; clear resumes", async () => {
    const { session, send, wait } = await pane();
    await send({ verb: "enqueue", step: { kind: "confirm", prompt: "a" } });
    await send({ verb: "enqueue", step: { kind: "confirm", prompt: "b" } });
    session.message("this is the wrong account");
    expect(session.current()).toBeUndefined();
    expect((await wait()).event).toEqual({ type: "message", text: "this is the wrong account", during: "s1" });
    expect(await send({ verb: "clear" })).toEqual([{ type: "cleared", count: 2 }]);
    expect(session.paused).toBe(false);
  });

  it("bail: the pending wait gets it, then every verb is refused", async () => {
    const { session, send, wait } = await pane();
    const waiting = wait();
    await tick();
    session.bail();
    expect((await waiting).event).toEqual({ type: "bail" });
    expect(session.bailDelivered).toBe(true);
    expect(await send({ verb: "enqueue", step: { kind: "say", text: "x" } })).toEqual([
      { type: "error", message: "the user bailed out of the wizard" },
    ]);
  });

  it("an event is kept for the next wait if the agent hung up", async () => {
    const { session, socketPath, wait } = await pane();
    await rawRequest(socketPath, { verb: "enqueue", step: { kind: "confirm", prompt: "a" } });
    const { connect } = await import("node:net");
    const s = connect(socketPath);
    await new Promise((r) => s.on("connect", r));
    s.write(JSON.stringify({ verb: "wait" }) + "\n");
    await tick();
    s.destroy();
    await tick();
    await session.answer("s1", true);
    expect((await wait()).event).toEqual({ type: "answer", id: "s1", value: true });
  });

  it("exec streams redacted output and the exit code", async () => {
    const { session, send, dir } = await pane();
    await send({
      verb: "enqueue",
      step: { kind: "ask", key: "TOKEN", prompt: "?", secret: true, to: [], cwd: dir },
    });
    await session.answer("s1", "abc123secret");
    const replies = await send({
      verb: "exec", env: ["TOKEN"], cwd: dir,
      cmd: [process.execPath, "-e", "process.stdout.write('t=' + process.env.TOKEN + '\\n'); process.stderr.write(process.env.TOKEN); process.exit(4)"],
    });
    const out = replies.filter((r) => r.type === "stdout").map((r) => (r as { data: string }).data).join("");
    const err = replies.filter((r) => r.type === "stderr").map((r) => (r as { data: string }).data).join("");
    expect(out).toBe("t=***\n");
    expect(err).toBe("***");
    expect(replies.at(-1)).toEqual({ type: "exit", code: 4 });
  });

  it("exec masks secrets and values read from .env, not plain answers", async () => {
    const { session, send, dir } = await pane();
    writeFileSync(join(dir, ".env"), "FROM_FILE='filevalue'\n");
    await send({
      verb: "enqueue",
      step: { kind: "ask", key: "REGION", prompt: "?", secret: false, to: [], cwd: dir },
    });
    await session.answer("s1", "eu-west-2");
    const replies = await send({
      verb: "exec", env: ["REGION", "FROM_FILE"], cwd: dir,
      cmd: [process.execPath, "-e", "process.stdout.write(process.env.REGION + ' ' + process.env.FROM_FILE)"],
    });
    const out = replies.filter((r) => r.type === "stdout").map((r) => (r as { data: string }).data).join("");
    expect(out).toBe("eu-west-2 ***");
  });

  it("exec fails cleanly for a key with no value", async () => {
    const { send, dir } = await pane();
    expect(await send({ verb: "exec", env: ["NOPE"], cwd: dir, cmd: ["true"] })).toEqual([
      { type: "error", message: "no value for NOPE: ask for it first" },
    ]);
  });

  it("title sets the header at once, ahead of the queue", async () => {
    const { session, send } = await pane();
    await send({ verb: "enqueue", step: { kind: "confirm", prompt: "a" } });
    expect(await send({ verb: "title", text: "Stripe setup" })).toEqual([{ type: "titled", title: "Stripe setup" }]);
    expect(session.title).toBe("Stripe setup");
    expect(session.current()?.id).toBe("s1");
    session.bail();
    expect(await send({ verb: "title", text: "x" })).toEqual([
      { type: "error", message: "the user bailed out of the wizard" },
    ]);
  });

  it("done finishes the session", async () => {
    const { session, send } = await pane();
    expect(await send({ verb: "done", text: "Ship it" })).toEqual([{ type: "done" }]);
    expect(session.status).toBe("done");
  });

  it("treats a socket path with a dead listener as stale", async () => {
    const socketPath = join(tempDir(), "dead.sock");
    const other = createServer();
    await new Promise<void>((r) => other.listen(socketPath, r));
    // Close without unlinking, like a crash.
    await new Promise<void>((r) => other.close(() => r()));
    writeFileSync(socketPath, "");
    const server = await startServer(fakeSession().session, socketPath);
    closers.push(server);
    expect(existsSync(socketPath)).toBe(true);
  });
});

describe("queueing before the pane opens", () => {
  const say = (text: string): Request => ({ verb: "enqueue", step: { kind: "say", text } });
  const confirm = (prompt: string): Request => ({ verb: "enqueue", step: { kind: "confirm", prompt } });

  it("hands out the ids the pane will use, then replays the plan when it starts", async () => {
    const socketPath = join(tempDir(), "wizard.sock");
    const path = spoolPathFor(socketPath);
    expect(spool(path, { verb: "title", text: "Set up Stripe" })).toEqual({ type: "titled", title: "Set up Stripe" });
    expect(spool(path, say("Plan"))).toEqual({ type: "queued", id: "s1", position: 1 });
    expect(spool(path, confirm("Ready?"))).toEqual({ type: "queued", id: "s2", position: 2 });
    const fake = fakeSession();
    closers.push(await startServer(fake.session, socketPath));
    expect(fake.session.title).toBe("Set up Stripe");
    expect(fake.session.current()).toMatchObject({ id: "s2", kind: "confirm" });
    expect(existsSync(path)).toBe(false);
    const replies: Reply[] = [];
    await request(socketPath, confirm("Next?"), (r) => replies.push(r));
    expect(replies[0]).toMatchObject({ type: "queued", id: "s3" });
  });

  it("starts a fresh plan on title, empties it on clear, and refuses other verbs", () => {
    const path = spoolPathFor(join(tempDir(), "wizard.sock"));
    spool(path, say("stale"));
    spool(path, { verb: "title", text: "New" });
    expect(spool(path, say("fresh"))).toMatchObject({ id: "s1" });
    expect(spool(path, { verb: "clear" })).toEqual({ type: "cleared", count: 1 });
    expect(existsSync(path)).toBe(false);
    expect(spool(path, { verb: "wait" })).toBeUndefined();
    expect(spool(path, { verb: "done" })).toBeUndefined();
  });

  it("leaves the plan alone when a pane is already running", async () => {
    const { socketPath } = await pane();
    const path = spoolPathFor(socketPath);
    spool(path, say("queued"));
    await expect(startServer(fakeSession().session, socketPath)).rejects.toBeInstanceOf(PaneAlreadyRunningError);
    expect(existsSync(path)).toBe(true);
  });
});
