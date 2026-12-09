## What it does

`wizard` walks you, step by step, through a procedure only a human can do: wiring up third-party services, running a one-off migration, moving a project from state A to state B. You run a small pane, `@ai-hero/wizard`, in a second terminal. The [agent](https://www.aihero.dev/ai-coding-dictionary/agent) drives it: it opens each URL, says what to click and copy, takes what you paste, and writes it into `.env` files and GitHub Actions secrets and variables.

The agent stays live the whole way. It doesn't write a script up front and hand it over; it queues the whole happy path, commands included, and reads each answer as you give it. When a page looks different from what it expected, or you already have a key, you tell it from the pane and it re-plans. Your secrets still never reach it: they stay in the pane and the places they're written to.

## When to reach for it

You can type `/wizard`, and the agent can also reach for it on its own. When it hits a step you have to take (a key it can't mint, a dashboard it can't click), it asks you to open the pane instead of writing the instructions into the chat, where they scroll away.

Reach for it when the next thing blocking you is a trip through a dashboard:

| Situation | What the wizard does |
| --- | --- |
| A new dev needs six services configured before the app boots | Opens each dashboard in order, captures the keys, writes them to `.env` and CI |
| A one-off migration needs switches flipped in a specific order | Sequences the irreversible steps behind confirmation prompts |
| A project has to move from state A to state B once | Walks the transition and reports what it could not do |
| A command needs a key you just created (a migration, a smoke test) | Queues it as a step: the pane shows the exact command and runs it when you press Enter, with the key injected. Read-only checks run without asking. The agent sees only masked output, and a failure pauses the queue so it can re-plan |

Don't reach for it to *decide* what to build; for that, [grill-with-docs](https://aihero.dev/skills-grill-with-docs) and [to-spec](https://aihero.dev/skills-to-spec) are the tools.

## Prerequisites

- **Node 20 or later**, for `npx @ai-hero/wizard@1`.
- **A second terminal in the same repo.** The pane and the agent find each other by the repo root, so both have to run inside it. The agent queues the route before you open the pane, so it is waiting for you when you start it.
- **`gh`, signed in**, only when a value goes to a GitHub secret or variable. If it's missing, that write fails without stopping the session, and the closing screen lists it as something to set by hand.

## The pane and the queue

The agent works in two moves. First it scopes the procedure from the repo, reading `.env*`, `docker-compose*`, framework config, and every `secrets.*` / `vars.*` reference in `.github/workflows/`, because each of those is a value the wizard has to produce. Then it asks you to start the pane and queues small **steps** into it: a line of instruction, a URL to open, a value to type, a pick from a list, a yes/no.

The pane takes over the terminal. A header carries the session's title, a progress bar, and whether the agent is thinking or waiting on you. A timeline down the left marks each step done, current or queued, with badges for where each value landed (`.env ✓`, `gh secret ✓`, or a ✗ when a write failed). The current step sits in a card beside it, under the agent's latest instructions, and a strip along the bottom holds only your messages to the agent. When it's over, a table lists every key, where it went, and whether it was a secret (shown only as "set"). The agent queues the whole happy path up front. If a step goes wrong, Tab over and tell it: the queue pauses while it re-plans.

For each value, scoping decides where it goes:

| Destination | When |
| --- | --- |
| `.env` only | Local dev needs it, CI doesn't |
| GitHub secret | CI reads it, and it's sensitive |
| GitHub variable | CI reads it, and it's public |
| Both `.env` and a secret | Local dev and CI both need it |
| Nowhere | The step is a pure action: a switch flipped, a plan upgraded |

## Talking back

Every step has the same three keys:

| Key | What happens |
| --- | --- |
| Enter | Answers the step |
| Tab | Moves to the chat input at the bottom. Sending a message pauses the queue, and the agent reads it and re-plans |
| Ctrl-C | Bails out. The agent hears it and stops |

Each card adds its own: arrow keys or a number to pick from a list, arrow keys or y/n for Yes / No, Ctrl-R to reveal a secret while you type it, `o` to open a page again. The footer always lists the keys that work right now.

The message is the whole point of the live pane. "I already have that key." "The page has no Reveal button." "Wrong project, go back." Each one reaches the agent mid-procedure, and the steps after it change to match.

## Common questions

**Do my API keys end up in the model's context?**

No. A secret you type into the pane is hidden as you type it, written straight to `.env`, `gh secret` or `gh variable`, and held in the pane's memory. The agent is told only that it was set. When the agent needs to run a command with that key, the pane runs it and sends back the output with the key replaced by `***`. This holds only for values typed into the pane. If you paste a key into the chat, it's in the [context](https://www.aihero.dev/ai-coding-dictionary/context) like any other pasted text.

**Can I go back and fix a value I mistyped?**

Yes, by telling the agent. Press Tab, say which value was wrong, and it queues that step again. The new answer overwrites the old one in `.env`. There's still no back key that rewinds the queue by itself.

**Where did the bash script go?**

It's gone, along with `template.sh`. The wizard used to be a script the agent wrote and you ran on your own, with no way to reach the agent until it finished. The pane replaces it: the same opened URLs, hidden secret entry and `.env` / `gh` writes, with the agent live on the other end. Nothing is generated or saved to the repo.

**Does it know what I've already set up?**

Partly. It reads the repo before it asks, so it scopes to values that are missing rather than starting from zero the way a README does. If a key already exists in `.env`, the pane offers it back and Enter keeps it. What it can't see is the third-party service: if you created the Stripe account but never saved the key, it still sends you to the dashboard. Tell it from the pane when you're ahead of it.

**Does it work on Windows?**

Yes. The pane is a Node program, not bash, so it runs the same in PowerShell, WSL, macOS and Linux, and it opens URLs with whatever the platform provides.

**Does it work outside Claude Code?**

It works in any [harness](https://www.aihero.dev/ai-coding-dictionary/harness) whose agent can run shell commands and keep one running in the background, since that's how it hears your answers. The [skill](https://www.aihero.dev/ai-coding-dictionary/skill) is model-invoked, so it's listed everywhere: type `/wizard` in Claude Code or `$wizard` in Codex, or just describe the setup you're stuck on.

**Where does it sit in the workflow, after grilling and the spec?**

Nowhere in particular. It's a standalone, not a chain step. The trigger is a manual procedure showing up, which can happen at any point: before you start, mid-build, or long after ship. It also works as a discovery tool: scoping finds the hidden prerequisites of a task, like the three API keys you hadn't thought about, before you commit to the work.

## It's working if

- Every URL is opened before you're asked for the value from that page.
- Secrets are typed as dots (Ctrl-R shows them only to you), and the agent's side of the session shows them only as "set" or `***`.
- A message from the pane changes what the agent queues next.
- Re-running the setup costs one Enter per value you already have.
- The closing table lists each key and where it was written, and separately what you still have to finish by hand.

## Where it fits

`wizard` is a reach-for-it-anytime standalone, sitting at the line where automation stops and a human has to click. Its nearest neighbour is [setup-matt-pocock-skills](https://aihero.dev/skills-setup-matt-pocock-skills), because both exist to get a repo into a working state: that one configures this skill set, and `wizard` walks you through everything else. It also pairs with [implement](https://aihero.dev/skills-implement): when a build lands a feature that needs credentials or a manual cutover, the wizard covers the steps only a human can do. When you're unsure which skill fits the moment, [ask-matt](https://aihero.dev/skills-ask-matt) routes you.
