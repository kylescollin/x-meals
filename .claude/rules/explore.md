---
paths:
  - "explore.html"
  - "explore.js"
  - "explore-stars.js"
  - "recipe-filters.js"
  - "scripts/fetch-explore.js"
  - "scripts/test-explore-feed.js"
  - "scripts/test-recipe-filters.js"
  - "data/explore/sources.json"
  - ".github/workflows/explore-feed.yml"
---

# Explore feed

Loads when you touch the Explore tab or the feed script.

New recipes pulled from food blogs, on its own tab (`explore.html`). It opens on a **card stack**
for sorting them one at a time, with a Pinterest-style grid one tap away. The feed is **static JSON
written by CI** and read straight from GitHub Pages; Firebase holds only what the two of you do
with it.

## Three views: Sort, Browse, Passed

A segmented control under the title switches between them. Nothing about the view is persisted;
the tab always opens on Sort.

- **Sort** (the default). One undecided dinner at a time, newest first: big photo, name, blog and
  time. Swipe right or tap **I'd cook this** and it is **starred** — the very same
  `/explore/starred/<key>` the star in the recipe view writes, so there is one list of wanted
  recipes, not two. Swipe left or tap **Pass** and it is passed (below). **Later** sends the card
  to the back for this visit only (in memory; it is back in its place next time). **Undo** steps
  back through this visit's decisions. A tap on the card opens the recipe view. The stack is
  `queue()` in `explore.js`: readable, a dinner, not hidden, not starred, not passed by this
  person, not already in the collection. It ignores the search field and the filter sheet. When it
  runs out: "All caught up" and a button to Browse.
- **Browse**. The grid: **starred recipes first, then the rest, newest first**, without anything
  this person passed. Search and the filter sheet act here.
- **Passed**. The same grid over only what this person passed, each tile with a **Put back** pill
  that returns it to the stack. Search and filters act here too.

**A pass is the soft no.** `/explore/passed/<uid>/<key> = <ms>` — **per person** (keyed by the
Firebase uid), reversible for ever, never hides anything from the other phone. A pass stops
counting the moment the recipe is starred by either of you or saved (`isPassed`), and starring a
recipe deletes your own pass on it. "Not for us" is unchanged: shared, permanent after its Undo
toast, and reached only from the recipe view.

The page loads the newest month, shows the stack, then loads every other month in the background
so the counts on the control are whole; entering Browse or Passed waits for that, because the grid
orders across all months. There is no infinite scroll any more.

## How it's built

`scripts/fetch-explore.js` runs every morning from `.github/workflows/explore-feed.yml`. The blog
list is `data/explore/sources.json` — adding or removing a blog is one line there. For each feed it
reads every post, skips URLs it has already seen, and turns each new one into a recipe with the
**same parser the import button uses** (`recipe-import.js`, under Node with `linkedom` standing in
for `DOMParser`). Four attempts, in order, stopping at the first that yields ingredients *and*
steps:

1. **the feed body** — Budget Bytes, RecipeTin, Damn Delicious, Well Plated, Pinch of Yum and The
   Mediterranean Dish embed their whole recipe card in the feed, so the page is never fetched and
   can't block us;
2. the page, fetched directly;
3. the page, through the `recipe-fetcher` deployment;
4. none of those — the item is recorded with `recipe:false`, retried on the next two runs (a blog
   can have a bad day), then left alone for good. **The site never shows these.** Nearly all are
   roundups and meal plans, which were never recipes.

A blog whose pages refuse datacenter traffic *and* whose feed carries only a summary can't be read
at all, which is why the five named under **Importing a recipe** aren't in the list.

## Where it lives

```
data/explore/sources.json      the blogs
data/explore/YYYY-MM.json      one file per month (by publish date), items newest first
data/explore/manifest.json     months + per-month counts of readable recipes; the page reads this first
```

An item carries `key` (12 hex chars of the canonical URL — Firebase-safe), `id` (`explore-<key>`,
so it can never collide with a real recipe id), `url`, `site`, `sourceId`, `published`, `fetched`,
`image` and — when readable — a `course` (below) and the `recipes.json` fields (`name`, `icon`,
`tags`, `meta`, `ingredients`, `steps`, `note`, `source`), so it can be handed to
`RecipeCard.openDetail` and to `RecipeCard.saveRecipe` as is. Photos are links to the blog's own
image, never copied. `course` is never saved into the collection.

## Dinners first

The tab is for dinners, and the blogs post plenty that isn't: cakes, muffins, side salads, drinks.
Every readable item gets a `course` — `dinner`, `breakfast`, `dessert`, `drink`, `side` or
`other` — and the filter sheet opens with **Dinners** picked in its Course group, so the grid
shows only dinners until Kyle picks another course (see **Filtering** below). Nothing is
deleted; the manifest carries a `dinners` count per month beside `counts`.

