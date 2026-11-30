import { render } from "ink-testing-library";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/ui/App.js";
import { fakeSession, tempDir, tick } from "./helpers.js";

async function setup() {
  const fake = fakeSession();
  const onForceExit = vi.fn();
  const ui = render(<App session={fake.session} onForceExit={onForceExit} />);
  await tick();
  const type = async (keys: string) => {
    ui.stdin.write(keys);
    await tick();
  };
  return { ...fake, ui, type, onForceExit, frame: () => ui.lastFrame() ?? "" };
}

describe("App", () => {
  it("waits for the agent, with the key bindings in the footer", async () => {
    const { frame } = await setup();
    expect(frame()).toContain("waiting for the agent…");
    expect(frame()).toContain("Ctrl-T messages the agent");
    expect(frame()).toContain("Ctrl-C bails out");
  });

  it("types and submits an ask", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "ask", key: "NAME", prompt: "Your name?", secret: false, to: [], cwd: tempDir() });
    await tick();
    expect(frame()).toContain("Your name?");
    await type("Adx");
    await type("\x7f");
    await type("a");
    expect(frame()).toContain("> Ada");
    await type("\r");
    expect(await session.wait().event).toEqual({ type: "answer", id: "s1", key: "NAME", value: "Ada" });
  });

  it("hides a secret as it is typed", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "ask", key: "TOKEN", prompt: "Token?", secret: true, to: [], cwd: tempDir() });
    await tick();
    await type("hunter2");
    expect(frame()).not.toContain("hunter2");
    expect(frame()).toContain("•••••••");
    expect(frame()).toContain("the agent never sees it");
    await type("\r");
    expect(await session.wait().event).toEqual({ type: "answer", id: "s1", key: "TOKEN", set: true });
  });

  it("picks a choice by number and confirms with y", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "choose", prompt: "Plan?", options: ["free", "pro"] });
    session.enqueue({ kind: "confirm", prompt: "Delete it?" });
    await tick();
    expect(frame()).toContain("2 pro");
    await type("2");
    expect(frame()).toContain("Delete it? [y/N]");
    await type("y");
    expect(await session.wait().event).toMatchObject({ value: "pro", index: 1 });
    expect(await session.wait().event).toMatchObject({ value: true });
  });

  it("shows an opened URL and moves on with Enter", async () => {
    const { session, type, frame, opened } = await setup();
    session.enqueue({ kind: "say", text: "Grab your API key." });
    session.enqueue({ kind: "open", target: "https://example.com/keys", isUrl: true });
    await tick();
    expect(frame()).toContain("Grab your API key.");
    expect(frame()).toContain("Opened https://example.com/keys");
    expect(opened).toEqual(["https://example.com/keys"]);
    await type("\r");
    expect(await session.wait().event).toEqual({ type: "answer", id: "s2" });
  });

  it("Ctrl-T sends a message and pauses the steps", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await tick();
    await type("\x14");
    expect(frame()).toContain("Message to the agent:");
    await type("which account?");
    await type("\r");
    expect(frame()).toContain("waiting for the agent…");
    expect(frame()).toContain("you: which account?");
    expect(await session.wait().event).toEqual({ type: "message", text: "which account?", during: "s1" });
  });

  it("Esc cancels a message without sending it", async () => {
    const { session, type, frame } = await setup();
    session.enqueue({ kind: "confirm", prompt: "Go?" });
    await tick();
    await type("\x14");
    await type("never mind");
    await type("\x1b");
    await tick(50);
    expect(frame()).toContain("Go? [y/N]");
    expect(session.paused).toBe(false);
  });

  it("Ctrl-C bails, and a second Ctrl-C closes without waiting", async () => {
    const { session, type, frame, onForceExit } = await setup();
    await type("\x03");
    expect(session.status).toBe("bailed");
    expect(frame()).toContain("Bailed out");
    await type("\x03");
    expect(onForceExit).toHaveBeenCalled();
  });

  it("shows the finish screen with what was written and what is left", async () => {
    const { session, frame } = await setup();
    session.written.push("TOKEN -> .env");
    session.todo.push("TOKEN to gh-secret");
    session.finish("Stripe is set up");
    await tick();
    expect(frame()).toContain("✓ Stripe is set up");
    expect(frame()).toContain("wrote TOKEN -> .env");
    expect(frame()).toContain("- TOKEN to gh-secret");
  });
});
