---
name: decision-review
description: "Catch the user up on recorded decisions as one front page of articles, reviewed in a single reply."
---

The user is catching up on the decisions recorded in their **decision store**. They want the **story**, not the records: what changed, where things stand now, and the history only as far as it explains the present. The output is a **front page** they read top to bottom once.

## 1. Gather

The user's **cursor** is `~/.config/decision-review/<owner>-<home-repo>.json`: `{"seenUntil": "<ISO timestamp>"}`. Gather every `decision` issue updated since then (with no cursor, every one), plus the live decisions they supersede or touch, for context.

```sh
gh issue list -R <owner>/<home-repo> --label decision --state all --limit 500 --search "updated:>=<seenUntil>" --json number,title,body,labels,state,url,updatedAt
```

## 2. Fold

Fold each supersession chain into its newest decision, even one that's partly overtaken itself, carrying the history as one line ("adapters from day one, until [the move to Postgres](…) dropped them in Nov"). A decision that a later one or the code **contradicts**, without being marked superseded, folds the same way: say which overtook it. Amended is still standing. Nothing overtaken stands on its own on the page.

## 3. Write the front page

One self-contained HTML page of **articles** only, each with a headline that states its point and its own angle on what changed. The most consequential lead. Badge each one-way door.

Write for a reader who has read none of the records. Open each article with what the area is for and what it was like before. Use simple language in the domain's terms, short sentences, and real paragraphs: it reads like an article.

Make each article **visual**: show what changed rather than describe it. Wherever a paragraph explains a shape, flow or before-and-after, put a picture beside it, introduced by a sentence. Pick the smallest view that makes the point:

- a `diff` of the shape that changed: a call tree, file tree, component tree, state machine or rule;
- pseudocode for logic, a call tree for control flow, a shallow file tree for where things live;
- a Mermaid diagram for how parts talk to each other, or how a flow runs over time;
- a small HTML or SVG figure for a before-and-after, a comparison of options, or anything too dense for those.

Use real names and data from the records and the code. Most articles want one or two, and a paragraph that a picture already says is cut.

Write in the first person, showing your work: name the alternatives each decision rejected, fold history in where it explains the present, and add a "My take" wherever something is iffy, strange or in tension. End each article with "What to check".

Link each decision from the words that describe it, never by its number.

Explain each domain term where an article first needs it, and say how the language changed: terms added, renamed (old → new, and why) and retired, each linked to the decision behind it. **Bold and Capitalize** a glossary term wherever it means the term, by hand; headings stay in sentence case.

**Complete**: every gathered decision is linked from some article, if only in a closing roundup; an index alongside counts for nothing.

Write the whole page in one pass, then give it a style pass: consistent terms, no unexplained jargon, no repetition between articles, sentences under about 25 words.

Publish it where the user can read it online (the repo's report deploy, if its instructions name one) and send them the link.

## 4. Take one reply

Ask for a single reply: anything they flag, by pasting its link or naming it: revert, question, or supersede with a new decision; everything else on the page counts as reviewed by them. Then, by the decision store's conventions:

- mark every unflagged decision reviewed, closing those whose required reviews are now done;
- review each `revert` as a revert, reopen it, and offer to **record** the reversal;
- open a thread for each `question`;
- **record** each `supersede`.

## 5. Move the cursor

Set `seenUntil` to when the gather began.
