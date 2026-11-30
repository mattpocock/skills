/** Alternate screen (cleared) and bracketed paste on; the cursor is Ink's to hide. */
const ENTER = "\u001b[?1049h\u001b[2J\u001b[H\u001b[?2004h";
/** Bracketed paste off, cursor shown, back to the normal screen as it was. */
const LEAVE = "\u001b[?2004l\u001b[?25h\u001b[?1049l";

/**
 * Takes over the terminal's alternate screen. `restore` puts the normal
 * screen back, and also runs on any process exit (a crash included), so the
 * terminal is never left behind.
 */
export function enterFullScreen(stream: NodeJS.WriteStream = process.stdout): FullScreen {
  if (!stream.isTTY) return { restore: () => {}, reclaim: () => {} };
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    process.off("exit", restore);
    stream.write(LEAVE);
  };
  stream.write(ENTER);
  process.on("exit", restore);
  return {
    restore,
    reclaim: () => {
      if (!restored) stream.write(ENTER);
    },
  };
}

export type FullScreen = {
  /** Puts the normal screen back. Runs at most once. */
  restore: () => void;
  /**
   * Takes the alternate screen back, cleared, after a terminal editor left
   * it. The pane's next frame repaints it in full.
   */
  reclaim: () => void;
};
