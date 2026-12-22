import { sampleTables } from '../../docs/sample-tables';
import { LinkedTables, linkTo, mayLinkTo, type Columns } from './linked-tables';

const line: Columns = {
  product: linkTo('products'),
  qty: 'integer',
  total: 'number',
};

const columns: Readonly<Record<string, Columns>> = {
  tiers: { name: 'text', bonus: 'number' },
  customers: { name: 'text', discount: 'number', tier: mayLinkTo('tiers') },
  categories: { name: 'text', discount: 'number' },
  products: {
    title: 'text',
    price: 'number',
    category: mayLinkTo('categories'),
  },
  orders: {
    customer: mayLinkTo('customers'),
    amount: 'number',
    paid: 'boolean',
    delivered: 'text?',
    lines: [{ fields: line }],
  },
};

const { orders } = sampleTables;
/** Its customer is not there any more. */
const lost = {
  customer: 'gone',
  amount: 1,
  paid: true,
  delivered: null,
  lines: [],
};

const tables = { ...sampleTables, orders: { ...orders, lost } };

export const shop = new LinkedTables(columns, tables);

/** The same shop with a host that gives at most so many rows that link to one. */
export const shopWithCap = (cap: number) =>
  new LinkedTables(columns, tables, cap);
