import { describe, expect, it } from "vitest";
import { parse } from "../src/commands.js";

const cwd = "/repo/app";

describe("parse", () => {
  it("runs the pane with no arguments", () => {
    expect(parse([], cwd)).toBe("pane");
  });

  it("parses ask with --secret and repeatable --to", () => {
    expect(parse(["ask", "TOKEN", "Paste", "it", "--secret", "--to", ".env", "--to=gh-secret"], cwd)).toEqual({
      verb: "enqueue",
      step: {
        kind: "ask", key: "TOKEN", prompt: "Paste it", secret: true, cwd,
        to: [
          { kind: "env", path: "/repo/app/.env", label: ".env" },
          { kind: "gh-secret", label: "gh-secret" },
        ],
      },
    });
  });

  it("rejects a bad KEY or destination", () => {
    expect(() => parse(["ask", "my-key", "?"], cwd)).toThrow(/KEY/);
    expect(() => parse(["ask", "KEY", "?", "--to", "gh-secrets"], cwd)).toThrow(/--to/);
  });

  it("tells URLs from paths for open", () => {
    expect(parse(["open", "https://x.dev"], cwd)).toMatchObject({ step: { target: "https://x.dev", isUrl: true } });
    expect(parse(["open", "notes.md"], cwd)).toMatchObject({ step: { target: "/repo/app/notes.md", isUrl: false } });
  });

  it("bounds choose to 2 to 9 options", () => {
    expect(() => parse(["choose", "Pick", "a"], cwd)).toThrow(/2 and 9/);
    expect(parse(["choose", "Pick", "a", "b"], cwd)).toMatchObject({ step: { options: ["a", "b"] } });
  });

  it("parses exec env keys and the command after --", () => {
    expect(parse(["exec", "--env", "A", "--env", "B", "--", "npm", "run", "x"], cwd)).toEqual({
      verb: "exec", env: ["A", "B"], cmd: ["npm", "run", "x"], cwd,
    });
    expect(() => parse(["exec", "--env", "A"], cwd)).toThrow(/after --/);
  });

  it("parses run as a queued step, with env keys and the command after --", () => {
    expect(parse(["run", "--env", "A", "--", "npm", "test"], cwd)).toEqual({
      verb: "enqueue", step: { kind: "run", env: ["A"], cmd: ["npm", "test"], cwd },
    });
    expect(() => parse(["run"], cwd)).toThrow(/run needs a command after --/);
    expect(parse(["run", "--auto", "--", "ls", "--auto"], cwd)).toEqual({
      verb: "enqueue", step: { kind: "run", env: [], cmd: ["ls", "--auto"], cwd, auto: true },
    });
  });

  it("parses title, and refuses an empty one", () => {
    expect(parse(["title", "Stripe", "setup"], cwd)).toEqual({ verb: "title", text: "Stripe setup" });
    expect(() => parse(["title"], cwd)).toThrow(/title needs/);
  });

  it("parses the agent-only verbs", () => {
    expect(parse(["wait"], cwd)).toEqual({ verb: "wait" });
    expect(parse(["clear"], cwd)).toEqual({ verb: "clear" });
    expect(parse(["done", "All", "set"], cwd)).toEqual({ verb: "done", text: "All set" });
  });
});
