#!/usr/bin/env node
/* Tests for grocery-classify.js. Run: node scripts/test-grocery-classify.js
 *
 * One row per item somebody might type into "Add an item". When an item lands
 * in the wrong section on the phone, add it here with the right answer first,
 * then fix the word lists until this passes.
 */
const GC = require('../grocery-classify.js');

const CASES = {
  produce: [
    'Brussels Sprouts', 'brussel sprouts', 'eggplant', 'butternut squash', 'spaghetti squash',
    'green beans', 'tomatoes', 'cherry tomatoes', 'oranges', 'bell peppers', 'garlic',
    'garlic cloves', '3 cloves garlic', 'corn', 'corn on the cob', 'asparagus', 'scallions',
    'strawberries', 'fresh berries', 'baby spinach', 'baby carrots', 'red onion',
    'butter lettuce', 'spring mix', 'salad kit', 'bean sprouts', 'jalapeños', 'fresh thyme',
    'fresh rosemary', 'basil', 'ginger', 'apples (honeycrisp)', 'apples, honeycrisp',
    'bag of spinach', 'sweet potatoes', 'cherries', 'avocados', 'limes', '2 lbs potatoes',
    // typos
    'brocoli', 'zuchini', 'bannanas', 'avacado', 'letuce', 'tomatos', 'potatos', 'cucmber'
  ],
  protein: [
    'steak', 'ground beef', 'ground turkey', 'ham', 'chicken thighs', 'chicken breast',
    'scallops', 'turkey bacon', 'hot dogs', 'corned beef', 'salmon fillets', 'pork chops',
    'chuck roast', 'tofu', 'frozen shrimp', 'rotisserie chicken', 'ribs', 'chicken for soup',
    'lunch meat', 'italian sausage'
  ],
  dairy: [
    'salted butter', 'eggs', 'eggs large', 'orange juice', 'ice cream', 'goat cheese',
    'sour cream', 'almond milk', 'oat milk', 'chocolate milk', 'pepper jack cheese',
    'cream cheese', 'greek yogurt', 'shredded cheese', 'cheese shredded', 'mozarella',
    'parmesean', 'half-and-half', 'frozen pizza', 'frozen peas', 'pie crust', 'pizza dough',
    'cookie dough', 'hummus', 'ice', 'yogert', 'heavy cream', 'whipped cream', 'milk 2%',
    'french fries', 'frozen waffles'
  ],
  pantry: [
    'peanut butter', 'coconut milk', 'chicken broth', 'beef stock', 'black beans',
    'tomato paste', 'tomato sauce', 'tomato soup', 'diced tomatoes', 'hamburger buns',
    'hot dog buns', 'cornstarch', 'potato chips', 'corn tortillas', 'tortilla chips',
    'olive oil', 'apple cider vinegar', 'garlic bread', 'banana bread', 'strawberry jam',
    'egg noodles', 'cream of mushroom soup', 'mac & cheese', 'canned pumpkin', 'canned tuna',
    'can of corn', 'dried cranberries', 'sun-dried tomatoes', 'rice cakes', 'pancake mix',
    'cake mix', 'brownie mix', 'baking powder', 'powdered sugar', 'salad dressing',
    'hot sauce', 'fish sauce', 'steak sauce', 'tea bags', 'coffee beans', 'iced tea',
    'ginger ale', 'orange soda', 'sparkling water', 'red wine', 'bottle of wine',
    'milk chocolate', 'fruit snacks', 'english muffins', 'bagels', 'cereal', 'granola bars',
    'pine nuts', 'almonds', 'lemon juice', 'pickles', 'cookies', 'spagetti', 'licorice candy',
    'chili crisp', 'pasta with sauce', 'tuna in water (canned)'
  ],
  spices: [
    'black pepper', 'garlic powder', 'onion powder', 'ground cinnamon', 'ground ginger',
    'salt', 'sea salt', 'garlic salt', 'salt and pepper', 'dried oregano', 'dried basil',
    'dried parsley', 'taco seasoning', 'steak seasoning', 'pumpkin pie spice',
    'red pepper flakes', 'vanilla extract', 'bay leaves', 'lemon pepper', 'ground mustard',
    'cinamon', 'smoked paprika', 'cream of tartar'
  ],
  other: [
    'pies', 'apple pie', 'pumpkin pie', 'birthday cake', 'cupcakes', 'donuts', 'croissants',
    'cinnamon rolls', 'paper towels', 'toilet paper', 'parchment paper', 'trash bags',
    'dish soap', 'laundry detergent', 'plastic wrap', 'aluminum foil', 'coffee filters',
    'dog food', 'cat litter', 'batteries', 'toothpaste', 'shaving cream', 'baby wipes',
    'birthday card', 'flowers', 'something nobody listed', 'xyzzy', ''
  ]
};

let failed = 0, total = 0;
Object.keys(CASES).forEach(function (want) {
  CASES[want].forEach(function (name) {
    total++;
    const got = GC.classify(name);
    if (got === want) return;
    failed++;
    console.log('  ✗ "' + name + '" → ' + got + ', expected ' + want);
  });
});

// Every section a classifier can return has to be one the sheet can draw.
const keys = GC.SECTIONS.map(function (s) { return s.key; });
['produce', 'protein', 'dairy', 'pantry', 'spices', 'other'].forEach(function (k) {
  total++;
  if (keys.indexOf(k) < 0) { failed++; console.log('  ✗ SECTIONS is missing ' + k); }
});

if (failed) { console.log('\n' + failed + ' of ' + total + ' grocery-classify checks FAILED.'); process.exit(1); }
console.log('All ' + total + ' grocery-classify tests passed.');
