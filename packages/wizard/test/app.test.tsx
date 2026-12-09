import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "ink-testing-library";
import { describe, expect, it, vi } from "vitest";
import type { Destination } from "../src/protocol.js";
import { App, type Size } from "../src/ui/App.js";
import { fakeSession, tempDir, tick } from "./helpers.js";

const UP = "\x1b[A";
const DOWN = "\x1b[B";
const RIGHT = "\x1b[C";
const LEFT = "\x1b[D";
const TAB = "\t";
const ENTER = "\r";
const BACKSPACE = "\x7f";

async function setup(opts: { size?: Size; ghCode?: number; open?: boolean } = {}) {
  const fake = fakeSession({
    ...(opts.ghCode !== undefined ? { ghCode: opts.ghCode } : {}),
    ...(opts.open !== undefined ? { open: opts.open } : {}),
  });
  const onForceExit = vi.fn();
  const size = opts.size ?? { columns: 100, rows: 30 };
  const ui = render(<App session={fake.session} onForceExit={onForceExit} size={size} />);
  await tick();
  const type = async (keys: string) => {
    ui.stdin.write(keys);
    await tick();
  };
  return { ...fake, ui, type, onForceExit, frame: () => ui.lastFrame() ?? "" };
}

const ask = (key: string, extra: { secret?: boolean; to?: Destination[]; cwd?: string } = {}) => ({
  kind: "ask" as const,
  key,
  prompt: `${key}?`,
  secret: extra.secret ?? false,
  to: extra.to ?? [],
  cwd: extra.cwd ?? tempDir(),
});

const envAt = (dir: string): Destination => ({ kind: "env", path: join(dir, ".env"), label: ".env" });

