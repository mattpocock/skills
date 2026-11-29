---
"mattpocock-skills": patch
---

`wizard` now re-prompts when a saved `.env` value cannot be decoded, instead of accepting a bare Enter as an empty answer and silently overwriting the stored value ([#1500](https://github.com/mattpocock/skills/issues/1500)).
