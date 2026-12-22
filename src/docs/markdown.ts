export function table(
  header: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const line = (cells: readonly string[]) => {
    const escaped = cells.map((cell) => cell.replaceAll('|', String.raw`\|`));
    return `| ${escaped.join(' | ')} |`;
  };
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join(
    '\n',
  );
}

export function code(text: string): string {
  const inOneLine = text.replaceAll(/\s+/g, ' ');
  return inOneLine.includes('`')
    ? `\`\` ${inOneLine} \`\``
    : `\`${inOneLine}\``;
}

export function codeBlock(language: string, text: string): string {
  return `\`\`\`${language}\n${text}\n\`\`\``;
}

export function withCommas(value: number): string {
  return value.toLocaleString('en-US');
}
