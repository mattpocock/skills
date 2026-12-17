# Decisions

Decisions made while working on this repo are recorded as issues in the **home repo**, `<owner>/<home-repo>`, labelled `decision` and `repo/<this-repo>`. The home repo is the source of truth for why the code is shaped the way it is, so read it before deciding anything, and record every decision there, never in this repo.

How decisions are reviewed is the team's practice. It lives in the home repo's `REVIEW-POLICY.md`, in plain English: who reviews which decisions, and whether the review blocks the merge or comes after it. Read it before filing a decision or merging a PR.

## Read

Before working on an area, read the decisions about this repo that are still in force:

```sh
gh issue list -R <owner>/<home-repo> --label decision --label repo/<this-repo> --state all --search "-label:superseded <area keywords>"
```

Open ones haven't finished review yet; treat them as the direction of travel, not as settled. If your work would contradict a decision, say so rather than quietly overriding it.

## When to record one

Record a decision when **a choice was made between real alternatives, and it's visible from outside the module it's in**: to the user, to callers, or in the data. That covers what the user sees, behaviour, data shape, module shape, API design, public interfaces and new dependencies.

The moments it happens:

- You pick between options the spec or ticket left open: anywhere you could have stopped to ask.
- A human corrects or overrides you.
- A reviewer and the author disagree, including "accepted risk" and "fix it later".
- A check fails and the spec or the approach changes, not just the code.
- Something is removed, or an earlier decision is reversed.
- Anything that's a one-way door.

Don't record choices behind a module's interface (how it's built, naming, style, structure): retro reviews those through the code. Don't record a clarification of an existing decision: edit that one instead.

## The record

One issue per decision. Title: the decision, in a few words. Body:

```md
**Decision:** <what was chosen, in the decider's words where there are any>

**Rejected:** <each alternative, and why it lost>

**Door:** <one-way or two-way>
**Blast radius:** <one word, and what breaks if it's wrong>

**Decided by:** <@human, or "agent (<skill>)"> on <date>, at `<repo>@<short sha of HEAD>`
**Implemented in:** <PR or commit, once there is one>
**Reviewed by:** <@human on <date>, one per review; "nobody yet" until then>

**Supersedes:** <#n, if any>
```

Labels: `decision`, `repo/<this-repo>`, and one of `planned` (decided, not built), `live` (in the code) or `superseded`. Attach screenshots with `--attach` where they show the decision better than words.

```sh
gh issue create -R <owner>/<home-repo> --label decision --label repo/<this-repo> --label planned --title "<title>" --body-file <file>
```

## Open and closed

An issue is **open** until the reviews `REVIEW-POLICY.md` requires for it are done, then **closed**. A decision that needs no review is filed and closed straight away; its **Reviewed by** still says "nobody yet", so nobody mistakes it for reviewed.

A review is a comment on the issue, `Reviewed: approve` or `Reviewed: revert`, posted by the reviewer, plus their name on the **Reviewed by** line.

When a decision replaces an older one, link the old one under **Supersedes**, then label the old one `superseded`, add "Superseded by #n" to its body, and close it.

## Undecided questions

A question nobody could settle yet is filed the same way, labelled `undecided` instead of `planned`, with the options and the recommended answer in the body. It stays open until someone decides it, at which point it becomes the decision.

## PRs

A PR that implements decisions lists them in its body, one per line:

```md
Decisions: <owner>/<home-repo>#12, <owner>/<home-repo>#15
```

and each decision's **Implemented in** links the PR.
