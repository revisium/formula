import type { ExampleGroup } from './product-examples';

/** The month and the day may start with a zero, which `number` refuses: `09` becomes `109`. */
const twoDigits = (date: string, at: number) =>
  `(number("1{substring(${date}, ${at}, 2)}") - 100)`;

/** Days from the year 0 of a date such as 2026-12-22, for years that start in March. */
const dayNumber = (date: string) => {
  const month = twoDigits(date, 5);
  const year = `(number(substring(${date}, 0, 4)) - if(${month} <= 2, 1, 0))`;
  return [
    `365 * ${year}`,
    `floor(${year} / 4) - floor(${year} / 100) + floor(${year} / 400)`,
    `floor(((${month} + 9) % 12 * 306 + 5) / 10)`,
    twoDigits(date, 8),
  ].join(' + ');
};

const product: ExampleGroup = {
  group: 'a product of a shop',
  fields: {
    title: 'text',
    seoTitle: 'text?',
    description: 'text?',
    image: 'text?',
    category: 'text?',
    price: 'number',
    compareAt: 'number?',
    discount: 'number?',
    taxRate: 'number',
    revenue: 'integer',
    qty: 'integer',
    stock: 'integer',
    reserved: 'integer',
    isPublished: 'boolean',
    isArchived: 'boolean',
    currency: 'text',
    locale: 'text',
    symbols: { '[*]': 'text' },
    rates: { '[*]': 'number' },
    titles: { '[*]': 'text' },
    warehouses: { '[*]': { qty: 'integer' } },
    ratings: ['number'],
    tiers: [{ minQty: 'integer', price: 'number', label: 'text' }],
    variants: [
      {
        name: 'text',
        color: 'text',
        price: 'number',
        stock: 'integer',
        active: 'boolean',
        nth: 'integer',
        alike: 'integer',
      },
    ],
  },
  data: {
    title: 'Desk & Floor Lamp',
    seoTitle: null,
    description: 'Warm light',
    image: null,
    category: 'light',
    price: 80,
    compareAt: 100,
    discount: 0.25,
    taxRate: 0.2,
    revenue: 1204050,
    qty: 12,
    stock: 6,
    reserved: 3,
    isPublished: true,
    isArchived: false,
    currency: 'USD',
    locale: 'fr',
    symbols: { USD: '$', EUR: '€' },
    rates: { USD: 1.25, GBP: 0.8 },
    titles: { en: 'Lamp', de: 'Lampe' },
    warehouses: { riga: { qty: 4 }, oslo: { qty: 0 }, bern: { qty: 2 } },
    ratings: [5, 4, 3],
    tiers: [
      { minQty: 1, price: 80, label: 'Retail' },
      { minQty: 10, price: 72, label: 'Trade' },
      { minQty: 50, price: 60, label: 'Wholesale' },
    ],
    variants: [
      { name: 'S', color: 'red', price: 90, stock: 3, active: false },
      { name: 'M', color: 'blue', price: 80, stock: 0, active: true },
      { name: 'L', color: 'red', price: 95, stock: 5, active: true },
    ],
  },
  examples: [
    [
      'price with an optional discount and tax',
      'round(price * (1 - coalesce(discount, 0)) * (1 + taxRate), 2)',
      72,
    ],
    [
      'discount badge',
      'if(coalesce(compareAt, 0) > price, "-{round((1 - price / compareAt) * 100)}%", "")',
      '-20%',
    ],
    [
      'price label with two decimals: $12.50',
      '"{symbols[currency]}{floor(round(price * 100) / 100)}.{substring("0{round(price * 100) % 100}", -2, 2)}"',
      '$12.50',
      {
        as: 'format',
        given: { price: 12.5 },
        why: '`"{symbols[currency]}{format(price, 2)}"` is enough; this fails below zero',
      },
    ],
    [
      'average rating with one decimal: 4.0 (3)',
      '"{floor(round(avg(ratings[*]) * 10) / 10)}.{round(avg(ratings[*]) * 10) % 10} ({count(ratings[*])})"',
      '4.0 (3)',
      {
        as: 'format',
        why: '`"{format(avg(ratings[*]), 1)} ({count(ratings[*])})"` is enough',
      },
    ],
    [
      'number with thousands separators: 1,204,050',
      'if(revenue >= 1000000, "{floor(revenue / 1000000)},{substring("00{floor(revenue / 1000) % 1000}", -3, 3)},{substring("00{revenue % 1000}", -3, 3)}", revenue >= 1000, "{floor(revenue / 1000)},{substring("00{revenue % 1000}", -3, 3)}", "{revenue}")',
      '1,204,050',
      {
        as: 'format',
        why: '`format` is not enough: it wants separators; this ends at 999,999,999',
        missing: 'thousands separators',
      },
    ],
    [
      'price in another currency, or a note that there is no rate',
      'coalesce("{round(price / rates[currency], 2)} EUR", "No rate for {currency}")',
      '64 EUR',
    ],
    [
      'slug of a title with known punctuation',
      'lower(replace(replace(trim(title), " & ", " "), " ", "-"))',
      'desk-floor-lamp',
    ],
    [
      'slug of any title: only letters, digits and single dashes',
      null,
      null,
      { missing: 'cleaning a text by kinds of characters' },
    ],
    [
      'SEO title: own or the title, at most 60 characters',
      'if(length(coalesce(seoTitle, title)) > 60, "{trim(substring(coalesce(seoTitle, title), 0, 59))}…", coalesce(seoTitle, title))',
      'An unusually long title that no search engine would show in…',
      {
        given: {
          title:
            'An unusually long title that no search engine would show in full on a page',
        },
      },
    ],
    [
      'SEO description cut at the end of a word',
      null,
      null,
      { missing: 'position of a part in a text' },
    ],
    [
      'status label from several flags',
      'if(isArchived, "Archived", not isPublished, "Draft", stock <= reserved, "Sold out", stock - reserved < 5, "Low stock", "In stock")',
      'Low stock',
    ],
    [
      'price for a quantity from a list of price breaks',
      'min(if(tiers[*].minQty <= qty, tiers[*].price, null))',
      72,
    ],
    [
      'label of the price break that a quantity reaches',
      'join(if(tiers[*].minQty == max(if(tiers[*].minQty <= qty, tiers[*].minQty, null)), tiers[*].label, null), "")',
      'Trade',
      {
        as: 'reshaped',
        why: '`join` stands in for taking one text; two matches would run together',
        missing: 'the first of many values',
      },
    ],
    [
      'name of the cheapest active variant',
      'join(if(variants[*].active and variants[*].price == min(if(variants[*].active, variants[*].price, null)), variants[*].name, null), ", ")',
      'M',
      {
        as: 'reshaped',
        why: 'the condition is written twice, and equal prices give several names',
        missing: 'the first of many values',
      },
    ],
    [
      'name of the first active variant',
      'join(if(variants[*].active and variants[*].nth == 1, variants[*].name, null), "")',
      'M',
      {
        as: 'helper',
        missing: 'the first of many values',
        helper: {
          list: 'variants',
          name: 'nth',
          formula: 'coalesce(@prev.nth, 0) + if(active, 1, 0)',
        },
      },
    ],
    [
      'number of different colors',
      'round(sum(1 / variants[*].alike))',
      2,
      {
        as: 'helper',
        missing: 'different values of a list',
        helper: {
          list: 'variants',
          name: 'alike',
          formula: 'sum(if(@parent.variants[*].color == color, 1, 0))',
        },
      },
    ],
    ['any variant out of stock', 'includes(variants[*].stock, 0)', true],
    [
      'names of the warehouses with stock',
      'join(if(warehouses[*].qty > 0, keys(warehouses), null), ", ")',
      'bern, riga',
    ],
    [
      'completeness score of a card, in percent',
      'round((if(isnull(description), 0, 1) + if(isnull(image), 0, 1) + if(isnull(category), 0, 1) + if(count(variants[*]) > 0, 1, 0)) / 4 * 100)',
      75,
    ],
    [
      'title in the language of the reader, else in English, else the main one',
      'coalesce(titles[locale], titles["en"], title)',
      'Lamp',
    ],
  ],
};

