---
name: wizard
description: Walk a human through steps only they can perform, live, in a second terminal pane you drive. Use when provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover. Don't invoke this for steps the agent can perform itself.
---

# Wizard

A **wizard** is a second terminal pane, `@ai-hero/wizard`, that the user runs and you drive. You queue small steps into it (open this URL, paste that key, pick one, confirm); it shows them one at a time, writes each answer where it belongs, and reports back. You stay in the loop the whole way, so the procedure bends as it goes: a page that looks different, a key that already exists, a question the user sends mid-step.

Secrets never reach you. A `--secret` answer lives only in the pane's memory and its destinations (`.env`, `gh secret`, `gh variable`); you get `"set": true` back, never the value. Commands that need a secret run inside the pane through `exec`, which hands you their output with every secret masked as `***`.

## 1. Scope the procedure

Work out every manual step the human must take and every value it produces. Read the repo first, don't ask cold:

- For setup: `.env`, `.env.example`, `.env.*`, `README`, `docker-compose*`, framework config, and `.github/workflows/*` (every `secrets.*` / `vars.*` reference is a value the wizard must produce).
- For a migration or transition: the current state, the target state, and the irreversible actions between them.

For each step, write the precise path a human follows: which URL, what to click, where the value shows, which key it fills ("Dashboard > Developers > API keys > Reveal test key > copy"). Where you don't know the current UI or command, check the docs or ask: never invent steps.

**Done when:** every step is named in dependency order, and for each value you know where the human gets it, where it's written (`.env`, a GitHub secret or variable, several, or nowhere), and whether it's secret.

## 2. Queue the plan, then start the pane

Queue before the user opens the pane, so the whole route is waiting when it starts. Every verb below is `npx @ai-hero/wizard@1 <verb>`, run from this repo; `--help` lists them all with their flags. With no pane open yet, the verbs hold the steps for it and still return their ids.

1. Name the session with `title "<what this sets up>"`. It starts a fresh plan and shows in the pane's header.
2. Queue the whole happy path (section 3), starting with a `say` that gives the plan in a sentence.
3. Start `wait` in the background. It waits for the pane to open, then blocks until the next event, prints it as one JSON line, and exits. Re-run it after every event, for the whole session, so you always hear the next one.
4. Ask the user to run this in a second terminal, from this repo (the pane and your verbs find each other by the repo root):

```sh
npx @ai-hero/wizard@1
```

**Done when:** the plan is queued, `wait` is running, and the user has been asked to open the pane.

## 3. Queue small steps

Each verb queues one step and returns its id at once, pane open or not; the pane shows them in order.

| Verb | Use it for |
| --- | --- |
| `say "<text>"` | One instruction line, no answer |
| `open <url\|path>` | Send the user to a page or file; they press Enter when done there |
| `ask KEY "<prompt>" [--secret] [--to .env\|gh-secret\|gh-var]...` | A typed value, written to every `--to` the moment it's given |
| `choose "<prompt>" <option>...` | Pick one from a list |
| `confirm "<question>"` | Yes / No, No selected first |
| `run [--env KEY]... [--auto] -- <cmd...>` | A command (a migration, a deploy, a smoke test). The pane shows it and runs it when the user presses Enter, with those values injected and every secret masked. `--auto` runs it without asking: only for read-only checks (`whoami`, a health-check `curl`); anything that writes, migrates, deploys or spends money asks |

Hold this bar:

- **Open before you ask.** `open` the page a value comes from, then `ask` for it, so the user is never asked to paste something they haven't been sent to fetch.
- **`--secret` for anything secret.** It hides the typing and keeps the value out of every event.
- **`--to` every value that persists**, and `gh-secret` / `gh-var` only for names CI actually reads. An existing `.env` value is offered back as the default, so a re-run costs the user one Enter per value already set.
- **`confirm` before anything irreversible**, and act only on `"value": true`.
- **Queue the whole happy path**: every step to the end, as if each one goes well. When one doesn't, the user sends you a message, the queue pauses, and you `clear` and re-plan from there.

Commands belong in the queue as `run`, so the happy path carries on through them without waiting on you. Use `exec --env KEY [--env KEY2] -- <cmd...>` only when you need the output before you can plan the next step (does this resource exist yet?): it runs once the queue drains and returns the masked output and exit code. Reach secret values only through `run` or `exec`.

## 4. React to each event

| Event | Do |
| --- | --- |
| `{"type":"answer","id","key?","value?","set?","kept?","wrote?","failed?"}` | Move on. A `failed` destination: tell the user, or queue a step to fix it |
| `{"type":"ran","id","code","output"}` | A `run` finished, `output` masked. Exit 0: the queue has moved on. Anything else pauses it: re-plan from the output as for a message |
| `{"type":"message","text"}` | The queue is paused. Re-plan from the message: `clear` to drop what's queued, or queue the new steps (either resumes it) |
| `{"type":"bail"}` | The user ended the session. Stop queueing, summarise what's done and what's left in chat |

**Done when:** every value from step 1 is answered and landed where step 1 said, or the user bailed.

## 5. Finish

Run `done "<one-line summary>"`. The pane shows what it wrote and what failed, and closes. Then report the same in chat, with anything the user still has to do by hand.