describe("header", () => {
  it("shows the default title, an empty bar, and the agent thinking", async () => {
    const { frame } = await setup();
    expect(frame()).toContain("wizard");
    expect(frame()).toContain("0/0 steps");
    expect(frame()).toContain("agent is thinking…");
    expect(frame()).toContain("waiting for the agent…");
  });

  it("shows the title the agent sets, and progress across done, current and queued", async () => {
    const { session, type, frame } = await setup();
    session.setTitle("Stripe setup");
    session.enqueue({ kind: "say", text: "Let's go." });
    session.enqueue({ kind: "confirm", prompt: "One?" });
    session.enqueue({ kind: "confirm", prompt: "Two?" });
    session.enqueue({ kind: "confirm", prompt: "Three?" });
    session.enqueue({ kind: "confirm", prompt: "Four?" });
    await tick();
    expect(frame()).toContain("Stripe setup");
    expect(frame()).toContain("0/4 steps");
    expect(frame()).toContain("waiting on you");
    await type("y");
    await type("n");
    expect(frame()).toContain("2/4 steps");
    expect(frame()).toMatch(/█{20}░{20}/);
  });

  it("goes back to thinking while the queue is paused after a message", async () => {
    const { session, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await tick();
    expect(frame()).toContain("waiting on you");
    session.message("hold on");
    await tick();
    expect(frame()).toContain("agent is thinking…");
    expect(frame()).toContain("Paused: the agent is reading your message");
  });
});

describe("timeline", () => {
  it("marks done, current and queued steps, with answers and destination badges", async () => {
    const dir = tempDir();
    const { session, type, frame } = await setup({ ghCode: 1 });
    session.enqueue({ kind: "open", target: "https://dashboard.stripe.com/apikeys", isUrl: true });
    session.enqueue(ask("TOKEN", { secret: true, cwd: dir, to: [envAt(dir), { kind: "gh-secret", label: "gh-secret" }] }));
    session.enqueue(ask("REGION", { cwd: dir, to: [{ kind: "gh-var", label: "gh-var" }] }));
    session.enqueue({ kind: "confirm", prompt: "Deploy now?" });
    await tick();
    expect(frame()).toContain("▸ Open dashboard.stripe.com");
    expect(frame()).toContain("· TOKEN");
    expect(frame()).toContain("· Deploy now?");
    await type(ENTER);
    await type("sk_live_123");
    await type(ENTER);
    await session.idle();
    await tick();
    expect(frame()).toContain("✓ Open dashboard.stripe.com");
    expect(frame()).toContain("✓ TOKEN · set");
    expect(frame()).toContain(".env ✓  gh secret ✗");
    expect(frame()).toContain("▸ REGION");
    expect(frame()).not.toContain("sk_live_123");
  });

  it("scrolls to keep the current step in view when there are more rows than room", async () => {
    const { session, type, frame } = await setup({ size: { columns: 100, rows: 18 } });
    for (let i = 1; i <= 20; i++) session.enqueue({ kind: "confirm", prompt: `Step ${i}` });
    await tick();
    expect(frame()).toContain("▸ Step 1");
    expect(frame()).toMatch(/↓ \d+ more/);
    for (let i = 0; i < 12; i++) await type("y");
    expect(frame()).toContain("▸ Step 13");
    expect(frame()).toMatch(/↑ \d+ earlier/);
    expect(frame()).not.toMatch(/✓ Step 1 /);
  });

  it("stacks above the card on a narrow terminal", async () => {
    const { session, frame } = await setup({ size: { columns: 60, rows: 30 } });
    session.enqueue({ kind: "confirm", prompt: "First?" });
    session.enqueue({ kind: "confirm", prompt: "Second?" });
    await tick();
    const lines = frame().split("\n");
    const row = lines.findIndex((l) => l.includes("▸ First?"));
    const card = lines.findIndex((l) => l.includes("╭"));
    expect(row).toBeGreaterThan(-1);
    expect(card).toBeGreaterThan(row);
    expect(lines.every((l) => [...l].length <= 60)).toBe(true);
  });
});

describe("ask card", () => {
  it("types, moves the cursor, deletes and submits", async () => {
    const { session, type, frame } = await setup();
    session.enqueue(ask("NAME"));
    await tick();
    expect(frame()).toContain("NAME?");
    await type("Ad");
    await type(LEFT);
    await type("x");
    expect(frame()).toContain("› Axd");
    await type(BACKSPACE);
    await type(RIGHT);
    await type("a");
    expect(frame()).toContain("› Ada");
    await type(ENTER);
    expect(await session.wait().event).toEqual({ type: "answer", id: "s1", key: "NAME", value: "Ada" });
  });

  it("Ctrl-U clears what is before the cursor", async () => {
    const { session, type, frame } = await setup();
    session.enqueue(ask("NAME"));
    await tick();
    await type("hello world");
    await type("\x15");
    await type("Ada");
    expect(frame()).not.toContain("hello");
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ value: "Ada" });
  });

  it("takes a bracketed paste whole, without its newline submitting it", async () => {
    const { session, type, frame } = await setup();
    session.enqueue(ask("URL"));
    await tick();
    await type("\x1b[200~https://example.com/a\r\x1b[201~");
    expect(session.current()?.id).toBe("s1");
    expect(frame()).toContain("› https://example.com/a");
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ value: "https://example.com/a" });
  });

  it("takes a plain multi-character paste", async () => {
    const { session, type } = await setup();
    session.enqueue(ask("TOKEN"));
    await tick();
    await type("abc123\n");
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ value: "abc123" });
  });

  it("hides a secret as dots, and Ctrl-R reveals and hides it again", async () => {
    const { session, type, frame } = await setup();
    session.enqueue(ask("TOKEN", { secret: true }));
    await tick();
    await type("hunter2");
    expect(frame()).not.toContain("hunter2");
    expect(frame()).toContain("•••••••");
    expect(frame()).toContain("the agent never sees it");
    expect(frame()).toContain("Ctrl-R reveals");
    await type("\x12");
    expect(frame()).toContain("hunter2");
    await type("\x12");
    expect(frame()).not.toContain("hunter2");
    await type(ENTER);
    expect(await session.wait().event).toEqual({ type: "answer", id: "s1", key: "TOKEN", set: true });
    await tick();
    expect(frame()).not.toContain("hunter2");
  });

  it("shows destination badges and the existing .env default greyed", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".env"), "NAME='Ada'\n");
    const { session, type, frame } = await setup();
    session.enqueue(ask("NAME", { cwd: dir, to: [envAt(dir), { kind: "gh-var", label: "gh-var" }] }));
    await tick();
    expect(frame()).toContain("Ada  (Enter keeps current)");
    expect(frame()).toContain("Saves to .env  gh var");
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ key: "NAME", kept: true, value: "Ada" });
  });

  it("says Enter keeps current for a secret, without showing it", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".env"), "TOKEN='old-secret'\n");
    const { session, frame } = await setup();
    session.enqueue(ask("TOKEN", { secret: true, cwd: dir, to: [envAt(dir)] }));
    await tick();
    expect(frame()).toContain("Enter keeps current");
    expect(frame()).not.toContain("old-secret");
  });

  it("keeps an undecodable .env value and marks the badge kept", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".env"), 'NAME="has $dollar"\n');
    const { session, type, frame } = await setup();
    session.enqueue(ask("NAME", { cwd: dir, to: [envAt(dir)] }));
    await tick();
    expect(frame()).toContain("Enter keeps current");
    await type(ENTER);
    await session.idle();
    await tick();
    expect(frame()).toContain(".env kept");
  });
});

