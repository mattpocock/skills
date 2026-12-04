# Links

The sections are cross-linked rigorously, and every link is checked.

## Cross-link rules

- **Learn and Guides to Reference**: every inline-code mention of a public export links to its entry. Every mention, not only the first.
- **Guides to Learn**: every concept a Guide relies on links to its home in Learn.
- **Reference to Learn**: every entry links to at least one Learn heading.

The cross-links check fails the build on an unlinked export mention in Learn or a Guide, and on an entry with no link to Learn.

## The link check

Every internal link resolves to a page that exists, and every anchor to a heading that exists. A broken link or anchor fails the build.

## The URL list and redirects

The repo commits a list of every published URL: every page and every heading anchor. The build regenerates it, so a rename shows up as a diff in review.

The redirects check compares the regenerated list with the committed one:

- A page that leaves the list needs a redirect to its new home.
- An anchor that leaves the list needs an alias on its new heading. A server cannot redirect a fragment.
- A page or anchor with no new home (a deleted export) redirects to its nearest parent page.

Redirects and aliases stay for good. A link in an old tweet or answer keeps working.
