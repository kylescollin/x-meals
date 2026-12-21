---
paths:
  - "grocery-sheet.js"
  - "grocery-classify.js"
  - "scripts/test-grocery-classify.js"
  - "grocery-status.js"
  - "index.html"
  - "week-store.js"
  - "scripts/generate-groceries.js"
  - "scripts/job-status.js"
  - "scripts/lib/job-status.js"
  - "scripts/lib/week-merge.js"
  - "scripts/lib/model-json.js"
  - "scripts/refresh-week-meals.js"
  - "scripts/test-grocery-status.js"
  - "scripts/test-week-merge.js"
  - ".github/workflows/sync-to-firebase.yml"
---

# Grocery lists

Loads when you touch the grocery sheet, the dock on the week page, or the scripts and workflow that build the list.

## Where the list lives on screen

There is no grocery page any more. Each week page carries a **dock** — a black bar pinned just
above the bottom nav, showing `checked/total` for the week you're looking at. Tapping it slides
the list up as a card (`grocery-sheet.js`), the same gesture as opening a recipe. The dock is
hidden in timeline view and while editing meals.

- The dock's counts come straight from the sheet's own item count via `GrocerySheet.onProgress`,
  so the two can never disagree.
- The right-hand side is either the `checked/total` count or an **action pill**: **Build list**
  when the week has cookable meals and no list, **Update list** when the meals have moved on since
  the list was built (title: "List is behind your meals"), **Retry** when a build failed or has
  taken more than five minutes. A week with nothing cookable reads **"Add groceries"**. Tapping the
  pill asks for the list; tapping anywhere else opens the sheet.
- While a list is being built the dock shows the job's progress instead — a message per stage and
  a percentage, with the track in the accent colour. See **Asking for the list**.
- **An unplanned week can have a grocery list.** Hand-added items live at
  `/groceries/{weekOf}/_custom/{id}` in Firebase, which doesn't require the week document to
  exist. This is how you start a shopping list before picking any meals.
- **Hand-added items are sorted into a section by keyword lists on the phone, not by a model.**
  `GroceryClassify.classify()` in `grocery-classify.js`: keywords match whole words (plurals
  allowed), the one that ends latest in the name wins ("apple pie" is a pie, "potato chips" are
  chips), and a one-letter typo is forgiven. A name that matches nothing — and bakery sweets and
  household items, which are listed on purpose — lands in a sixth section, **Everything else**
  (🛒), which is drawn only when it holds something; CI never generates it. The section is worked
  out from the name every time the list is drawn — the `section` stored on the `_custom` entry is
  not read — so adding a keyword re-sorts items already on a list. When an item lands in the
  wrong place, add it to `scripts/test-grocery-classify.js` first, then to the word lists.
- **Every item has a shop button, and a chip row under the progress bar picks the store:**
  Amazon Grocery (the default — Amazon retired the Fresh name for it in late 2025), Amazon
  Fresh, Target or Safeway. The choice is saved per phone in `localStorage` under
  `fbk-grocery-store`, deliberately not synced, so Kyle and Josephine can shop different
  stores. Switching rewrites the buttons in place; the list and its ticks are untouched. The
  store table is `STORES` at the top of `grocery-sheet.js` — adding a store is one entry there.

## Asking for the list

Saving meals never builds a list. The **Build list / Update list** pill does. `requestGroceries()`
in `index.html`:

1. Re-reads the week, stamps it `groceriesRequested = now`, writes it to Firebase via
   `WeekStore.put` — so both phones see the week as owed at once — and writes
   `/grocery-jobs/{weekOf} = {stage:'requested'}`.
2. Commits the week file through the GitHub token. The push runs the sync workflow; CI sees the
   stamp, builds (or revises) the list, copies the stamp into `groceriesServed`, commits and syncs.
   If the commit fails, the stamp is taken back and nothing is owed.

**A list is owed while `groceriesRequested !== groceriesServed`.** That pair, on the week document,
is the only truth about whether a build is pending. It is clock-skew-proof (CI copies the value, it
never compares times), it survives a reload on either phone with nothing stored, and a phone that
edits the week mid-build carries both stamps through (`save()`), so the request is never lost.

**Progress is cosmetic.** `/grocery-jobs/{weekOf}` goes `requested` → `started` (right after
`npm install`) → `generating` (before the model call) → `built` (file written) → `done` (list in
Firebase), or `failed`. The dock polls it every 3 s while the week is owed and paints a bar from a
per-stage estimate (`STAGES` in `index.html`: where the bar sits when a stage begins and how long
it usually lasts), creeping by wall-clock time since the stage's own `at` stamp — iOS freezes
timers when the app is backgrounded, and a frozen timer can't desync a clock. The bar never
reaches the next stage's floor on its own.

**"Done" is never read from the job node.** Every ~20 s — and every 6 s once the job says `built`
— the watcher re-reads the week document (`WeekStore.get(key, true)`); the list has landed when
the fresh copy is no longer owed. So a missed status write, undeployed rules, or a run that died
before `started` all degrade to "the bar creeps and the week re-read still resolves it". After
five minutes owed the dock reads "Taking longer than usual" with a **Retry** pill; Retry re-reads
first and only re-requests if the list genuinely hasn't come. `failed` shows Retry at once.

Three things follow:

- **`GrocerySheet` and `WeekStore` never refresh themselves.** The sheet renders from the
  `weekData` it was handed and only paints what `setJob` / `setStatus` tell it; its own 8 s poll
  reads only `/groceries/{key}` — the ticks and hand-added items. `WeekStore.get` caches per key
  for the whole session. A CI-written list reaches the screen **only** via `WeekStore.get(key, true)`.
