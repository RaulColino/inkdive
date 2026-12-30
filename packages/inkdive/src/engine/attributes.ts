import { parseExpressionAt } from 'acorn';

export interface Expression { type: 'mdxJsxAttributeValueExpression'; value: string }
export type Attribute =
  | { type: 'mdxJsxAttribute'; name: string; value: string | null | Expression }
  | { type: 'mdxJsxExpressionAttribute'; value: string };

export const findAttribute = (list: Attribute[], name: string) =>
  list.find((item): item is Extract<Attribute, { type: 'mdxJsxAttribute' }> => item.type === 'mdxJsxAttribute' && item.name === name);

/** Set an attribute where it already stands, or add it at the end. `undefined` removes it. */
export function withAttribute(list: Attribute[], name: string, value: string | Expression | undefined): Attribute[] {
  const matches = (item: Attribute) => item.type === 'mdxJsxAttribute' && item.name === name;
  if (value === undefined) return list.filter(item => !matches(item));
  const next: Attribute = { type: 'mdxJsxAttribute', name, value };
  return list.some(matches) ? list.map(item => matches(item) ? next : item) : [...list, next];
}

function literal(source: string): any {
  try {
    const node = parseExpressionAt(source, 0, { ecmaVersion: 'latest' });
    // Anything after the expression, other than a comment, makes this something else.
    return source.slice(node.end).replace(/\/\*[\s\S]*?\*\/|\/\/.*|\s/g, '') ? null : node;
  } catch { return null; }
}
/** The text of `a="x"` or `a={"x"}`; `undefined` when it is computed or absent. */
export function staticText(attribute: ReturnType<typeof findAttribute>): string | undefined {
  if (!attribute || attribute.value === null) return undefined;
  if (typeof attribute.value === 'string') return attribute.value;
  const node = literal(attribute.value.value);
  return node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined;
}
/** The strings of `a={["x", "y"]}`; `undefined` when any part is computed. */
export function staticList(attribute: ReturnType<typeof findAttribute>): string[] | undefined {
  if (!attribute || !attribute.value || typeof attribute.value === 'string') return undefined;
  const node = literal(attribute.value.value);
  if (node?.type !== 'ArrayExpression' || !node.elements.every((item: any) => item?.type === 'Literal' && typeof item.value === 'string')) return undefined;
  return node.elements.map((item: any) => item.value);
}
export const listExpression = (values: string[]): Expression => ({ type: 'mdxJsxAttributeValueExpression', value: '[' + values.map(value => JSON.stringify(value)).join(', ') + ']' });