describe("choose card", () => {
  it("moves with the arrows and picks with Enter", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "choose", prompt: "Plan?", options: ["free", "pro", "team"] });
    await tick();
    expect(frame()).toContain("❯ 1 free");
    await type(DOWN);
    await type(DOWN);
    expect(frame()).toContain("❯ 3 team");
    await type(UP);
    expect(frame()).toContain("❯ 2 pro");
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ value: "pro", index: 1 });
  });

  it("picks at once with a number key", async () => {
    const { session, type } = await setup();
    session.enqueue({ kind: "choose", prompt: "Plan?", options: ["free", "pro"] });
    await tick();
    await type("2");
    expect(await session.wait().event).toMatchObject({ value: "pro", index: 1 });
  });
});

describe("confirm card", () => {
  it("selects No by default, so Enter answers no", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Delete it?" });
    await tick();
    expect(frame()).toContain("Delete it?");
    expect(frame()).toMatch(/Yes\s+No/);
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ value: false });
  });

  it("moves to Yes with the left arrow and back with the right", async () => {
    const { session, type } = await setup();
    session.enqueue({ kind: "confirm", prompt: "a" });
    session.enqueue({ kind: "confirm", prompt: "b" });
    await tick();
    await type(LEFT);
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ id: "s1", value: true });
    await type(LEFT);
    await type(RIGHT);
    await type(ENTER);
    expect(await session.wait().event).toMatchObject({ id: "s2", value: false });
  });

  it("answers at once with y or n", async () => {
    const { session, type } = await setup();
    session.enqueue({ kind: "confirm", prompt: "a" });
    await tick();
    await type("y");
    expect(await session.wait().event).toMatchObject({ value: true });
  });
});

describe("open card", () => {
  it("shows the URL, says it opened, reopens with o, and moves on with Enter", async () => {
    const { session, type, frame, opened } = await setup();
    session.enqueue({ kind: "say", text: "Grab your API key." });
    session.enqueue({ kind: "open", target: "https://example.com/keys", isUrl: true });
    await tick();
    expect(frame()).toContain("Grab your API key.");
    expect(frame()).not.toContain("• Grab your API key.");
    expect(frame()).toContain("https://example.com/keys");
    expect(frame()).toContain("opened in your browser ✓");
    expect(opened).toEqual(["https://example.com/keys"]);
    await type("o");
    expect(opened).toEqual(["https://example.com/keys", "https://example.com/keys"]);
    await type(ENTER);
    expect(await session.wait().event).toEqual({ type: "answer", id: "s2" });
  });

  it("says a file opened in the editor", async () => {
    const { session, frame } = await setup();
    session.enqueue({ kind: "open", target: "/repo/notes.md", isUrl: false });
    await tick();
    expect(frame()).toContain("▸ Open notes.md");
    expect(frame()).toContain("opened in your editor ✓");
  });

  it("asks the user to open it when nothing could", async () => {
    const { session, frame } = await setup({ open: false });
    session.enqueue({ kind: "open", target: "https://example.com", isUrl: true });
    await tick();
    expect(frame()).toContain("Open this yourself:");
    expect(frame()).toContain("Couldn't open it automatically.");
  });
});

