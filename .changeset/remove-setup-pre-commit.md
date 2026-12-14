---
"mattpocock-skills": patch
---

Remove the **`setup-pre-commit`** skill. It sat frozen in `misc/`, and its last step staged and committed every changed file, sweeping unrelated work-in-progress into the commit. Thanks @kashman001 for reporting it ([#1597](https://github.com/mattpocock/skills/issues/1597)). Nothing replaces it. Ask your agent to set up Husky and lint-staged directly, or keep your installed copy.
