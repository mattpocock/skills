# Decisions

This repo's **decision store** is the issues in the home repo, `<owner>/<home-repo>`, labelled `decision` and `repo/<this-repo>`. They are the source of truth for why the code is shaped as it is. The **review policy**, the home repo's `REVIEW-POLICY.md`, says who reviews which decisions, and whether that blocks the merge.

## Review policy

Before you file a decision or merge a PR, read the review policy:

```sh
gh api repos/<owner>/<home-repo>/contents/REVIEW-POLICY.md -H "Accept: application/vnd.github.raw"
```

## Read

Before working on an area, read its decisions in force. Open ones are still in review: the direction of travel, not settled.

```sh
gh issue list -R <owner>/<home-repo> --label decision --label repo/<this-repo> --state all --search "-label:superseded <area keywords>"
```

## Record

**Record** a decision whenever a choice between real alternatives is visible from outside the module it's in: the user's view, behaviour, data shape, module shape, API design, public interfaces, dependencies. Choices behind the interface belong to the code and its review. It happens when:

- you pick an option the spec or ticket left open;
- a human corrects or overrides you;
- a reviewer and the author disagree, including "accepted risk" and "fix it later";
- a failed check changes the spec or the approach;
- something is removed, or an earlier decision reversed;
- the choice is a one-way door.

One issue per decision, titled with the decision. A clarification edits the existing one.

```md
**Decision:** <what was chosen, in the decider's words where there are any>
**Rejected:** <each alternative, and why it lost>
**Door:** <one-way or two-way>. **Blast radius:** <one word: what breaks if it's wrong>
**Decided by:** <@human, or "agent (<skill>)"> on <date>, at `<repo>@<short sha>`
**Implemented in:** <PR, once there is one>
**Reviewed by:** <@human on <date>, one per review, or "nobody yet">
**Supersedes:** <#n, if any>
```

```sh
gh issue create -R <owner>/<home-repo> --label decision --label repo/<this-repo> --label planned --title "<decision>" --body-file <file> [--attach <screenshot>]
```

Label it `planned`, then `live` once its code merges. A question nobody can settle yet is labelled `undecided` instead, with the options and a recommended answer.

**Open** means it still needs a review the review policy requires; file it closed when it needs none. A decision the user made themselves is reviewed by them already: file it closed. A review is a `Reviewed: approve` or `Reviewed: revert` comment from the reviewer, plus their name on **Reviewed by**.

A decision that replaces another names it under **Supersedes**; the old one gets "Superseded by #n", the `superseded` label, and is closed.

A PR lists the decisions it implements in its body (`Decisions: <owner>/<home-repo>#12, #15`), so name them in your commit messages.
