/* explore.js — the Explore tab: a grid of recipes pulled in from food blogs.
 *
 * The feed itself is static JSON written by scripts/fetch-explore.js in CI
 * (data/explore/manifest.json + one file per month), read straight from
 * GitHub Pages. Firebase holds only what the two of you do with it:
 *
 *   /explore/hidden/<key> = <ms>          "Not for us" — never shown again
 *   /explore/starred/<key> = <ms>         starred — kept for later, NOT saved
 *   /explore/saved/<key>  = "<recipe id>" in the collection (added from the
 *                                         starred list on the Recipes tab)
 *   /explore/passed/<uid>/<key> = <ms>    "Pass" — a soft, per-person no:
 *                                         out of that person's stack and grid,
 *                                         kept under Passed, never deleted
 *
 * The page has three views, switched by the control under the title:
 *   Sort    (the default) one card at a time — swipe right "I'd cook this"
 *           (the star), left "Pass", or put it off with Later
 *   Browse  the grid: starred first, then everything not passed, newest first
 *   Passed  the grid of what this person passed on, each with "Put back"
 *
 * Filtering is the same sheet the Recipes tab uses (recipe-filters.js), with
 * three groups of its own: a ★ Favorites chip (the starred ones), Course
 * (Dinners picked by default — the feed is for dinners, and everything else
 * the blogs post waits behind that chip rather than being thrown away), and
 * Blog.
 *
 * Tapping a tile opens the normal recipe view in its "external" mode (see
 * openDetail in recipe-card.js), whose bar — Not for us / star — calls back
 * here. Starring only marks the item; nothing is added to the collection from
 * this page. This star is not /favorites (that one is for collection
 * recipes, by recipe id): nothing is written under an explore-<key> id
 * outside /explore.
 */
import { requireAuth, getAuthToken, signOut } from './auth.js';
window.getToken  = getAuthToken;
window.doSignOut = signOut;
const user = await requireAuth();
if (window.setNavUser) window.setNavUser(user);

const FB_EXPLORE = 'https://fox-bear-hub-default-rtdb.firebaseio.com/explore';

async function fb(path, options) {
  const token = await getAuthToken();
  return fetch(FB_EXPLORE + path + '.json?auth=' + encodeURIComponent(token), options);
}
async function fbGet(path) {
  try { const r = await fb(path); return r.ok ? await r.json() : null; }
  catch (e) { return null; }
}
function fbPut(path, value) {
  return fb(path, { method: 'PUT', body: JSON.stringify(value) }).catch(() => {});
}
function fbDelete(path) {
  return fb(path, { method: 'DELETE' }).catch(() => {});
}

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function canonical(url) {
  try { const u = new URL(url); u.search = ''; u.hash = ''; return u.href; }
  catch (e) { return url || ''; }
}

// ── Load everything the page needs, in parallel ─────────────────────────
const [recipesData, sources, manifest, hiddenMap, savedMap, starredMap, passedMap] = await Promise.all([
  fetch('data/recipes.json').then((r) => r.json()).catch(() => ({ recipes: [] })),
  fetch('data/explore/sources.json').then((r) => r.ok ? r.json() : []).catch(() => []),
  fetch('data/explore/manifest.json', { cache: 'no-cache' }).then((r) => r.ok ? r.json() : null).catch(() => null),
  fbGet('/hidden'),
  fbGet('/saved'),
  fbGet('/starred'),
  fbGet('/passed/' + user.uid)
]);

const RECIPES  = recipesData.recipes || [];
const CORE_IDS = {};
const coreBySource = {};     // canonical source url → recipe id, for the Saved pill
RECIPES.forEach((r) => {
  CORE_IDS[r.id] = true;
  if (r.source) coreBySource[canonical(r.source)] = r.id;
});
const hidden = hiddenMap && typeof hiddenMap === 'object' ? hiddenMap : {};
const saved  = savedMap  && typeof savedMap  === 'object' ? savedMap  : {};
const starred = starredMap && typeof starredMap === 'object' ? starredMap : {};
// Passes are per person (the star and "Not for us" are shared): what one of
// you waves past is still in the other's stack.
const passed = passedMap && typeof passedMap === 'object' ? passedMap : {};
const PASSED_PATH = '/passed/' + user.uid + '/';

const months = (manifest && manifest.months) || [];
const items  = [];           // every loaded item, newest first
const byKey  = {};
const byUrl  = {};
let nextMonth = 0;
let loading = false;
let query = '';
let view = 'sort';           // 'sort' | 'browse' | 'passed'

