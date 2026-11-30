---
"mattpocock-skills": patch
---

`domain-modeling` now says what happens to an ADR once the code moves on: the code stays the source of truth for what the app does, a reversal gets a new ADR that names the dropped approach, and the old ADR is deleted. The optional Status field is gone, since it went stale ([#822](https://github.com/mattpocock/skills/issues/822)). Thanks to @iKon85.
