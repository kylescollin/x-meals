---
paths:
  - "recipe-import.js"
  - "recipe-fetcher/**"
  - "scripts/test-recipe-import.js"
  - "recipes.html"
---

# Importing a recipe from a link

Loads when you touch the importer or the fetcher deployment.

## Importing a recipe from a link

Add recipe's **Import from a link** screen is a paste-a-link bar on its own. Paste a recipe URL,
tap Import, and the form appears underneath, filled in — name, ingredients, steps, time, servings,
a guessed emoji and tags, and the page's photo as the cover. **It only ever prefills the form.** Nothing is written until Kyle taps
Save, so a scrape that comes back slightly wrong is something to tidy, not something to undo.

There is no AI involved and it costs nothing per import. Recipe sites publish a machine-readable
`schema.org/Recipe` block so Google can show them as a rich result, and that block is precisely the
ingredients, steps, time, servings and photo we want. `recipe-import.js` has five readers, tried in
order: **JSON-LD** (what most sites publish), **microdata**, **WP Recipe Maker**, **Tasty
Recipes** (the two WordPress plugins behind a huge slice of food blogs) and **Jetpack** (WordPress
.com's own block — Smitten Kitchen). The first reader with both ingredients and steps wins; short
of that, a later reader fills what an earlier one missed, because Smitten Kitchen's microdata has
the ingredients and time and only its Jetpack markup has the steps. The same parser runs in CI for
the Explore feed, so a reader added here reaches both.

**Why there's a Vercel deployment.** The Kitchen is static, so a browser can't fetch another site's
HTML directly, and the free public CORS relays are refused by most recipe sites. `recipe-fetcher/`
is a single serverless function that fetches the page like a browser and hands the HTML back. It
knows nothing about recipes — all parsing stays in `recipe-import.js`, so there is only one parser.
Its URL is the `ENDPOINT` constant at the top of `recipe-import.js`.

If it's ever down the import still works, just less often: `recipe-import.js` falls through to
public relays and then offers a **paste-the-recipe-text** box, which parses ingredients and steps
out of whatever Kyle copies. That box is also the answer for sites that block us — the Dotdash
Meredith family (**Allrecipes, Serious Eats, Simply Recipes**) and **Food Network** refuse
datacenter traffic outright and can't be imported by link. So do Cookie and Kate, Gimme Some
Oven, Two Peas & Their Pod, Half Baked Harvest and The Woks of Life (checked October 2026).

Imported recipes keep a `source` field — the page they came from — shown as a small link under the
tags. `toCoreRecipe` carries it into `data/recipes.json`.

**Guessing rules worth knowing** (in `recipe-import.js`, tested in `scripts/test-recipe-import.js`):
- Tags are guessed from the **name** first, then a deliberately narrow pass over ingredients and
  method. Ingredients are good evidence of *cuisine* (soy sauce, kalamata) and bad evidence of
  *dish* — "soy sauce" is not a Sauce, "2 eggs" is not Eggs, "chili powder" is not Chili. Only
  Pasta and Noodles are read from an ingredient list.
- Equipment is weight-of-evidence, not first-match, so a bolognese that bakes once still reads
  Stovetop. Appliances (slow cooker, Instant Pot, air fryer) are decisive on a single mention.
- Where nothing fits, a tag is left off rather than guessed — a wrong tag fragments the filter panel.

**Sharing a link into the app.** `recipes.html` opens straight into an import (the link screen,
no chooser) when given
`?import=<url>` (it also accepts the `?url=`/`?text=` a share sheet sends). The manifest declares a
`share_target`, which works on Android and desktop Chrome — **iOS Safari does not implement Web
Share Target** ([WebKit #194593](https://bugs.webkit.org/show_bug.cgi?id=194593)), so on Kyle's
iPhone the share sheet route is an iOS Shortcut that opens
`https://kylescollin.github.io/x-meals/recipes.html?import=<shared url>`.