const els = {
  hm:      document.getElementById('hm'),
  srch:    document.getElementById('srch'),
  srchX:   document.getElementById('srch-x'),
  filtBtn: document.getElementById('filt-btn'),
  empty:   document.getElementById('empty'),
  grid:    document.getElementById('grid'),
  cols:    [document.getElementById('col-a'), document.getElementById('col-b')],
  foot:    document.getElementById('foot'),
  seg:     document.getElementById('seg'),
  nSort:   document.getElementById('n-sort'),
  nPassed: document.getElementById('n-passed'),
  deck:    document.getElementById('deck'),
  done:    document.getElementById('deck-done'),
  acts:    document.getElementById('acts'),
  toast:   document.getElementById('toast')
};

// ── Recipe view + starring ──────────────────────────────────────────────
await new Promise((resolve) => {
  RecipeCard.init({
    coreIds: CORE_IDS,
    userEmail: user.email,
    onReady: resolve
  });
});

function savedId(it) { return saved[it.key] || coreBySource[it.url] || ''; }

function open(it) {
  RecipeCard.openDetail(it, null, {
    external: true,
    saved: !!savedId(it),
    starred: !!starred[it.key],
    onStar: () => toggleStar(it),
    onHide: () => hide(it)
  });
}

/** Flip the star; returns the new state (the recipe view paints from it). */
function toggleStar(it) {
  const on = !starred[it.key];
  if (on) {
    starred[it.key] = Date.now();
    fbPut('/starred/' + it.key, starred[it.key]);
    clearPass(it);             // a star outranks an earlier pass
  } else {
    delete starred[it.key];
    fbDelete('/starred/' + it.key);
  }
  const tile = tileFor(it.key);
  if (tile) tile.classList.toggle('starred', on);
  // With ★ Favorites picked, the grid is the starred ones: redraw it now
  // (the recipe view is open over it). Either way the chip's count moved.
  if (view === 'passed' || Object.keys(filters.selected.fav || {}).length) render();
  filters.refresh();
  refreshSort();
  return on;
}

function clearPass(it) {
  if (!passed[it.key]) return;
  delete passed[it.key];
  fbDelete(PASSED_PATH + it.key);
}

function hide(it) {
  RecipeCard.closeDetail();
  hidden[it.key] = Date.now();
  const tile = tileFor(it.key);
  if (tile) tile.remove();
  fbPut('/hidden/' + it.key, hidden[it.key]);
  refreshEmpty();
  refreshSort();
  toast('Hidden', {
    label: 'Undo',
    onClick() {
      delete hidden[it.key];
      fbDelete('/hidden/' + it.key);
      render();
      refreshSort();
    }
  });
}

// ── Loading months ──────────────────────────────────────────────────────
async function loadMonth(i) {
  const m = months[i];
  let data = null;
  try {
    const r = await fetch('data/explore/' + m + '.json', { cache: 'no-cache' });
    data = r.ok ? await r.json() : null;
  } catch (e) { data = null; }
  ((data && data.items) || []).forEach((it) => {
    if (byKey[it.key]) return;
    byKey[it.key] = it;
    byUrl[it.url] = it;
    items.push(it);
  });
}

async function loadNext() {
  if (loading || nextMonth >= months.length) return false;
  loading = true;
  await loadMonth(nextMonth++);
  loading = false;
  return true;
}

// Search and the filters look across everything, so they pull in every
// month first. A handful of files for a long while yet.
async function loadAll() {
  while (nextMonth < months.length) await loadNext();
}

// ── Filters ─────────────────────────────────────────────────────────────
// The sheet is recipe-filters.js, shared with the Recipes tab. The common
// facet (dish, cuisine, time, method, protein) comes from the item's tags,
// meta and ingredients; Explore adds the course, the blog, and whether it has
// been starred. Items that can be shown at all — readable and not hidden — are
// the pool every count is taken over.
const COURSE_LABEL = { dinner: 'Dinners', breakfast: 'Breakfast', dessert: 'Desserts', side: 'Sides', drink: 'Drinks', other: 'Other' };
const COURSES = ['Dinners', 'Breakfast', 'Desserts', 'Sides', 'Drinks', 'Other'];
const sourceName = {};
sources.forEach((s) => { sourceName[s.id] = s.name; });

// An item labelled before courses existed counts as a dinner.
function courseLabel(f) { return COURSE_LABEL[f.course] || 'Dinners'; }

