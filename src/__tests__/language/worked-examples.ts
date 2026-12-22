import type { FieldDescription, ScalarKind } from '../../index';
import type { Expected } from './language-spec';

/** Section 7 of docs/design/LANGUAGE.md with its Amendments 1 and 2: the schema, the row and every example. */
export const exampleFields = {
  title: 'text',
  currency: 'text',
  taxRate: 'number',
  note: 'text?',
  coupon: 'text?',
  'unit-price': 'number',
  'ship to': { city: 'text', 'zip.code': 'text' },
  config: { rounding: 'integer', labels: { '[*]': 'text' } },
  rates: { '[*]': 'number' },
  stock: {
    '[*]': { qty: 'integer', reserved: 'integer?', label: 'text' },
  },
  tags: ['text'],
  scores: ['number?'],
  matrix: [['integer']],
  steps: ['integer'],
  orders: [
    {
      id: 'text',
      discount: 'number?',
      customer: { '?': { name: 'text', vip: 'boolean' } },
      lines: [
        {
          sku: 'text',
          price: 'number',
          qty: 'integer',
          gift: 'boolean',
          size: { w: 'integer', h: 'integer' },
          tags: ['text'],
          running: 'number',
        },
      ],
    },
  ],
} satisfies Record<string, FieldDescription>;

const row = {
  title: 'Spring sale',
  currency: 'USD',
  taxRate: 0.25,
  coupon: null,
  'unit-price': 9.5,
  'ship to': { city: 'Riga', 'zip.code': 'LV-1010' },
  config: { rounding: 2, labels: { en: 'Total', lv: 'Kopā' } },
  rates: { USD: 1.25, EUR: 1, GBP: 0.75 },
  stock: { riga: { qty: 10, reserved: null }, oslo: { qty: 4, reserved: 1 } },
  tags: ['new', 'sale'],
  scores: [3, null, 5],
  matrix: [[1, 2], [3]],
  steps: [5, 7, 9],
  orders: [
    {
      id: 'A',
      discount: 0.25,
      customer: { name: 'Ann', vip: true },
      lines: [
        {
          sku: 'pen',
          price: 10,
          qty: 2,
          gift: false,
          size: { w: 2, h: 3 },
          tags: ['x', 'y'],
        },
        {
          sku: 'cup',
          price: 20,
          qty: 1,
          gift: true,
          size: { w: 4, h: 5 },
          tags: [],
        },
        {
          sku: 'bag',
          price: 30,
          qty: 3,
          gift: false,
          size: { w: 1, h: 1 },
          tags: ['z'],
        },
      ],
    },
    {
      id: 'B',
      customer: null,
      lines: [
        {
          sku: 'ink',
          price: 5,
          qty: 4,
          gift: false,
          size: { w: 1, h: 2 },
          tags: ['x'],
        },
      ],
    },
  ],
};

export const exampleRow: Readonly<Record<string, unknown>> = row;

/** The same row where the items before a place are computed already, as a host has them. */
const [orderA, orderB] = row.orders;
const withRunning = {
  ...row,
  steps: [0, 7, 9],
  orders: [
    {
      ...orderA,
      lines: orderA?.lines.map((line, index) => ({
        ...line,
        running: [20, 40, 130][index],
      })),
    },
    orderB,
  ],
};

export interface WorkedExample {
  readonly id: string;
  readonly formula: string;
  /** The field the formula computes; a field of the row when absent. */
  readonly field?: string;
  /** With a `?` when the value may be null. */
  readonly kind?: ScalarKind | `${ScalarKind}?`;
  readonly value: Expected;
  readonly row?: Readonly<Record<string, unknown>>;
}

type Row = readonly [
  id: string,
  formula: string,
  kind: WorkedExample['kind'],
  value: Expected,
  field?: string,
];

const ORDER_A = 'orders[0].total';
const ORDER_B = 'orders[1].total';
const LINE = 'orders[0].lines[1].total';
const FIRST_LINE = 'orders[0].lines[0].total';
const SIZE = 'orders[0].lines[1].size.area';
const RIGA = 'stock["riga"].label';

const refused = (problem: string, at = 0) =>
  ({ problem, at }) as unknown as Expected;
const failed = (error: string, at = 0) =>
  ({ error, at }) as unknown as Expected;

const LINES_VALUE = 'sum(lines[*].price * lines[*].qty)';
const DISCOUNTED = `${LINES_VALUE} * (1 - coalesce(discount, 0))`;
const ALL_LINES = 'orders[*].lines[*].price * orders[*].lines[*].qty';
const VIP = 'if(customer.vip, "VIP", "regular")';
const SURELY_VIP = 'if(coalesce(customer.vip, false), "VIP", "regular")';

