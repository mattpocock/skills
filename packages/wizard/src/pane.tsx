import { unlinkSync } from "node:fs";
import { render, renderToString } from "ink";
import { runCommand } from "./destinations.js";
import { openTarget } from "./opener.js";
import { PaneAlreadyRunningError, startServer } from "./server.js";
import { enterFullScreen, type FullScreen } from "./screen.js";
import { Session } from "./session.js";
import { App } from "./ui/App.js";
import { Summary } from "./ui/Summary.js";

/** Runs the human's side: the socket server plus the Ink UI, until done or bail. */
export async function runPane(socketPath: string): Promise<number> {
  if (!process.stdin.isTTY) {
    process.stderr.write("the wizard pane needs an interactive terminal\n");
    return 1;
  }

  let screen: FullScreen | undefined;
  const session = new Session({
    open: (target, isUrl) => {
      const ok = openTarget(target, isUrl);
      // A terminal editor may have taken the screen and handed back the normal one.
      if (!isUrl) screen?.reclaim();
      return ok;
    },
    run: runCommand,
  });
  let server;
  try {
    server = await startServer(session, socketPath);
  } catch (error) {
    if (error instanceof PaneAlreadyRunningError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }

  // A crash still removes the socket, so the next pane starts cleanly.
  process.once("exit", () => {
    if (socketPath.startsWith("\\\\")) return;
    try {
      unlinkSync(socketPath);
    } catch {
      // Already gone.
    }
  });

  screen = enterFullScreen();
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    unsubscribe();
    // Let Ink paint the final frame before unmounting.
    await new Promise((r) => setTimeout(r, 50));
    app.unmount();
    leaveScreen();
    await server.close();
  };

  // Back on the normal screen, the finish summary is printed again so it
  // outlives the pane.
  let left = false;
  const leaveScreen = () => {
    if (left) return;
    left = true;
    screen?.restore();
    if (session.status === "running") return;
    const columns = Math.max(40, Math.min(process.stdout.columns || 80, 100));
    process.stdout.write(`${renderToString(<Summary session={session} />, { columns })}\n`);
  };

  const app = render(<App session={session} onForceExit={() => void close()} />, {
    exitOnCtrlC: false,
  });

  const unsubscribe = session.subscribe(() => {
    if (session.status === "done" || (session.status === "bailed" && session.bailDelivered)) {
      void close();
    }
  });

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      session.bail();
      void close().then(() => process.exit(130));
    });
  }

  try {
    await app.waitUntilExit();
  } finally {
    leaveScreen();
    await close();
  }
  return session.status === "done" ? 0 : 1;
}