function facetOf(it) {
  if (!it._facet) {
    it._facet = RecipeFilters.facetFor(it, it.tags, it.key);
    it._facet.course = it.course;
    it._facet.sourceId = it.sourceId;
  }
  it._facet.starred = !!starred[it.key];     // live — the star is a toggle
  return it._facet;
}

// A pass only counts while the recipe is neither starred (by either of you)
// nor already in the collection.
function isPassed(it) { return !!passed[it.key] && !starred[it.key] && !savedId(it); }
// What the grid can show at all: readable, not hidden, and on the right side
// of the Browse / Passed split.
function inView(it) {
  if (!it.recipe || hidden[it.key]) return false;
  return (view === 'passed') === isPassed(it);
}
function pool() { return items.filter(inView); }
function textOK(it) { return !query || haystack(it).indexOf(query) !== -1; }

const G = RecipeFilters.groups;
const FAV = '★ Favorites';       // the same chip the Recipes tab has
const FILTER_GROUPS = [
  { key: 'fav',    title: 'Favorites', fixed: [FAV],
    values: (f) => f.starred ? [FAV] : [] },
  { key: 'course', title: 'Course', fixed: COURSES, defaults: ['Dinners'],
    values: (f) => [courseLabel(f)] },
  { key: 'blog',   title: 'Blog', fixed: sources.map((s) => s.name),
    values: (f) => sourceName[f.sourceId] ? [sourceName[f.sourceId]] : [] },
  G.dish, G.cuisine, G.time, G.method, G.protein
];

const filters = RecipeFilters.attach({
  button:    els.filtBtn,
  title:     'Filter new recipes',
  groups:    FILTER_GROUPS,
  ids:       () => pool().map((it) => it.key),
  facet:     (id) => byKey[id] ? facetOf(byKey[id]) : undefined,
  textMatch: (id) => !!byKey[id] && textOK(byKey[id]),
  // Every month is loaded before the sheet opens, so the counts are complete.
  onOpen:    loadAll,
  onChange:  async () => {
    if (filters.activeCount()) await loadAll();
    render();
    filters.refresh();
  }
});

// ── Rendering ───────────────────────────────────────────────────────────
function visible(it) {
  return inView(it) && filters.matches(it.key) && textOK(it);
}

function haystack(it) {
  if (!it._hay) {
    const ings = IngFormat.stripSections(it.ingredients || []);
    it._hay = [it.name, it.site, (it.tags || []).join(' '), it.meta, ings.join(' ')].join(' ').toLowerCase();
  }
  return it._hay;
}

function subline(it) {
  const time = ((it.meta || '').split('·')[0] || '').trim();
  return it.site + (time ? ' · ' + time : '');
}

function tile(it) {
  const el = document.createElement('div');
  el.className = 'xt' + (savedId(it) ? ' saved' : '') + (starred[it.key] ? ' starred' : '');
  el.setAttribute('data-key', it.key);
  // referrerpolicy: the photos are links to each blog's CDN, and some refuse
  // a foreign referrer. loading=lazy keeps a long grid cheap.
  const img = it.image
    ? '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="' + escHtml(it.image) + '">'
    : '';
  el.innerHTML =
    '<div class="xt-img' + (it.image ? '' : ' no-img') + '">' + img +
      '<span class="xt-emoji">' + escHtml(it.icon || '🍽') + '</span></div>' +
    '<div class="xt-body"><div class="xt-name">' + escHtml(it.name) + '</div>' +
      '<div class="xt-sub">' + escHtml(subline(it)) + '</div></div>' +
    '<span class="xt-saved">Saved</span>' +
    '<button type="button" class="xt-back">Put back</button>' +
    '<span class="xt-star" aria-label="Favorite">' + RecipeCard.STAR_SVG + '</span>';
  const im = el.querySelector('img');
  if (im) {
    // Let the photo take its own shape, within reason: a panorama or a
    // skyscraper would wreck the column.
    im.addEventListener('load', () => {
      if (im.naturalWidth && im.naturalHeight) {
        const ar = im.naturalWidth / im.naturalHeight;
        im.style.aspectRatio = String(Math.min(1.35, Math.max(0.72, ar)));
      }
    });
    im.addEventListener('error', () => {
      el.querySelector('.xt-img').classList.add('no-img');
      im.remove();
    });
  }
  el.querySelector('.xt-back').addEventListener('click', (e) => {
    e.stopPropagation();
    clearPass(it);
    el.remove();
    refreshEmpty();
    refreshSort();
    filters.refresh();
    toast('Back in your stack');
  });
  el.addEventListener('click', () => open(it));
  return el;
}