No AI decides this. `courseOf` in `fetch-explore.js` reads three things the blog already
published, each on its own and in order of trust: the recipe card's **Course** line ("Dessert",
"Main Course" — `recipe-import.js` returns it as `category` from JSON-LD `recipeCategory`, the
WPRM/Tasty course span or microdata); the post's **categories** in the feed ("Dessert Recipes",
"Breakfast and Brunch", "Cake"); and last the **name** (cookies, blondies, lemonade). A "dinner"
word anywhere in a label wins outright, and when nothing matches the answer is `dinner` — a
wrong "dinner" costs one swipe, a wrong "dessert" hides a meal. Budget Bytes lists every
ingredient as a category, so phrases like "Baking Powder" and "Puff Pastry" are struck before
matching, and so are "Crab Cakes", "Pot Pie" and "Sweet Potato". The cases live in
`scripts/test-explore-feed.js`; add one there before touching the word lists.

Items written before this existed are labelled on the next run — from the feed while the post is
still in it, from the name alone once it has dropped out — and an item with no `course` counts as
a dinner on the page, so an older month file is never wrong, only less sorted.

## Filtering

The search field and the icon button beside it are the Recipes tab's, and the sheet behind the
button is the same engine (`recipe-filters.js`) — there is no chip row any more. The groups, in
order: **Favorites** (one **★ Favorites** chip, the same as the Recipes tab's, which narrows the
grid to the starred recipes — star or un-star with it on and the grid redraws at once; it is
AND-ed with Course like any other group, so a starred dessert needs its course picked too),
**Course** (one chip per course, **Dinners picked by default**), **Blog** (one chip per entry in `sources.json`), then Type of dish, Cuisine, Total time,
How it cooks and Main protein, read from each item's `tags`, `meta` and ingredients exactly as the
Recipes page reads them. The pool the chip counts are taken over is the current view's (Browse:
everything not passed; Passed: only the passed). A group sitting on its defaults counts as no filter, so the button's badge
reads 0 with only Dinners picked; un-ticking Dinners shows every course. **Clear all** returns to
Dinners, not to nothing. Opening the sheet, searching, or picking anything loads every month first
so the chip counts are complete (the feed is a handful of small files). Blog recipes often carry
no time ("Oven · Serves 12"), so `parseMethods` finds the method wherever it sits — that is the
one way the shared parser differs from what `recipes.html` used to do inline.

```
/explore/passed/<uid>/<key> = <ms>        "Pass" — out of that person's stack and grid only
/explore/hidden/<key>   = <ms>            "Not for us" — gone from both phones
/explore/starred/<key>  = <ms>            starred: kept for later, NOT in the collection
/explore/saved/<key>    = "<recipe id>"   in the collection
```

## Starring (and saving)

Tapping a tile opens the normal recipe view in its **external** mode
(`openDetail(r, null, {external:true, saved, starred, onStar, onHide})`): the feed photo as the
hero, no ⋯ menu, no notes, no photo bucket — nothing may write under `explore-<key>` — and a bar
in place of the Cook pill with **Not for us** and a **star toggle** ("Favorite" / "Favorited").
The star in the modal's top corner is the same toggle. Starring is deliberately light: it writes
`/explore/starred/<key>` and nothing else, so the recipe is **not** added to the collection. A
starred tile carries a small gold star in its top-right corner; tapping the star again (in the
modal) removes it. This star is **not** `/favorites` — that one is for collection recipes and is
keyed by recipe id; `onStar` belongs to `explore.js` and returns the new state.

`explore-stars.js` (`window.ExploreStars`) is the one place the other pages read the starred
list from: `load()` joins `/explore/starred` with the feed files (newest month first, stopping
once every star is found), leaves out anything marked Not for us, and says which are already in
the collection. Add recipe's **From Explore** screen and the week page's Add a meal sheet both
use it; its pure `pick()` is covered in `scripts/test-explore-feed.js`.

Explore itself no longer saves — **From Explore** under "+ Add recipe" on the Recipes tab does. A recipe already in the collection — an `/explore/saved` entry,
or a collection recipe whose `source` is the same URL — keeps its **Saved** pill on the tile
(top left), and its bar reads "Saved to your recipes" in place of the star button. Getting a
recipe into the collection goes through `RecipeCard.saveRecipe`, the add form's own path
factored out: minted id, Firebase, cover from `image`, commit to `data/recipes.json` through the
GitHub token. Saved that way it gets a third tag, **`Explore`**, so the Recipes filter panel can
show or hide them under **Found via**.

`Explore` belongs to a tag family with `picker:false`: it has no dropdown in the add/edit form, and
`keptTags()` carries it through an in-app edit untouched. Agent X should keep it when editing such
a recipe and never add it itself.

## Rules that follow
- The run is idempotent: nothing new → no file changes → nothing to commit. `manifest.updatedAt` is
  deliberately left out of the comparison so it can't produce a commit on its own.
- Only `data/explore/**` is ever written, and only by this workflow, so it has its own concurrency
  group and no `continue-on-error`: a failed push goes red and tries again tomorrow. `GITHUB_TOKEN`
  pushes trigger no other workflow and the sync workflow's path filter excludes `data/explore`.
- Be a polite guest: one page a second, and each post read at most three times, ever. Labelling
  an older item never fetches a page.
