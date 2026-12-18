---
paths:
  - "recipe-card.js"
  - "recipes.html"
  - "recipe-filters.js"
  - "scripts/lib/cooked-index.js"
  - "scripts/sync-firebase.js"
  - "scripts/test-cooked-index.js"
---

# Recipe cards, favorites, sorting and "last cooked"

Loads when you touch the recipe card, the Recipes page or the cooked index.

A card (`RecipeCard.makeCard` in `recipe-card.js`) is deliberately quiet: the thumbnail, the
name, and one small line under it — **"Last cooked Sep 14"** (with the year once it isn't this
year), or nothing at all if the recipe never has been. No tags, no cook time, no chevron, and on
the week page no day either; the day lives in Edit mode's slots. A **favorite** shows a gold
star just ahead of the name.

- **The detail view's hero subtitle** is the meta minus its cooking method ("30 min · Serves 4";
  `heroMeta` drops the second segment unless it's the servings, the same reading as
  `parseMethods` in `recipes.html`). Under it, a second line: "Last cooked Sep 15 · Cooked 3
  times in the last 6 months" (once / twice / "Not cooked in the last 6 months"); nothing when
  never cooked, and never in the Explore preview.
- **Favorites** are toggled from the star in the top-right of the detail view, beside the ⋯ menu.
  They're shared between the two accounts and live at `/favorites/{safeId}`; the star is hidden in
  the Explore preview, which may write nothing. The Recipes filter panel opens with a
  **Favorites** chip and a **Cooked in the last 6 months** group (Never / Once / Twice / 3 times /
  4+ times); both read the same `isFavorite` / `cookedRecentCount` the cards and detail view use,
  exposed on `window.RecipeCard`. (There is no longer a "Saved by us" toggle.)
- **Sorting.** A second icon button on `recipes.html`, between the search field and the filter
  button, opens a pick-one sheet: **Default order** (the order of `data/recipes.json`), **Last
  cooked, newest first**, or **Last cooked, oldest first**. It sorts by
  `RecipeCard.lastCookedDate(id)` — the same date the card prints — and a recipe that has never
  been cooked goes to the **end in both directions** (the *Never* chip is how to find those).
  Picking an option applies it and closes the sheet; the button turns orange while a sort is on.
  It works alongside search and the filters, and like them is **not persisted**. A recipe added
  this session stays pinned to the top with its "New" tag whatever the sort. The search
  placeholder is the short "Search recipes…" so it still fits beside two buttons on a phone.
- **"Last cooked"** comes from `/meals/cooked` — `{safeId: ["YYYY-MM-DD", …]}`, newest first —
  which `scripts/sync-firebase.js` rebuilds from the week files on every run via
  `scripts/lib/cooked-index.js`. A night's date is `Week.startOf(weekOf)` + the meal's day (the
  canonical Sunday, never the raw key); a meal with no day falls back to that Sunday. The index
  **includes nights still ahead**; the browser shows the newest one *before today*, so a planned
  meal turns into a cooked one as the days pass without a CI run. A skipped meal still counts —
  there's no better signal. Placeholder meals are left out.
- Because the index is CI-written, an in-app week edit reaches it about a minute later, like the
  grocery list. A `.js`-only push doesn't run the sync workflow; dispatch it from the Actions tab
  if the index ever needs rebuilding by hand.
- `RecipeCard.applyBadges()` and `RecipeCard.refresh()` repaint stars and cooked lines along with
  the saved badges, so cards appended after load (timeline weeks) just need the same call.
