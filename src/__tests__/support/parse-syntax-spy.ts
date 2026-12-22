import { fileURLToPath } from 'node:url';
import { jest } from '@jest/globals';
import * as syntax from '../../syntax';

type ParseSyntax = typeof syntax.parseSyntax;

const syntaxModulePath = fileURLToPath(
  new URL('../../syntax/index.ts', import.meta.url),
);

// Modules that must see the spy have to be imported dynamically after this one:
// static imports are linked before the mock is registered.
export const parseSyntaxSpy: jest.Mock<ParseSyntax> = jest.fn(
  syntax.parseSyntax,
);

jest.unstable_mockModule(syntaxModulePath, () => ({
  ...syntax,
  parseSyntax: parseSyntaxSpy,
}));

export function watchParsing(): (expression: string) => number {
  parseSyntaxSpy.mockClear();
  return (expression) =>
    parseSyntaxSpy.mock.calls.filter(([input]) => input === expression).length;
}
