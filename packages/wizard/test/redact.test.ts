import { describe, expect, it } from "vitest";
import { Redactor, redact } from "../src/redact.js";

describe("redact", () => {
  it("masks every occurrence, longest secret first", () => {
    expect(redact("abc abcdef abc", ["abc", "abcdef"].sort((a, b) => b.length - a.length))).toBe(
      "*** *** ***",
    );
  });

  it("ignores empty secrets", () => {
    expect(redact("hello", [""])).toBe("hello");
  });
});

describe("Redactor", () => {
  it("catches a secret split across chunks", () => {
    const r = new Redactor(["supersecret"]);
    const out = r.push("value: super") + r.push("sec") + r.push("ret!\n") + r.flush();
    expect(out).toBe("value: ***!\n");
  });

  it("passes everything through when there are no secrets", () => {
    const r = new Redactor([]);
    expect(r.push("abc")).toBe("abc");
    expect(r.flush()).toBe("");
  });

  it("never emits any prefix of a split secret before it completes", () => {
    const secret = "tok_123456";
    const r = new Redactor([secret]);
    let out = "";
    for (const ch of `x${secret}y`) out += r.push(ch);
    out += r.flush();
    expect(out).toBe("x***y");
  });
});
