/* grocery-classify.js — which section a hand-added grocery item belongs in.
 *
 * Runs on the phone the moment an item is typed. No model call, no network.
 * Pure, no DOM: `window.GroceryClassify`, and `require`-able from scripts/
 * (scripts/test-grocery-classify.js covers it).
 *
 * How a name is read:
 *
 *   1. It is tidied: lower case, accents dropped, punctuation to spaces, and
 *      anything after a comma, a bracket or " for / with / in / on " cut off
 *      ("corn on the cob" is read as "corn").
 *   2. Every keyword is looked for as a WHOLE WORD, plural allowed. "pie"
 *      matches "pies" but not "pierogi"; "tea" is not in "steak".
 *   3. The keyword that ENDS LATEST in the name wins, because in English the
 *      last word says what the thing is: "apple pie" is a pie, "chicken broth"
 *      is a broth, "potato chips" are chips. When two end at the same place the
 *      longer one wins ("peanut butter" over "butter"), then the earlier group.
 *   4. A few describing words then adjust the answer: canned → pantry,
 *      frozen → the cold aisle, dried/ground herbs → spices, fresh herbs →
 *      produce.
 *   5. Nothing found: one more pass that forgives a one-letter typo
 *      ("brocoli", "zuchini"). Still nothing: Everything else.
 *
 * To teach it a new item, add the word to the right list below. Write it
 * singular and plain; plurals and accents are handled.
 */
