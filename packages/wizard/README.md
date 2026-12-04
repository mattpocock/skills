# @ai-hero/wizard

A second terminal pane that walks a human through the steps only they can take (opening dashboards, pasting keys, confirming irreversible actions), driven live by an agent. It is the harness behind the [`wizard` skill](https://github.com/mattpocock/skills/blob/main/skills/engineering/wizard/SKILL.md).

## The human's side

In a second terminal, inside the repo the agent is working on:

```sh
npx @ai-hero/wizard@1
```

The pane takes over the whole terminal (its alternate screen, given back on exit) and shows "waiting for the agent" until the agent queues a step. Then it shows:

- a header with the session's title, a progress bar, and whether the agent is thinking or waiting on you;
- a timeline on the left: each step done (✓, with badges like `.env ✓` or `gh secret ✗`), current (▸), or queued (dimmed). Below 80 columns it stacks above the card;
- the current step as a card on the right;
- a chat strip at the bottom with the agent's `say` lines and your messages;
- on `done` or a bail, a table of each key, its value (a secret only as "set") and where it went, printed again to the normal screen once the pane closes.

| Key | Does |
| --- | --- |
| Enter | Answers the step |
| ← → Home End, Backspace, Ctrl-U | Edit a typed answer (paste works too) |
| Ctrl-R | Reveals or hides a secret while you type it |
| ↑ ↓ or a number | Picks a `choose` option |
| ← → or y / n | Picks Yes or No on a `confirm` (No is selected first) |
| o | Opens an `open` step's URL or file again |
| Tab | Moves between the step and the chat input. Sending a message pauses the queue until the agent re-plans |
| Ctrl-C | Bails out of the session |

## The agent's side

Each verb connects to the pane, prints one JSON line, and exits. `npx @ai-hero/wizard@1 --help` lists them with their flags.

| Verb | Does |
| --- | --- |
| `say "<text>"` | Queues an instruction line |
| `open <url\|path>` | Queues opening a URL in the browser or a file in the editor; Enter moves on |
| `ask KEY "<prompt>" [--secret] [--to .env\|gh-secret\|gh-var]...` | Queues a typed answer, written to each `--to` as it is given |
| `choose "<prompt>" <option>...` | Queues a pick from 2 to 9 options |
| `confirm "<question>"` | Queues a Yes / No, No selected |
| `title "<text>"` | Names the session in the pane's header, at once rather than queued |
| `wait` | Blocks until the next event and prints it: an answer, a message, or a bail |
| `exec --env KEY [--env KEY]... -- <cmd...>` | Runs a command in the pane with those answers injected; secrets come back as `***` |
| `clear` | Drops queued steps the human hasn't seen |
| `done ["<summary>"]` | Shows the finish screen and closes the pane |

With no pane running, every agent verb exits 1 with `no wizard pane running`.

## Secrets and state

- A `--secret` answer stays in the pane's memory and its destinations. Its event carries `"set": true`, never the value, and `exec` masks it in output.
- `--to .env` upserts `KEY='value'`: idempotent, the file created at mode 0600, an existing file's mode kept, a symlink written through. An existing value is offered as the default, and one the pane can't decode is kept as is rather than wiped.
- `--to gh-secret` and `--to gh-var` run `gh secret set KEY` / `gh variable set KEY` with the value on stdin.
- Nothing else touches disk. The pane and the agent meet on a socket in the temp dir (mode 0600) named from the repo root, or a named pipe on Windows, removed when the pane exits.

## Try it locally

From a clone of [mattpocock/skills](https://github.com/mattpocock/skills):

```sh
npm install
npm run build -w @ai-hero/wizard
```

Pane 1 (the human):

```sh
node packages/wizard/dist/cli.js
```

Pane 2 (playing the agent), from the same repo:

```sh
node packages/wizard/dist/cli.js title "Trying it out"
node packages/wizard/dist/cli.js say "hi"
node packages/wizard/dist/cli.js ask NAME "Your name?"
node packages/wizard/dist/cli.js wait
```

Answer in pane 1, and `wait` prints `{"type":"answer","id":"s2","key":"NAME","value":"..."}`. `npm run wizard -- <verb>` from the repo root is the same command.

Tests, typecheck and build:

```sh
npm test -w @ai-hero/wizard
npm run typecheck -w @ai-hero/wizard
npm run build -w @ai-hero/wizard
```