function tileFor(key) {
  return els.grid.querySelector('.xt[data-key="' + key + '"]');
}

function shorterCol() {
  return els.cols[0].offsetHeight <= els.cols[1].offsetHeight ? els.cols[0] : els.cols[1];
}

/** Rebuild the grid: the starred ones first, then the rest, newest first. */
function render() {
  els.cols.forEach((c) => { c.innerHTML = ''; });
  if (view !== 'sort') {
    const shown = items.filter(visible);
    shown.filter((it) => starred[it.key])
      .concat(shown.filter((it) => !starred[it.key]))
      .forEach((it) => shorterCol().appendChild(tile(it)));
  }
  refreshEmpty();
  refreshFoot();
  refreshCount();
}

function refreshEmpty() {
  const shown = els.grid.querySelectorAll('.xt').length;
  if (shown || view === 'sort') { els.empty.style.display = 'none'; return; }
  const allLoaded = nextMonth >= months.length;
  if (view === 'passed' && allLoaded && !pool().length) {
    els.empty.innerHTML = '<strong>Nothing passed</strong>Recipes you pass on wait here, and you can put any of them back.';
  } else if (!months.length) {
    els.empty.innerHTML = '<strong>Nothing here yet</strong>The first batch of recipes arrives tomorrow morning.';
  } else if (allLoaded && (query || filters.activeCount())) {
    // The match may be sitting under another course.
    const others = pool().filter((it) => textOK(it) && filters.matches(it.key, 'course')).length;
    els.empty.innerHTML = '<strong>No matches</strong>' +
      (others
        ? others + (others === 1 ? ' is' : ' are') + ' under another course — change the Course filter to see ' + (others === 1 ? 'it' : 'them') + '.'
        : 'Try another word, or loosen the filters.');
  } else if (allLoaded) {
    els.empty.innerHTML = '<strong>All caught up</strong>You’ve seen or hidden everything so far. New recipes arrive each morning.';
  } else {
    els.empty.style.display = 'none';
    return;
  }
  els.empty.style.display = '';
}

function refreshFoot() {
  const allLoaded = nextMonth >= months.length;
  const shown = els.grid.querySelectorAll('.xt').length;
  els.foot.textContent = allLoaded && shown ? 'That’s everything so far. New recipes arrive each morning.' : '';
}

function refreshCount() {
  if (!manifest) { els.hm.textContent = 'Nothing pulled in yet'; return; }
  if (view === 'sort') {
    const n = queue().length;
    els.hm.textContent = (n ? n + (n === 1 ? ' dinner' : ' dinners') + ' to sort' : 'All sorted') +
      ' · updated ' + whenText(manifest.updatedAt);
    return;
  }
  if (view === 'passed' && !query && !filters.activeCount()) {
    const n = pool().length;
    els.hm.textContent = n + (n === 1 ? ' recipe' : ' recipes') + ' passed · only you see these';
    return;
  }
  if (query || filters.activeCount()) {
    const all = pool();
    const shown = all.filter(visible).length;
    els.hm.textContent = shown + ' of ' + all.length + ' recipes match';
    return;
  }
  const sum = (map) => Object.keys(map || {}).reduce((n, m) => n + (map[m] || 0), 0);
  // A manifest from before courses existed has no dinners map: everything counts.
  const dinners = manifest.dinners ? sum(manifest.dinners) : sum(manifest.counts);
  const blogs = manifest.sources || sources.length;
  els.hm.textContent = dinners + (dinners === 1 ? ' dinner' : ' dinners') + ' from ' + blogs + ' blogs · updated ' + whenText(manifest.updatedAt);
}

