---
"mattpocock-skills": patch
---

`wizard` no longer writes an empty value over a saved `.env` value it can't decode, such as `"pa\$\$word"`, when Enter is pressed at its prompt: it warns and asks for the value again ([#1500](https://github.com/mattpocock/skills/issues/1500)). Thanks to @shuhuNB515.
