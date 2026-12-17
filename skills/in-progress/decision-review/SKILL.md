---
name: decision-review
description: "Review the decisions you haven't seen yet, as an HTML report, and approve, revert or supersede each."
disable-model-invocation: true
---

The user is catching up on the decisions recorded in their home repo (`docs/agents/decisions.md`), without reading the code.

## 1. Find the unseen

The user's **cursor** is `~/.config/decision-review/<owner>-<home-repo>.json`: `{"seenUntil": "<ISO timestamp>"}`. Unseen means a `decision` issue updated since then; with no cursor, the last 14 days.

```sh
gh issue list -R <owner>/<home-repo> --label decision --state all --search "updated:>=<seenUntil>" --json number,title,body,labels,state,url
```

Order them: open ones `REVIEW-POLICY.md` assigns to the user, blocking first, then the rest. Label `live` any `planned` one whose PR has merged.

## 2. Report

Write one HTML page and open it. Per decision: the record, whether it waits on the user, and its shape drawn the way the `pr` skill draws a change. Attached screenshots go inline.

## 3. Verdicts

Take the decisions waiting on the user one at a time, in the chat:

- **Approve**: review it as `docs/agents/decisions.md` says; close it once the policy's reviews are done.
- **Revert**: review it as a revert, with their reason, reopen it, and offer to **record** the reversal.
- **Supersede**: **record** their new decision, superseding this one.
- **Skip**: leave it.

## 4. Move the cursor

Set `seenUntil` to when this review began.
