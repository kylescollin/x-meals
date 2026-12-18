# CLAUDE.md

## Working with Kyle

- Kyle is a product designer, not a developer. Explain what changed and why in
  plain language after you act.
- Make technical decisions yourself. Ask only when the choice changes what he
  sees or uses, and then give him one clear recommendation, not a list of
  choices.
- Never leave him a list of commands to run. Run them yourself; when he has to
  do something by hand, give numbered steps naming the exact place and what he
  should see when it worked.
- This is a personal tool for Kyle and his family. Default to the simplest, most
  reliable solution.
- Ask before anything hard to reverse: deleting recipes, weeks, notes or photos,
  changing Firebase rules, rotating the GitHub token. Flag anything that could
  expose personal data or break the live site, in one line; no warning is needed
  on routine changes.
- Say what you ran versus what you only reasoned about. Never report a failing
  test as done.
- For a visible change he gives a screenshot as the reference. Match it closely,
  and add only what the screen needs.

## Git Workflow

**At the start of every session**, run `git pull`. Kyle sometimes edits files
through claude.ai, Agent X writes week files, and CI commits grocery lists and
the Explore feed, so the remote is usually ahead of local.

**Push after any meaningful change, without asking.** A push to `main` goes live
on GitHub Pages within a minute or two, and the site is tested on a phone. Stage
specific files, not everything.

The test suite is `node scripts/check-weeks.js` plus the
`node scripts/test-*.js` files. CI runs all of them on any push that touches a
`.js` file. Run the ones that cover what you changed before you push.

## Project Overview

This is **Fox & Bear Kitchen** — a personal meal planning and recipe site for Kyle and his family. It's a static site (plain HTML, CSS, and JavaScript — no build tools, no frameworks, no npm). Editing a file and pushing is all it takes to update the live site.

**Live site:** Served via GitHub Pages from the `main` branch. Pushes go live within a minute or two.

**Audience:** Kyle, his wife Josephine, and friends. Optimized for mobile (used while grocery shopping and cooking).

