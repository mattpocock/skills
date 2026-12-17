---
name: decision-review
description: "Review the decisions you haven't seen yet, as an HTML report, and approve, revert or supersede each."
disable-model-invocation: true
---

The user wants to **review decisions**: the ones recorded in their home repo, as `docs/agents/decisions.md` describes, that they haven't seen yet. This is how they keep up with a project without reading its code. Decisions behind a module's interface aren't recorded, so the review stays small.

## 1. Find what's unseen

Read `docs/agents/decisions.md` for the home repo, and the home repo's `REVIEW-POLICY.md`.

The user's **cursor** is a local file, `~/.config/decision-review/<owner>-<home-repo>.json`, holding `{"seenUntil": "<ISO timestamp>"}`. Unseen means a `decision` issue created or updated after `seenUntil`. With no cursor, take the last 14 days and say so.

```sh
gh issue list -R <owner>/<home-repo> --label decision --state all --search "updated:>=<seenUntil>" --json number,title,body,labels,state,assignees,updatedAt,url
```

Put first the open decisions the policy assigns to this user, blocking ones before after-merge ones, then everything else unseen.

Before writing the report, label `live` any `planned` decision whose **Implemented in** PR has merged.

## 2. Show the report

Write one HTML page and open it. Per decision: the title linking the issue, the decision, what it beat and why, door and blast radius, who decided it and at which commit, who has reviewed it, and whether it's waiting on this user. Show the decision's shape the way the `pr` skill shows a change: the smallest diagram, interface sketch or diff that makes it clear. Attached screenshots go inline.

## 3. Take the verdicts

Walk the user through the decisions waiting on them, one at a time, in the chat. For each:

- **Approve**: comment `Reviewed: approve`, add them to **Reviewed by**, and close the issue if `REVIEW-POLICY.md` needs no other review.
- **Revert**: comment `Reviewed: revert` with their reason, and reopen it if closed. Offer to make the revert, as a new decision that supersedes this one.
- **Supersede**: record their decision as a new one that supersedes this, as `docs/agents/decisions.md` says.
- **Skip**: leave it for later.

Decisions not waiting on them are for reading: they can still give a verdict on any of them.

## 4. Move the cursor

When the user is done, set `seenUntil` to when this review began, so anything that changed during it comes up next time.
