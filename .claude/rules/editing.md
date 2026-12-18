---
paths:
  - "index.html"
  - "recipes.html"
  - "recipe-card.js"
  - "week-store.js"
  - "explore-stars.js"
---

# Editing in the browser: meals, adding a recipe, deleting a recipe

Loads when you touch the week page, the Recipes page or the recipe card.

## In-browser meal editing (Edit mode on index.html)

`index.html` has an **Edit mode** that lets Kyle adjust the current week from the phone: remove
meals, add meals from the recipe collection, drag to reorder, set each meal's day, up to **7 meals**.
On **Done** it:
1. Re-reads the week from Firebase, so the `groceries` it carries through is the current one.
   **CI writes groceries without touching `updatedAt`**, so the conflict check can't see a list that
   landed while the page sat open — and writing a stale copy back would wipe the list and every tick
   on it. That re-read also catches a genuine conflict (someone editing on the other phone) earlier
   than `WeekStore.put` would.
2. Writes the updated week to Firebase via `WeekStore.put` → `/meals/weeks/{weekOf}` (meals update
   instantly), carrying that `groceries` array through untouched.
3. Fetches a fine-grained GitHub token from Firebase `/config/githubToken` and commits the same
   object to `data/weeks/{weekOf}.json` via the GitHub Contents API, so Agent X and CI see it.

**Saving never builds a grocery list.** That was the old behaviour, and it made Kyle reluctant to
save a half-planned week because every save spent a model call. The list is built from the
**Build list / Update list** pill on the grocery dock (and the same button inside the sheet) —
see **Asking for the list** under **Grocery Lists**. `save()` carries every grocery field through
untouched, including the two request stamps. **It never empties `groceries` to force a rebuild.**

The token lives in Firebase under `/config` (read/write restricted to the two allow-listed emails,
same as all meal data); it is scoped to only this repo with Contents read/write. It is **not** in
any committed file. If grocery regeneration ever stops working, check that the token is present and
unexpired at `/config/githubToken`.

**The Add a meal sheet** (`#picker-overlay`) has four modes, switched by the three pinned rows at
the top of its list (`PICKER_MODES` / `setPickerMode` in `index.html`): **search** the
collection, **Something else…** (a placeholder meal, below), **From a link…** and
**From Explore…**. The link mode
runs the same `recipe-import.js` parser as the Recipes tab and puts the result straight on the
chosen day as a meal that **lives only on that week**: it carries its own `ings`, `steps`,
`meta` and a `source`, so the grocery list, the detail view and cooking mode treat it like any
other meal, but it is never written to `data/recipes.json` and never shows on the Recipes tab.
Its id is `link-<slug>-<base36>` so it can't collide with a collection recipe; CI leaves meal ids
it doesn't recognise alone, which is what makes the week's snapshot the whole truth for it. The
page's photo becomes its cover through `RecipeCard.setCover`. If Kyle later wants to keep it,
"Save to recipes" in the detail view's ⋯ menu is still there. **From Explore…** lists the
recipes starred on the Explore tab (photo, name, blog — `explore-stars.js`, reloaded each time
the mode is entered; the search box filters them) and tapping one puts it on the day as **the
same week-only meal** (`addExploreMeal` builds it with `mealFromLink`: a `link-…` id, never the
feed's `explore-<key>`; cover from the feed photo). It is **not** saved to the collection and
writes nothing under `/explore`. The mode has no confirm bar, since its rows are the buttons, and
says so when nothing is starred. The sheet is lifted above the iOS
keyboard by `fitSheetsToKeyboard` (visual viewport → `--kb`), because iOS never shrinks the
layout viewport for the keyboard and a fixed bottom sheet would otherwise sit underneath it.

## In-browser recipe adding (Add mode on recipes.html)

`recipes.html` has a **"+ Add recipe"** button. It opens a **three-way chooser**
(`RecipeCard.openAddForm` → `showAddScreen` in `recipe-card.js`), each choice its own screen in
the same sheet, with "‹ Back" in place of Cancel to return to the chooser:

1. **Import from a link** — only the paste-a-link panel (and its paste-the-text fallback). The
   recipe fields and the Save button stay hidden until an import has filled them in; then it is
   the usual form to check and save. See **Importing a recipe from a link**.
2. **Type it in** — the blank form (emoji, name, tags, details, ingredients, steps, tip) with no
   import panel.
3. **From Explore** — the recipes starred on the Explore tab (photo, name, blog), read through
   `explore-stars.js`. Tapping one adds it straight to the collection: `saveRecipeObject` with
   the `Explore` tag, cover from the feed photo, and `/explore/saved/<key>` written the moment the
   id is minted (`ExploreStars.markSaved`), so Explore shows its Saved pill. The sheet closes and
   the recipe is at the top of the list with its "New" tag. One already in the collection is
   listed as **Added** and can't be tapped. Nothing starred → an empty state linking to Explore.

A shared link (`openAddForm(url)`, see **Sharing a link into the app**) skips the chooser: it
lands on the link screen with the import running, and Cancel closes the sheet.

On **Save** (`saveNewRecipe` in `recipe-card.js`) the form does two things:
1. Saves the recipe to Firebase via the existing `toggleSave` flow — instant, syncs between the two
   accounts, and shows it immediately at the **top of the list with a "New" tag**. The tag exists
   only in that page's DOM; on the next load the recipe sorts in with the rest (there is no
   "Your Recipes" section any more — a saved recipe still waiting on its commit simply renders
   at the end of the list, where `recipes.json` would put it).
2. Commits the recipe into `data/recipes.json` via the same GitHub token + Contents API used by meal
   editing (`commitRecipeToCore`), so it becomes a **permanent** recipe Agent X can see and suggest.
   Lands ~1 min later. The Firebase copy is the safe fallback if this commit fails.

New recipes get an `id` that is a slug of the name, with a numeric suffix on collision.

## Deleting a recipe (⋯ menu in the detail view)

**Delete recipe** sits under Edit in the ⋯ menu, for any recipe that is in the collection or
saved — never in the Explore preview. `deleteRecipe` in `recipe-card.js` does the git copy
first (`removeRecipeFromCore`: a read-modify-write of `data/recipes.json` through the GitHub
token, same as the commit-on-edit), so a failed commit leaves everything as it was and alerts.
Only then does it clear every Firebase node that names the recipe: the `/saved-recipes` flag
and `/saved-recipe-data` copy, the `/recipe-edits` overlay, `/favorites`, and any
`/explore/saved` entry pointing at the id. **Notes and photos are kept on purpose** — past
weeks still carry their snapshot of the meal, and the Journal reads those buckets by id.
A week that plans the recipe is untouched too: CI leaves meal ids it can't find in the
collection alone. `onDelete(id)` tells the page; `recipes.html` drops the card and rebuilds
the filter panel, and the week page needs nothing.
