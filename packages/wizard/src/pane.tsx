import { unlinkSync } from "node:fs";
import { render } from "ink";
import { runCommand } from "./destinations.js";
import { openTarget } from "./opener.js";
import { PaneAlreadyRunningError, startServer } from "./server.js";
import { Session } from "./session.js";
import { App } from "./ui/App.js";

/** Runs the human's side: the socket server plus the Ink UI, until done or bail. */
export async function runPane(socketPath: string): Promise<number> {
  if (!process.stdin.isTTY) {
    process.stderr.write("the wizard pane needs an interactive terminal\n");
    return 1;
  }

  const session = new Session({ open: openTarget, run: runCommand });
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

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    unsubscribe();
    // Let Ink paint the final frame before unmounting.
    await new Promise((r) => setTimeout(r, 50));
    app.unmount();
    await server.close();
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

  await app.waitUntilExit();
  await close();
  return session.status === "done" ? 0 : 1;
}
