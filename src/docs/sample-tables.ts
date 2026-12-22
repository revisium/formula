/** The tables of the examples about other rows: rows by id in the order of creation. */
export const sampleTables = {
  tiers: { t1: { name: 'Gold', bonus: 5 } },
  customers: {
    c1: { name: 'Ann', discount: 10, tier: 't1' },
    c2: { name: 'Bob', discount: 0, tier: null },
  },
  categories: { k1: { name: 'Office', discount: 0.5 } },
  products: {
    p1: { title: 'Pen', price: 10, category: 'k1' },
    p2: { title: 'Cup', price: 20, category: null },
  },
  orders: {
    o1: {
      customer: 'c1',
      amount: 100,
      paid: true,
      delivered: '2026-03-02',
      lines: [
        { product: 'p1', qty: 2 },
        { product: 'p2', qty: 1 },
      ],
    },
    o2: {
      customer: 'c1',
      amount: 50,
      paid: false,
      delivered: '2026-02-10',
      lines: [],
    },
    o3: {
      customer: null,
      amount: 70,
      paid: true,
      delivered: null,
      lines: [],
    },
  },
};
