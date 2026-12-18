---
paths:
  - "data/recipes.json"
  - "recipe-card.js"
  - "scripts/refresh-week-meals.js"
  - "scripts/lib/recipe-overlay.js"
  - "scripts/lib/refresh-meals.js"
  - "scripts/test-recipe-overlay.js"
  - "scripts/test-refresh-meals.js"
---

# Two copies of every recipe

Loads when you touch the recipe collection, the recipe card or the refresh step.

## Two copies of every recipe — and how they're kept in step

Every recipe lives twice:

| copy | where | who reads it |
|---|---|---|
| **collection** | `data/recipes.json` | Agent X, and CI when it refreshes week snapshots and builds grocery lists |
| **overlay** | Firebase `/recipe-edits/<id>` | The site — every card, the detail view, and the week page's recipe picker apply it over the collection |

An in-app edit (`saveRecipeEdit` in `recipe-card.js`) writes the overlay instantly and then
commits the same recipe into `data/recipes.json` through the GitHub token. The overlay stores
exactly a `recipes.json` entry plus two stamps: `editedAt` (when the phone saved it) and
`committedAt` (set once the commit landed). **Until the stamps match, the edit is pending and
the grocery list cannot see it** — so a failed commit alerts, and pending edits are retried
quietly the next time either phone opens the app (`flushPendingEdits`).

CI closes the loop from both directions in `refresh-week-meals.js`, before it touches any week:
- a **pending** overlay is folded into `data/recipes.json` (and committed with the grocery lists);
- a **committed** overlay that differs from the collection means the collection moved since — a git
  edit by Agent X or a Claude session — so the overlay is rewritten from the collection.

The overlay writes wait in a file until the commit step has actually landed (`COMMIT_LANDED` in
the workflow), because stamping an overlay "committed" for a commit that got rejected would make
the next run think the collection was newer and revert the phone's edit.

This exists because the coconut curry salmon was edited on a phone before the commit-on-edit
existed (June 2026); the overlay said two cans, `recipes.json` said one, and when the week was
planned in September the refresh step "corrected" the week back to one can and shopped for it.

Rules that follow:
- **Editing `data/recipes.json` in git is fine** — CI mirrors the change into the overlay on its
  next run. There's no need to touch Firebase by hand.
- Never write `/recipe-edits` with week fields (`label`, `day`, `date`) or without stamps.
  `toCore` in `scripts/lib/recipe-overlay.js` and `toCoreRecipe` in `recipe-card.js` are the
  same shape on purpose; the two are compared through it, so they must stay identical.
- Ticked grocery lines are still never renamed (see **Grocery Lists**). A recipe edit that changes
  a quantity someone has already ticked shows up as new lines, not a rewritten one.