(function (root) {
  'use strict';

  // Display order. The first five match the sections CI generates.
  var SECTIONS = [
    { key: 'produce', icon: '🥦', label: 'Produce' },
    { key: 'protein', icon: '🥩', label: 'Protein' },
    { key: 'dairy',   icon: '🧈', label: 'Dairy & Refrigerated' },
    { key: 'pantry',  icon: '🫙', label: 'Pantry & Canned' },
    { key: 'spices',  icon: '🌿', label: 'Spices' },
    { key: 'other',   icon: '🛒', label: 'Everything else' }
  ];

  // Group order is the last tie-break: earlier wins.
  var WORDS = [
    ['spices', [
      'salt', 'salt and pepper', 'black pepper', 'white pepper', 'ground pepper', 'lemon pepper',
      'peppercorn', 'red pepper flake', 'pepper flake', 'chili flake', 'chile flake', 'cayenne',
      'chili powder', 'chile powder', 'chilli powder', 'curry powder', 'powder', 'cumin',
      'paprika', 'cinnamon', 'oregano', 'thyme', 'rosemary', 'sage', 'turmeric', 'coriander',
      'nutmeg', 'allspice', 'clove', 'cardamom', 'saffron', 'sumac', 'zaatar', 'za atar',
      'garam masala', 'masala', 'five spice', 'old bay', 'herbes de provence', 'bay leaf',
      'bay leaves', 'seasoning', 'spice', 'rub', 'vanilla', 'extract', 'fennel seed',
      'mustard seed', 'cumin seed', 'celery seed', 'caraway', 'poppy seed', 'dill weed',
      'cream of tartar', 'tartar', 'msg', 'marjoram', 'tarragon', 'star anise', 'anise'
    ]],
    ['protein', [
      'chicken', 'beef', 'pork', 'turkey', 'lamb', 'veal', 'duck', 'venison', 'bison', 'meat',
      'steak', 'mince', 'brisket', 'rib', 'ribeye', 'sirloin', 'chuck', 'roast', 'tenderloin',
      'loin', 'chop', 'cutlet', 'breast', 'thigh', 'drumstick', 'wing', 'tender', 'nugget',
      'fillet', 'filet', 'bacon', 'sausage', 'bratwurst', 'brat', 'kielbasa', 'chorizo',
      'hot dog', 'ham', 'hamburger', 'burger', 'patty', 'meatball', 'pepperoni', 'salami',
      'prosciutto', 'pancetta', 'pastrami', 'bologna', 'deli meat', 'lunch meat', 'carnitas',
      'rotisserie', 'salmon', 'tuna', 'cod', 'tilapia', 'halibut', 'trout', 'mahi', 'snapper',
      'sea bass', 'fish', 'shrimp', 'prawn', 'crab', 'crab cake', 'lobster', 'scallop', 'clam',
      'mussel', 'oyster', 'calamari', 'squid', 'tofu', 'tempeh', 'seitan'
    ]],
    ['dairy', [
      'milk', 'cheese', 'yogurt', 'yoghurt', 'butter', 'buttermilk', 'cream', 'creamer',
      'half and half', 'kefir', 'egg', 'eggnog', 'margarine', 'ghee', 'mozzarella', 'parmesan',
      'parmigiano', 'cheddar', 'feta', 'ricotta', 'gouda', 'brie', 'swiss', 'provolone',
      'monterey jack', 'pepper jack', 'colby', 'gruyere', 'mascarpone', 'cotija', 'queso',
      'paneer', 'halloumi', 'burrata', 'cool whip', 'hummus', 'guacamole', 'tzatziki', 'dip',
      'juice', 'lemonade', 'kombucha', 'kimchi', 'sauerkraut', 'ice', 'ice cream',
      'ice cream sandwich', 'popsicle', 'sorbet', 'gelato', 'pizza', 'dough', 'crust',
      'puff pastry', 'pot pie', 'fries', 'french fry', 'tater tot', 'waffle', 'egg roll',
      'spring roll', 'corn dog', 'dumpling', 'potsticker', 'gyoza', 'ravioli', 'tortellini',
      'frozen dinner', 'frozen meal'
    ]],
    ['produce', [
      'lettuce', 'romaine', 'spinach', 'kale', 'arugula', 'chard', 'collard', 'cabbage',
      'watercress', 'endive', 'radicchio', 'microgreen', 'greens', 'salad', 'salad mix',
      'salad kit', 'spring mix', 'slaw', 'coleslaw', 'coleslaw mix', 'slaw mix', 'cucumber',
      'tomato', 'tomatillo', 'onion', 'green onion', 'spring onion', 'garlic', 'garlic clove',
      'shallot', 'scallion', 'leek', 'chive', 'carrot', 'celery', 'broccoli', 'broccolini',
      'cauliflower', 'brussels sprout', 'brussel sprout', 'brussels', 'sprout', 'asparagus',
      'green bean', 'string bean', 'snap pea', 'snow pea', 'pea', 'edamame', 'eggplant',
      'artichoke', 'beet', 'radish', 'daikon', 'fennel', 'bok choy', 'turnip', 'parsnip',
      'rutabaga', 'jicama', 'kohlrabi', 'okra', 'rhubarb', 'potato', 'sweet potato', 'yam',
      'pumpkin', 'butternut', 'squash', 'zucchini', 'mushroom', 'corn', 'pepper', 'bell pepper',
      'jalapeno', 'serrano', 'habanero', 'poblano', 'chile', 'chili', 'chilli', 'avocado',
      'lemon', 'lime', 'orange', 'clementine', 'mandarin', 'tangerine', 'cutie', 'apple',
      'banana', 'plantain', 'grape', 'grapefruit', 'pear', 'peach', 'nectarine', 'plum',
      'apricot', 'mango', 'papaya', 'pineapple', 'melon', 'watermelon', 'cantaloupe',
      'honeydew', 'kiwi', 'cherry', 'pomegranate', 'fig', 'date', 'coconut', 'berry',
      'strawberry', 'blueberry', 'raspberry', 'blackberry', 'cranberry', 'cilantro', 'parsley',
      'basil', 'mint', 'dill', 'ginger', 'lemongrass', 'herb', 'fruit', 'vegetable', 'veggie',
      'veg', 'produce'
    ]],
    ['pantry', [
      'rice', 'rice cake', 'pasta', 'spaghetti', 'penne', 'macaroni', 'linguine', 'fettuccine',
      'rigatoni', 'orzo', 'lasagna', 'gnocchi', 'ramen', 'noodle', 'shell', 'mac and cheese',
      'macaroni and cheese', 'couscous', 'quinoa', 'farro', 'barley', 'bulgur', 'polenta',
      'grits', 'wheat', 'bean', 'lentil', 'chickpea', 'garbanzo', 'black eyed pea', 'split pea',
      'sauce', 'marinara', 'alfredo', 'pesto', 'sriracha', 'tahini', 'miso', 'paste', 'puree',
      'diced tomato', 'crushed tomato', 'stewed tomato', 'peeled tomato', 'water chestnut',
      'oil', 'spray', 'shortening', 'lard', 'vinegar', 'flour', 'sugar', 'sweetener', 'stevia',
      'yeast', 'baking powder', 'cocoa powder', 'protein powder', 'cornstarch', 'corn starch',
      'cornmeal', 'breadcrumb', 'bread crumb', 'panko', 'crouton', 'broth', 'stock',
      'bouillon', 'soup', 'bread', 'loaf', 'loaves', 'bun', 'roll', 'bagel', 'pita', 'naan',
      'english muffin', 'tortilla', 'wrap', 'taco', 'taco shell', 'biscuit', 'cereal',
      'granola', 'oat', 'oatmeal', 'cheerios', 'peanut butter', 'almond butter',
      'cashew butter', 'nut butter', 'apple butter', 'cookie butter', 'nutella', 'honey',
      'maple', 'syrup', 'molasses', 'agave', 'jam', 'jelly', 'preserves', 'chip', 'cracker',
      'pretzel', 'popcorn', 'cookie', 'oreo', 'dorito', 'pringle', 'ritz', 'goldfish', 'candy',
      'chocolate', 'cocoa', 'marshmallow', 'sprinkle', 'frosting', 'icing', 'jello', 'gelatin',
      'pudding', 'filling', 'snack', 'bar', 'nut', 'almond', 'cashew', 'peanut', 'pecan',
      'walnut', 'pistachio', 'seed', 'raisin', 'jerky', 'trail mix', 'mix', 'kit', 'crisp',
      'coconut milk', 'coconut cream', 'coconut flake', 'evaporated milk', 'condensed milk',
      'powdered milk', 'lemon juice', 'lime juice', 'applesauce', 'salsa', 'ketchup',
      'mustard', 'mayo', 'mayonnaise', 'relish', 'pickle', 'olive', 'caper', 'dressing',
      'ranch', 'vinaigrette', 'sardine', 'anchovy', 'spam', 'corn flake', 'water', 'coffee',
      'tea', 'tea bag', 'wine', 'beer', 'ale', 'cider', 'soda', 'seltzer', 'drink', 'gatorade',
      'coke', 'pepsi', 'sprite', 'la croix', 'lacroix', 'vodka', 'whiskey', 'bourbon',
      'tequila', 'rum', 'gin', 'champagne', 'prosecco', 'cone'
    ]],
    ['other', [
      // Bakery sweets — none of the five aisles fits.
      'pie', 'cake', 'cupcake', 'cheesecake', 'donut', 'doughnut', 'pastry', 'croissant',
      'muffin', 'brownie', 'scone', 'danish', 'cinnamon roll', 'dessert',
      // Household.
      'paper', 'paper towel', 'toilet paper', 'tissue', 'kleenex', 'napkin', 'paper plate',
      'plate', 'cup', 'straw', 'toothpick', 'foil', 'plastic wrap', 'saran wrap', 'cling wrap',
      'parchment', 'bag', 'ziploc', 'filter', 'soap', 'detergent', 'dishwasher pod', 'pod',
      'bleach', 'cleaner', 'wipe', 'sponge', 'shampoo', 'conditioner', 'body wash',
      'toothpaste', 'toothbrush', 'floss', 'mouthwash', 'deodorant', 'razor', 'shaving cream',
      'lotion', 'sunscreen', 'band aid', 'bandage', 'medicine', 'vitamin', 'ibuprofen',
      'tylenol', 'advil', 'diaper', 'formula', 'baby food', 'battery', 'light bulb', 'bulb',
      'candle', 'match', 'charcoal', 'lighter', 'flower', 'card', 'tape', 'dog food',
      'dog treat', 'cat food', 'cat treat', 'pet food', 'litter'
    ]]
  ];

  // Dried or ground, these are a jar on the spice rack rather than produce.
  var DRY_SPICE = { basil: 1, parsley: 1, dill: 1, mint: 1, cilantro: 1, chive: 1, herb: 1,
    ginger: 1, garlic: 1, onion: 1, chili: 1, chile: 1, chilli: 1, pepper: 1, mustard: 1 };
  // Fresh, these are a bunch from the produce aisle rather than a jar.
  var FRESH_HERB = { thyme: 1, rosemary: 1, oregano: 1, sage: 1, tarragon: 1, marjoram: 1 };

  function normalise(s) {
    s = String(s || '').toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // The part of the name that says what the thing is.
  function headOf(raw) {
    var s = String(raw || '').split(/[,(\[]/)[0];
    return normalise(s).split(/ (?:for|with|in|on|from) /)[0];
  }

  // Compile every keyword once: whole word, plural allowed.
  var KEYS = [];      // { re, len, group, sect, word }
  var SINGLE = [];    // single-word keywords, for the typo pass
  WORDS.forEach(function (g, gi) {
    g[1].forEach(function (w) {
      var k = normalise(w);
      var body = /y$/.test(k) ? k.slice(0, -1) + '(?:y|ies)' : k + '(?:s|es)?';
      KEYS.push({ re: new RegExp('(?:^| )' + body + '(?= |$)', 'g'), len: k.length, group: gi, sect: g[0], word: k });
      if (k.indexOf(' ') < 0 && k.length >= 5) SINGLE.push({ word: k, sect: g[0] });
    });
  });

  function bestMatch(text) {
    var best = null;
    for (var i = 0; i < KEYS.length; i++) {
      var k = KEYS[i], m;
      k.re.lastIndex = 0;
      while ((m = k.re.exec(text))) {
        var end = m.index + m[0].length;
        if (!best || end > best.end || (end === best.end && k.len > best.len)) {
          best = { end: end, len: k.len, sect: k.sect, word: k.word };
        }
        k.re.lastIndex = end;   // the look-ahead leaves the space for the next match
      }
    }
    return best;
  }

  // Edit distance with swaps, giving up once it passes `max`.
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = null, prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
        }
      }
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }

  // A forgiving second look, last word first. Same first letter, one slip
  // (two in a long word): "brocoli", "zuchini", "mozarella".
  function typoMatch(text) {
    var words = text.split(' ');
    for (var w = words.length - 1; w >= 0; w--) {
      var word = words[w];
      if (word.length < 5) continue;
      var forms = [word];
      if (/s$/.test(word)) forms.push(word.slice(0, -1));
      var best = null;
      for (var f = 0; f < forms.length; f++) {
        for (var i = 0; i < SINGLE.length; i++) {
          var k = SINGLE[i];
          if (k.word.charAt(0) !== forms[f].charAt(0)) continue;
          var max = (k.word.length >= 8 && forms[f].length >= 8) ? 2 : 1;
          var d = distance(forms[f], k.word, max);
          if (d <= max && (!best || d < best.d)) best = { d: d, sect: k.sect, word: k.word };
        }
      }
      if (best) return best;
    }
    return null;
  }

  function classify(name) {
    var full = normalise(name);
    if (!full) return 'other';
    var head = headOf(name);
    var hit = bestMatch(head) || bestMatch(full) || typoMatch(head) || typoMatch(full);
    var sect = hit ? hit.sect : 'other';
    var has = function (re) { return re.test(' ' + full + ' '); };

    if (hit && has(/ (dried|ground|granulated|powdered|minced dried) /) && DRY_SPICE[hit.word]) return 'spices';
    if (hit && has(/ fresh /) && FRESH_HERB[hit.word]) return 'produce';
    if (has(/ (canned|can|cans|jar|jarred|tinned) /) && (sect === 'produce' || sect === 'protein' || sect === 'dairy')) return 'pantry';
    if (has(/ dried /) && sect === 'produce') return 'pantry';
    if (has(/ frozen /) && sect !== 'protein' && sect !== 'spices') return 'dairy';
    return sect;
  }

  var API = { SECTIONS: SECTIONS, classify: classify, normalise: normalise };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.GroceryClassify = API;
})(typeof self !== 'undefined' ? self : this);