const rows: readonly Row[] = [
  ['1', '"{title} — {currency}"', 'text', 'Spring sale — USD'],
  [
    '2',
    '"{title} ({count(orders[*])} orders)"',
    'text',
    'Spring sale (2 orders)',
  ],
  ['3', '`unit-price` * 2', 'number', 19],
  ['4', '"{`ship to`.city}, {`ship to`.`zip.code`}"', 'text', 'Riga, LV-1010'],
  ['5', 'rates["USD"]', 'number?', 1.25],
  ['6', 'rates[currency] * `unit-price`', 'number?', 11.875],
  ['7', 'rates["JPY"]', 'number?', null],
  ['8', 'coalesce(rates["JPY"], 1)', 'number', 1],
  ['9', 'sum(rates[*])', 'number', 3],
  ['10', 'join(keys(rates), ", ")', 'text', 'EUR, GBP, USD'],
  [
    '11',
    'join("{keys(rates)}={rates[*]}", "; ")',
    'text',
    'EUR=1; GBP=0.75; USD=1.25',
  ],
  ['12', 'stock["riga"].qty', 'integer?', 10],
  ['13', 'stock["rome"].qty', 'integer?', null],
  ['14', 'sum(stock[*].qty - coalesce(stock[*].reserved, 0))', 'integer', 13],
  ['15', 'config.labels["lv"]', 'text?', 'Kopā'],
  ['16', '"{tags[0]}/{tags[-1]}"', 'text?', 'new/sale'],
  ['17', 'tags[5]', 'text?', null],
  ['18', 'includes(tags[*], "sale") and count(tags[*]) == 2', 'boolean', true],
  ['19', 'avg(scores[*])', 'number?', 4],
  ['20', 'sum(if(isnull(scores[*]), 1, 0))', 'integer', 1],
  ['21', 'matrix[1][0]', 'integer?', 3],
  ['22', 'sum(matrix[*][*])', 'integer', 6],
  ['23', 'sum(matrix[*][0])', 'integer', 4],
  ['24', 'orders[0].lines[-1].sku', 'text?', 'bag'],
  ['25', `sum(${ALL_LINES})`, 'number', 150],
  ['26', `sum(if(orders[*].lines[*].gift, 0, ${ALL_LINES}))`, 'number', 130],
  [
    '27',
    `round(sum(${ALL_LINES}) * (1 + taxRate), config.rounding)`,
    'number',
    187.5,
  ],
  ['28', 'join(orders[*].customer.name, ", ")', 'text', 'Ann'],
  ['29', 'count(orders[*].customer)', 'integer', 1],
  ['30', 'note', 'text?', null],
  [
    '31',
    'if(isnull(coupon), "no coupon", "coupon {coupon}")',
    'text',
    'no coupon',
  ],
  ['32', 'length(coalesce(coupon, ""))', 'integer', 0],
  ['33', '"{upper(coupon)}!"', 'text?', null],
  ['34', 'lower(replace(title, " ", "-"))', 'text', 'spring-sale'],
  ['35', '1 / (count(tags[*]) - 2)', 'number', failed('division-by-zero', 2)],
  ['36', 'if(count(tags[*]) == 2, 0, 1 / (count(tags[*]) - 2))', 'number', 0],
  ['37', 'number("12a")', 'number', failed('invalid-value')],
  ['38', LINES_VALUE, 'number', 130, ORDER_A],
  ['38 B', LINES_VALUE, 'number', 20, ORDER_B],
  ['39', DISCOUNTED, 'number', 97.5, ORDER_A],
  ['39 B', DISCOUNTED, 'number', 20, ORDER_B],
  ['40', '"{id}/{@row.currency}"', 'text', 'A/USD', ORDER_A],
  ['41', '@index + 1', 'integer', 1, ORDER_A],
  ['42', '@prev.id', 'text?', null, ORDER_A],
  ['42 B', '@prev.id', 'text?', 'A', ORDER_B],
  ['43', VIP, 'text?', 'VIP', ORDER_A],
  ['43 B', VIP, 'text?', null, ORDER_B],
  ['44', SURELY_VIP, 'text', 'VIP', ORDER_A],
  ['44 B', SURELY_VIP, 'text', 'regular', ORDER_B],
  ['45', 'count(tags[*])', undefined, refused('unknown-field', 6), ORDER_A],
  ['46', 'price * qty', 'number', 20, LINE],
  [
    '47',
    'price * qty * (1 - coalesce(@parent.discount, 0))',
    'number',
    15,
    LINE,
  ],
  ['48', 'price * qty * (1 + @row.taxRate)', 'number', 25, LINE],
  ['49', '"{@outer.@index + 1}.{@index + 1}"', 'text', '1.2', LINE],
  ['50', 'price - @prev.price', 'number?', 10, LINE],
  ['50 first', 'price - @prev.price', 'number?', null, FIRST_LINE],
  ['51', 'coalesce(@prev.running, 0) + price * qty', 'number', 40, LINE],
  [
    '51 first',
    'coalesce(@prev.running, 0) + price * qty',
    'number',
    20,
    FIRST_LINE,
  ],
  [
    '51 last',
    'coalesce(@prev.running, 0) + price * qty',
    'number',
    130,
    'orders[0].lines[2].running',
  ],
  [
    '52',
    'price / sum(@parent.lines[*].price)',
    'number',
    0.3333333333333333,
    LINE,
  ],
  [
    '53',
    '"{@parent.id}-{sku}{if(gift, " (gift)", "")}"',
    'text',
    'A-cup (gift)',
    LINE,
  ],
  ['54', '@index == @count - 1', 'boolean', false, LINE],
  ['55', '@index % 2 == 0', 'boolean', false, LINE],
  ['56', 'count(tags[*])', 'integer', 0, LINE],
  ['57', 'includes(@row.tags[*], "sale") and not gift', 'boolean', false, LINE],
  ['58', '@outer.@prev.id', 'text?', null, LINE],
  ['59', '@outer.@count', 'integer', 2, LINE],
  [
    '60',
    'sum(@parent.lines[*].qty * @row.orders[*].lines[*].qty)',
    undefined,
    refused('mixed-lists', 27),
    LINE,
  ],
  ['61', 'w * h', 'integer', 20, SIZE],
  ['62', 'w * h * @parent.qty', 'integer', 20, SIZE],
  ['63', '@parent.@parent.id', 'text', 'A', SIZE],
  ['64', '@parent.@parent.@parent.title', 'text', 'Spring sale', SIZE],
  ['65', '@index', 'integer', 1, SIZE],
  ['66', '@prev.size.w', 'integer?', 2, SIZE],
  [
    '67',
    'w * h / sum(@parent.@parent.lines[*].size.w * @parent.@parent.lines[*].size.h)',
    'number',
    0.7407407407407407,
    SIZE,
  ],
  ['68', 'coalesce(@prev, 0) + @index', 'integer', 1, 'steps[1]'],
  ['69', '"{@key}: {qty - coalesce(reserved, 0)}"', 'text', 'riga: 10', RIGA],
  ['70', 'qty / sum(@parent.stock[*].qty)', 'number', 0.7142857142857143, RIGA],
  ['71', 'orders[*].lines[*].price', undefined, refused('not-scalar')],
  [
    '72',
    'count(orders[*].lines[*].price > 10)',
    undefined,
    refused('type-mismatch', 6),
  ],
  ['73', 'coupon == null', undefined, refused('type-mismatch', 10)],
  ['74', '-2 ^ 2', undefined, refused('syntax')],
  [
    '75',
    'sum(@referrers(orders.customer)[*].amount)',
    undefined,
    refused('unknown-context', 4),
  ],
  ['T1', '"{title} — ${`unit-price`}"', 'text', 'Spring sale — $9.5'],
  ['T2', '"{round(taxRate * 100)}% tax"', 'text', '25% tax'],
  [
    'T3',
    '"1 {currency} = {rates["EUR"] / rates[currency]} EUR"',
    'text?',
    '1 USD = 0.8 EUR',
  ],
  ['T4', '"Coupon: {coupon}"', 'text?', null],
  ['T5', 'coalesce("Coupon: {coupon}", "No coupon")', 'text', 'No coupon'],
  ['T6', '"{title}{coalesce(" ({note})", "")}"', 'text', 'Spring sale'],
  ['T7', String.raw`"\{{title}\}"`, 'text', '{Spring sale}'],
  [
    'T8',
    'join("{orders[*].id}: {orders[*].customer.name}", "; ")',
    'text',
    'A: Ann',
  ],
  [
    'T9',
    '"{count(orders[*].lines[*])} lines, {sum(orders[*].lines[*].qty)} pcs"',
    'text',
    '4 lines, 10 pcs',
  ],
  ['T10', '"VIP: {customer.vip}"', 'text?', 'VIP: true', ORDER_A],
  ['T10 B', '"VIP: {customer.vip}"', 'text?', null, ORDER_B],
  [
    'T11',
    'join("{lines[*].sku} ×{lines[*].qty}", ", ")',
    'text',
    'pen ×2, cup ×1, bag ×3',
    ORDER_A,
  ],
  ['T12', '"{@parent.id}{sku}"', 'text', 'Acup', LINE],
  ['T13', 'title + "!"', undefined, refused('type-mismatch')],
  [
    'F1',
    '"{title} — ${format(`unit-price`, 2)}"',
    'text',
    'Spring sale — $9.50',
  ],
  ['F2', '"{format(taxRate * 100, 0)}% tax"', 'text', '25% tax'],
  ['F3', `format(${LINES_VALUE}, 2)`, 'text', '130.00', ORDER_A],
  [
    'F4',
    'format(price / sum(@parent.lines[*].price), @row.config.rounding)',
    'text',
    '0.33',
    LINE,
  ],
  [
    'F5',
    'join(format(lines[*].price, 2), ", ")',
    'text',
    '10.00, 20.00, 30.00',
    ORDER_A,
  ],
  ['F6', 'format(rates["JPY"], 2)', 'text?', null],
];

export const workedExamples: readonly WorkedExample[] = rows.map(
  ([id, formula, kind, value, field]) => ({
    id,
    formula,
    kind,
    value,
    field,
    row: /^(?:51|68)/.test(id) ? withRunning : row,
  }),
);
