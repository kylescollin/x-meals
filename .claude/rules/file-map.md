---
paths:
  - "*.html"
  - "scripts/**"
  - ".github/workflows/**"
  - "data/**"
---

# What each file is, and what must load before what

Loads when you touch a page, a script or a workflow. Script order in the pages matters: several files say which others they must load after.

**Pages:**
- `index.html` — The week view, and now effectively the whole app. Navigate between weeks with
  the chevrons, or flip to the timeline view for every week in one scroll. Includes the grocery
  dock and grocery sheet, the recipe detail overlay and full cooking mode. Reads Firebase
  `/meals/weeks/{weekOf}`. Takes `?week=`, `?view=timeline` and `?groceries=1`.
- `recipes.html` — Browsable recipe collection. Fetches `data/recipes.json` on load.
- `explore.html` + `explore.js` — The Explore tab: new recipes pulled in from food blogs each
  morning. Opens on a card stack for sorting them (swipe right to star, left to pass), with a
  photo grid (Browse) and the passed ones (Passed) behind a control under the title. The grid has
  the search field and the same filter sheet as Recipes (`recipe-filters.js`), opening on dinners
  only. Reads `data/explore/`
  and Firebase `/explore`. See **Explore feed** below.
- `explore-stars.js` — The starred Explore recipes for pages that aren't Explore
  (`/explore/starred` joined with the feed). Used by Add recipe's "From Explore" screen and the
  week page's Add a meal sheet. See **Starring (and saving)**.
- `groceries.html` — Retired. A redirect to `index.html?week=…&groceries=1` (the `?week=` param
  is forwarded); kept because it's in the service worker shell and may be bookmarked.
- `journal.html` — Retired. A redirect to `index.html?view=timeline`; kept because it's in the
  service worker shell and may be bookmarked.

**Data:**
- `data/weeks/YYYY-MM-DD.json` — **One file per week. This is what Agent X writes.** Past,
  present and future all live here in the same shape. See schema below.
- `data/recipes.json` — All saved recipes (~45). Agent X can update this as new recipes are added.
  Each carries a `tags` array — see **Recipe Tags** below.
- `recipes.md` — Human-readable master recipe list. Source of truth for Agent X when suggesting meals.
- `data/explore/sources.json` — The blogs the Explore feed pulls from. One line per blog.
- `data/explore/YYYY-MM.json`, `data/explore/manifest.json` — **CI-owned.** The Explore feed
  itself, one file per month. Written only by `scripts/fetch-explore.js`. See **Explore feed**.
- `data/week.json`, `data/history.json`, `data/history/*.json` — **Frozen legacy.** Kept so
  nothing is lost. Nothing reads them. Do not write them.

**Shared scripts:**
- `recipe-import.js` — turns a recipe URL (or pasted text) into form fields (`window.RecipeImport`).
  No AI and no API credits: it reads the schema.org `Recipe` block sites publish for Google.
  See **Importing a recipe from a link** below. Must load before `recipe-card.js`.
- `icons.js` — the site's line icons: a hand-copied subset of Lucide (ISC), exposed as
  `window.Icon`. Copied rather than loaded from a CDN so the icons survive offline. Must load
  before `nav.js`. Chrome uses these; recipe and grocery-section emoji are still emoji.
- `ingredient-format.js` — The little markup language an ingredient line speaks: `#` headers,
  trailing `(notes)`, fraction glyphs (`window.IngFormat`, and `require`-able from `scripts/`).
  Pure, no DOM. Must load before `recipe-import.js` and `recipe-card.js`. See **Ingredient
  Lines** below.
- `grocery-status.js` — What the browser and CI must agree on about a week's grocery list
  (`window.GroceryStatus`, and `require`-able from `scripts/`). Pure. Whether a list is **owed**
  (`isOwed`), whether it is **behind** its meals (`listBehind`), the per-meal ingredient
  fingerprint, and `groceryPlan` — the one decision that decides whether CI spends a model call.
  Must load after `ingredient-format.js`. See **Grocery Lists**.
- `grocery-classify.js` — Which section a hand-added grocery item belongs in
  (`window.GroceryClassify`, and `require`-able from `scripts/`). Pure, no model call: keyword
  lists plus a typo-forgiving pass. Also owns the section table, including **Everything else**.
  Must load before `grocery-sheet.js`. See **Grocery Lists**.
- `week-utils.js` — All week math (`window.Week`, and `require`-able from `scripts/`). Weeks run
  **Sunday → Saturday**.
- `week-store.js` — Reading and writing weeks from the browser (`window.WeekStore`). Owns
  `groceryKey()`, the name→checkbox key everything else defers to.
- `grocery-sheet.js` — One week's grocery list, as a card that slides up over the week page
  (`window.GrocerySheet`). Self-contained like `recipe-card.js`: it injects its own styles and
  markup. This is the whole engine that used to be `groceries.html` — sections, checkbox sync,
  hand-added items, the shop buttons and the store switch. See **Grocery Lists** below.