**Agent X** (Kyle's personal AI assistant) writes to this repo directly via MCP tools. It publishes the weekly meal plan by writing JSON files — not by editing HTML. A GitHub Actions workflow automatically syncs those files to Firebase on every push.

## Architecture

The HTML pages are render-only shells — they contain no embedded meal or recipe data. All data lives in JSON files under `data/` and is mirrored to Firebase on every push.

**Firebase Realtime Database** (`fox-bear-hub` project) has two purposes:
1. **Grocery checkbox sync** — When Kyle or Josephine checks an item, the other person's screen updates instantly. Stored at `groceries/{weekOf}/{itemName}`.
2. **Meal data** — Every week lives at `/meals/weeks/{weekOf}`. `/meals/current` is a mirror of
   the week containing today, kept only for backward compatibility. `/meals/history` is frozen and
   never written again. `/meals/cooked` is a derived index (see **Recipe cards**), CI-written.
3. **Favorites** — `/favorites/{safeId} = true`, shared by both accounts, written one key at a
   time from the star in the recipe detail view.
4. **Grocery job progress** — `/grocery-jobs/{weekOf} = {stage, at}`, written by the phone
   (`requested`) and then by CI (`started` → `generating` → `built` → `done`, or `failed`). Purely
   for the progress bar; "done" is never decided from it. See **Grocery Lists**.

### Two meanings of "week" — don't conflate them

| | |
|---|---|
| **key** | The stored `weekOf`. Keys `/meals/weeks/{key}`, `/groceries/{key}`, `data/weeks/{key}.json`, and every note and photo stamp. **Immutable.** |
| **start** | The canonical **Sunday** for that key. Drives every label and all day→date math. |

The keys we inherited don't all land on Sundays — there are Mondays, a Tuesday and a Thursday in
there, because `weekOf` used to be whatever day the plan was written. Rather than re-key everything
(which would orphan every grocery checkbox and note), the client keeps a `start → key` index.

Two rules that must not be broken:
- **Day→date math computes from `Week.startOf(weekOf)`, never the raw key.**
- **Never mint a key without checking the index first** — `WeekStore.keyOrMint()` returns the
  existing key when a week already exists under a non-Sunday name. Minting blind would create a
  second document for a week that already exists.

`scripts/check-weeks.js` asserts both in CI.

Agent X does not interact with Firebase directly — it writes JSON files to git, and the GitHub Action handles the Firebase sync.

## Rules that must not be broken

Each of these has cost something already. The reasons are in the files under
`.claude/rules/`.

- **Saving meals never builds a grocery list.** Only the Build list / Update
  list pill asks for one.
- **Never empty `groceries` to force a rebuild**, and never commit
  `"groceries": []` on a week that has a list. It throws away the check state.
  To rebuild deliberately, run the sync workflow from the Actions tab with
  **force** ticked.
- **A ticked grocery line is never renamed.** Check state is keyed by the item's
  name.
- **Never `GET /recipe-photos/<safeId>.json` whole.** It holds megabytes of
  gallery photos. Read a child, and use `PATCH`, not `PUT`, when writing the
  cover.
- **Never write `/recipe-edits` with week fields (`label`, `day`, `date`) or
  without its stamps.** Editing `data/recipes.json` in git is fine; CI mirrors
  it.
- **Do not write the frozen legacy files:** `data/week.json`,
  `data/history.json`, `data/history/*.json`.
- **`data/explore/**` is written only by the Explore workflow**, and a week's
  `groceries*` fields only by CI.
- **The GitHub token lives in Firebase at `/config/githubToken`**, never in a
  committed file.

## Where the detail lives

How each part works is in `.claude/rules/`. Each file loads by itself when you
touch the code it covers. When you change how something behaves, update its file
in the same commit.

| File | Covers |
| --- | --- |
| `file-map.md` | what each page, script and workflow is, and script load order |
| `editing.md` | Edit mode on the week page, Add recipe, Delete recipe |
| `recipe-copies.md` | the collection and the Firebase overlay, and how CI reconciles them |
| `recipe-import.md` | importing a recipe from a link, the fetcher, sharing a link in |
| `explore.md` | the Explore feed: how it is built, courses, filtering, starring |
| `photos.md` | cover photos, the gallery, notes, week stamping |
| `recipe-cards.md` | cards, favorites, sorting, "last cooked" |
| `groceries.md` | the dock, asking for a list, how CI builds and revises it |

## For Agent X

The four sections below are the contract Agent X follows when it writes to this
repo. They stay in this file so Agent X keeps seeing them.

## Recipe Tags

Every recipe in `data/recipes.json` is categorised by an **ordered `tags` array** — one dish type,
then one cuisine, and (only on recipes saved from the Explore tab) a trailing `Explore`. There is no `label` or `category` field; the vocabulary lives in `TAG_FAMILIES`
at the top of `recipe-card.js` and drives the card eyebrow, the recipe detail view, and the filter
panel on `recipes.html`.

**Type of dish** — Pasta, Noodles, Soup, Chili, Stew, Curry, Tacos, Handheld, Bowl, Rice, Salad,
Stir Fry, Bake, Roast Dinner, Skillet Dinner, Sandwich, Sauce, Eggs

**Cuisine** — Italian, Mexican, American, Asian, Indian, Mediterranean, Middle Eastern, Cajun, French

```json
"tags": ["Pasta", "Italian"]
```

Rules for Agent X when adding a recipe:
- Always set `tags` with exactly one dish type followed by one cuisine, both from the lists above.
  Don't invent new values — a new tag fragments the filter panel. If nothing fits, say so rather
  than guessing.
- A third tag `Explore` marks a recipe saved from the Explore feed (family **Found via**). Keep it
  when editing such a recipe; never add it yourself.
- Cook time is **not** a tag. It stays as the first segment of `meta`
  (`"30 min · Stovetop · Serves 4"`), which is also what the time and equipment filters parse.
- Weekly meals don't need tags — the site looks them up by recipe `id` from `data/recipes.json`.
  The `"label": "Meal A"` on a weekly meal is only used for grocery tag colors, never as a category.

## Ingredient Lines

An ingredient list is still a flat array of strings — that never changed, and it's what keeps
every line round-tripping through the plain textarea in the add/edit form. Three conventions
give it structure. `ingredient-format.js` is the only parser, shared by the browser and the CI
scripts, and `scripts/test-ingredient-format.js` covers it.

| Written as | Renders as |
|---|---|
| `"# For the fish"` | A **section header** — bold, no bullet, in both the recipe view and cooking mode. |
| `"1 tsp cayenne (or more)"` | *or more* in grey italic. The parentheses are **dropped**. |
| `"2 eggs ((room temp))"` | *(room temp)* in grey italic, with one set of parens kept. |
| `"2 (14.5 oz) cans tomatoes"` | Unchanged. **Only a trailing parenthetical is a note** — mid-line parens are left exactly as written, because dozens of real lines use them for can sizes. |
| `"1 ½ lb tilapia"` | Fractions are stored as glyphs (`½ ⅓ ⅔ ¼ ¾ ⅛ ⅜ ⅝ ⅞`). The editor converts `1/2` as you type and imports are converted on the way in — write the glyph directly. |

Rules for Agent X:
- Use `#` for a group ("# For the sauce") instead of a bare `"Sauce:"` line. A bare label is
  indistinguishable from a quantity-less ingredient like `"Salt and pepper"`, so it renders as
  a bulleted ingredient and reads as one everywhere else.
- **`#` lines never reach the grocery generator.** `cookableMeals` in
  `scripts/generate-groceries.js` strips them before the meals are serialised into the prompt,
  the same way it already drops placeholder meals. They're also kept out of the recipe search
  index and the meal-picker haystack.
- The quantity goes at the front of the line as always — the renderer bolds it by pulling the
  leading measurement off. A line with no measurement (`"Salt and pepper"`) renders plain.

## Week File Schema

Agent X writes `data/weeks/YYYY-MM-DD.json`, in this exact format. The filename must equal the
`weekOf` field — CI fails otherwise.

`weekOf` should be the **Sunday** the week starts on. (Older files use other weekdays; that's
historical and handled, but don't add to it.)

`title` and `subhead` are stored but no longer displayed — the header is built from the dates.

```json
{
  "weekOf": "YYYY-MM-DD",
  "title": "Week of Month Day",
  "subhead": "3 dinners · Serves 4–8",
  "meals": [
    {
      "id": "recipe-slug",
      "label": "Meal A",
      "day": "Tuesday",
      "date": "4/21",
      "icon": "🌶️",
      "name": "Recipe Name",
      "meta": "~30 min · One pan · Serves 4",
      "ings": ["ingredient 1", "ingredient 2"],
      "steps": ["Step 1", "Step 2"],
      "note": "💡 Optional tip"
    }
  ],
  "groceries": [
    {
      "icon": "🥦",
      "label": "Produce",
      "note": "Optional section note (e.g. for Spices: check pantry first)",
      "items": [
        {
          "name": "Item name",
          "detail": "How it's used — never names the meal; the tag pill says that",
          "tag": "Meal A",
          "tagClass": "tag-chili",
          "amazon": "plain search term, used for every store",
          "from": ["recipe-slug"]
        }
      ]
    }
  ]
}
```

**Tag classes:** A week can have 1–7 meals (labels `Meal A` … `Meal G`). Single-meal colors: `tag-chili` (A), `tag-cauliflower` (B), `tag-pasta` (C), `tag-d` (D), `tag-e` (E), `tag-f` (F), `tag-g` (G). Shared across multiple meals: `tag-shared`. All meals: `tag-all`. These control the color of the tag pill. Both `tag` and `tagClass` are computed automatically from each item's `from` by `scripts/lib/week-merge.js` — X doesn't need to set either.

**CI-owned fields.** `groceries`, `groceriesFor` (the meal ids the list covers), `groceriesIngs` (a fingerprint of each meal's ingredients as the list last saw them — how a recipe edit gets noticed), `groceriesAt` and `groceriesServed` are written only by CI. X should leave all five alone — set `"groceries": []` on a brand-new week and omit the other four.

**The one stamp X may write: `groceriesRequested`.** An ISO timestamp. A list is **owed** while it
differs from `groceriesServed`, and CI builds a list only for an owed week. Set it on a new week to
have the list built at publish time; leave it out to let Kyle ask from the dock when he's ready to
shop. Never write `groceriesServed`, and never copy an old `groceriesRequested` onto a new week.

**Shop button:** Only include `"amazon"` for produce, protein, dairy, and pantry items. Omit it for spices — the sheet falls back to searching the item's own name, so they still get a shop button. The field is still called `amazon` for history's sake, but it is a plain search term and the sheet sends it to whichever store is chosen (see **Where the list lives on screen**).

**Item subtitles (`detail`):** the tag pill next to every item already says which meal it's for, so `detail` describes only *how* the item is used ("stirred into the slaw"). `relabelGroceries` in `scripts/lib/week-merge.js` strips any meal name that slips through — it's display-only text, never the name a checkbox is keyed by.

**Grocery sections:** Use these five sections in this order: Produce (🥦), Protein (🥩), Dairy & Refrigerated (🧈), Pantry & Canned (🫙), Spices (🌿). The Spices section always includes `"note": "Check pantry before ordering — you likely have most of these."`

### Placeholder meals

A night that isn't a recipe — eating out, leftovers, a friend's place, cooking something off-plan —
is a **placeholder meal**: a name and nothing else. Kyle adds these from the top row of the recipe
picker in Edit mode. They look like this in `meals[]`:

```json
{ "id": "custom-pizza-night-m9x2k1", "custom": true, "icon": "🍽",
  "name": "Pizza night", "meta": "", "ings": [], "steps": [], "day": "Tuesday" }
```

- `id` is `custom-<slug of the name>-<base36 timestamp + random chars>` — unique per placeholder, so each one gets
  its own photo/note bucket and the same name can appear on two nights.
- `custom: true` is what the site keys off. The card renders with a "One-off" eyebrow, no chevron,
  and **no click handler** — there's no recipe to open. It still takes photos and notes in the Journal.
- `scripts/generate-groceries.js` filters these out before calling the API, so they contribute
  nothing to the grocery list. They still take a `label` letter like any other meal.

Agent X should use a placeholder when a night genuinely isn't a recipe, rather than inventing a
recipe entry for it. Never give a placeholder ingredients or steps.

## Agent X Publish Workflow

Publishing a week is now a single file write. There is no archiving step, and no week displaces
another — planning three weeks ahead is just three files.

1. Write `data/weeks/{weekOf}.json` with the meals array fully populated and `"groceries": []`.
   Add `"groceriesRequested": "<ISO timestamp, now>"` **only if** the list should be built right
   away; otherwise Kyle builds it from the dock. See **Week File Schema**.
2. Commit and push to `main`.

That's it. Don't touch `data/week.json` or `data/history.json` — they are frozen legacy.

**Important — meal IDs:** When a meal comes from the saved recipe collection (`data/recipes.json`), use the **exact `id` value** from that file. The site uses these IDs to detect whether a recipe is already saved, so a mismatch (e.g. `"teriyaki-chicken-tacos"` instead of `"teriyaki-chicken-tacos-with-sesame-cucumber-slaw"`) causes a Save button to incorrectly appear. Always look up the canonical ID in `data/recipes.json` rather than generating one from the name.

The GitHub Action then runs `check-weeks` and the tests, updates the grocery lists, and syncs
every week to Firebase.

## Design Conventions

- **Fonts:** Playfair Display (headings) + DM Sans (body) via Google Fonts.
- **Color palette:** Cream background (`#faf7f2`), warm accent orange (`#c8622a`), dark cooking mode background (`#131311`).
- **Style:** Warm, editorial, food-forward. Not a generic app. Keep the visual tone consistent.
- **Mobile-first:** Max content width 680px, touch targets sized for thumbs, swipe gestures in cooking mode.

## Roadmap

See `ROADMAP.md` for what's planned next.