function whenText(iso) {
  const t = Date.parse(iso || '');
  if (isNaN(t)) return 'recently';
  const d = new Date(t), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'yesterday';
  if (diff < 7) return diff + ' days ago';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ── Search ──────────────────────────────────────────────────────────────
els.srch.addEventListener('input', async () => {
  query = els.srch.value.trim().toLowerCase();
  els.srchX.style.display = query ? 'block' : 'none';
  if (query) await loadAll();
  render();
});
els.srchX.addEventListener('click', () => {
  els.srch.value = '';
  els.srch.dispatchEvent(new Event('input'));
  els.srch.focus();
});

// ── Toast ───────────────────────────────────────────────────────────────
let toastTimer = null;
function toast(text, action) {
  els.toast.innerHTML = escHtml(text) + (action ? '<button type="button">' + escHtml(action.label) + '</button>' : '');
  if (action) {
    els.toast.querySelector('button').addEventListener('click', () => {
      clearToast();
      action.onClick();
    });
  }
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(clearToast, action ? 6000 : 2600);
}
function clearToast() {
  clearTimeout(toastTimer);
  els.toast.classList.remove('show');
}

// ── Sort: the card stack ────────────────────────────────────────────────
// One undecided dinner at a time. Right is the star, left is a pass, Later
// sends the card to the back for this visit. Nothing here deletes anything.
const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const skipped = [];          // keys put off with Later, in the order they were
const decided = [];          // [{ key, action }] for Undo, this visit only
const cardEls = {};          // key → card element, so a card keeps its photo
let shownKeys = '';

function sortable(it) {
  return it.recipe && !hidden[it.key] && !starred[it.key] && !passed[it.key] &&
    !savedId(it) && courseLabel(it) === 'Dinners';
}

/** What's left to sort: newest first, with the put-off ones at the back. */
function queue() {
  const later = {};
  skipped.forEach((k) => { later[k] = true; });
  return items.filter((it) => sortable(it) && !later[it.key])
    .concat(skipped.map((k) => byKey[k]).filter((it) => it && sortable(it)));
}

function card(it) {
  if (cardEls[it.key]) return cardEls[it.key];
  const el = document.createElement('div');
  el.className = 'card' + (it.image ? '' : ' no-img');
  el.innerHTML =
    (it.image ? '<img referrerpolicy="no-referrer" alt="" draggable="false" src="' + escHtml(it.image) + '">' : '') +
    '<span class="card-emoji">' + escHtml(it.icon || '🍽') + '</span>' +
    '<span class="stamp stamp-yes">I’d cook this</span>' +
    '<span class="stamp stamp-no">Pass</span>' +
    '<div class="card-txt"><div class="card-name">' + escHtml(it.name) + '</div>' +
      '<div class="card-sub">' + escHtml(subline(it)) + '</div></div>';
  const im = el.querySelector('img');
  if (im) im.addEventListener('error', () => { el.classList.add('no-img'); im.remove(); });
  drag(el, it);
  cardEls[it.key] = el;
  return el;
}

function resetCard(el) {
  el.classList.remove('dragging', 'under');
  el.style.transform = '';
  el.querySelectorAll('.stamp').forEach((s) => { s.style.opacity = ''; });
}

/** Swipe sideways to decide; a tap opens the recipe. */
function drag(el, it) {
  let start = null, dx = 0, moved = false;
  const stamp = (x) => {
    el.querySelector('.stamp-yes').style.opacity = String(Math.max(0, Math.min(1, x / 90)));
    el.querySelector('.stamp-no').style.opacity = String(Math.max(0, Math.min(1, -x / 90)));
  };
  el.addEventListener('pointerdown', (e) => {
    if (el.classList.contains('under') || (e.button && e.button !== 0)) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dx = 0; moved = false;
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!moved) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      moved = true;
      el.classList.add('dragging');
      try { el.setPointerCapture(start.id); } catch (err) { /* fine */ }
    }
    el.style.transform = 'translate(' + dx + 'px,' + (dy * 0.25) + 'px) rotate(' + (dx / 20) + 'deg)';
    stamp(dx);
  });
  const end = (e, cancelled) => {
    if (!start || e.pointerId !== start.id) return;
    const wasMoved = moved, dy = e.clientY - start.y;
    start = null;
    if (!wasMoved) {
      if (!cancelled && Math.abs(dy) < 8) open(it);
      return;
    }
    if (!cancelled && Math.abs(dx) > 90) decide(it, dx > 0 ? 'cook' : 'pass');
    else resetCard(el);
  };
  el.addEventListener('pointerup', (e) => end(e, false));
  el.addEventListener('pointercancel', (e) => end(e, true));
}

