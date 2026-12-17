---
name: decision-review
description: "Catch the user up on recorded decisions as one front page of articles, reviewed in a single reply."
---

The user is catching up on the decisions recorded in their home repo (`docs/agents/decisions.md`). They want the **story**, not the records: what changed, where things stand now, and the history only as far as it explains the present. The output is a **front page** they read top to bottom once.

## 1. Gather

The user's **cursor** is `~/.config/decision-review/<owner>-<home-repo>.json`: `{"seenUntil": "<ISO timestamp>"}`. Gather every `decision` issue updated since then (with no cursor, every one), plus the live decisions they supersede or touch, for context.

```sh
gh issue list -R <owner>/<home-repo> --label decision --state all --limit 500 --search "updated:>=<seenUntil>" --json number,title,body,labels,state,url,updatedAt
```

## 2. Fold

Fold each supersession chain into its newest decision, even one that's partly overtaken itself, carrying the history as one line ("adapters from day one, until #31 dropped them for Postgres in Nov"). A decision that a later one or the code **contradicts**, without being marked superseded, folds the same way: say which overtook it. Amended is still standing. Nothing overtaken stands on its own on the page.

## 3. Write the front page

One self-contained HTML page: a series of **articles**, each with a headline and its own angle on what changed (a subsystem reshaped, a direction reversed, a tension between two decisions, what a week of building settled). The most consequential lead. Be creative with the angles and the layout: the aim is the richest picture of the system in one place.

Draw rather than describe, the way the `pr` skill shows a change: pseudocode, call trees, file trees, interface sketches, diagrams and diffs over prose. Folded history goes inline, where it explains the present.

**Complete**: every gathered decision is linked from some article, by its issue number, if only in a closing roundup; an index alongside is optional and counts for nothing.

Publish it where the user can read it online (the repo's report deploy, if its instructions name one) and send them the link.

## 4. Take one reply

Ask for a single reply: anything they flag, as `revert #n`, `question #n` or `supersede #n: <new decision>`; everything else on the page counts as reviewed by them. Then, as `docs/agents/decisions.md` says:

- mark every unflagged decision reviewed, closing those whose required reviews are now done;
- review each `revert` as a revert, reopen it, and offer to **record** the reversal;
- open a thread for each `question`;
- **record** each `supersede`.

## 5. Move the cursor

Set `seenUntil` to when the gather began.
