import { describe, expect, it } from "vitest";
import { enterFullScreen } from "../src/screen.js";

function fakeTty(isTTY = true) {
  const writes: string[] = [];
  const stream = { isTTY, write: (s: string) => writes.push(s) } as unknown as NodeJS.WriteStream;
  return { stream, writes };
}

describe("enterFullScreen", () => {
  it("enters the alternate screen with bracketed paste, and restores it once", () => {
    const { stream, writes } = fakeTty();
    const before = process.listenerCount("exit");
    const screen = enterFullScreen(stream);
    expect(writes[0]).toContain("\u001b[?1049h");
    expect(writes[0]).toContain("\u001b[?2004h");
    expect(process.listenerCount("exit")).toBe(before + 1);
    screen.restore();
    screen.restore();
    expect(writes.slice(1)).toEqual(["\u001b[?2004l\u001b[?25h\u001b[?1049l"]);
    expect(process.listenerCount("exit")).toBe(before);
    screen.reclaim();
    expect(writes).toHaveLength(2);
  });

  it("restores the screen when the process exits without a clean close", () => {
    const { stream, writes } = fakeTty();
    enterFullScreen(stream);
    const restore = process.listeners("exit").at(-1) as () => void;
    restore();
    expect(writes.at(-1)).toContain("\u001b[?1049l");
  });

  it("leaves a non-terminal alone", () => {
    const { stream, writes } = fakeTty(false);
    enterFullScreen(stream).restore();
    expect(writes).toEqual([]);
  });
});
