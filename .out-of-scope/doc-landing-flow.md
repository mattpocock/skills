# When docs land relative to code

The skills don't decide when a `GLOSSARY.md` change or an ADR is committed relative to the code it describes. Requests to hold planned decisions back until the code lands, to give ADRs a proposed/accepted status with a promotion step, or to keep planned docs somewhere else until the work ships are out of scope.

## Why this is out of scope

This is the user's flow to manage, and teams handle it very differently. Some want an ADR on main before any code, so the decision is agreed and visible while the work is built. Others commit it with the branch that builds it, and others keep planning docs out of the repo entirely. Glossaries raise the same question. A rule in the skills would suit one of these flows and break the rest.

The skills write the docs. Where they're committed, and when, is up to you: your branching strategy, your review process, or your own `CLAUDE.md` / `AGENTS.md` can set the rule for your repo.

## Prior requests

- #299: "grill-with-docs can write ADRs for unimplemented work, poisoning docs/adr/ as in-force context"
