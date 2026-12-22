import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import ts from 'typescript';

/** What the library exports: its functions and constants, and its types, each as a declaration. */
export interface PublicApi {
  readonly values: ReadonlyMap<string, string>;
  readonly types: ReadonlyMap<string, string>;
}

const ROOT = new URL('../../', import.meta.url);

export function compilerOptions(): ts.CompilerOptions {
  const { config } = ts.readConfigFile(
    fileURLToPath(new URL('tsconfig.json', ROOT)),
    (name) => ts.sys.readFile(name),
  ) as { config: unknown };
  return ts.parseJsonConfigFileContent(config, ts.sys, fileURLToPath(ROOT))
    .options;
}

export async function readPublicApi(): Promise<PublicApi> {
  const entry = fileURLToPath(new URL('src/index.ts', ROOT));
  const program = ts.createProgram([entry], compilerOptions());
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry) as ts.SourceFile;
  const module = checker.getSymbolAtLocation(source) as ts.Symbol;
  const exported = checker
    .getExportsOfModule(module)
    .map((symbol) =>
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol,
    );
  const reader = new DeclarationReader(checker, new Set(exported));
  const values = new Map<string, string>();
  const types = new Map<string, string>();

  for (const symbol of exported) {
    const [declaration] = symbol.declarations ?? [];
    if (!declaration) {
      throw new Error(`Nothing declares \`${symbol.name}\``);
    }
    const group = symbol.flags & ts.SymbolFlags.Value ? values : types;
    group.set(symbol.name, await formatted(reader.textOf(declaration)));
  }
  return { values, types };
}

async function formatted(declaration: string): Promise<string> {
  const text = await prettier.format(`declare ${declaration}`, {
    parser: 'typescript',
    singleQuote: true,
  });
  return text.replace(/^declare /, '').trimEnd();
}

interface HiddenAlias {
  readonly place: ts.Node;
  readonly meant: string;
}

class DeclarationReader {
  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly exported: ReadonlySet<ts.Symbol>,
  ) {}

  textOf(node: ts.Declaration): string {
    if (ts.isFunctionDeclaration(node)) {
      const { name, parameters, type } = node;
      const taken = parameters.map((each) => this.readable(each)).join(', ');
      return `function ${name?.text}(${taken}): ${type?.getText()}`;
    }
    if (ts.isVariableDeclaration(node)) {
      return `const ${node.name.getText()}: ${node.type?.getText()}`;
    }
    const isExpanded =
      ts.isTypeAliasDeclaration(node) && this.namesHidden(node.type);
    return isExpanded
      ? `type ${node.name.text} = ${this.expanded(node)}`
      : this.readable(node).replace(/^export /, '');
  }

  /** A short type that is not exported is written out where it is used. */
  private readable(node: ts.Node): string {
    const start = node.getStart();
    return this.hiddenAliasesIn(node).reduceRight(
      (text, { place, meant }) =>
        text.slice(0, place.getStart() - start) +
        meant +
        text.slice(place.end - start),
      node.getText(),
    );
  }

  /** In the order of the text. */
  private hiddenAliasesIn(node: ts.Node): HiddenAlias[] {
    const meant = this.shortAliasAt(node);
    if (meant) {
      return [{ place: node, meant }];
    }
    const found: HiddenAlias[] = [];
    ts.forEachChild(node, (part) => {
      found.push(...this.hiddenAliasesIn(part));
    });
    return found;
  }

  private shortAliasAt(node: ts.Node): string | undefined {
    const [alias] = this.hiddenSymbolAt(node)?.declarations ?? [];
    const isSimple =
      alias &&
      ts.isTypeAliasDeclaration(alias) &&
      !alias.typeParameters &&
      !this.namesHidden(alias.type);
    const text = isSimple ? alias.type.getText() : '';
    return text.includes('\n') ? undefined : text;
  }

  private namesHidden(node: ts.Node): boolean {
    return (
      ts.isTypeQueryNode(node) ||
      this.hiddenSymbolAt(node) !== undefined ||
      (ts.forEachChild(node, (part) => this.namesHidden(part) || undefined) ??
        false)
    );
  }

  /** The symbol of a type of this library that a reader cannot import. */
  private hiddenSymbolAt(node: ts.Node): ts.Symbol | undefined {
    if (!ts.isTypeReferenceNode(node)) {
      return undefined;
    }
    const found = this.checker.getSymbolAtLocation(node.typeName);
    const symbol =
      found && found.flags & ts.SymbolFlags.Alias
        ? this.checker.getAliasedSymbol(found)
        : found;
    const [declaration] = symbol?.declarations ?? [];
    const isOurs =
      declaration &&
      !ts.isTypeParameterDeclaration(declaration) &&
      !declaration.getSourceFile().fileName.includes('/node_modules/');
    return isOurs && !this.exported.has(symbol as ts.Symbol)
      ? symbol
      : undefined;
  }

  private expanded(node: ts.TypeAliasDeclaration): string {
    return this.checker.typeToString(
      this.checker.getTypeAtLocation(node),
      node,
      ts.TypeFormatFlags.NoTruncation |
        ts.TypeFormatFlags.InTypeAlias |
        ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope,
    );
  }
}
