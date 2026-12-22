import type { FieldDescription } from '../core';

/** The row every example of the generated documents is computed over. */
export const sampleFields = {
  price: 'number',
  quantity: 'number',
  stock: 'number',
  name: 'string',
  note: 'string?',
  active: 'boolean',
  'unit-price': 'number',
  size: { width: 'number' },
  tags: ['string'],
  scores: ['number'],
  items: [{ price: 'number', quantity: 'number' }],
  rates: { '{*}': 'number' },
} satisfies Record<string, FieldDescription>;

export const sampleRow = {
  price: 100,
  quantity: 3,
  stock: 0,
  name: 'Ann',
  note: null,
  active: true,
  'unit-price': 5,
  size: { width: 2 },
  tags: ['new', 'sale'],
  scores: [3, 5],
  items: [
    { price: 10, quantity: 2 },
    { price: 20, quantity: 1 },
  ],
  rates: { usd: 1, eur: 2 },
};

/** For the examples of a formula that belongs to an item of `items`. */
export const sampleItem = 'items[1]';

/** A formula and its value as JSON, or the reason code of what is wrong with it. */
export type Example = readonly [expression: string, result: string];
