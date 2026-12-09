import { Box, type Key, Text, Transform, useInput, useStdout } from "ink";
import { type ReactNode, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { Step } from "../protocol.js";
import type { HistoryItem, Session, TimelineRow } from "../session.js";
import { editField, emptyField, type Field, fieldText } from "./field.js";
import { Badges, Summary } from "./Summary.js";

/** Below this width the timeline stacks above the card, cut to a few rows. */
export const NARROW_COLUMNS = 80;
/** How many of a running command's last output lines the card shows. */
const RUN_LINES = 10;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
/** Bracketed paste markers, as `useInput` hands them over (escape stripped). */
const PASTE_START = "[200~";
const PASTE_END = "[201~";

type Focus = "step" | "chat";

/** Input state the session doesn't hold. Reset whenever a new step shows. */
type Ui = {
  stepId: string | undefined;
  focus: Focus;
  ask: Field;
  chat: Field;
  reveal: boolean;
  choice: number;
  yes: boolean;
  pasting: boolean;
};

export type Size = { columns: number; rows: number };

type Props = {
  session: Session;
  /** Called on Ctrl-C once the user has already bailed: close without waiting. */
  onForceExit?: () => void;
  /** Fixes the terminal size instead of following the real one (tests). */
  size?: Size;
};

export function App({ session, onForceExit, size }: Props) {
  useSyncExternalStore(session.subscribe, session.getVersion);
  const { columns, rows } = useTerminalSize(size);
  const { stdout } = useStdout();
  const ui = useRef<Ui>({
    stepId: undefined,
    focus: "step",
    ask: emptyField(),
    chat: emptyField(),
    reveal: false,
    choice: 0,
    yes: false,
    pasting: false,
  }).current;
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  const running = session.status === "running";
  const step = session.current();
  syncStep(ui, step);
  const spinner = useSpinner(running && !step);

  useInput((input, key) => {
    if (input === PASTE_START) return void (ui.pasting = true);
    if (input === PASTE_END) return void (ui.pasting = false);
    if (key.ctrl && input === "c") {
      if (session.status === "running") session.bail();
      else onForceExit?.();
      return;
    }
    if (session.status !== "running") return;
    const current = session.current();
    syncStep(ui, current);

    if (key.tab && !ui.pasting) {
      ui.focus = ui.focus === "chat" ? "step" : "chat";
    } else if (ui.focus === "chat") {
      onChatKey(session, ui, input, key);
    } else if (current) {
      onStepKey(session, ui, current, input, key);
    }
    rerender();
  });

  const height = Math.max(rows - 1, 12);
  const narrow = columns < NARROW_COLUMNS;
  const chatLines = height >= 24 ? 4 : 2;
  // Header (2), its gap (1), the chat strip (border, lines, input) and the footer (1).
  const middle = Math.max(4, height - 3 - (chatLines + 2) - 1);
  const timelineWidth = narrow ? columns - 2 : Math.min(36, Math.floor(columns * 0.32));
  const links = stdout.isTTY === true && process.env.TERM !== "dumb";

  return (
    <Box flexDirection="column" width={columns} height={height} paddingX={1}>
      <Header session={session} step={step} spinner={spinner} width={columns - 2} />
      <Box
        marginTop={1}
        flexGrow={1}
        flexShrink={1}
        flexDirection={narrow ? "column" : "row"}
        overflow="hidden"
      >
        {running ? (
          <>
            <Box
              width={timelineWidth}
              flexShrink={0}
              flexDirection="column"
              marginRight={narrow ? 0 : 1}
              marginBottom={narrow ? 1 : 0}
            >
              <Timeline rows={session.timeline()} budget={narrow ? Math.min(4, middle - 4) : middle} />
            </Box>
            <Card session={session} step={step} ui={ui} links={links} />
          </>
        ) : (
          <Box borderStyle="round" borderColor="gray" paddingX={1} flexGrow={1} flexDirection="column">
            <Summary session={session} />
          </Box>
        )}
      </Box>
      {running && (
        <Chat
          items={session.history}
          field={ui.chat}
          focused={ui.focus === "chat"}
          lines={chatLines}
          width={columns - 4}
        />
      )}
      <Footer session={session} step={step} ui={ui} />
    </Box>
  );
}

/** Resets the per-step input state when the step on screen changes. */
function syncStep(ui: Ui, step: Step | undefined): void {
  if (ui.stepId === step?.id) return;
  ui.stepId = step?.id;
  ui.ask = emptyField();
  ui.reveal = false;
  ui.choice = 0;
  ui.yes = false;
}

function onChatKey(session: Session, ui: Ui, input: string, key: Key): void {
  if (key.escape) {
    ui.focus = "step";
  } else if (key.return) {
    if (ui.pasting) return;
    const message = fieldText(ui.chat).trim();
    if (!message) return;
    session.message(message);
    ui.chat = emptyField();
    ui.focus = "step";
  } else {
    ui.chat = editField(ui.chat, input, key);
  }
}

function onStepKey(session: Session, ui: Ui, step: Step, input: string, key: Key): void {
  const enter = key.return && !ui.pasting;
  switch (step.kind) {
    case "say":
      return;
    case "run":
      if (enter) void session.answer(step.id);
      return;
    case "open":
      if (enter) void session.answer(step.id);
      else if (input === "o" && !ui.pasting) session.reopen(step.id);
      return;
    case "confirm":
      if (input === "y" || input === "Y") void session.answer(step.id, true);
      else if (input === "n" || input === "N") void session.answer(step.id, false);
      else if (key.leftArrow || key.upArrow) ui.yes = true;
      else if (key.rightArrow || key.downArrow) ui.yes = false;
      else if (enter) void session.answer(step.id, ui.yes);
      return;
    case "choose": {
      const count = step.options.length;
      const n = Number.parseInt(input, 10);
      if (key.upArrow) ui.choice = (ui.choice - 1 + count) % count;
      else if (key.downArrow) ui.choice = (ui.choice + 1) % count;
      else if (enter) void session.answer(step.id, ui.choice);
      else if (input.length === 1 && n >= 1 && n <= count) void session.answer(step.id, n - 1);
      return;
    }
    case "ask":
      if (key.ctrl && input === "r") ui.reveal = !ui.reveal;
      else if (key.return) {
        if (enter) void session.answer(step.id, fieldText(ui.ask));
      } else ui.ask = editField(ui.ask, input, key);
      return;
  }
}

function useTerminalSize(fixed: Size | undefined): Size {
  const { stdout } = useStdout();
  const read = (): Size => ({ columns: stdout.columns || 80, rows: stdout.rows || 24 });
  const [size, setSize] = useState(read);
  useEffect(() => {
    if (fixed) return;
    const onResize = () => setSize(read());
    stdout.on("resize", onResize);
    return () => {
      stdout.off("resize", onResize);
    };
  }, [stdout, fixed]);
  return fixed ?? size;
}

function useSpinner(active: boolean): string {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setFrame((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [active]);
  return SPINNER[frame % SPINNER.length]!;
}

function Header({
  session,
  step,
  spinner,
  width,
}: {
  session: Session;
  step: Step | undefined;
  spinner: string;
  width: number;
}) {
  const { done, total } = session.progress();
  const count = `${done}/${total} steps`;
  const barWidth = Math.max(10, Math.min(40, width - count.length - 1));
  const filled = total === 0 ? 0 : Math.round((barWidth * done) / total);
  let state: ReactNode;
  if (session.status === "done") state = <Text color="green">✓ finished</Text>;
  else if (session.status === "bailed") state = <Text color="yellow">bailed out</Text>;
  else if (step) state = <Text color="yellow">waiting on you</Text>;
  else state = <Text color="cyan">{spinner} agent is thinking…</Text>;
  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Box flexShrink={1} marginRight={2}>
          <Text bold color="blue" wrap="truncate-end">
            {session.title}
          </Text>
        </Box>
        <Box flexShrink={0}>{state}</Box>
      </Box>
      <Text>
        <Text color="green">{"█".repeat(filled)}</Text>
        <Text dimColor>{"░".repeat(barWidth - filled)}</Text> <Text dimColor>{count}</Text>
      </Text>
    </Box>
  );
}

type Line = { row: number; badges: boolean };

/** Every step as a row, scrolled so the current one stays in view. */
function Timeline({ rows, budget }: { rows: TimelineRow[]; budget: number }) {
  if (rows.length === 0) return <Text dimColor>No steps yet.</Text>;
  const lines: Line[] = rows.flatMap((r, row) =>
    r.status === "done" && r.badges.length > 0
      ? [
          { row, badges: false },
          { row, badges: true },
        ]
      : [{ row, badges: false }],
  );
  const current = rows.findIndex((r) => r.status === "current");
  const anchorRow = current !== -1 ? current : rows.filter((r) => r.status === "done").length - 1;
  const anchor = Math.max(0, lines.findIndex((l) => l.row === anchorRow));
  const room = Math.max(1, budget);

  let start = 0;
  let end = lines.length;
  if (lines.length > room) {
    const inner = Math.max(1, room - 2);
    start = Math.max(0, Math.min(anchor - Math.floor(inner / 3), lines.length - inner));
    end = start + inner;
    if (start === 0) end = Math.max(1, room - 1);
    else if (end >= lines.length - 1) {
      end = lines.length;
      start = Math.max(0, lines.length - (room - 1));
    }
  }
  // A badge line never shows without the step it belongs to.
  if (start > 0 && lines[start]?.badges) start++;
  const shown = lines.slice(start, end);
  const above = new Set(lines.slice(0, start).map((l) => l.row));
  const below = new Set(lines.slice(end).map((l) => l.row));
  for (const l of shown) {
    above.delete(l.row);
    below.delete(l.row);
  }

  return (
    <Box flexDirection="column">
      {start > 0 && <Text dimColor>↑ {above.size} earlier</Text>}
      {shown.map((l, i) => {
        const r = rows[l.row]!;
        return l.badges ? (
          <Box key={i} paddingLeft={2}>
            <Badges badges={r.badges} />
          </Box>
        ) : (
          <TimelineLine key={i} row={r} />
        );
      })}
      {end < lines.length && <Text dimColor>↓ {below.size} more</Text>}
    </Box>
  );
}

function TimelineLine({ row }: { row: TimelineRow }) {
  if (row.status === "done") {
    return (
      <Text wrap="truncate-end">
        {row.failed ? <Text color="red">✗ </Text> : <Text color="green">✓ </Text>}
        {row.label}
        {row.detail !== undefined && <Text dimColor> · {row.detail}</Text>}
      </Text>
    );
  }
  if (row.status === "current") {
    return (
      <Text wrap="truncate-end" bold color="cyan">
        ▸ {row.label}
      </Text>
    );
  }
  return (
    <Text wrap="truncate-end" dimColor>
      · {row.label}
    </Text>
  );
}

/** The step on screen, as a bordered card. */
function Card({
  session,
  step,
  ui,
  links,
}: {
  session: Session;
  step: Step | undefined;
  ui: Ui;
  links: boolean;
}) {
  const focused = ui.focus === "step";
  return (
    <Box
      flexGrow={1}
      flexShrink={1}
      flexDirection="column"
      borderStyle="round"
      borderColor={focused && step ? "cyan" : "gray"}
      paddingX={1}
      overflow="hidden"
    >
      <AgentLines items={session.history} />
      <CardBody session={session} step={step} ui={ui} links={links} focused={focused} />
    </Box>
  );
}

/** The agent's recent `say` lines (and any write warnings), above the current step. */
function AgentLines({ items }: { items: HistoryItem[] }) {
  const shown = items.filter((i) => i.tone === "say" || i.tone === "warn").slice(-3);
  if (shown.length === 0) return null;
  return (
    <Box flexDirection="column" marginBottom={1}>
      {shown.map((item, i) => (
        <Text key={i} color={item.tone === "warn" ? "yellow" : undefined} dimColor={i < shown.length - 1 && item.tone === "say"}>
          {item.tone === "warn" ? "! " : ""}
          {item.text}
        </Text>
      ))}
    </Box>
  );
}

function CardBody({
  session,
  step,
  ui,
  links,
  focused,
}: {
  session: Session;
  step: Step | undefined;
  ui: Ui;
  links: boolean;
  focused: boolean;
}) {
  if (!step) {
    if (session.paused && session.pausedFor === "run" && session.failedRun) {
      return (
        <Box flexDirection="column">
          <RunOutput session={session} step={session.failedRun} />
          <Box marginTop={1}>
            <Text color="yellow">It failed. The agent is reading the output…</Text>
          </Box>
        </Box>
      );
    }
    return session.paused ? (
      <Text dimColor>Paused: the agent is reading your message…</Text>
    ) : (
      <Text dimColor>waiting for the agent…</Text>
    );
  }
  switch (step.kind) {
    case "say":
      return <Text>{step.text}</Text>;
    case "run":
      return <RunOutput session={session} step={step} />;
    case "open": {
      const state = session.openState(step.id);
      const where = step.isUrl ? "browser" : "editor";
      return (
        <Box flexDirection="column">
          <Text bold>{state === "failed" ? "Open this yourself:" : "Open:"}</Text>
          <Link url={step.target} enabled={links && step.isUrl} />
          <Box marginTop={1}>
            {state === "failed" && <Text color="yellow">Couldn't open it automatically.</Text>}
            {state === "opening" && <Text dimColor>opening in your {where}…</Text>}
            {state === "opened" && <Text color="green">opened in your {where} ✓</Text>}
          </Box>
          <Text dimColor>Press Enter when you're done there. o opens it again.</Text>
        </Box>
      );
    }
    case "confirm":
      return (
        <Box flexDirection="column">
          <Text bold>{step.prompt}</Text>
          <Box marginTop={1}>
            <Button label="Yes" selected={ui.yes} />
            <Text> </Text>
            <Button label="No" selected={!ui.yes} />
          </Box>
        </Box>
      );
    case "choose":
      return (
        <Box flexDirection="column">
          <Text bold>{step.prompt}</Text>
          <Box marginTop={1} flexDirection="column">
            {step.options.map((option, i) =>
              i === ui.choice ? (
                <Text key={i} color="cyan" bold>
                  ❯ {i + 1} {option}
                </Text>
              ) : (
                <Text key={i}>
                  {"  "}
                  <Text dimColor>{i + 1}</Text> {option}
                </Text>
              ),
            )}
          </Box>
        </Box>
      );
    case "ask": {
      const fallback = session.askDefault(step);
      let placeholder = "";
      if (fallback.has) {
        placeholder =
          step.secret || fallback.value === undefined
            ? "Enter keeps current"
            : `${fallback.value}  (Enter keeps current)`;
      }
      return (
        <Box flexDirection="column">
          <Text dimColor>{step.key}</Text>
          <Text bold>{step.prompt}</Text>
          <Box marginTop={1}>
            <Text color="cyan">› </Text>
            <FieldView
              field={ui.ask}
              mask={step.secret && !ui.reveal}
              focused={focused}
              placeholder={placeholder}
            />
          </Box>
          {step.to.length > 0 && (
            <Box marginTop={1}>
              <Text dimColor>Saves to </Text>
              <Text>
                {step.to.map((d, i) => (
                  <Text key={i}>
                    {i > 0 && "  "}
                    <Text color="blue">{d.kind === "env" ? d.label : d.kind === "gh-secret" ? "gh secret" : "gh var"}</Text>
                  </Text>
                ))}
              </Text>
            </Box>
          )}
          {step.secret && (
            <Text dimColor>
              Hidden: the agent never sees it. Ctrl-R {ui.reveal ? "hides" : "reveals"} it.
            </Text>
          )}
        </Box>
      );
    }
  }
}

/** A queued command and the last lines of its masked output. */
function RunOutput({ session, step }: { session: Session; step: Extract<Step, { kind: "run" }> }) {
  if (session.awaitingApproval(step)) {
    return (
      <Box flexDirection="column">
        <Text>Run this?</Text>
        <Box marginTop={1}>
          <Text bold>$ {step.cmd.join(" ")}</Text>
        </Box>
      </Box>
    );
  }
  const { output } = session.runState(step.id);
  const lines = output.replace(/\n$/, "").split("\n").slice(-RUN_LINES);
  return (
    <Box flexDirection="column">
      <Text bold>$ {step.cmd.join(" ")}</Text>
      <Box marginTop={1} flexDirection="column">
        {output === "" ? (
          <Text dimColor>running…</Text>
        ) : (
          lines.map((line, i) => (
            <Text key={i} wrap="truncate-end">
              {line}
            </Text>
          ))
        )}
      </Box>
    </Box>
  );
}

function Button({ label, selected }: { label: string; selected: boolean }) {
  return selected ? (
    <Text inverse bold color="cyan">
      {` ${label} `}
    </Text>
  ) : (
    <Text dimColor>{` ${label} `}</Text>
  );
}

/** An OSC 8 hyperlink, so the URL is clickable; plain text where links are off. */
function Link({ url, enabled }: { url: string; enabled: boolean }) {
  const text = (
    <Text color="blue" underline>
      {url}
    </Text>
  );
  if (!enabled) return text;
  return <Transform transform={(line) => `\u001b]8;;${url}\u0007${line}\u001b]8;;\u0007`}>{text}</Transform>;
}

/** A text input: the cursor shown as an inverse cell, a secret as dots. */
function FieldView({
  field,
  mask,
  focused,
  placeholder,
}: {
  field: Field;
  mask: boolean;
  focused: boolean;
  placeholder: string;
}) {
  const shown = mask ? field.chars.map(() => "•") : field.chars;
  const hint = field.chars.length === 0 && placeholder ? <Text dimColor>{placeholder}</Text> : null;
  if (!focused) {
    return <Text>{shown.length ? shown.join("") : hint}</Text>;
  }
  return (
    <Text>
      {shown.slice(0, field.cursor).join("")}
      <Text inverse>{shown[field.cursor] ?? " "}</Text>
      {shown.slice(field.cursor + 1).join("")}
      {hint && <Text> {hint}</Text>}
    </Text>
  );
}

/** The agent's `say` lines and the user's messages, newest last, above the chat input. */
function Chat({
  items,
  field,
  focused,
  lines,
  width,
}: {
  items: HistoryItem[];
  field: Field;
  focused: boolean;
  lines: number;
  width: number;
}) {
  const shown = lastLines(
    items.filter((i) => i.tone === "user"),
    lines,
    Math.max(10, width - 2),
  );
  return (
    <Box
      flexDirection="column"
      flexShrink={0}
      borderStyle="single"
      borderLeft={false}
      borderRight={false}
      borderBottom={false}
      borderColor={focused ? "cyan" : "gray"}
    >
      <Box flexDirection="column" height={lines} justifyContent="flex-end">
        {shown.map((line, i) => (
          <Text key={i} color={chatColor(line.item)} wrap="truncate-end">
            {line.first ? chatMark(line.item) : " "} {line.text}
          </Text>
        ))}
      </Box>
      <Box>
        <Text color={focused ? "cyan" : "gray"}>› </Text>
        {focused ? (
          <FieldView field={field} mask={false} focused placeholder="message the agent" />
        ) : (
          <Text dimColor>{field.chars.length ? fieldText(field) : "Tab to message the agent"}</Text>
        )}
      </Box>
    </Box>
  );
}

type ChatLine = { item: HistoryItem; text: string; first: boolean };

/** The last `lines` rows of the conversation, each item word-wrapped to `width`. */
function lastLines(items: HistoryItem[], lines: number, width: number): ChatLine[] {
  const all = items.flatMap((item) =>
    wrapWords(item.text, width).map((text, i) => ({ item, text, first: i === 0 })),
  );
  return all.slice(-lines);
}

/** Splits `text` into lines of at most `width` columns, breaking at spaces where it can. */
export function wrapWords(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    while (rest.length > width) {
      if (line) {
        out.push(line);
        line = "";
      }
      out.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (!line) line = rest;
    else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
    else {
      out.push(line);
      line = rest;
    }
  }
  if (line || out.length === 0) out.push(line);
  return out;
}

function chatColor(item: HistoryItem): string | undefined {
  if (item.tone === "user") return "cyan";
  if (item.tone === "warn") return "yellow";
  return undefined;
}

function chatMark(item: HistoryItem): string {
  if (item.tone === "user") return ">";
  if (item.tone === "warn") return "!";
  return "•";
}

function Footer({ session, step, ui }: { session: Session; step: Step | undefined; ui: Ui }) {
  let keys: string;
  if (session.status === "bailed") {
    keys = "Bailed out. Closing once the agent has heard (Ctrl-C again closes now)";
  } else if (session.status === "done") {
    keys = "Closing…";
  } else if (ui.focus === "chat") {
    keys = "Enter sends and pauses the steps · Esc or Tab back to the step · Ctrl-C bails out";
  } else {
    keys = `${stepKeys(session, step, ui)}Tab chat · Ctrl-C bails out`;
  }
  return (
    <Text dimColor wrap="truncate-end">
      {keys}
    </Text>
  );
}

function stepKeys(session: Session, step: Step | undefined, ui: Ui): string {
  switch (step?.kind) {
    case "ask":
      return `Enter answers · ←→ move · Ctrl-U clears · ${
        step.secret ? `Ctrl-R ${ui.reveal ? "hides" : "reveals"} · ` : ""
      }`;
    case "choose":
      return `↑↓ move · Enter picks · 1-${step.options.length} picks at once · `;
    case "confirm":
      return "←→ or y/n · Enter answers · ";
    case "open":
      return "Enter when done · o opens again · ";
    case "run":
      return session.awaitingApproval(step)
        ? "Enter runs it · "
        : "running, the queue moves on when it succeeds · ";
    default:
      return "";
  }
}