const order: ExampleGroup = {
  group: 'an order with a customer',
  fields: {
    number: 'integer',
    createdOn: 'text',
    dueOn: 'text',
    customer: {
      first: 'text',
      middle: 'text?',
      last: 'text',
      email: 'text?',
      phone: 'text?',
    },
    address: {
      company: 'text?',
      street: 'text?',
      unit: 'text?',
      city: 'text?',
    },
    lines: [{ name: 'text', shipped: 'boolean', label: 'text' }],
    parcels: [{ boxes: [{ weight: 'number' }], total: 'number' }],
  },
  data: {
    number: 42,
    createdOn: '2024-02-28',
    dueOn: '2024-03-09',
    customer: {
      first: 'Ann',
      middle: null,
      last: 'Lee',
      email: 'ann@example.com',
    },
    address: { company: null, street: 'Main st. 1', unit: null, city: 'Riga' },
    lines: [
      { name: 'Pen', shipped: true },
      { name: 'Cup', shipped: false },
      { name: 'Bag', shipped: true },
    ],
    parcels: [
      { boxes: [{ weight: 1 }, { weight: 2 }] },
      { boxes: [{ weight: 2.5 }] },
    ],
  },
  examples: [
    [
      'full name with an optional middle name',
      '"{customer.first} {coalesce("{customer.middle} ", "")}{customer.last}"',
      'Ann Lee',
    ],
    [
      'address line where any part may be missing',
      'substring("{coalesce(", {address.company}", "")}{coalesce(", {address.street}", "")}{coalesce(", {address.unit}", "")}{coalesce(", {address.city}", "")}", 2, 1000)',
      'Main st. 1, Riga',
      {
        as: 'reshaped',
        why: 'every part brings its separator and the first one is cut off',
        missing: 'joining a few values with a separator',
      },
    ],
    [
      'the first contact there is',
      'coalesce("Phone: {customer.phone}", "Email: {customer.email}", "No contact")',
      'Email: ann@example.com',
    ],
    [
      'domain of an email',
      null,
      null,
      { missing: 'position of a part in a text' },
    ],
    [
      'order number padded with zeros: ORD-000042',
      '"ORD-{substring("00000{number}", -6, 6)}"',
      'ORD-000042',
      {
        as: 'reshaped',
        why: 'the zeros are written out; a longer number would lose digits',
        missing: 'padding',
      },
    ],
    [
      'all items shipped',
      'count(lines[*]) > 0 and not includes(lines[*].shipped, false)',
      false,
    ],
    [
      'how many items are shipped: 2 of 3 items',
      '"{sum(if(lines[*].shipped, 1, 0))} of {count(lines[*])} item{if(count(lines[*]) == 1, "", "s")}"',
      '2 of 3 items',
    ],
    [
      'numbered list of the items in one text',
      'join(lines[*].label, "; ")',
      '1. Pen; 2. Cup; 3. Bag',
      {
        as: 'helper',
        missing: 'position of each item inside `[*]`',
        helper: {
          list: 'lines',
          name: 'label',
          formula: '"{@index + 1}. {name}"',
        },
      },
    ],
    [
      'lightest, heaviest and average box over all parcels',
      '"{min(parcels[*].boxes[*].weight)}–{max(parcels[*].boxes[*].weight)} kg, {round(avg(parcels[*].boxes[*].weight), 1)} on average"',
      '1–2.5 kg, 1.8 on average',
    ],
    [
      'weight of the heaviest parcel, a sum of its boxes',
      'max(parcels[*].total)',
      3,
      {
        as: 'helper',
        missing: 'an aggregate for each outer item',
        helper: {
          list: 'parcels',
          name: 'total',
          formula: 'sum(boxes[*].weight)',
        },
      },
    ],
    [
      'date as 09.03.2024',
      '"{substring(dueOn, 8, 2)}.{substring(dueOn, 5, 2)}.{substring(dueOn, 0, 4)}"',
      '09.03.2024',
    ],
    [
      'days between two dates',
      `${dayNumber('dueOn')} - (${dayNumber('createdOn')})`,
      10,
      {
        as: 'reshaped',
        why: 'the calendar is computed in the formula',
        missing: 'date arithmetic',
      },
    ],
    [
      'overdue today',
      null,
      null,
      {
        missing:
          'the current date: excluded, a formula gives the same every time',
      },
    ],
  ],
};

