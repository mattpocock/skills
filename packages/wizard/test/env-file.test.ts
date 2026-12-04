import { chmodSync, readFileSync, statSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readEnvValue, upsertEnv } from "../src/env-file.js";
import { tempDir } from "./helpers.js";

describe("upsertEnv", () => {
  it("creates the file at mode 0600 with a single-quoted value", () => {
    const path = join(tempDir(), ".env");
    upsertEnv(path, "API_KEY", "abc");
    expect(readFileSync(path, "utf8")).toBe("API_KEY='abc'\n");
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("replaces every existing line for the key and keeps the rest", () => {
    const path = join(tempDir(), ".env");
    writeFileSync(path, "A=1\nKEY=old\nB=2\nKEY='older'");
    upsertEnv(path, "KEY", "new");
    expect(readFileSync(path, "utf8")).toBe("A=1\nB=2\nKEY='new'\n");
  });

  it("is idempotent", () => {
    const path = join(tempDir(), ".env");
    upsertEnv(path, "KEY", "v");
    const once = readFileSync(path, "utf8");
    upsertEnv(path, "KEY", "v");
    expect(readFileSync(path, "utf8")).toBe(once);
  });

  it("escapes single quotes so the value round-trips", () => {
    const path = join(tempDir(), ".env");
    const value = `it's "quoted" $HOME \\n`;
    upsertEnv(path, "KEY", value);
    expect(readFileSync(path, "utf8")).toBe(`KEY='it'\\''s "quoted" $HOME \\n'\n`);
    expect(readEnvValue(path, "KEY")).toEqual({ found: true, value });
  });

  it("keeps an existing file's mode", () => {
    const path = join(tempDir(), ".env");
    writeFileSync(path, "A=1\n");
    chmodSync(path, 0o640);
    upsertEnv(path, "KEY", "v");
    expect(statSync(path).mode & 0o777).toBe(0o640);
  });

  it("writes through a symlink instead of replacing it", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "real.env"), "A=1\n");
    symlinkSync(join(dir, "real.env"), join(dir, ".env"));
    upsertEnv(join(dir, ".env"), "KEY", "v");
    expect(lstatSync(join(dir, ".env")).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(dir, "real.env"), "utf8")).toBe("A=1\nKEY='v'\n");
  });
});

describe("readEnvValue", () => {
  const file = (text: string) => {
    const path = join(tempDir(), ".env");
    writeFileSync(path, text);
    return path;
  };

  it("reports a missing file or key", () => {
    expect(readEnvValue(join(tempDir(), ".env"), "KEY")).toEqual({ found: false });
    expect(readEnvValue(file("OTHER=1\n"), "KEY")).toEqual({ found: false });
  });

  it("reads unquoted, single-quoted and plain double-quoted values, last line wins", () => {
    expect(readEnvValue(file("KEY=plain\n"), "KEY")).toEqual({ found: true, value: "plain" });
    expect(readEnvValue(file("KEY='a b'\r\n"), "KEY")).toEqual({ found: true, value: "a b" });
    expect(readEnvValue(file('KEY="x"\nKEY="y"\n'), "KEY")).toEqual({ found: true, value: "y" });
  });

  it("flags a double-quoted value with escapes, $ or quotes as undecodable", () => {
    for (const raw of ['"a\\nb"', '"$HOME"', '"say \\"hi\\""']) {
      expect(readEnvValue(file(`KEY=${raw}\n`), "KEY")).toEqual({ found: true, value: undefined });
    }
  });
});
