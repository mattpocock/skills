---
name: decision-review
description: "Catch the user up on recorded decisions as one front page: headlines, where things stand, the rest below the fold, reviewed in a single reply."
---

The user is catching up on the decisions recorded in their home repo (`docs/agents/decisions.md`). They want the **story**, not the records: what changed, where things stand now, and the history only as far as it explains the present. The output is a **front page** they read top to bottom once.

## 1. Gather

The user's **cursor** is `~/.config/decision-review/<owner>-<home-repo>.json`: `{"seenUntil": "<ISO timestamp>"}`. Gather every `decision` issue updated since then (with no cursor, every one), plus the live decisions they supersede or touch, for context.

```sh
gh issue list -R <owner>/<home-repo> --label decision --state all --limit 500 --search "updated:>=<seenUntil>" --json number,title,body,labels,state,url,updatedAt
```

## 2. Fold

Fold each supersession chain into its newest decision, even one that's partly overtaken itself, carrying the history as one line ("adapters from day one, until #31 dropped them for Postgres in Nov"). A decision that a later one or the code **contradicts**, without being marked superseded, folds the same way: say which overtook it. Amended is still standing. Nothing overtaken stands on its own on the page.

## 3. Rank

Group what's left by area of the system. Rank by how much each changes the user's picture of it: one-way doors, reversals, contradictions between decisions, open decisions the policy says block a merge, then blast radius. Two-way doors that confirm the obvious sink.

## 4. Write the front page

One self-contained HTML page:

1. **Headlines**: the 3 to 5 items ranked highest, each one sentence, its decisions linked beneath.
2. **Where things stand**: per area, a short paragraph of the current state, written from the live decisions. Folded history lives here, inline, and only here.
3. **Below the fold**: every other decision, one line each, two-way doors last.

Number every decision on the page by its issue number. Publish it where the user can read it online (the repo's report deploy, if its instructions name one) and send them the link.

## 5. Take one reply

Ask for a single reply: anything they flag, as `revert #n`, `question #n` or `supersede #n: <new decision>`; everything else on the page counts as reviewed by them. Then, as `docs/agents/decisions.md` says:

- mark every unflagged decision reviewed, closing those whose required reviews are now done;
- review each `revert` as a revert, reopen it, and offer to **record** the reversal;
- open a thread for each `question`;
- **record** each `supersede`.

## 6. Move the cursor

Set `seenUntil` to when the gather began.
