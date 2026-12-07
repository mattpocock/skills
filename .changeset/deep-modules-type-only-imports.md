---
"mattpocock-skills": patch
---

setup-ts-deep-modules: the dependency-cruiser config now sees `import type`, so type-only deep imports no longer slip past the boundary rules, and type-only cycles aren't flagged. The verify step also explains a run that cruises 0 modules (an unsupported TypeScript version). Thanks to @trenddreamer.
