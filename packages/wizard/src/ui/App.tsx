import { Box, Text, useInput } from "ink";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Step } from "../protocol.js";
import type { HistoryItem, Session } from "../session.js";

const HISTORY_LINES = 8;
const FOOTER = "Enter answers · Ctrl-T messages the agent · Ctrl-C bails out";

type Props = {
  session: Session;
  /** Called on Ctrl-C once the user has already bailed: close without waiting. */
  onForceExit?: () => void;
};

export function App({ session, onForceExit }: Props) {
  useSyncExternalStore(session.subscribe, session.getVersion);
  const step = session.current();
  const [mode, setMode] = useState<"step" | "message">("step");
  const [text, setText] = useState("");
  const textRef = useRef("");

  const update = (next: string) => {
    textRef.current = next;
    setText(next);
  };

  useEffect(() => {
    if (mode === "step") update("");
  }, [step?.id, mode]);

  useInput((input, key) => {
    if (key.ctrl && input === "c") {
      if (session.status === "running") session.bail();
      else onForceExit?.();
      return;
    }
    if (session.status !== "running") return;

    if (mode === "message") {
      if (key.escape) {
        setMode("step");
      } else if (key.return) {
        const message = textRef.current.trim();
        if (message) {
          session.message(message);
          setMode("step");
        }
      } else {
        edit(input, key);
      }
      return;
    }

    if (key.ctrl && input === "t") {
      update("");
      setMode("message");
      return;
    }
    if (!step) return;

    switch (step.kind) {
      case "open":
        if (key.return) void session.answer(step.id);
        return;
      case "confirm":
        if (input === "y" || input === "Y") void session.answer(step.id, true);
        else if (input === "n" || input === "N" || key.return) void session.answer(step.id, false);
        return;
      case "choose": {
        const n = Number.parseInt(input, 10);
        if (input.length === 1 && n >= 1 && n <= step.options.length) {
          void session.answer(step.id, n - 1);
        }
        return;
      }
      case "ask":
        if (key.return) void session.answer(step.id, textRef.current);
        else edit(input, key);
        return;
    }
  });

  function edit(input: string, key: { backspace: boolean; delete: boolean; ctrl: boolean; meta: boolean }) {
    if (key.backspace || key.delete) {
      update(textRef.current.slice(0, -1));
    } else if (key.ctrl && input === "u") {
      update("");
    } else if (!key.ctrl && !key.meta && input) {
      const printable = input.replace(/[\r\n]/g, "").replace(/[\u0000-\u001f\u007f]/g, "");
      if (printable) update(textRef.current + printable);
    }
  }

  return (
    <Box flexDirection="column" paddingX={1}>
      <Box>
        <Text bold color="blue">
          wizard
        </Text>
        <Text dimColor>
          {"  "}
          {session.completed} done · {session.queued()} to go
        </Text>
      </Box>
      <History items={session.history.slice(-HISTORY_LINES)} />
      <Box marginTop={1} flexDirection="column">
        <Main session={session} step={step} mode={mode} text={text} />
      </Box>
      {session.status === "running" && (
        <Box marginTop={1}>
          <Text dimColor>{FOOTER}</Text>
        </Box>
      )}
    </Box>
  );
}

function History({ items }: { items: HistoryItem[] }) {
  if (items.length === 0) return null;
  return (
    <Box flexDirection="column" marginTop={1}>
      {items.map((item, i) => (
        <Text key={i} dimColor={item.tone === "info"} color={tone(item)}>
          {mark(item)} {item.text}
        </Text>
      ))}
    </Box>
  );
}

function tone(item: HistoryItem): string | undefined {
  if (item.tone === "ok") return "green";
  if (item.tone === "warn") return "yellow";
  if (item.tone === "user") return "cyan";
  return undefined;
}

function mark(item: HistoryItem): string {
  if (item.tone === "ok") return "✓";
  if (item.tone === "warn") return "!";
  if (item.tone === "user") return ">";
  if (item.tone === "say") return "•";
  return "·";
}

function Main({
  session,
  step,
  mode,
  text,
}: {
  session: Session;
  step: Step | undefined;
  mode: "step" | "message";
  text: string;
}) {
  if (session.status === "done") {
    return (
      <Box flexDirection="column">
        <Text bold color="green">
          ✓ {session.finishText || "All done"}
        </Text>
        {session.written.map((line, i) => (
          <Text key={i} dimColor>
            {"  "}wrote {line}
          </Text>
        ))}
        {session.todo.length > 0 && <Text color="yellow">Still to do by hand:</Text>}
        {session.todo.map((line, i) => (
          <Text key={i} color="yellow">
            {"  "}- {line}
          </Text>
        ))}
      </Box>
    );
  }
  if (session.status === "bailed") {
    return (
      <Text color="yellow">
        Bailed out. Closing once the agent has heard (Ctrl-C again closes now).
      </Text>
    );
  }
  if (mode === "message") {
    return (
      <Box flexDirection="column">
        <Text bold>Message to the agent:</Text>
        <Text>
          {"> "}
          {text}
          <Text inverse> </Text>
        </Text>
        <Text dimColor>Enter sends and pauses the steps · Esc cancels</Text>
      </Box>
    );
  }
  if (!step) {
    return <Text dimColor>waiting for the agent…</Text>;
  }
  switch (step.kind) {
    case "say":
      return <Text>{step.text}</Text>;
    case "open":
      return (
        <Box flexDirection="column">
          {session.didOpenFail(step.id) ? (
            <Text color="yellow">Couldn't open it, so open it yourself: {step.target}</Text>
          ) : (
            <Text color="green">↗ Opened {step.target}</Text>
          )}
          <Text dimColor>Press Enter when you're done there.</Text>
        </Box>
      );
    case "confirm":
      return (
        <Text>
          <Text color="yellow">? </Text>
          <Text bold>{step.prompt}</Text>
          <Text dimColor> [y/N]</Text>
        </Text>
      );
    case "choose":
      return (
        <Box flexDirection="column">
          <Text bold>{step.prompt}</Text>
          {step.options.map((option, i) => (
            <Text key={i}>
              {"  "}
              <Text color="blue">{i + 1}</Text> {option}
            </Text>
          ))}
          <Text dimColor>Press a number.</Text>
        </Box>
      );
    case "ask": {
      const fallback = session.askDefault(step);
      const shown = step.secret ? "•".repeat(text.length) : text;
      let hint = "";
      if (fallback.has) {
        hint = step.secret || fallback.value === undefined
          ? "[Enter keeps current]"
          : `[Enter keeps ${fallback.value}]`;
      }
      return (
        <Box flexDirection="column">
          <Text bold>{step.prompt}</Text>
          <Text>
            {"> "}
            {shown}
            <Text inverse> </Text>
            {hint && <Text dimColor> {hint}</Text>}
          </Text>
          {step.to.length > 0 && (
            <Text dimColor>Saved to {step.to.map((d) => d.label).join(", ")}.</Text>
          )}
          {step.secret && <Text dimColor>Hidden: the agent never sees it.</Text>}
        </Box>
      );
    }
  }
}
