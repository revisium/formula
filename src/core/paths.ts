import type { ASTNode, SourceSpan } from '../syntax';
import { matchCall } from './calls';
import { conversionTo, fieldNames, readField, readItem } from './data';
import type { PlainObject } from './data';
import { startingAt, type Expression } from './expression';
import { Failure } from './failure';
import { indexing } from './operators';
import { SLOW_OPERATION } from './limits';
import { wholeNumber } from './numbers';
import type { Evaluation, Walk } from './program';
import { itemTypeOf, nameOfKind, NULL_TYPE, type ValueType } from './types';

export function fieldOf(
  object: Expression,
  node: ASTNode,
  span: SourceSpan,
  name: string,
): Expression {
  expectContainer(object, 'object', 'A field is read from');
  const { type } = object;
  const fieldType = type.kind === 'object' ? type.field(name) : NULL_TYPE;
  if (!fieldType) {
    throw unknownField();
  }
  const step = `.${name.length}:${name}`;
  return stepInto(object, node, span, step, fieldType, (value) =>
    readField(value as PlainObject, name),
  );
}

export function unknownField(): Failure {
  return new Failure('unknown-field', 'There is no such field');
}

export function itemOf(
  list: Expression,
  node: ASTNode,
  span: SourceSpan,
  index: Expression,
): Expression {
  expectContainer(list, 'array', 'An item is read from');
  matchCall(indexing, [index]);
  const { node: written } = index;
  if (written.type === 'NumberLiteral') {
    wholeNumber(written.value, 'An index');
  }
  const indexOf = index.program.build();
  const read = (value: unknown, evaluation: Evaluation) => {
    const position = indexOf(evaluation) as number | null;
    return position === null
      ? null
      : readItem(value as unknown[], wholeNumber(position, 'An index'));
  };
  const step = `[${index.path}]`;
  const type = itemTypeOf(list.type);
  const item = stepInto(list, node, span, step, type, read);
  return { ...item, isNullable: true };
}

export function everyItemOf(
  list: Expression,
  node: ASTNode,
  span: SourceSpan,
): Expression {
  expectContainer(list, 'array', '`[*]` goes through');
  return walkThrough(list, node, span, '[*]', itemTypeOf(list.type));
}

export function everyValueOf(
  dictionary: Expression,
  node: ASTNode,
  span: SourceSpan,
): Expression {
  expectContainer(dictionary, 'object', '`{*}` goes through');
  const { type, program } = dictionary;
  const valueType = type.kind === 'object' ? type.values?.() : NULL_TYPE;
  if (!valueType) {
    const message = '`{*}` goes through a dictionary, not an object of fields';
    throw new Failure('type-mismatch', message, dictionary.span);
  }
  program.then(
    (value, evaluation) =>
      value === null ? null : valuesOf(value as PlainObject, evaluation),
    span,
  );
  return walkThrough(dictionary, node, span, '{*}', valueType);
}

function valuesOf(dictionary: PlainObject, evaluation: Evaluation): unknown[] {
  const names = fieldNames(dictionary);
  evaluation.spend(names.length * SLOW_OPERATION);
  return names.map((name) => readField(dictionary, name));
}

function expectContainer(
  { node, type, span }: Expression,
  kind: 'array' | 'object',
  use: string,
): void {
  const isEmptyData = type.kind === 'null' && node.type !== 'NullLiteral';
  if (type.kind !== kind && !isEmptyData) {
    const message = `${use} ${nameOfKind(kind)}, this is ${nameOfKind(type.kind)}`;
    throw new Failure('type-mismatch', message, span);
  }
}

/** A path one step longer; a step down from null gives null. */
function stepInto(
  container: Expression,
  node: ASTNode,
  span: SourceSpan,
  step: string,
  type: ValueType,
  read: (container: unknown, evaluation: Evaluation) => unknown,
): Expression {
  const convert = conversionTo(type.kind);
  const program = container.program.then(
    (value, evaluation) =>
      value === null ? null : convert(read(value, evaluation)),
    span,
  );
  const isNullable = container.isNullable || type.nullable;
  const path = container.path + step;
  return { ...container, node, span, type, isNullable, program, path };
}

/** One value per item of the list; a list inside such a value makes the walk go deeper. */
function walkThrough(
  list: Expression,
  node: ASTNode,
  span: SourceSpan,
  step: string,
  type: ValueType,
): Expression {
  const listOf = list.program.build();
  const convert = conversionTo(type.kind);
  const path = list.path + step;
  const walk: Walk = list.walk
    ? { ...list.walk, path, nested: [...list.walk.nested, listOf] }
    : { path, outermost: listOf, nested: [], isNullable: list.isNullable };
  const item = startingAt(node, span, path, type, (evaluation) =>
    convert(evaluation.item),
  );
  return { ...item, walk };
}
