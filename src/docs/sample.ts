import type { FieldDescription } from '../index';

/** The row every example of the generated documents is computed over. */
export const sampleFields = {
  title: 'text',
  price: 'number',
  qty: 'integer',
  stock: 'integer',
  note: 'text?',
  active: 'boolean',
  currency: 'text',
  'unit-price': 'number',
  owner: { name: 'text', 'first name': 'text' },
  tags: ['text'],
  scores: ['integer'],
  items: [{ sku: 'text', price: 'number', qty: 'integer', gift: 'boolean' }],
  rates: { '[*]': 'number' },
} satisfies Record<string, FieldDescription>;

export const sampleRow = {
  title: 'Lamp',
  price: 12.5,
  qty: 3,
  stock: 0,
  note: null,
  active: true,
  currency: 'EUR',
  'unit-price': 5,
  owner: { name: 'Ann Lee', 'first name': 'Ann' },
  tags: ['new', 'sale'],
  scores: [3, 5],
  items: [
    { sku: 'A1', price: 10, qty: 2, gift: false },
    { sku: 'B2', price: 20, qty: 1, gift: true },
  ],
  rates: { EUR: 1.5, USD: 1 },
};

/** Where the formula of the examples about an item is. */
export const sampleField = 'items[1].total';

/** A formula and its value as JSON, or the reason code of what is wrong with it. */
export type Example = readonly [expression: string, result: string];