- **That forced re-read runs at every moment the list could have landed while we weren't looking:**
  `visibilitychange`, tapping the dock, navigating to a week whose cached copy is owed, and the
  watcher's own ticks.
- **A message about a week lives on that week.** There is no app-level pill or per-save timer; the
  dock reads the week on screen and nothing else.

`toast()` has no `persist` option, deliberately. Every toast clears itself.

## What the dock means by "behind"

`GroceryStatus.listBehind(week, cookableMeals)`: the stored `groceriesFor` isn't exactly the
current set of cookable meal ids, or a stored ingredient fingerprint differs from the meal's
current one. The fingerprint is versioned (`"1:…"`); one from the older SHA-1 format reads as
*unknown*, never as *changed*, and CI backfills it for free. Past weeks are never judged.

## How the list gets built

X does not write the `groceries` array — `scripts/generate-groceries.js` does, in CI, and **only
for a week that is owed a list** (see **Asking for the list**). The decision is `groceryPlan` in
`grocery-status.js`, unit-tested in `scripts/test-grocery-status.js`:

| week is… | meals vs. list | CI does |
|---|---|---|
| not owed | nothing changed | `relabel` — the Meal A…G letters, locally. Free. |
| not owed | a meal joined/left, or a recipe was edited | `skip` — the file is left byte-for-byte alone, so the dock can say the list is behind. Free. |
| owed | no list yet, or a legacy list | `build` — the whole week. One model call. |
| owed | a meal joined/left, or a recipe was edited | `revise` — one scoped call. |
| owed | nothing changed | `serve` — just copy the stamp. Free. |
| `--force` | anything | `build`. |

Every served week gets `groceriesServed = groceriesRequested` and a fresh `groceriesAt`.
**Recipe edits no longer revise lists on their own** — the refresh step still carries the edit
into the week snapshot, so the fingerprint moves and the dock says the list is behind.

Once asked, it does **the least work the change needs**, never a fresh start. That matters because grocery
check state is keyed by the item's rendered *name*: renaming "3 medium yellow onions" to "2 yellow
onions" silently un-ticks something somebody has already put in the trolley. A line nobody had a
reason to touch is never touched.

Every list records `groceriesFor` — the meal ids it was built for — and `groceriesIngs`, a
fingerprint of each meal's ingredients as the list last saw them. Comparing those to the week's
current meals gives the delta, and the delta picks one of five paths:

| what changed | what happens |
|---|---|
| **Nothing** — nights swapped, a placeholder added, a meal renamed | No API call. Only the `Meal A…G` letters moved, so `tag` and `tagClass` are recomputed locally from each item's `from`. |
| **A meal left** | Its exclusive items are dropped locally. An item shared with a surviving meal stays, keeps the surviving ids, and only its *quantity* goes to the model. |
| **A meal joined** | Only that meal's ingredients are considered. Something already on the list gets its quantity raised — unless it's ticked off, in which case that line is left alone and a separate line appears for the extra. |
| **A recipe was edited** — same meals, different ingredients | The CI refresh step (`refresh-week-meals.js`) has already carried the edit into the week's snapshot, so the fingerprint no longer matches. One scoped call: new ingredients are added, unticked lines are corrected, and a line whose ingredient left the recipe is removed — but only if it's unticked, CI-owned, and needed by no other meal. Ticked lines are never touched, even stale ones. |
| **No list yet** (a week X just published, or `--force`) | The one case that still generates all five sections at once, so ingredients consolidate across meals. |

Those five paths describe what happens *once asked*; a week nobody has asked about gets only the
free rows of the table above.

- **Anything currently ticked off keeps its exact name**, on every path. It still picks up a
  corrected `detail`, `from` and `tag`.
- Hand-added items (no `from`) are never renamed or dropped.
- `tag` and `tagClass` are display only, always derived from `from` and never trusted from the
  model. That's also what makes the second CI pass provably a no-op — CI re-fires on its own
  commit, so anything less than provable is an infinite loop.
- Lists written before `from` existed can't be diffed, so they're left alone. `--force` rebuilds
  them once; after that they're on the delta path like everything else.
- **Only the current week and the ones ahead of it are ever touched.** Rebuilding the list for a week
  that has already been shopped for and cooked helps nobody. The dock never offers Build / Update
  on a past week, and a `groceriesRequested` on one is simply never served.

Never commit `"groceries": []` to force a rebuild — that was the old mechanism and it threw away
the check state along with the list. To rebuild deliberately, run the sync workflow from the
Actions tab with **force** ticked.

## The Action runs one at a time

`sync-to-firebase.yml` has a `concurrency: sync-meals` group with `cancel-in-progress: false`, so two
saves a minute apart queue instead of racing. It matters because of the step order: **the Firebase
sync runs after the commit**, so a rejected `git push` used to fail the job and take that run's
freshly built list with it. Three defences now, in order — the queue makes the collision rare, the
commit step rebases and retries, and it is `continue-on-error` so the site gets the list even when
git won't take it. A final step then fails the run loudly, because git is the source of truth the
next run reads from and a commit that never landed must not look green.

The checkout uses `ref: main`, not the push that triggered the run: a run that queued behind
another starts from the tip as it is *now*, including that run's "Update grocery lists" commit, so
it doesn't rebuild a week that was just built and then collide with it on push. Only one run can
wait in the queue — GitHub drops older pending runs in a group — which is fine, because the
request lives in the week file and the surviving run serves it.

**Known edge, accepted:** a request or save that lands while a run is mid-build can cost one extra
model call (the next run sees the stamps still differ and builds again). The stamps make it
converge; it never loses a list.