describe("chat strip", () => {
  it("lists the keys in the footer", async () => {
    const { session, frame } = await setup();
    expect(frame()).toContain("Tab chat");
    expect(frame()).toContain("Ctrl-C bails out");
    expect(frame()).not.toContain("Ctrl-T");
    session.enqueue(ask("TOKEN", { secret: true }));
    await tick();
    expect(frame()).toContain("Ctrl-R reveals");
  });

  it("Tab moves to the chat; sending pauses the queue and reaches wait", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await tick();
    await type(TAB);
    expect(frame()).toContain("Enter sends and pauses the steps");
    await type("which account?");
    await type(ENTER);
    expect(session.paused).toBe(true);
    expect(frame()).toContain("> you: which account?");
    expect(frame()).toContain("agent is thinking…");
    expect(await session.wait().event).toEqual({ type: "message", text: "which account?", during: "s1" });
  });

  it("typing in the chat never answers the step, and Tab goes back to it", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await tick();
    await type(TAB);
    await type("y");
    expect(session.current()?.id).toBe("s1");
    await type(TAB);
    expect(frame()).toContain("› y");
    await type("y");
    expect(await session.wait().event).toMatchObject({ id: "s1", value: true });
  });

  it("Esc leaves the chat without sending", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await tick();
    await type(TAB);
    await type("never mind");
    await type("\x1b");
    await tick(50);
    expect(frame()).toContain("Go?");
    expect(frame()).toContain("Tab chat");
    expect(session.paused).toBe(false);
  });

  it("shows only the user's messages, and the agent's say lines go in the box", async () => {
    const { session, frame } = await setup();
    session.enqueue({ kind: "say", text: "from the agent" });
    session.message("from the user");
    await tick();
    expect(frame()).toContain("> you: from the user");
    expect(frame()).toContain("from the agent");
    expect(frame()).not.toContain("• from the agent");
  });

  it("the box keeps the agent's last three say lines, newest last", async () => {
    const { session, frame } = await setup();
    for (let i = 1; i <= 6; i++) session.enqueue({ kind: "say", text: `line ${i}` });
    await tick();
    expect(frame()).toContain("line 6");
    expect(frame()).toContain("line 4");
    expect(frame()).not.toContain("line 3");
  });
});

describe("ending", () => {
  it("Ctrl-C bails, and a second Ctrl-C closes without waiting", async () => {
    const { session, type, frame, onForceExit } = await setup();
    await type("\x03");
    expect(session.status).toBe("bailed");
    expect(frame()).toContain("Bailed out");
    await type("\x03");
    expect(onForceExit).toHaveBeenCalled();
  });

  it("the finish table shows each key, a secret only as set, and what is left", async () => {
    const dir = tempDir();
    const { session, type, frame } = await setup({ ghCode: 1 });
    session.enqueue(ask("TOKEN", { secret: true, cwd: dir, to: [envAt(dir), { kind: "gh-secret", label: "gh-secret" }] }));
    session.enqueue(ask("REGION", { cwd: dir }));
    await tick();
    await type("sk_live_DO_NOT_SHOW");
    await type(ENTER);
    await type("eu-west-2");
    await type(ENTER);
    await session.idle();
    session.finish("Stripe is set up");
    await tick();
    const f = frame();
    expect(f).toContain("✓ Stripe is set up");
    expect(f).toMatch(/TOKEN\s+set \(secret\)\s+\.env ✓  gh secret ✗/);
    expect(f).toMatch(/REGION\s+eu-west-2\s+nowhere/);
    expect(f).toContain("- TOKEN to gh-secret");
    expect(f).not.toContain("sk_live_DO_NOT_SHOW");
  });

  it("shows the table on bail too", async () => {
    const { session, type, frame } = await setup();
    session.enqueue(ask("NAME"));
    await tick();
    await type("Ada");
    await type(ENTER);
    await session.idle();
    await type("\x03");
    expect(frame()).toContain("Bailed out.");
    expect(frame()).toMatch(/NAME\s+Ada/);
  });
});

describe("run card", () => {
  it("asks before running, shows its output, then says when it failed", async () => {
    const { session, frame, type } = await setup();
    session.enqueue({ kind: "run", env: [], cmd: [process.execPath, "-e", "console.log('hello from ' + 'run'); setTimeout(() => process.exit(1), 200)"], cwd: tempDir() });
    await tick();
    expect(frame()).toContain("Run this?");
    expect(frame()).toContain("Enter runs it");
    await new Promise((r) => setTimeout(r, 300));
    expect(frame()).not.toContain("hello from run");
    await type(ENTER);
    await new Promise((r) => setTimeout(r, 120));
    expect(frame()).toContain("$ ");
    expect(frame()).toContain("hello from run");
    await session.wait().event;
    await tick();
    expect(frame()).toContain("It failed. The agent is reading the output");
    expect(frame()).toContain("hello from run");
    expect(frame()).toContain("✗ Run");
  });
});
