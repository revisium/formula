import type { JsonContext } from '../../index';

const items = () => [
  { price: 10, name: 'a', rating: 4, quantity: 1, total: 10, value: 1 },
  { price: 20, name: 'b', rating: 5, quantity: 2, total: 40, value: 2 },
  { price: 30, name: 'c', rating: 3, quantity: 3, total: 90, value: 3 },
];

/** The row the feature inventory evaluated its expressions over. */
export const probeData = () => ({
  price: 100,
  quantity: 3,
  taxRate: 0.2,
  stock: 0,
  firstName: 'John',
  lastName: 'Doe',
  name: 'hello',
  baseDamage: 5,
  a: 1,
  b: 2,
  c: 3,
  x: 10,
  z: 0,
  neg: -2.5,
  isActive: true,
  hasPermission: false,
  isAdmin: false,
  isOwner: true,
  isDeleted: false,
  optionalField: null,
  nickname: null,
  tags: ['a', 'b', 'c'],
  scores: [1, 2, 3],
  prices: [1, 2, 3],
  value: 7,
  total: 10,
  max: 100,
  min: 5,
  round: 3.7,
  sum: 10,
  field: { min: 20 },
  stats: { damage: 50 },
  user: {
    profile: { name: 'Ann', address: { city: 'Riga' } },
    addresses: [{ city: 'Oslo' }, { city: 'Rome' }],
  },
  item: { metadata: { category: 'tools' } },
  items: items(),
  inventory: [{ quantity: 4 }, { quantity: 6 }],
  values: [{ nested: { value: 1 } }, { nested: { value: 2 } }],
  orders: [
    { items: [{ amount: 1 }, { amount: 2 }] },
    { items: [{ amount: 3 }] },
  ],
  config: { tax: 0.1, multiplier: 2 },
  settings: { tax: { rate: 0.05 } },
  discount: 0.2,
  rootRate: 0.3,
  globalRate: 2,
  'field-name': 1,
  'field-one': { 'field-two': 2 },
  obj: { 'field-name': { value: 3 }, k: 9 },
  'items-list': [{ val: 9 }],
  'price-new': 4,
  nums: [3, 1, 2],
  empty: [],
  mixed: [1, 'a', true],
  withnull: [1, null, 3],
  flags: [true, false],
  matrix: [
    [1, 2],
    [3, 4],
  ],
  dict: { en: 'Hi', ru: 'Privet' },
  ndict: { a: 1, b: 2 },
  numstr: '42',
  emptystr: '',
  sp: '  pad ',
  big: 1e300,
  key: 'price',
  idx: 1,
  цена: 5,
});

/** The second of three items, inside the first of two outer ones. */
export function probeItemContext() {
  const rootData = probeData();
  const [prev, itemData, next] = rootData.items;
  const context = {
    rootData,
    itemData,
    currentPath: 'items[1]',
    arrayContext: {
      levels: [
        { index: 1, length: 3, prev, next },
        { index: 0, length: 2, prev: null, next: { id: 2 } },
      ],
    },
  };
  return context satisfies JsonContext;
}
