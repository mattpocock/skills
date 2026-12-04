---
"@ai-hero/wizard": major
---

First release of `@ai-hero/wizard`: a second terminal pane that walks a human through the steps only they can take, driven by an agent over a local socket. The human runs `npx @ai-hero/wizard@1`; the agent queues `say`, `open`, `ask`, `choose` and `confirm` steps, reads each answer with `wait`, runs commands with `exec`, and names the session with `title`. The pane is full screen: a header with progress, a timeline of steps with badges for where each value landed, the current step as a card, a chat strip for talking back to the agent (Tab), and a closing table of every key. Secrets stay in the pane and the files or GitHub settings they are written to, and never reach the agent.