const line: ExampleGroup = {
  group: 'a line of a report',
  field: 'lines[2].result',
  fields: {
    lines: [
      { value: 'number', price: 'number', qty: 'integer', running: 'number' },
    ],
  },
  data: {
    lines: [
      { value: 100, price: 10, qty: 2, running: 20 },
      { value: 80, price: 5, qty: 4, running: 40 },
      { value: 120, price: 40, qty: 1 },
      { value: 90, price: 4, qty: 5 },
    ],
  },
  examples: [
    [
      'share of the total, in percent',
      'round(price * qty / sum(@parent.lines[*].price * @parent.lines[*].qty) * 100, 1)',
      40,
    ],
    ['running total', 'coalesce(@prev.running, 0) + price * qty', 80],
    [
      'change from the previous line, in percent',
      'round((value - @prev.value) / @prev.value * 100, 1)',
      50,
    ],
    [
      'rank by value: 1 of 4',
      '"{1 + sum(if(@parent.lines[*].value > value, 1, 0))} of {@count}"',
      '1 of 4',
    ],
    [
      'average of this line and the two before',
      'if(@index < 2, null, (value + @prev.value + @parent.lines[@index - 2].value) / 3)',
      100,
    ],
  ],
};

const lesson: ExampleGroup = {
  group: 'a lesson of a course',
  field: 'sections[1].lessons[2].result',
  fields: {
    sections: [{ lessons: [{ title: 'text', content: 'text' }] }],
  },
  data: {
    sections: [
      { lessons: [] },
      {
        lessons: [
          { title: 'One', content: '' },
          { title: 'Two', content: '' },
          { title: 'Paths', content: ' a word here and there ' },
        ],
      },
    ],
  },
  examples: [
    [
      'number in a nested list: 2.3 Paths',
      '"{@outer.@index + 1}.{@index + 1} {title}"',
      '2.3 Paths',
    ],
    [
      'reading time from the text',
      '"{ceil((length(trim(content)) - length(replace(trim(content), " ", "")) + 1) / 200)} min read"',
      '1 min read',
      {
        as: 'reshaped',
        why: 'words are counted by spaces: double spaces and line breaks miscount',
        missing: 'number of words',
      },
    ],
  ],
};

/** What a modeller of content and data wants of computed fields, beyond the product examples. */
export const modellingTasks: readonly ExampleGroup[] = [
  product,
  order,
  line,
  lesson,
];
