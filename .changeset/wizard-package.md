---
"@ai-hero/wizard": major
---

First release of `@ai-hero/wizard`: a second terminal pane that walks a human through the steps only they can take, driven by an agent over a local socket. The human runs `npx @ai-hero/wizard@1`; the agent queues `say`, `open`, `ask`, `choose`, `confirm` and `run` steps (a `run` shows its command and executes in the pane when the user presses Enter, or at once with `--auto` for read-only checks, and a failure pauses the queue), can queue the whole route before the pane opens, reads each answer with `wait`, runs commands with `exec`, and names the session with `title`. The pane is full screen: a header with progress, a timeline of steps with badges for where each value landed, the current step as a card under the agent's latest instructions, a strip of the user's messages to the agent (Tab), and a closing table of every key. Secrets stay in the pane and the files or GitHub settings they are written to, and never reach the agent.
