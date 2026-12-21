/* Fox & Bear Kitchen — the grocery list, as a sheet.

   This used to be groceries.html, a page you navigated to. It's now a card that
   slides up over whatever week you're looking at, so checking the list never
   costs you your place. The engine underneath is the same one that page ran:
   the same section rendering, the same Firebase check-state sync, the same
   hand-added items.

   Every item carries a "shop" button that searches a store for it. Which
   store is a chip row at the top of the sheet — Amazon Grocery, Amazon Fresh,
   Target or Safeway — and the choice is remembered per phone in localStorage.
   Nothing about the list itself changes with the store: the generator's
   "amazon" term is just a plain search term and works for all of them.

   Self-contained in the recipe-card.js style — it injects its own styles and
   its own markup, so a page only has to load it and point it at a week:

     GrocerySheet.setWeek(weekKey, weekData)   // which week's list is this?
     GrocerySheet.open() / .close()
     GrocerySheet.onProgress(fn)               // {checked,total} on every change
     GrocerySheet.setJob(progress|null)        // a list being built: bar + message
     GrocerySheet.setStatus({canBuild,behind,hasList})   // show the Build/Update bar?
     GrocerySheet.onRequest(fn)                // the Build / Update button was tapped

   The sheet never decides whether a list is owed or behind — index.html does,
   from the week document (grocery-status.js) — it only shows what it's told.

   Two things that must not drift:
   - Check state is keyed by WeekStore.groceryKey(<rendered item name>), which
     is deliberately shared with scripts/lib/week-merge.js. Never reimplement it
     here — renaming an item's key silently un-ticks something already in the
     trolley.
   - The week it reads and writes is the STORED weekOf, not the canonical
     Sunday. Callers pass the key; this file never does week math.
*/
(function (global) {
  'use strict';

  var FB_BASE = 'https://fox-bear-hub-default-rtdb.firebaseio.com';
  var POLL_INTERVAL = 8000;

  var fbUrl = null;          // /groceries/<weekKey>
  var weekKey = null;
  var sections = [];         // the generated list for this week
  var hasMeals = false;
  var lastKnownState = {};   // whole Firebase node: flags + _custom
  var pollTimer = null;
  var progressFn = null;
  var requestFn = null;
  var jobState = null;                      // what setJob was last given
  var status = { canBuild: false, behind: false, hasList: false };
  var root = null, ovEl = null, sectionsEl = null, emptyEl = null;

  function esc(s) {
    return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Styles ────────────────────────────────────────────────────────────────
  // Everything is scoped under #gs-sheet: this now lives on a page that has its
  // own .section and .item elements, and neither should touch the other.
  // The sheet's own chrome (.sheet-ov, .sheet, .sheet-head, .sheet-close) comes
  // from index.html, so this card slides up exactly like the recipe picker.
  var CSS = [
    '#gs-sheet .gs-progress{padding:12px 18px 6px;}',
    '#gs-sheet .gs-track{background:var(--border);border-radius:99px;height:6px;overflow:hidden;margin-bottom:6px;}',
    '#gs-sheet .gs-fill{height:100%;background:var(--check);border-radius:99px;width:0;transition:width .3s ease;}',
    '#gs-sheet .gs-label{font-size:12px;color:var(--muted);}',
    // A list being built. Dark like the dock, so the two read as one thing.
    '#gs-sheet.working .gs-progress{display:none;}',
    '#gs-sheet .gs-job{display:none;margin:12px 18px 6px;padding:12px 14px 13px;background:var(--ink);color:#fff;border-radius:12px;}',
    '#gs-sheet .gs-job.on{display:block;}',
    '#gs-sheet .gs-job-row{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;font-weight:600;margin-bottom:9px;}',
    '#gs-sheet .gs-job-pct{font-variant-numeric:tabular-nums;font-weight:500;opacity:.85;}',
    '#gs-sheet .gs-job .gs-track{background:rgba(255,255,255,.18);margin:0;height:5px;}',
    '#gs-sheet .gs-job .gs-fill{background:var(--accent);background-image:linear-gradient(90deg,rgba(255,255,255,0) 0%,rgba(255,255,255,.4) 50%,rgba(255,255,255,0) 100%);background-size:200% 100%;animation:gs-shimmer 1.6s linear infinite;transition:width .6s ease;}',
    '#gs-sheet .gs-job.still .gs-fill{animation:none;}',
    '@keyframes gs-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}',
    // The ask: no list yet, or the meals have moved on since it was built.
    '#gs-sheet .gs-cta{display:none;align-items:center;justify-content:space-between;gap:12px;margin:0 0 16px;padding:12px 14px;background:var(--accent-light);border-left:3px solid var(--accent);border-radius:0 10px 10px 0;}',
    '#gs-sheet .gs-cta.on{display:flex;}',
    '#gs-sheet .gs-cta-text{font-size:13px;color:#7a4820;line-height:1.35;}',
    '#gs-sheet .gs-cta-btn{font-family:\'DM Sans\',sans-serif;font-size:14px;font-weight:600;color:#fff;background:var(--accent);border:none;border-radius:100px;padding:10px 16px;cursor:pointer;white-space:nowrap;flex-shrink:0;}',
    '#gs-sheet .gs-cta-btn:hover{background:#b0531f;}',
    '#gs-sheet .gs-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:16px 18px calc(24px + env(safe-area-inset-bottom,0px));}',
    '#gs-sheet .gs-reset{background:transparent;border:1px solid var(--border);color:var(--muted);font-family:\'DM Sans\',sans-serif;font-size:12px;font-weight:500;border-radius:100px;padding:6px 14px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:border-color .15s,color .15s;}',
    '#gs-sheet .gs-reset:hover{border-color:#bbb;color:var(--ink);}',
    '#gs-sheet .gs-head-right{display:flex;align-items:center;gap:8px;}',
    '#gs-sheet .empty-note{text-align:center;padding:34px 18px;color:var(--muted);font-size:13px;border:1.5px dashed var(--border);border-radius:14px;}',
    /* ── list (moved verbatim from groceries.html) ── */
    '#gs-sheet .section{margin-bottom:20px;}',
    '#gs-sheet .section-header{display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border);}',
    '#gs-sheet .section-label{font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);}',
    '#gs-sheet .item{display:flex;align-items:center;gap:12px;background:#fff;border:1px solid var(--border);border-radius:8px;padding:11px 14px;margin-bottom:6px;cursor:pointer;transition:background .12s,border-color .12s;}',
    '#gs-sheet .item:hover{border-color:#ccc;}',
    '#gs-sheet .item.checked{background:var(--check-light);border-color:#b8dfc9;}',
    '#gs-sheet .cb{width:20px;height:20px;border-radius:5px;border:2px solid var(--border);background:#fff;flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all .15s;}',
    '#gs-sheet .item.checked .cb{background:var(--check);border-color:var(--check);}',
    '#gs-sheet .cb-check{display:none;color:#fff;font-size:12px;font-weight:700;}',
    '#gs-sheet .item.checked .cb-check{display:block;}',
    '#gs-sheet .item-body{flex:1;min-width:0;}',
    '#gs-sheet .item-name{font-size:14px;font-weight:500;}',
    '#gs-sheet .item.checked .item-name{text-decoration:line-through;color:var(--muted);}',
    '#gs-sheet .item-detail{font-size:12px;color:var(--muted);margin-top:1px;}',
    '#gs-sheet .item.checked .item-detail{color:#b0a898;}',
    '#gs-sheet .item-right{display:flex;align-items:center;gap:6px;flex-shrink:0;}',
    '#gs-sheet .tag{font-size:11px;font-weight:600;padding:2px 8px;border-radius:99px;white-space:nowrap;}',
    '#gs-sheet .tag-chili{background:#fdecea;color:#9b2a2a;}',
    '#gs-sheet .tag-cauliflower{background:#e8f5e9;color:#2e7d32;}',
    '#gs-sheet .tag-pasta{background:#f3e8fb;color:#6b2a9e;}',
    '#gs-sheet .tag-d{background:#fff1e0;color:#9a5a00;}',
    '#gs-sheet .tag-e{background:#e0f2f1;color:#00695c;}',
    '#gs-sheet .tag-f{background:#fce4ec;color:#ad1457;}',
    '#gs-sheet .tag-g{background:#ede7f6;color:#4527a0;}',
    '#gs-sheet .tag-shared{background:#e8f2fe;color:#2563a8;}',
    '#gs-sheet .tag-all{background:#f0ecd8;color:#7a6020;}',
    '#gs-sheet .shop-btn{font-size:11px;font-weight:600;color:#fff;background:#FF9900;border:none;border-radius:5px;padding:3px 8px;cursor:pointer;white-space:nowrap;text-decoration:none;display:inline-block;}',
    '#gs-sheet .shop-btn:hover{filter:brightness(.92);}',
    '#gs-sheet .shop-btn.store-target{background:#cc0000;}',
    '#gs-sheet .shop-btn.store-safeway{background:#c8102e;}',
    /* ── store chips ── */
    /* overflow-y:hidden matters: with only overflow-x set, iOS lets the row pan
       vertically too and the chips wander off diagonally. flex-shrink:0 matters
       just as much: the sheet is a flex column, and without it the row was
       squeezed to make room for the list and the chips cropped. */
    '#gs-sheet .gs-stores{flex-shrink:0;display:flex;align-items:center;gap:8px;padding:14px 18px 22px;overflow-x:auto;overflow-y:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:none;}',
    '#gs-sheet .gs-stores::-webkit-scrollbar{display:none;}',
    '#gs-sheet .gs-stores-label{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);flex-shrink:0;margin-right:4px;}',
    '#gs-sheet .gs-store{flex-shrink:0;white-space:nowrap;line-height:1.3;font-family:\'DM Sans\',sans-serif;font-size:13px;font-weight:600;color:var(--muted);background:#fff;border:1px solid var(--border);border-radius:100px;padding:7px 14px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background .12s,color .12s,border-color .12s;}',
    '#gs-sheet .gs-store.on{color:#fff;background:var(--ink);border-color:var(--ink);}',
    '#gs-sheet .rm-btn{font-size:15px;line-height:1;font-weight:500;color:var(--muted);background:transparent;border:none;border-radius:5px;width:24px;height:24px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:background .12s,color .12s;}',
    '#gs-sheet .rm-btn:hover{background:#f3e3df;color:var(--accent);}',
    '#gs-sheet .add-bar{display:flex;gap:8px;margin-bottom:22px;}',
    /* 16px minimum — anything smaller makes iOS zoom the page in on focus. */
    '#gs-sheet .add-input{flex:1;min-width:0;font-family:\'DM Sans\',sans-serif;font-size:16px;color:var(--ink);background:#fff;border:1px solid var(--border);border-radius:8px;padding:11px 14px;outline:none;transition:border-color .12s;}',
    '#gs-sheet .add-input:focus{border-color:var(--accent);}',
    '#gs-sheet .add-input::placeholder{color:#b0a898;}',
    '#gs-sheet .add-btn{font-family:\'DM Sans\',sans-serif;font-size:14px;font-weight:600;color:#fff;background:var(--accent);border:none;border-radius:8px;padding:0 18px;cursor:pointer;white-space:nowrap;transition:background .12s;}',
    '#gs-sheet .add-btn:hover{background:#b0531f;}',
    '#gs-sheet .note-box{background:var(--accent-light);border-left:3px solid var(--accent);border-radius:0 6px 6px 0;padding:10px 14px;font-size:13px;color:#7a4820;margin-bottom:18px;}'
  ].join('');

  var MARKUP =
    '<div class="sheet" id="gs-sheet">' +
      '<div class="sheet-grab"></div>' +
      '<div class="sheet-head">' +
        '<span class="sheet-title">Grocery List</span>' +
        '<div class="gs-head-right">' +
          '<button type="button" class="gs-reset" id="gs-reset">Reset all</button>' +
          '<button type="button" class="sheet-close" id="gs-close" aria-label="Close">&#10005;</button>' +
        '</div>' +
      '</div>' +
      '<div class="gs-progress">' +
        '<div class="gs-track"><div class="gs-fill" id="gs-fill"></div></div>' +
        '<div class="gs-label" id="gs-label">0 of 0 items checked</div>' +
      '</div>' +
      '<div class="gs-job" id="gs-job">' +
        '<div class="gs-job-row"><span id="gs-job-text"></span><span class="gs-job-pct" id="gs-job-pct"></span></div>' +
        '<div class="gs-track"><div class="gs-fill" id="gs-job-fill"></div></div>' +
      '</div>' +
      '<div class="gs-stores" id="gs-stores"><span class="gs-stores-label">Shop at</span></div>' +
      '<div class="gs-body">' +
        '<div class="gs-cta" id="gs-cta">' +
          '<span class="gs-cta-text" id="gs-cta-text"></span>' +
          '<button type="button" class="gs-cta-btn" id="gs-cta-btn">Build list</button>' +
        '</div>' +
        '<div class="add-bar">' +
          '<input class="add-input" id="gs-add-input" type="text" placeholder="Add an item…" ' +
                 'autocomplete="off" enterkeyhint="done">' +
          '<button type="button" class="add-btn" id="gs-add-btn">Add</button>' +
        '</div>' +
        '<div id="gs-sections"></div>' +
        '<div class="empty-note" id="gs-empty" style="display:none"></div>' +
      '</div>' +
    '</div>';

  // ── Firebase ──────────────────────────────────────────────────────────────
  // The rendered name IS the key. See WeekStore.groceryKey.
  function keyOf(el) {
    return global.WeekStore.groceryKey(el.querySelector('.item-name').textContent);
  }

  async function syncToFB(k, v) {
    if (!fbUrl) return;
    var token = await global.getToken();
    fetch(fbUrl + '/' + k + '.json?auth=' + token, {
      method: 'PUT', body: JSON.stringify(v)
    }).catch(function () {});
  }

  async function readFB() {
    if (!fbUrl) return null;
    var token = await global.getToken();
    try {
      var r = await fetch(fbUrl + '.json?auth=' + token);
      return await r.json();
    } catch (_) { return null; }
  }

  // ── Progress ──────────────────────────────────────────────────────────────
  function counts() {
    if (!root) return { checked: 0, total: 0 };
    return {
      checked: root.querySelectorAll('.item.checked').length,
      total: root.querySelectorAll('.item').length
    };
  }

  function updateProgress() {
    var c = counts();
    document.getElementById('gs-fill').style.width = c.total ? (c.checked / c.total * 100) + '%' : '0%';
    document.getElementById('gs-label').textContent = c.checked + ' of ' + c.total + ' items checked';
    if (progressFn) progressFn(c);
  }

  function applyState(d) {
    if (!d || !root) return;
    root.querySelectorAll('.item').forEach(function (el) {
      var on = d[keyOf(el)] === true;
      el.classList.toggle('checked', on);
    });
    updateProgress();
  }

  function toggle(el) {
    el.classList.toggle('checked');
    var k = keyOf(el), on = el.classList.contains('checked');
    lastKnownState[k] = on;
    syncToFB(k, on);
    updateProgress();
  }

  function resetAll() {
    root.querySelectorAll('.item.checked').forEach(function (el) {
      el.classList.remove('checked');
      var k = keyOf(el);
      lastKnownState[k] = false;
      syncToFB(k, false);
    });
    updateProgress();
  }

  // ── Stores ────────────────────────────────────────────────────────────────
  // Where the shop button on each item goes. `btn` is the word on the button,
  // `url` takes an already-encoded search term. Amazon retired the Fresh name
  // for Amazon Grocery in late 2025; Fresh stays because the search still
  // works and some weeks were shopped that way. The Amazon Grocery link is
  // copied from a real search in the storefront (Sept 2026): `i=same-day-grocery`
  // is the department and `srs` the storefront id — both are needed.
  var STORES = [
    { id: 'amazon-grocery', name: 'Amazon Grocery', btn: 'Amazon',
      url: function (q) { return 'https://www.amazon.com/s?k=' + q + '&i=same-day-grocery&srs=219444219011'; } },
    { id: 'amazon-fresh', name: 'Amazon Fresh', btn: 'Fresh',
      url: function (q) { return 'https://www.amazon.com/s?k=' + q + '&i=amazonfresh'; } },
    { id: 'target', name: 'Target', btn: 'Target',
      url: function (q) { return 'https://www.target.com/s?searchTerm=' + q; } },
    { id: 'safeway', name: 'Safeway', btn: 'Safeway',
      url: function (q) { return 'https://www.safeway.com/shop/search-results.html?q=' + q; } }
  ];
  var STORE_PREF = 'fbk-grocery-store';   // localStorage — per phone, on purpose
  var store = STORES[0];

  function storeById(id) {
    for (var i = 0; i < STORES.length; i++) { if (STORES[i].id === id) return STORES[i]; }
    return null;
  }

  // localStorage can throw (private browsing, cleared site data) — a missing
  // or unknown preference just means the default store.
  function loadStore() {
    try { store = storeById(localStorage.getItem(STORE_PREF)) || STORES[0]; }
    catch (_) { store = STORES[0]; }
  }

  function storeUrl(term, st) {
    return (st || store).url(encodeURIComponent(term).replace(/%20/g, '+'));
  }

  // Switching stores rewrites the buttons in place rather than re-rendering
  // the list, so nothing about the rows (ticks, custom items) is disturbed.
  function setStore(id) {
    var st = storeById(id);
    if (!st) return;
    store = st;
    try { localStorage.setItem(STORE_PREF, id); } catch (_) {}
    paintStores();
    if (!root) return;
    root.querySelectorAll('.shop-btn').forEach(function (a) {
      a.href = storeUrl(a.getAttribute('data-term'));
      a.textContent = st.btn;
      a.className = 'shop-btn store-' + st.id;
    });
  }

  function paintStores() {
    var row = document.getElementById('gs-stores');
    if (!row) return;
    row.querySelectorAll('.gs-store').forEach(function (el) {
      el.classList.toggle('on', el.getAttribute('data-store') === store.id);
    });
  }

  // ── Rendering the generated list ──────────────────────────────────────────
  // Spices carry no "amazon" term — the generator omits it on purpose. Falling
  // back to the item's own name gives them a shop button anyway, the same way
  // hand-added items have always worked, and it lights up every past week too.
  function shopBtn(term) {
    return '<a class="shop-btn store-' + esc(store.id) + '" data-term="' + esc(term) +
      '" href="' + esc(storeUrl(term)) + '" target="_blank" rel="noopener">' +
      esc(store.btn) + '</a>';
  }

  function renderItem(item) {
    return '<div class="item"><div class="cb"><span class="cb-check">&#x2713;</span></div>' +
      '<div class="item-body"><div class="item-name">' + esc(item.name) + '</div>' +
      (item.detail ? '<div class="item-detail">' + esc(item.detail) + '</div>' : '') + '</div>' +
      '<div class="item-right"><span class="tag ' + esc(item.tagClass) + '">' + esc(item.tag) + '</span>' +
      shopBtn(item.amazon || item.name) + '</div></div>';
  }

  function renderSection(sec) {
    var html = '<div class="section" data-section="' + esc(keyForLabel(sec.label)) + '">' +
      '<div class="section-header"><span>' + sec.icon + '</span>' +
      '<span class="section-label">' + esc(sec.label) + '</span></div>';
    if (sec.note) html += '<div class="note-box">' + esc(sec.note) + '</div>';
    (sec.items || []).forEach(function (item) { html += renderItem(item); });
    return html + '</div>';
  }

  // ── Custom (user-added) grocery items ─────────────────────────────────────
  // Canonical sections, in display order. Matches CLAUDE.md.
  var SECTIONS = [
    { key: 'produce', icon: '🥦', label: 'Produce' },
    { key: 'protein', icon: '🥩', label: 'Protein' },
    { key: 'dairy',   icon: '🧈', label: 'Dairy & Refrigerated' },
    { key: 'pantry',  icon: '🫙', label: 'Pantry & Canned' },
    { key: 'spices',  icon: '🌿', label: 'Spices' }
  ];

  function keyForLabel(label) {
    var l = (label || '').toLowerCase();
    if (l.indexOf('produce') > -1) return 'produce';
    if (l.indexOf('protein') > -1) return 'protein';
    if (l.indexOf('dairy') > -1 || l.indexOf('refrigerat') > -1) return 'dairy';
    if (l.indexOf('spice') > -1) return 'spices';
    return 'pantry';
  }

  // Keyword → section, for hand-added items. No model call: this runs on the
  // phone the moment the item is typed. The LONGEST keyword found in the name
  // wins ("peanut butter" beats "butter", "eggplant" beats "egg"), and a keyword
  // only counts at the start of a word ("tea" is not in "steak"). On a tie the
  // earlier group wins. Nothing matched → pantry.
  var CLASSIFY = [
    ['spices', ['black pepper','peppercorn','ground pepper','white pepper','red pepper flake','cayenne','chili powder','chilli powder','garlic powder','onion powder','garlic salt','cumin','paprika','cinnamon','oregano','thyme','rosemary','turmeric','coriander','nutmeg','bay leaf','bay leaves','seasoning','spice','salt','vanilla','clove','cardamom','curry powder','italian herb','dried ']],
    ['protein',['chicken','beef','pork','turkey','salmon','tuna','shrimp','prawn','tofu','tempeh','bacon','sausage','steak','ground ','mince','lamb','cod','tilapia','halibut','trout','fish','crab','lobster','scallop','meatball','hot dog','deli','ham ','meat','chorizo','pepperoni','salami','prosciutto','brisket','rib','wing','thigh','drumstick','duck']],
    ['dairy',  ['milk','cheese','yogurt','yoghurt','butter','cream','heavy cream','sour cream','half-and-half','half and half','cream cheese','kefir','egg','mozzarella','parmesan','cheddar','feta','ricotta','margarine','hummus','juice','orange juice','apple juice','frozen','ice cream','pizza dough','pie crust','puff pastry']],
    ['produce',['bell pepper','jalapeno','jalapeño','lettuce','romaine','spinach','kale','arugula','chard','cucumber','tomato','onion','garlic','shallot','scallion','green onion','leek','chive','carrot','celery','broccoli','cauliflower','brussels sprout','brussel sprout','sprout','asparagus','green bean','snap pea','snow pea','eggplant','artichoke','beet','radish','fennel','bok choy','turnip','parsnip','okra','potato','sweet potato','yam','pumpkin','butternut','avocado','lemon','lime','orange','apple','banana','grape','grapefruit','pear','peach','plum','mango','pineapple','melon','watermelon','cantaloupe','kiwi','cherry','cherries','pomegranate','berry','berries','strawberr','blueberr','raspberr','blackberr','cranberr','mushroom','zucchini','squash','cilantro','parsley','basil','mint','dill','ginger','cabbage','corn','pepper','fruit','vegetable','veggie','greens','herb','salad','slaw']],
    ['pantry', ['rice','pasta','noodle','bean','lentil','chickpea','canned','can of','sauce','olive oil','oil','vinegar','flour','sugar','broth','stock','chicken broth','chicken stock','beef broth','beef stock','vegetable broth','vegetable stock','soy sauce','fish sauce','bread','tortilla','cereal','oat','peanut butter','almond butter','nut butter','honey','maple','chip','cracker','coconut milk','tomato paste','tomato sauce','canned tomato','crushed tomato','diced tomato','lemon juice','lime juice','applesauce','apple sauce','corn starch','cornstarch','cornmeal','corn tortilla','popcorn','salsa','ketchup','mustard','mayo','jam','jelly','snack','water','coffee','tea','wine','soda','soup','cream of mushroom','cream of chicken','pie','cake','cookie','bun','bagel','muffin','paper towel','napkin','foil','wrap','bag','soap','detergent']]
  ];

  function classify(name) {
    var n = ' ' + (name || '').toLowerCase() + ' ';
    var best = 'pantry', bestLen = 0;
    for (var i = 0; i < CLASSIFY.length; i++) {
      var words = CLASSIFY[i][1];
      for (var j = 0; j < words.length; j++) {
        var w = words[j];
        if (w.length <= bestLen) continue;
        var at = n.indexOf(w);
        while (at > -1) {
          var prev = n.charAt(at - 1);
          if (!(prev >= 'a' && prev <= 'z')) { best = CLASSIFY[i][0]; bestLen = w.length; break; }
          at = n.indexOf(w, at + 1);
        }
      }
    }
    return best;
  }

  function getOrCreateSection(key) {
    var existing = sectionsEl.querySelector('.section[data-section="' + key + '"]');
    if (existing) return existing;
    var meta = null;
    for (var i = 0; i < SECTIONS.length; i++) { if (SECTIONS[i].key === key) { meta = SECTIONS[i]; break; } }
    if (!meta) meta = SECTIONS[3];
    var sec = document.createElement('div');
    sec.className = 'section';
    sec.setAttribute('data-section', key);
    sec.setAttribute('data-custom-section', '1');
    sec.innerHTML = '<div class="section-header"><span>' + meta.icon + '</span>' +
      '<span class="section-label">' + esc(meta.label) + '</span></div>';
    // Insert in canonical order relative to other sections already on the page.
    var order = SECTIONS.map(function (s) { return s.key; });
    var myIdx = order.indexOf(key);
    var secs = sectionsEl.querySelectorAll('.section');
    var before = null;
    for (var k = 0; k < secs.length; k++) {
      if (order.indexOf(secs[k].getAttribute('data-section')) > myIdx) { before = secs[k]; break; }
    }
    sectionsEl.insertBefore(sec, before);
    return sec;
  }

  function renderCustom(map) {
    map = map || {};
    sectionsEl.querySelectorAll('.item.custom').forEach(function (el) { el.remove(); });
    // Render in insertion order (ids are timestamp-prefixed, so sort keeps them stable).
    Object.keys(map).sort().forEach(function (id) {
      var it = map[id];
      if (!it || !it.name) return;
      // Sorted by name every time it's drawn, not by the section stored when it
      // was added — so a better keyword list fixes items already on the list.
      var sec = getOrCreateSection(classify(it.name));
      var row = document.createElement('div');
      row.className = 'item custom';
      row.setAttribute('data-id', id);
      row.innerHTML = '<div class="cb"><span class="cb-check">&#x2713;</span></div>' +
        '<div class="item-body"><div class="item-name">' + esc(it.name) + '</div></div>' +
        '<div class="item-right">' + shopBtn(it.name) +
        '<button type="button" class="rm-btn" title="Remove">&times;</button></div>';
      sec.appendChild(row);
    });
    // Remove any dynamically-created sections left empty after a removal.
    sectionsEl.querySelectorAll('.section[data-custom-section]').forEach(function (sec) {
      if (!sec.querySelector('.item')) sec.remove();
    });
    syncEmptyNote();
    applyState(lastKnownState);
  }

  function newId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function addCustom() {
    var input = document.getElementById('gs-add-input');
    var name = (input.value || '').trim();
    if (!name) return;
    var id = newId();
    if (!lastKnownState._custom) lastKnownState._custom = {};
    lastKnownState._custom[id] = { name: name, section: classify(name) };
    input.value = '';
    renderCustom(lastKnownState._custom);
    syncToFB('_custom/' + id, lastKnownState._custom[id]);
    input.focus();
  }

  function removeCustom(id) {
    var it = lastKnownState._custom && lastKnownState._custom[id];
    if (it) {
      var k = global.WeekStore.groceryKey(it.name);
      delete lastKnownState._custom[id];
      delete lastKnownState[k];
      syncToFB('_custom/' + id, null);
      syncToFB(k, null);
    }
    renderCustom(lastKnownState._custom || {});
  }

  // ── Which week ────────────────────────────────────────────────────────────
  function syncEmptyNote() {
    // Only speak up when there is genuinely nothing to look at — a week with a
    // couple of hand-added items isn't empty.
    var any = sectionsEl.querySelector('.item');
    emptyEl.style.display = any ? 'none' : '';
    if (!any) {
      emptyEl.textContent = jobState
        ? 'Your list is on its way — it appears here the moment it’s ready.'
        : hasMeals
          ? 'Nothing on the list yet. Build it above, or add anything you need below.'
          : 'Nothing planned for this week yet. Add anything you need below.';
    }
  }

  // ── Building, and asking to build ─────────────────────────────────────────
  // index.html works out whether a list is owed or behind from the week
  // document and tells the sheet; the sheet only paints.
  function setJob(pr) {
    jobState = pr || null;
    var el = document.getElementById('gs-job');
    root.classList.toggle('working', !!jobState);
    el.classList.toggle('on', !!jobState);
    el.classList.toggle('still', !!(jobState && (jobState.failed || jobState.stale)));
    if (jobState) {
      document.getElementById('gs-job-text').textContent = jobState.text || '';
      document.getElementById('gs-job-pct').textContent =
        (jobState.failed || jobState.stale) ? '' : Math.round((jobState.pct || 0) * 100) + '%';
      document.getElementById('gs-job-fill').style.width = ((jobState.pct || 0) * 100) + '%';
    }
    paintCta();
    syncEmptyNote();
  }

  function setStatus(st) {
    status = st || { canBuild: false, behind: false, hasList: false };
    paintCta();
  }

  function paintCta() {
    var el = document.getElementById('gs-cta');
    var on = !jobState && status.canBuild && (!status.hasList || status.behind);
    el.classList.toggle('on', !!on);
    if (!on) return;
    document.getElementById('gs-cta-text').textContent = status.hasList
      ? 'Your meals have changed since this list was built.'
      : 'No grocery list for this week yet.';
    document.getElementById('gs-cta-btn').textContent = status.hasList ? 'Update list' : 'Build list';
  }

  function setWeek(key, weekData) {
    weekKey = key;
    fbUrl = FB_BASE + '/groceries/' + key;
    sections = (weekData && weekData.groceries) || [];
    hasMeals = !!(weekData && (weekData.meals || []).length);
    lastKnownState = {};

    var html = '';
    sections.forEach(function (sec) { html += renderSection(sec); });
    sectionsEl.innerHTML = html;
    renderCustom({});
    updateProgress();

    // One read now, so the dock has a real count without the sheet ever being
    // opened. The 8s poll only runs while the sheet is up — see open().
    var forKey = key;
    readFB().then(function (d) {
      if (forKey !== weekKey) return;     // navigated away mid-flight
      lastKnownState = d || {};
      renderCustom(lastKnownState._custom || {});
    });
  }

  function poll() {
    var forKey = weekKey;
    readFB().then(function (d) {
      if (!d || forKey !== weekKey) return;
      if (JSON.stringify(d) === JSON.stringify(lastKnownState)) return;
      lastKnownState = d;
      renderCustom(d._custom || {});
    });
  }

  // ── Open / close ──────────────────────────────────────────────────────────
  function isOpen() { return ovEl.classList.contains('open'); }

  function open() {
    if (isOpen()) return;
    ovEl.classList.add('open');
    ovEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    poll();
    pollTimer = setInterval(poll, POLL_INTERVAL);
  }

  function close() {
    if (!isOpen()) return;
    ovEl.classList.remove('open');
    ovEl.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    clearInterval(pollTimer);
    pollTimer = null;
  }

  // ── Mount ─────────────────────────────────────────────────────────────────
  function mount() {
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    ovEl = document.createElement('div');
    ovEl.className = 'sheet-ov';
    ovEl.id = 'grocery-overlay';
    ovEl.setAttribute('aria-hidden', 'true');
    ovEl.innerHTML = MARKUP;
    document.body.appendChild(ovEl);

    root = document.getElementById('gs-sheet');
    sectionsEl = document.getElementById('gs-sections');
    emptyEl = document.getElementById('gs-empty');

    document.getElementById('gs-close').addEventListener('click', close);
    document.getElementById('gs-reset').addEventListener('click', resetAll);
    document.getElementById('gs-cta-btn').addEventListener('click', function () {
      if (requestFn) requestFn();
    });

    loadStore();
    var storesEl = document.getElementById('gs-stores');
    STORES.forEach(function (st) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'gs-store';
      b.setAttribute('data-store', st.id);
      b.textContent = st.name;
      b.addEventListener('click', function () { setStore(st.id); });
      storesEl.appendChild(b);
    });
    paintStores();
    document.getElementById('gs-add-btn').addEventListener('click', addCustom);
    document.getElementById('gs-add-input').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addCustom(); }
    });
    ovEl.addEventListener('click', function (ev) { if (ev.target === ovEl) close(); });

    // One delegated handler rather than inline onclick= on every row: the rows
    // are rebuilt on every poll, and this page has its own module scope.
    sectionsEl.addEventListener('click', function (ev) {
      var rm = ev.target.closest('.rm-btn');
      if (rm) {
        ev.stopPropagation();
        var row = rm.closest('.item.custom');
        if (row) removeCustom(row.getAttribute('data-id'));
        return;
      }
      if (ev.target.closest('.shop-btn')) return;  // let the link through
      var item = ev.target.closest('.item');
      if (item) toggle(item);
    });

    // recipe-card.js has its own Escape cascade on document, registered first.
    // Nothing of its can be open over this sheet, so it no-ops and we close.
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && isOpen()) close();
    });
  }

  // Mounted straight away, like recipe-card.js — the script tag sits at the end
  // of <body>, so the document is there to append to and the page can call
  // setWeek() the moment it has a week.
  mount();

  global.GrocerySheet = {
    setWeek: setWeek,
    open: open,
    close: close,
    isOpen: isOpen,
    progress: counts,
    onProgress: function (fn) { progressFn = fn; },
    setJob: setJob,
    setStatus: setStatus,
    onRequest: function (fn) { requestFn = fn; },
    // Stores — exposed so the choice can be read or tested from the console.
    stores: STORES.map(function (s) { return { id: s.id, name: s.name }; }),
    store: function () { return store.id; },
    setStore: setStore,
    storeUrl: function (term, id) { return storeUrl(term, storeById(id) || store); }
  };
})(window);
