---
"@ai-hero/wizard": major
---

First release of `@ai-hero/wizard`: a second terminal pane that walks a human through the steps only they can take, driven by an agent over a local socket. The human runs `npx @ai-hero/wizard@1`; the agent queues `say`, `open`, `ask`, `choose` and `confirm` steps, reads each answer with `wait`, and runs commands with `exec`. Secrets stay in the pane and the files or GitHub settings they are written to, and never reach the agent.