- `recipe-filters.js` — The filter sheet behind the icon button next to the search field on
  **both** the Recipes and Explore tabs (`window.RecipeFilters`, and `require`-able from
  `scripts/`). Self-contained like `grocery-sheet.js`: it injects its own markup and styles. Reads
  dish type and cuisine from `tags`, time and equipment out of `meta`, the protein out of the
  ingredients; each page hands it an ordered list of groups and adds its own (Favorites and
  Cooked on Recipes; Course, Saved and Blog on Explore). See **Filtering** under **Explore feed**.
  Also holds the Recipes page's **sort** sheet (`attachSort`) and the pure `sortByLastCooked`
  behind it — see **Recipe cards**.

**Scripts & Automation:**
- `scripts/sync-firebase.js` — Syncs `data/weeks/*.json` → `/meals/weeks/*`, mirrors the
  current week to `/meals/current` for anything still reading it, and rebuilds `/meals/cooked`.
- `scripts/lib/cooked-index.js` — The "last cooked" index: recipe id → every night it was
  planned, newest first, built from the week files. Pure, unit-tested. See **Recipe cards**.
- `scripts/generate-groceries.js` — Builds a week's grocery list **when asked** (the week carries a
  `groceriesRequested` stamp CI hasn't answered yet), doing the least work the change needs. For a
  week that hasn't asked it does only free work. Takes `--force` to rebuild from scratch. See
  **Grocery Lists**.
- `scripts/lib/job-status.js`, `scripts/job-status.js` — The live progress of a build, written to
  Firebase `/grocery-jobs/{weekOf}` for the dock on the phone. Cosmetic and best-effort: nothing
  waits on it and it never fails a run. The CLI marks every owed week `started` or `failed`.
- `scripts/lib/week-merge.js` — What actually changed about a week (`weekDelta`) and how to apply
  it (`pruneRemoved`, `applyRevisions`, `relabelGroceries`), plus the whole-week reconcile
  (`mergeGroceries`) and the per-meal ingredient fingerprint (`ingsFingerprint`) that lets an
  edited recipe register as a delta. All pure, all unit-tested.
- `scripts/refresh-week-meals.js` (and `scripts/lib/refresh-meals.js`) — Refreshes the meal
  snapshots embedded in current/upcoming week files from the recipe collection, so a recipe edit
  reaches the weeks that plan it. Runs in CI just before `generate-groceries.js`. "The recipe
  collection" is `data/recipes.json` **reconciled with the Firebase overlays** first — see
  **Two copies of every recipe** below. Without `FIREBASE_SERVICE_ACCOUNT` (a local run) it reads
  `data/recipes.json` alone. Idempotent either way.
- `scripts/lib/recipe-overlay.js` — The reconcile itself (`reconcileRecipes`): which of the two
  copies of a recipe is newer, and what to write to make them agree. Pure, unit-tested, and the
  second pass over its own output is provably empty.
- `scripts/lib/model-json.js` — Finds the JSON in whatever the model actually said, fences and
  prose included. One reply that began "I'll work through..." took down a whole sync run; this is
  why it can't again.
- `scripts/fetch-explore.js` — Pulls the Explore feed: reads each blog's RSS, turns new posts
  into recipes with `recipe-import.js` (under Node, with `linkedom` as the DOM), writes
  `data/explore/`. Idempotent. Runs daily from `explore-feed.yml`. See **Explore feed**.
- `scripts/check-weeks.js`, `scripts/test-week-merge.js`, `scripts/test-week-store.js`,
  `scripts/test-recipe-import.js`, `scripts/test-ingredient-format.js`,
  `scripts/test-model-json.js`, `scripts/test-refresh-meals.js`,
  `scripts/test-recipe-overlay.js`, `scripts/test-explore-feed.js`,
  `scripts/test-cooked-index.js`, `scripts/test-grocery-status.js`,
  `scripts/test-grocery-classify.js`, `scripts/test-recipe-filters.js` — the repo's test suite.
  All thirteen run in CI before anything is written. `test-grocery-status.js` is the one that stands
  between "Kyle saved a half-planned week" and a model call. `test-recipe-import.js` covers the guessing
  rules; the ones that matter most are the tag cases, because recipe method text is full of
  words that mean something else in a title. `test-ingredient-format.js` leans the other way —
  most of its cases assert the parser does *nothing*, because "2 (14.5 oz) cans" and "1/16 tsp"
  have to come out exactly as they went in.
- `recipe-fetcher/` — a separate one-function Vercel deployment that fetches a recipe page so the
  browser can read it. Not part of the site; see its README and **Importing a recipe** below.
- `scripts/fold-legacy-week.js` — Safety net: folds a stray `data/week.json` into `data/weeks/`.
- `scripts/migrate-weeks.js` — The one-time migration. Already run; kept for reference.
- `.github/workflows/sync-to-firebase.yml` — Triggers on push to `data/weeks/**` and
  `data/recipes.json` (so a recipe edit reaches the weeks that plan it).
- `.github/workflows/tests.yml` — Runs the suite on any push touching `**.js`. Writes nothing.
  The sync workflow only fires on week data, so without this a change to a parser reached the
  live site untested.
- `.github/workflows/explore-feed.yml` — Daily at 6 am Pacific (and from the Actions tab): runs
  `fetch-explore.js` and commits `data/explore/`. No secrets. Its own concurrency group.

**Other:**
- `cooking-demo.html` — Standalone prototype page. Not part of the main nav.
