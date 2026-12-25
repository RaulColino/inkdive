/** Components with a visual form. Anything else is kept as source. */
export interface ComponentSpec {
  name: string;
  /** Attribute edited as a one-line title. */
  title?: string;
  /** The component holds free content. */
  body?: boolean;
  /** Attribute shown as the body when the component has no children. */
  bodyAttribute?: string;
  /** The only component allowed inside. */
  child?: string;
  /** Attribute that lists the children's labels. Without it, each child's own `value` is its label. */
  labels?: string;
}
export const components: ComponentSpec[] = [
  { name: 'Callout', title: 'title', body: true },
  { name: 'Cards', child: 'Card' },
  { name: 'Card', title: 'title', body: true, bodyAttribute: 'description' },
  { name: 'Tabs', child: 'Tab', labels: 'items' },
  { name: 'Tab', body: true },
];
export const specs = new Map(components.map(spec => [spec.name, spec]));
