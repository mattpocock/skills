---
"mattpocock-skills": minor
---

`wizard` drives the new `@ai-hero/wizard` pane instead of generating a bash script. The user runs `npx @ai-hero/wizard@1` in a second terminal, and the agent queues small steps into it, reads each answer as it comes, and re-plans when the user sends a message. Secrets are typed into the pane and written straight to `.env`, `gh secret` or `gh variable`, so the agent never sees them. `template.sh` is gone.