/** Draw the top two cards. Leaves the DOM alone when they haven't changed. */
function renderDeck() {
  const q = queue();
  const allLoaded = nextMonth >= months.length;
  const keys = q.slice(0, 2).map((it) => it.key).join(',');
  els.acts.classList.toggle('off', !q.length);
  els.acts.querySelector('[data-act="undo"]').disabled = !decided.length;
  els.acts.querySelector('[data-act="later"]').disabled = q.length < 2;
  els.done.style.display = q.length ? 'none' : '';
  els.done.querySelector('.done-msg').innerHTML = !allLoaded
    ? 'Loading…'
    : '<strong>All caught up</strong>You’ve been through every new dinner. More arrive each morning.';
  els.done.querySelector('button').style.display = allLoaded ? '' : 'none';
  if (keys === shownKeys) return;
  shownKeys = keys;
  els.deck.querySelectorAll('.card:not(.leaving)').forEach((c) => c.remove());
  // Under card first, so the top one sits above it.
  q.slice(0, 2).reverse().forEach((it, i, arr) => {
    const el = card(it);
    resetCard(el);
    if (arr.length === 2 && i === 0) el.classList.add('under');
    els.deck.appendChild(el);
  });
  if (q[2] && q[2].image) { const pre = new Image(); pre.referrerPolicy = 'no-referrer'; pre.src = q[2].image; }
}

function refreshSort() {
  renderDeck();
  const n = queue().length;
  els.nSort.textContent = n ? String(n) : '';
  const p = items.filter((it) => it.recipe && !hidden[it.key] && isPassed(it)).length;
  els.nPassed.textContent = p ? String(p) : '';
  refreshCount();
}

function decide(it, action) {
  const el = cardEls[it.key];
  if (action === 'cook') {
    starred[it.key] = Date.now();
    fbPut('/starred/' + it.key, starred[it.key]);
  } else if (action === 'pass') {
    passed[it.key] = Date.now();
    fbPut(PASSED_PATH + it.key, passed[it.key]);
  } else {
    skipped.push(it.key);
  }
  decided.push({ key: it.key, action });
  // The card flies off on its own while the next one takes its place.
  if (el && el.parentNode) {
    delete cardEls[it.key];
    el.classList.remove('dragging');
    el.classList.add('leaving');
    const dir = action === 'cook' ? 1 : action === 'pass' ? -1 : 0;
    el.querySelector('.stamp-yes').style.opacity = dir > 0 ? '1' : '0';
    el.querySelector('.stamp-no').style.opacity = dir < 0 ? '1' : '0';
    requestAnimationFrame(() => {
      el.style.transform = dir
        ? 'translate(' + (dir * 130) + '%,20px) rotate(' + (dir * 18) + 'deg)'
        : 'translate(0,-40px) scale(.9)';
      el.style.opacity = '0';
    });
    setTimeout(() => el.remove(), 320);
  }
  filters.refresh();
  refreshSort();
}

function undo() {
  const last = decided.pop();
  if (!last) return;
  const it = byKey[last.key];
  if (last.action === 'cook') {
    delete starred[last.key];
    fbDelete('/starred/' + last.key);
  } else if (last.action === 'pass') {
    delete passed[last.key];
    fbDelete(PASSED_PATH + last.key);
  } else {
    const i = skipped.lastIndexOf(last.key);
    if (i !== -1) skipped.splice(i, 1);
  }
  // It was the top card when it was decided, so it comes back as the top card.
  if (it) delete cardEls[it.key];
  filters.refresh();
  refreshSort();
}

els.acts.querySelector('[data-act="pass"]').innerHTML = X_SVG + '<span>Pass</span>';
els.acts.querySelector('[data-act="cook"]').innerHTML = RecipeCard.STAR_SVG + '<span>I’d cook this</span>';
els.acts.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  const act = b.getAttribute('data-act');
  if (act === 'undo') return undo();
  const top = queue()[0];
  if (top) decide(top, act);
});
els.done.querySelector('button').addEventListener('click', () => setView('browse'));

// ── Sort / Browse / Passed ──────────────────────────────────────────────
async function setView(v) {
  view = v;
  document.body.setAttribute('data-view', v);
  els.seg.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('on', b.getAttribute('data-view') === v);
  });
  window.scrollTo(0, 0);
  if (v !== 'sort') await loadAll();     // the grid orders across every month
  if (view !== v) return;
  render();
  filters.refresh();
  refreshSort();
}
els.seg.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b && b.getAttribute('data-view') !== view) setView(b.getAttribute('data-view'));
});

// ── Go ──────────────────────────────────────────────────────────────────
// The newest month is enough to start swiping; the rest follow so the counts
// are whole.
await loadNext();
await setView('sort');
await loadAll();
if (view !== 'sort') render();
filters.refresh();
refreshSort();
