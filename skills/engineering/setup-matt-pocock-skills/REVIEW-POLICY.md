# Review Policy

How this team reviews decisions. Agents read this before filing a decision or merging a PR. Each rule says which decisions it covers, who reviews them, and whether the review **blocks** the merge or comes **after** it.

## Default

- Every decision made by an agent: a human reviews it, blocking.

## Merging

- An agent may merge a PR once every decision it lists has had its blocking reviews and the repo's checks pass.

## Per repo

<!-- Override the default for one repo, e.g.:
### repo/billing
- One-way doors: @lead reviews, blocking.
-->
