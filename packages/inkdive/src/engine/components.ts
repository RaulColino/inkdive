/** Describes how a component is edited. Components without a description are kept as source. */
export interface ComponentSpec {
  /** Name used in MDX, such as `Steps`. */
  name: string;
  /** Attribute edited as a one-line title. */
  title?: string;
  /** The component holds free content. */
  body?: boolean;
  /** Attribute shown as the body when the component has no children. */
  bodyAttribute?: string;
  /** The only component allowed inside, which needs its own description. */
  child?: string;
  /** Attribute that lists the children's labels. Without it in the source, each child's `value` is its label. */
  labels?: string;
  /** MDX inserted from the menus. Without it, the component is not offered there. */
  template?: string;
}
export const defaultComponents: ComponentSpec[] = [
  { name: 'Callout', title: 'title', body: true, template: '<Callout type="info" title="A useful note">\n  Write something helpful.\n</Callout>' },
  { name: 'Cards', child: 'Card', template: '<Cards>\n  <Card title="A next step" href="">Write a description.</Card>\n  <Card title="Learn more" href="">Add another idea.</Card>\n</Cards>' },
  { name: 'Card', title: 'title', body: true, bodyAttribute: 'description' },
  { name: 'Tabs', child: 'Tab', labels: 'items', template: '<Tabs items={["First tab", "Second tab"]}>\n  <Tab>Write in the first tab.</Tab>\n  <Tab>Write in the second tab.</Tab>\n</Tabs>' },
  { name: 'Tab', body: true },
];

export type Specs = Map<string, ComponentSpec>;
/** Custom descriptions are added to the built-in ones, and replace those with the same name. */
export function createSpecs(custom: ComponentSpec[] = []): Specs {
  const specs: Specs = new Map([...defaultComponents, ...custom].map(spec => [spec.name, spec]));
  for (const spec of specs.values()) {
    if (!/^[A-Z]\w*$/.test(spec.name)) throw new Error(`Inkdive: "${spec.name}" is not a component name. Names start with a capital letter.`);
    if (!spec.child && !spec.body) throw new Error(`Inkdive: ${spec.name} needs "body" or "child".`);
    if (spec.child && (spec.body || spec.title)) throw new Error(`Inkdive: ${spec.name} has a "child", so it cannot also have "body" or "title".`);
    if (spec.child && !specs.has(spec.child)) throw new Error(`Inkdive: ${spec.name} contains ${spec.child}, which has no description.`);
  }
  return specs;
}
/** Has a one-line region: its own title, or the label that its parent lists. */
export const hasLine = (specs: Specs, spec: ComponentSpec) => !!spec.title || [...specs.values()].some(parent => parent.child === spec.name && parent.labels);
